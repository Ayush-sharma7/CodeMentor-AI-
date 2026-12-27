from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import logging
import re
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

import requests

from .auth import hash_password, verify_password
from .config import SEED_PROBLEMS_ON_STARTUP, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL
from .dsa_data import DSA_PROBLEMS, DSA_TOPICS
from .spaced_repetition import compute_next_review, is_due_for_review

logger = logging.getLogger("codementor.db.supabase")
DEMO_USER_UUID = "00000000-0000-0000-0000-000000000001"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _to_uuid(user_id: str) -> str:
    return DEMO_USER_UUID if user_id == "demo-student" else user_id


REQUIRED_TABLES = (
    "users",
    "problems",
    "submissions",
    "learning_progress",
    "quiz_results",
    "ai_history",
    "interview_sessions",
    "saved_snippets",
    "feedback",
)

SECURITY_TABLES = (
    ("revoked_tokens", "jti"),
    ("user_session_versions", "user_id"),
    ("rate_limit_counters", "bucket_key"),
    ("ai_daily_usage", "subject"),
)


HEALTH_CACHE_TTL_SECONDS = 30.0
SEED_BATCH_SIZE = 10
SEED_WRITE_TIMEOUT = 30

# Canonical insertable columns in public.problems (mirrors db.py & supabase_schema.sql)
PROBLEM_DB_COLUMNS = (
    "id",
    "title",
    "topic",
    "difficulty",
    "description",
    "constraints",
    "examples",
    "hints",
    "starter_code",
    "solution_code",
    "solution_explanation",
    "time_complexity",
    "space_complexity",
    "test_cases",
    "tags",
)


def _sanitize_search(query: str) -> str:
    return re.sub(r"[*,()]", " ", (query or "").strip())


class SupabaseDatabase:
    """Supabase PostgREST repository implementing the exact same contract as LocalDatabase."""

    def __init__(
        self,
        url: str = SUPABASE_URL,
        service_key: str = SUPABASE_SERVICE_ROLE_KEY,
        timeout: int = 8,
        seed_on_init: bool | None = None,
    ) -> None:
        self.base_url = url.rstrip("/") + "/rest/v1"
        self.timeout = timeout
        self.headers = {
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }
        self._local = threading.local()
        self._health_cache_ts = 0.0
        self.seed_status: Dict[str, Any] = {"ok": False, "count": 0, "error": "not-run"}
        self.last_health: Dict[str, Any] = {"ok": False, "missing_tables": [], "checked_tables": 0}
        self.health_check(force=True)
        should_seed = SEED_PROBLEMS_ON_STARTUP if seed_on_init is None else seed_on_init
        if should_seed:
            self.seed_problems()
        else:
            self._check_seed_state()

    def _get_session(self) -> requests.Session:
        sess = getattr(self._local, "session", None)
        if sess is None:
            sess = requests.Session()
            self._local.session = sess
        return sess

    def _check_seed_state(self) -> None:
        try:
            expected = {p["id"] for p in DSA_PROBLEMS}
            present = self.list_problem_ids()
            missing = sorted(expected - present)
            self.seed_status = {
                "ok": not missing,
                "count": len(expected & present),
                "expected": len(expected),
                "missing_ids": missing,
                "error": None if not missing else "DSA catalog incomplete; run python -m scripts.seed_supabase",
            }
        except Exception as exc:
            self.seed_status = {"ok": False, "count": 0, "error": str(exc)[:200]}

    def health_check(self, force: bool = False) -> bool:
        """Verify live PostgREST connectivity, all 9 app tables, 4 security tables, and required RPCs."""
        now_mono = time.monotonic()
        if (
            not force
            and self.last_health.get("ok")
            and (now_mono - self._health_cache_ts) < HEALTH_CACHE_TTL_SECONDS
        ):
            return True

        missing: List[str] = []
        missing_rpcs: List[str] = []

        def _check_table(tbl: str, pk_col: str) -> str | None:
            try:
                self._req("GET", tbl, params={"select": pk_col, "limit": 1})
                return None
            except Exception:
                return tbl

        def _check_rpcs() -> List[str]:
            bad: List[str] = []
            try:
                deps = self._req("POST", "rpc/check_security_deps", json_body={})
                if isinstance(deps, dict):
                    for rpc_name in (
                        "increment_rate_limit",
                        "delete_user_and_invalidate",
                        "consume_once",
                        "release_consumed",
                        "record_ai_quota_usage",
                        "reserve_ai_quota",
                        "add_ai_quota_tokens",
                    ):
                        if not deps.get(rpc_name):
                            bad.append(rpc_name)
            except Exception:
                bad.append("check_security_deps")
            return bad

        table_specs = [(t, "id") for t in REQUIRED_TABLES] + list(SECURITY_TABLES)
        with ThreadPoolExecutor(max_workers=6) as pool:
            table_futures = [pool.submit(_check_table, tbl, col) for tbl, col in table_specs]
            rpc_future = pool.submit(_check_rpcs)
            for fut in table_futures:
                err_tbl = fut.result()
                if err_tbl:
                    missing.append(err_tbl)
            missing_rpcs = rpc_future.result()

        total_checked = len(REQUIRED_TABLES) + len(SECURITY_TABLES)
        ok = len(missing) == 0 and len(missing_rpcs) == 0
        self.last_health = {
            "ok": ok,
            "checked_tables": total_checked,
            "missing_tables": missing,
            "missing_rpcs": missing_rpcs,
        }
        self._health_cache_ts = time.monotonic()
        if not ok:
            parts = []
            if missing:
                parts.append(f"tables: {', '.join(missing)}")
            if missing_rpcs:
                parts.append(f"rpcs: {', '.join(missing_rpcs)}")
            raise RuntimeError(f"Supabase schema check failed; missing/unreachable {'; '.join(parts)}")
        return True

    def _req(
        self,
        method: str,
        table: str,
        params: Dict[str, Any] | None = None,
        json_body: Any = None,
        prefer: str | None = None,
        timeout: int | None = None,
    ) -> Any:
        headers = dict(self.headers)
        if prefer:
            headers["Prefer"] = prefer
        resp = self._get_session().request(
            method,
            f"{self.base_url}/{table}",
            params=params,
            json=json_body,
            headers=headers,
            timeout=self.timeout if timeout is None else timeout,
        )
        if resp.status_code == 409:
            raise ValueError("Database conflict: record already exists.")
        if resp.status_code >= 400:
            logger.error("Supabase %s %s failed: %s", method, table, resp.status_code)
            raise RuntimeError(f"Database operation failed ({resp.status_code}).")
        if not resp.text.strip():
            return None
        return resp.json()

    def seed_problems(self) -> Dict[str, Any]:
        """Insert missing curated problems without replacing existing rows, then verify."""
        try:
            payload = [
                {col: p[col] for col in PROBLEM_DB_COLUMNS if col in p}
                for p in DSA_PROBLEMS
            ]
            write_timeout = max(getattr(self, "timeout", 8), SEED_WRITE_TIMEOUT)
            for i in range(0, len(payload), SEED_BATCH_SIZE):
                chunk = payload[i : i + SEED_BATCH_SIZE]
                self._req(
                    "POST",
                    "problems",
                    params={"on_conflict": "id"},
                    json_body=chunk,
                    prefer="resolution=ignore-duplicates,return=minimal",
                    timeout=write_timeout,
                )
            self._check_seed_state()
        except Exception as exc:
            self.seed_status = {"ok": False, "count": 0, "error": str(exc)[:200]}
            logger.error("Problem seeding to Supabase FAILED: %s", exc)
        return dict(self.seed_status)

    def _seed_problems(self) -> None:
        self.seed_problems()

    def _sanitize_user(self, row: Dict[str, Any]) -> Dict[str, Any]:
        d = dict(row)
        d.pop("password_hash", None)
        return d

    def get_user(self, user_id: str = "demo-student") -> Dict[str, Any]:
        rows = self._req("GET", "users", params={"id": f"eq.{_to_uuid(user_id)}", "limit": 1}) or []
        if rows:
            return self._sanitize_user(rows[0])
        return {
            "id": user_id,
            "email": "guest@codementor.ai",
            "full_name": "Guest Coder",
            "skill_level": "Beginner",
            "goal": "Master Python & DSA",
            "bio": "",
            "current_streak": 0,
            "best_streak": 0,
        }

    def create_user(self, email: str, full_name: str, password: str, skill_level: str = "Beginner") -> Dict[str, Any]:
        norm_email = email.strip().lower()
        clean_name = full_name.strip() or "Student"
        lvl = skill_level if skill_level in ("Beginner", "Intermediate", "Advanced") else "Beginner"
        now = datetime.now(timezone.utc)
        user_id = str(uuid.uuid4())
        pw_hash = hash_password(password)
        topics = [t["name"] for t in DSA_TOPICS]

        # Attempt atomic Postgres RPC first (single transaction)
        try:
            rpc_res = self._req(
                "POST",
                "rpc/create_user_with_progress",
                json_body={
                    "p_id": user_id,
                    "p_email": norm_email,
                    "p_full_name": clean_name,
                    "p_password_hash": pw_hash,
                    "p_skill_level": lvl,
                    "p_topics": topics,
                },
            )
            if isinstance(rpc_res, list) and rpc_res:
                return self._sanitize_user(rpc_res[0])
            if isinstance(rpc_res, dict) and rpc_res.get("id"):
                return self._sanitize_user(rpc_res)
        except ValueError as exc:
            raise ValueError("An account with this email already exists.") from exc
        except Exception as rpc_exc:
            # If RPC function is not yet installed (404), fall back with compensating rollback
            logger.info("Atomic RPC unavailable (%s); using compensating transaction.", rpc_exc)

        # Fallback: insert user relying on DB UNIQUE(email) constraint, then initialize progress.
        # If progress init fails, delete the newly inserted user so no orphan record remains.
        try:
            rows = self._req(
                "POST",
                "users",
                json_body={
                    "id": user_id,
                    "email": norm_email,
                    "full_name": clean_name,
                    "password_hash": pw_hash,
                    "skill_level": lvl,
                    "goal": "Master DSA & ace coding interviews",
                    "bio": "",
                    "current_streak": 1,
                    "best_streak": 1,
                    "last_active_date": now.date().isoformat(),
                    "created_at": now.isoformat(),
                },
            )
        except ValueError as exc:
            raise ValueError("An account with this email already exists.") from exc

        progress_rows = [
            {
                "id": str(uuid.uuid4()),
                "user_id": user_id,
                "topic": topic_name,
                "problems_attempted": 0,
                "problems_solved": 0,
                "quiz_accuracy": 0.0,
                "mastery_score": 0.0,
                "last_practiced_at": now.isoformat(),
            }
            for topic_name in topics
        ]
        try:
            self._req("POST", "learning_progress", json_body=progress_rows, prefer="return=minimal")
        except Exception as exc:
            logger.error("learning_progress init failed for %s; rolling back user row: %s", user_id, exc)
            try:
                self._req("DELETE", "users", params={"id": f"eq.{user_id}"}, prefer="return=minimal")
            except Exception as rollback_exc:
                logger.error("Rollback delete failed for orphan user %s: %s", user_id, rollback_exc)
            raise RuntimeError("Registration failed while initializing learning progress. Please retry.") from exc
        return self._sanitize_user(rows[0])

    def authenticate_user(self, email: str, password: str) -> Dict[str, Any] | None:
        norm_email = email.strip().lower()
        rows = self._req("GET", "users", params={"email": f"eq.{norm_email}", "limit": 1}) or []
        if not rows or not verify_password(password, rows[0].get("password_hash") or ""):
            return None
        return self._sanitize_user(rows[0])

    def update_user_profile(
        self,
        user_id: str,
        full_name: str | None = None,
        skill_level: str | None = None,
        goal: str | None = None,
        bio: str | None = None,
        learning_goals: List[str] | None = None,
        preferred_direction: str | None = None,
        onboarding_completed: bool | None = None,
    ) -> Dict[str, Any]:
        patch: Dict[str, Any] = {}
        if full_name is not None:
            patch["full_name"] = full_name.strip()
        if skill_level in ("Beginner", "Intermediate", "Advanced"):
            patch["skill_level"] = skill_level
        if goal is not None:
            patch["goal"] = goal.strip()[:160]
        if bio is not None:
            patch["bio"] = bio.strip()[:500]
        if learning_goals is not None:
            patch["learning_goals"] = [str(g).strip()[:80] for g in learning_goals if str(g).strip()][:8]
        if preferred_direction is not None:
            patch["preferred_direction"] = preferred_direction.strip()[:80]
        if onboarding_completed is not None:
            patch["onboarding_completed"] = bool(onboarding_completed)
        rows = self._req("PATCH", "users", params={"id": f"eq.{_to_uuid(user_id)}"}, json_body=patch) or []
        if not rows:
            raise ValueError("User not found.")
        return self._sanitize_user(rows[0])

    def change_password(self, user_id: str, current_password: str, new_password: str) -> None:
        rows = self._req("GET", "users", params={"id": f"eq.{_to_uuid(user_id)}", "select": "password_hash", "limit": 1}) or []
        if not rows:
            raise ValueError("User not found.")
        if not verify_password(current_password, rows[0].get("password_hash") or ""):
            raise PermissionError("Current password is incorrect.")
        self._req("PATCH", "users", params={"id": f"eq.{_to_uuid(user_id)}"}, json_body={"password_hash": hash_password(new_password)}, prefer="return=minimal")

    def delete_user(self, user_id: str) -> None:
        if user_id == "demo-student" or user_id == DEMO_USER_UUID:
            raise ValueError("The built-in demo account cannot be deleted.")
        uid = _to_uuid(user_id)
        try:
            self._req("POST", "rpc/delete_user_and_invalidate", json_body={"p_user_id": uid})
            return
        except Exception as exc:
            logger.warning("Atomic delete_user_and_invalidate RPC unavailable (%s); using ordered fallback.", exc)
        # Fallback: invalidate session version first, then delete user (cascades rows)
        now = int(datetime.now(timezone.utc).timestamp())
        self.set_user_invalid_before(uid, now)
        self._req("DELETE", "users", params={"id": f"eq.{uid}"}, prefer="return=minimal")

    def list_problem_ids(self) -> set[str]:
        rows = self._req("GET", "problems", params={"select": "id"}) or []
        return {row["id"] for row in rows}

    def problem_topic_counts(self) -> Dict[str, int]:
        rows = self._req("GET", "problems", params={"select": "topic"}) or []
        counts: Dict[str, int] = {}
        for row in rows:
            topic = row["topic"]
            counts[topic] = counts.get(topic, 0) + 1
        return counts

    def list_problems(self, topic: str | None = None, difficulty: str | None = None) -> List[Dict[str, Any]]:
        params: Dict[str, Any] = {"order": "title.asc"}
        if topic and topic != "All":
            params["topic"] = f"eq.{topic}"
        if difficulty and difficulty != "All":
            params["difficulty"] = f"eq.{difficulty}"
        return self._req("GET", "problems", params=params) or []

    def get_problem(self, problem_id: str) -> Dict[str, Any] | None:
        rows = self._req("GET", "problems", params={"id": f"eq.{problem_id}", "limit": 1}) or []
        return rows[0] if rows else None

    def get_progress(self, user_id: str = "demo-student") -> List[Dict[str, Any]]:
        return self._req("GET", "learning_progress", params={"user_id": f"eq.{_to_uuid(user_id)}", "order": "topic.asc"}) or []

    def get_problem_status_map(self, user_id: str = "demo-student") -> Dict[str, str]:
        rows = self._req("GET", "submissions", params={"user_id": f"eq.{_to_uuid(user_id)}", "select": "problem_id,status"}) or []
        status_map: Dict[str, str] = {}
        for r in rows:
            pid, st = r.get("problem_id"), r.get("status")
            if not pid or status_map.get(pid) == "Passed":
                continue
            status_map[pid] = "Passed" if st == "Passed" else "Attempted"
        return status_map

    def record_submission(
        self,
        problem_id: str | None,
        problem_title: str,
        topic: str,
        language: str,
        code: str,
        status: str,
        passed_tests: int,
        total_tests: int,
        runtime_ms: float,
        stdout: str = "",
        stderr: str = "",
        user_id: str = "demo-student",
    ) -> Dict[str, Any]:
        uid = _to_uuid(user_id)
        now = _now_iso()
        already_solved = False
        if problem_id and status == "Passed":
            prior = self._req("GET", "submissions", params={"user_id": f"eq.{uid}", "problem_id": f"eq.{problem_id}", "status": "eq.Passed", "limit": 1}) or []
            already_solved = bool(prior)
        sub_id = str(uuid.uuid4())
        self._req(
            "POST",
            "submissions",
            json_body={
                "id": sub_id,
                "user_id": uid,
                "problem_id": problem_id,
                "problem_title": problem_title,
                "topic": topic,
                "language": language,
                "code": code,
                "status": status,
                "passed_tests": passed_tests,
                "total_tests": total_tests,
                "runtime_ms": runtime_ms,
                "stdout": stdout,
                "stderr": stderr,
                "created_at": now,
            },
            prefer="return=minimal",
        )
        prog_rows = self._req("GET", "learning_progress", params={"user_id": f"eq.{uid}", "topic": f"eq.{topic}", "limit": 1}) or []
        if prog_rows:
            cur = prog_rows[0]
            att = int(cur["problems_attempted"]) + 1
            sol = int(cur["problems_solved"]) + (1 if (status == "Passed" and not already_solved) else 0)
            qacc = float(cur["quiz_accuracy"])
            mastery = min(100.0, round(0.6 * min(100.0, (sol / att) * 100.0) + 0.4 * qacc, 1))
            self._req("PATCH", "learning_progress", params={"id": f"eq.{cur['id']}"}, json_body={"problems_attempted": att, "problems_solved": sol, "mastery_score": mastery, "last_practiced_at": now}, prefer="return=minimal")
        elif topic:
            sol = 1 if status == "Passed" else 0
            mastery = round(60.0 if sol else 0.0, 1)
            self._req(
                "POST",
                "learning_progress",
                json_body={"id": str(uuid.uuid4()), "user_id": uid, "topic": topic, "problems_attempted": 1, "problems_solved": sol, "quiz_accuracy": 0.0, "mastery_score": mastery, "last_practiced_at": now},
                prefer="return=minimal",
            )
        self._touch_streak(user_id)
        return {"id": sub_id, "status": status, "created_at": now}

    def get_recent_submissions(self, limit: int = 10, user_id: str = "demo-student") -> List[Dict[str, Any]]:
        return self._req(
            "GET",
            "submissions",
            params={"user_id": f"eq.{_to_uuid(user_id)}", "order": "created_at.desc", "limit": limit, "select": "id,problem_id,problem_title,topic,language,status,passed_tests,total_tests,runtime_ms,created_at"},
        ) or []

    def record_quiz_result(self, topic: str, difficulty: str, score: int, total_questions: int, answers: List[Dict[str, Any]], user_id: str = "demo-student") -> Dict[str, Any]:
        uid = _to_uuid(user_id)
        qid = str(uuid.uuid4())
        accuracy = round((score / total_questions) * 100.0, 1) if total_questions else 0.0
        now = _now_iso()
        self._req("POST", "quiz_results", json_body={"id": qid, "user_id": uid, "topic": topic, "difficulty": difficulty, "score": score, "total_questions": total_questions, "accuracy": accuracy, "answers": answers, "created_at": now}, prefer="return=minimal")
        if topic and topic != "Mixed":
            self.update_topic_quiz_accuracy(topic, accuracy, user_id=user_id)
        self._touch_streak(user_id)
        return {"id": qid, "score": score, "total_questions": total_questions, "accuracy": accuracy, "created_at": now}

    def update_topic_quiz_accuracy(self, topic: str, accuracy: float, user_id: str = "demo-student") -> None:
        uid = _to_uuid(user_id)
        rows = self._req("GET", "learning_progress", params={"user_id": f"eq.{uid}", "topic": f"eq.{topic}", "limit": 1}) or []
        now = _now_iso()
        if rows:
            cur = rows[0]
            new_qacc = round((float(cur["quiz_accuracy"]) + accuracy) / 2.0, 1) if cur["quiz_accuracy"] else accuracy
            att = int(cur["problems_attempted"])
            sol = int(cur["problems_solved"])
            solve_ratio = min(100.0, (sol / att) * 100.0) if att else new_qacc
            mastery = min(100.0, round(0.55 * solve_ratio + 0.45 * new_qacc, 1))
            self._req("PATCH", "learning_progress", params={"id": f"eq.{cur['id']}"}, json_body={"quiz_accuracy": new_qacc, "mastery_score": mastery, "last_practiced_at": now}, prefer="return=minimal")
        else:
            self._req(
                "POST",
                "learning_progress",
                json_body={"id": str(uuid.uuid4()), "user_id": uid, "topic": topic, "problems_attempted": 0, "problems_solved": 0, "quiz_accuracy": accuracy, "mastery_score": round(accuracy * 0.45, 1), "last_practiced_at": now},
                prefer="return=minimal",
            )

    def get_quiz_results(self, limit: int = 12, user_id: str = "demo-student") -> List[Dict[str, Any]]:
        return self._req("GET", "quiz_results", params={"user_id": f"eq.{_to_uuid(user_id)}", "order": "created_at.desc", "limit": limit, "select": "id,topic,difficulty,score,total_questions,accuracy,created_at"}) or []

    def record_ai_history(self, mode: str, prompt_or_code: str, language: str, response: Dict[str, Any], rag_sources: List[Dict[str, Any]], provider: str, user_id: str = "demo-student") -> None:
        self._req("POST", "ai_history", json_body={"id": str(uuid.uuid4()), "user_id": _to_uuid(user_id), "mode": mode, "prompt_or_code": prompt_or_code[:4000], "language": language, "response": response, "rag_sources": rag_sources, "provider": provider, "created_at": _now_iso()}, prefer="return=minimal")

    def get_ai_history(self, limit: int = 15, user_id: str = "demo-student", query: str = "") -> List[Dict[str, Any]]:
        params: Dict[str, Any] = {"user_id": f"eq.{_to_uuid(user_id)}", "order": "created_at.desc", "limit": limit, "select": "id,mode,language,provider,created_at,prompt_or_code"}
        cleaned = _sanitize_search(query)
        if cleaned:
            params["prompt_or_code"] = f"ilike.*{cleaned}*"
        rows = self._req("GET", "ai_history", params=params) or []
        return [{"id": r["id"], "mode": r["mode"], "language": r["language"], "provider": r["provider"], "created_at": r["created_at"], "preview": (r.get("prompt_or_code") or "")[:180]} for r in rows]

    def create_interview_session(self, user_id: str, topic: str, difficulty: str, question: str, hint: str = "", reference: Dict[str, Any] | None = None) -> Dict[str, Any]:
        sid = str(uuid.uuid4())
        now = _now_iso()
        self._req("POST", "interview_sessions", json_body={"id": sid, "user_id": _to_uuid(user_id), "topic": topic, "difficulty": difficulty, "question": question, "hint": hint, "feedback": {"_reference": reference} if reference else {}, "created_at": now}, prefer="return=minimal")
        return {"id": sid, "topic": topic, "difficulty": difficulty, "question": question, "hint": hint, "created_at": now}

    def save_interview_evaluation(self, session_id: str, user_id: str, user_answer: str, score: int | None, verdict: str, feedback: Dict[str, Any]) -> Dict[str, Any]:
        now = _now_iso()
        rows = self._req("PATCH", "interview_sessions", params={"id": f"eq.{session_id}", "user_id": f"eq.{_to_uuid(user_id)}"}, json_body={"user_answer": user_answer[:4000], "score": score, "verdict": verdict, "feedback": feedback, "evaluated_at": now}) or []
        if not rows:
            raise ValueError("Interview session not found.")
        self._touch_streak(user_id)
        return rows[0]

    def get_interview_session(self, session_id: str, user_id: str) -> Dict[str, Any] | None:
        rows = self._req("GET", "interview_sessions", params={
            "id": f"eq.{session_id}", "user_id": f"eq.{_to_uuid(user_id)}", "limit": 1,
        }) or []
        return rows[0] if rows else None

    def get_interview_history(self, limit: int = 12, user_id: str = "demo-student", offset: int = 0) -> List[Dict[str, Any]]:
        return self._req("GET", "interview_sessions", params={"user_id": f"eq.{_to_uuid(user_id)}", "order": "created_at.desc,id.desc", "limit": limit, "offset": offset}) or []

    def create_snippet(self, user_id: str, title: str, code: str, topic: str = "General", notes: str = "", is_favorite: bool = False) -> Dict[str, Any]:
        rows = self._req("POST", "saved_snippets", json_body={"id": str(uuid.uuid4()), "user_id": _to_uuid(user_id), "title": title.strip()[:100] or "Untitled", "topic": topic[:40], "code": code[:20000], "notes": notes[:500], "is_favorite": is_favorite, "created_at": _now_iso()}) or []
        return rows[0]

    def list_snippets(self, user_id: str = "demo-student", query: str = "", favorites_only: bool = False) -> List[Dict[str, Any]]:
        params: Dict[str, Any] = {"user_id": f"eq.{_to_uuid(user_id)}", "order": "is_favorite.desc,created_at.desc"}
        if favorites_only:
            params["is_favorite"] = "eq.true"
        cleaned = _sanitize_search(query)
        if cleaned:
            params["title"] = f"ilike.*{cleaned}*"
        return self._req("GET", "saved_snippets", params=params) or []

    def update_snippet(
        self,
        user_id: str,
        snippet_id: str,
        title: str | None = None,
        code: str | None = None,
        topic: str | None = None,
        notes: str | None = None,
    ) -> Dict[str, Any] | None:
        patch: Dict[str, Any] = {}
        if title is not None:
            patch["title"] = title.strip()[:100] or "Untitled"
        if code is not None:
            patch["code"] = code[:20000]
        if topic is not None:
            patch["topic"] = topic.strip()[:40] or "General"
        if notes is not None:
            patch["notes"] = notes.strip()[:500]
        if not patch:
            rows = self._req("GET", "saved_snippets", params={"id": f"eq.{snippet_id}", "user_id": f"eq.{_to_uuid(user_id)}", "limit": 1}) or []
            return rows[0] if rows else None
        updated = self._req("PATCH", "saved_snippets", params={"id": f"eq.{snippet_id}", "user_id": f"eq.{_to_uuid(user_id)}"}, json_body=patch) or []
        return updated[0] if updated else None

    def toggle_snippet_favorite(self, user_id: str, snippet_id: str) -> Dict[str, Any] | None:
        rows = self._req("GET", "saved_snippets", params={"id": f"eq.{snippet_id}", "user_id": f"eq.{_to_uuid(user_id)}", "limit": 1}) or []
        if not rows:
            return None
        updated = self._req("PATCH", "saved_snippets", params={"id": f"eq.{snippet_id}", "user_id": f"eq.{_to_uuid(user_id)}"}, json_body={"is_favorite": not bool(rows[0]["is_favorite"])}) or []
        return updated[0] if updated else None

    def delete_snippet(self, user_id: str, snippet_id: str) -> bool:
        rows = self._req("DELETE", "saved_snippets", params={"id": f"eq.{snippet_id}", "user_id": f"eq.{_to_uuid(user_id)}"}) or []
        return len(rows) > 0

    def record_feedback(self, user_id: str | None, category: str, rating: int, message: str) -> Dict[str, Any]:
        fid = str(uuid.uuid4())
        now = _now_iso()
        self._req("POST", "feedback", json_body={"id": fid, "user_id": _to_uuid(user_id) if user_id and user_id != "demo-student" else None, "category": category, "rating": max(1, min(5, int(rating))), "message": message[:2000], "created_at": now}, prefer="return=minimal")
        return {"id": fid, "category": category, "rating": rating, "created_at": now}

    def _touch_streak(self, user_id: str) -> None:
        uid = _to_uuid(user_id)
        rows = self._req("GET", "users", params={"id": f"eq.{uid}", "select": "current_streak,best_streak,last_active_date", "limit": 1}) or []
        if not rows:
            return
        row = rows[0]
        today = datetime.now(timezone.utc).date()
        last_str = row.get("last_active_date")
        cur = int(row.get("current_streak") or 0)
        best = int(row.get("best_streak") or 0)
        if last_str == today.isoformat():
            new_cur = max(1, cur)
        elif last_str == (today - timedelta(days=1)).isoformat():
            new_cur = cur + 1
        else:
            new_cur = 1
        self._req(
            "PATCH",
            "users",
            params={"id": f"eq.{uid}"},
            json_body={"current_streak": new_cur, "best_streak": max(best, new_cur), "last_active_date": today.isoformat()},
            prefer="return=minimal",
        )

    def get_activity_chart(self, user_id: str = "demo-student", days: int = 7) -> List[Dict[str, Any]]:
        uid = _to_uuid(user_id)
        today = datetime.now(timezone.utc).date()
        buckets = {
            (today - timedelta(days=o)).isoformat(): {
                "date": (today - timedelta(days=o)).isoformat(),
                "day": (today - timedelta(days=o)).strftime("%a"),
                "submissions": 0,
                "quizzes": 0,
                "ai_sessions": 0,
                "total": 0,
            }
            for o in range(days - 1, -1, -1)
        }
        since_iso = (today - timedelta(days=days - 1)).isoformat()
        specs = (("submissions", "submissions"), ("quiz_results", "quizzes"), ("ai_history", "ai_sessions"))
        with ThreadPoolExecutor(max_workers=3) as pool:
            futs = [
                (
                    field,
                    pool.submit(
                        self._req,
                        "GET",
                        tbl,
                        {"user_id": f"eq.{uid}", "created_at": f"gte.{since_iso}", "select": "created_at"},
                    ),
                )
                for tbl, field in specs
            ]
            for field, fut in futs:
                for r in fut.result() or []:
                    d_key = str(r.get("created_at", ""))[:10]
                    if d_key in buckets:
                        buckets[d_key][field] += 1
                        buckets[d_key]["total"] += 1
        return list(buckets.values())

    def get_dashboard_summary(self, user_id: str = "demo-student") -> Dict[str, Any]:
        with ThreadPoolExecutor(max_workers=6) as pool:
            f_user = pool.submit(self.get_user, user_id)
            f_prog = pool.submit(self.get_progress, user_id)
            f_subs = pool.submit(self.get_recent_submissions, 10, user_id)
            f_quiz = pool.submit(self.get_quiz_results, 20, user_id)
            f_int = pool.submit(self.get_interview_history, 50, user_id)
            f_snip = pool.submit(self.list_snippets, user_id)
            f_ai = pool.submit(self.get_ai_history, 50, user_id)
            f_act = pool.submit(self.get_activity_chart, user_id, 7)

            user = f_user.result()
            progress = f_prog.result()
            submissions = f_subs.result()
            quizzes = f_quiz.result()
            interviews = f_int.result()
            snippets = f_snip.result()
            ai_hist = f_ai.result()
            activity_chart = f_act.result()

        interviews_completed = sum(1 for i in interviews if i.get("evaluated_at"))
        total_solved = sum(int(p["problems_solved"]) for p in progress)
        total_attempted = sum(int(p["problems_attempted"]) for p in progress)
        coding_accuracy = round((total_solved / total_attempted) * 100.0, 1) if total_attempted else 0.0
        avg_quiz_accuracy = round(sum(float(q["accuracy"]) for q in quizzes) / len(quizzes), 1) if quizzes else 0.0
        overall_progress = round(sum(float(p["mastery_score"]) for p in progress) / len(progress), 1) if progress else 0.0
        recently_studied = sorted(
            [p for p in progress if int(p["problems_attempted"]) > 0 or float(p["quiz_accuracy"]) > 0],
            key=lambda x: str(x.get("last_practiced_at", "")),
            reverse=True,
        )[:4]
        return {
            "user": user,
            "stats": {
                "total_problems_solved": total_solved,
                "total_problems_attempted": total_attempted,
                "coding_accuracy": coding_accuracy,
                "quizzes_completed": len(quizzes),
                "quiz_accuracy": avg_quiz_accuracy,
                "interviews_completed": interviews_completed,
                "snippets_count": len(snippets),
                "overall_progress": overall_progress,
                "current_streak": user.get("current_streak", 0),
                "best_streak": user.get("best_streak", 0),
                "ai_sessions": len(ai_hist),
            },
            "progress": progress,
            "recently_studied_topics": recently_studied,
            "activity_chart": activity_chart,
            "recent_submissions": submissions,
            "quiz_results": quizzes[:10],
        }

    # ── Persistent Shared Session Revocation Store ───────────────────────────
    def revoke_jti(self, jti: str, user_id: str, expires_at: int) -> None:
        now = int(datetime.now(timezone.utc).timestamp())
        try:
            self._req("DELETE", "revoked_tokens", params={"expires_at": f"lt.{now}"}, prefer="return=minimal")
        except Exception as exc:
            logger.debug("Expired revocation cleanup skipped: %s", exc)
        self._req(
            "POST",
            "revoked_tokens",
            json_body={"jti": jti, "user_id": _to_uuid(user_id) if user_id else None, "expires_at": int(expires_at)},
            prefer="resolution=merge-duplicates,return=minimal",
        )

    def is_jti_revoked(self, jti: str) -> bool:
        rows = self._req("GET", "revoked_tokens", params={"jti": f"eq.{jti}", "select": "jti", "limit": 1}) or []
        return bool(rows)

    def set_user_invalid_before(self, user_id: str, ts: int) -> None:
        self._req(
            "POST",
            "user_session_versions",
            json_body={"user_id": _to_uuid(user_id), "invalid_before": int(ts)},
            prefer="resolution=merge-duplicates,return=minimal",
        )

    def get_user_invalid_before(self, user_id: str) -> int | None:
        rows = self._req(
            "GET",
            "user_session_versions",
            params={"user_id": f"eq.{_to_uuid(user_id)}", "select": "invalid_before", "limit": 1},
        ) or []
        return int(rows[0]["invalid_before"]) if rows else None

    def consume_once(self, jti: str, user_id: str, expires_at: int) -> bool:
        """Atomically consume a single-use marker via Postgres INSERT ON CONFLICT DO NOTHING RPC."""
        res = self._req(
            "POST",
            "rpc/consume_once",
            json_body={
                "p_jti": jti,
                "p_user_id": _to_uuid(user_id) if user_id else None,
                "p_expires_at": int(expires_at),
            },
        )
        return bool(res)

    def release_consumed(self, jti: str) -> bool:
        """Release a consumed marker when downstream persistence fails so the user can retry."""
        res = self._req("POST", "rpc/release_consumed", json_body={"p_jti": jti})
        return bool(res)

    # ── Persistent Cross-Instance Daily AI Quota ─────────────────────────────
    def get_ai_quota_usage(self, subject: str, usage_date: str) -> tuple[int, int]:
        rows = self._req(
            "GET",
            "ai_daily_usage",
            params={
                "subject": f"eq.{subject}",
                "usage_date": f"eq.{usage_date}",
                "select": "requests,tokens",
                "limit": 1,
            },
        ) or []
        if not rows:
            return 0, 0
        return int(rows[0]["requests"]), int(rows[0]["tokens"])

    def record_ai_quota_usage(self, subject: str, usage_date: str, add_tokens: int) -> tuple[int, int]:
        res = self._req(
            "POST",
            "rpc/record_ai_quota_usage",
            json_body={
                "p_subject": subject,
                "p_usage_date": usage_date,
                "p_add_tokens": max(0, int(add_tokens)),
            },
        )
        if isinstance(res, dict):
            return int(res.get("requests", 0)), int(res.get("tokens", 0))
        return 0, 0

    def clear_ai_quota(self) -> None:
        self._req("DELETE", "ai_daily_usage", params={"subject": "neq.__never__"}, prefer="return=minimal")

    def reserve_ai_quota(
        self,
        subject: str,
        usage_date: str,
        max_requests: int,
        max_tokens: int,
    ) -> tuple[bool, str, int, int]:
        """Atomically reserve 1 AI request slot via Postgres RPC before calling Gemini."""
        res = self._req(
            "POST",
            "rpc/reserve_ai_quota",
            json_body={
                "p_subject": subject,
                "p_usage_date": usage_date,
                "p_max_requests": int(max_requests),
                "p_max_tokens": int(max_tokens),
            },
        )
        if not isinstance(res, dict):
            raise RuntimeError("Invalid reserve_ai_quota RPC response.")
        return (
            bool(res.get("allowed", False)),
            str(res.get("reason", "")),
            int(res.get("requests", 0)),
            int(res.get("tokens", 0)),
        )

    def add_ai_quota_tokens(self, subject: str, usage_date: str, add_tokens: int) -> tuple[int, int]:
        """Add real consumed token count via Postgres RPC after Gemini responds."""
        res = self._req(
            "POST",
            "rpc/add_ai_quota_tokens",
            json_body={
                "p_subject": subject,
                "p_usage_date": usage_date,
                "p_add_tokens": max(0, int(add_tokens)),
            },
        )
        if isinstance(res, dict):
            return int(res.get("requests", 0)), int(res.get("tokens", 0))
        return 0, 0

    # ── Shared Multi-Instance Rate Limiting ──────────────────────────────────
    def check_and_increment_rate_limit(self, bucket_key: str, limit: int, window_seconds: int = 60) -> bool:
        """Atomically increment rate limit across instances via Postgres RPC."""
        res = self._req(
            "POST",
            "rpc/increment_rate_limit",
            json_body={
                "p_bucket_key": bucket_key,
                "p_window_seconds": int(window_seconds),
                "p_limit": int(limit),
            },
        )
        return bool(res)

    # ── AI Response Feedback, Bookmarks, Spaced Repetition & Export ──────────
    def record_ai_feedback(
        self,
        user_id: str | None,
        helpful: bool,
        mode: str = "explain",
        provider: str = "demo",
        history_id: str = "",
        comment: str = "",
    ) -> Dict[str, Any]:
        fid = str(uuid.uuid4())
        now = _now_iso()
        self._req(
            "POST",
            "ai_feedback",
            json_body={
                "id": fid,
                "user_id": _to_uuid(user_id) if user_id and user_id != "demo-student" else None,
                "history_id": (history_id or "")[:80],
                "mode": (mode or "explain")[:32],
                "provider": (provider or "demo")[:32],
                "helpful": bool(helpful),
                "comment": (comment or "").strip()[:1000],
                "created_at": now,
            },
            prefer="return=minimal",
        )
        return {"id": fid, "helpful": bool(helpful), "mode": mode, "created_at": now}

    def get_ai_feedback_stats(self) -> Dict[str, Any]:
        try:
            rows = self._req("GET", "ai_feedback", params={"select": "helpful"}) or []
        except Exception:
            return {"total": 0, "helpful": 0, "not_helpful": 0, "helpful_rate": None}
        total = len(rows)
        helpful_cnt = sum(1 for r in rows if r.get("helpful"))
        return {
            "total": total,
            "helpful": helpful_cnt,
            "not_helpful": total - helpful_cnt,
            "helpful_rate": round((helpful_cnt / total) * 100.0, 1) if total else None,
        }

    def get_bookmarked_problem_ids(self, user_id: str) -> List[str]:
        try:
            rows = self._req("GET", "problem_bookmarks", params={"user_id": f"eq.{_to_uuid(user_id)}", "select": "problem_id", "order": "created_at.desc"}) or []
            return [str(r["problem_id"]) for r in rows]
        except Exception:
            return []

    def toggle_problem_bookmark(self, user_id: str, problem_id: str) -> bool:
        uid = _to_uuid(user_id)
        existing = self._req("GET", "problem_bookmarks", params={"user_id": f"eq.{uid}", "problem_id": f"eq.{problem_id}", "limit": 1}) or []
        if existing:
            self._req("DELETE", "problem_bookmarks", params={"user_id": f"eq.{uid}", "problem_id": f"eq.{problem_id}"}, prefer="return=minimal")
            return False
        self._req("POST", "problem_bookmarks", json_body={"user_id": uid, "problem_id": problem_id, "created_at": _now_iso()}, prefer="return=minimal")
        return True

    def get_problem_attempts_map(self, user_id: str) -> Dict[str, int]:
        rows = self._req("GET", "submissions", params={"user_id": f"eq.{_to_uuid(user_id)}", "select": "problem_id"}) or []
        out: Dict[str, int] = {}
        for r in rows:
            pid = r.get("problem_id")
            if pid:
                out[pid] = out.get(pid, 0) + 1
        return out

    def get_difficulty_stats(self, user_id: str) -> List[Dict[str, Any]]:
        probs = {p["id"]: p["difficulty"] for p in (self.list_problems() or [])}
        rows = self._req("GET", "submissions", params={"user_id": f"eq.{_to_uuid(user_id)}", "select": "problem_id,status"}) or []
        solved: Dict[str, set[str]] = {"Easy": set(), "Medium": set(), "Hard": set()}
        attempts: Dict[str, int] = {"Easy": 0, "Medium": 0, "Hard": 0}
        for r in rows:
            diff = probs.get(r.get("problem_id"))
            if diff not in attempts:
                continue
            attempts[diff] += 1
            if r.get("status") == "Passed":
                solved[diff].add(r["problem_id"])
        return [{"difficulty": d, "solved": len(solved[d]), "attempts": attempts[d]} for d in ("Easy", "Medium", "Hard")]

    def record_revision_outcome(self, user_id: str, topic: str, quality: int, concept: str = "") -> Dict[str, Any]:
        if not topic or topic == "Mixed":
            return {}
        uid = _to_uuid(user_id)
        now_dt = datetime.now(timezone.utc)
        rows = self._req("GET", "revision_schedules", params={"user_id": f"eq.{uid}", "topic": f"eq.{topic}", "limit": 1}) or []
        row = rows[0] if rows else None
        sched = compute_next_review(
            repetitions=int(row["repetitions"]) if row else 0,
            interval_days=int(row["interval_days"]) if row else 1,
            ease_factor=float(row["ease_factor"]) if row else 2.5,
            quality=quality,
            now=now_dt,
        )
        new_mistakes = (int(row["mistake_count"]) if row else 0) + (1 if quality < 3 else 0)
        new_concept = (concept or (row.get("concept") if row else "") or topic)[:120]
        payload = {
            "user_id": uid,
            "topic": topic,
            "concept": new_concept,
            "mistake_count": new_mistakes,
            "updated_at": now_dt.isoformat(),
            **sched,
        }
        if row:
            self._req("PATCH", "revision_schedules", params={"id": f"eq.{row['id']}"}, json_body=payload, prefer="return=minimal")
            rid = row["id"]
        else:
            rid = str(uuid.uuid4())
            self._req("POST", "revision_schedules", json_body={"id": rid, **payload}, prefer="return=minimal")
        return {"id": rid, **payload}

    def get_revision_schedules(self, user_id: str) -> List[Dict[str, Any]]:
        try:
            today = datetime.now(timezone.utc).date().isoformat()
            rows = self._req("GET", "revision_schedules", params={"user_id": f"eq.{_to_uuid(user_id)}", "order": "next_review_date.asc,mistake_count.desc"}) or []
            for r in rows:
                r["is_due"] = is_due_for_review(r.get("next_review_date"), today)
            return rows
        except Exception:
            return []

    def export_user_data(self, user_id: str) -> Dict[str, Any]:
        uid = _to_uuid(user_id)
        return {
            "exported_at": _now_iso(),
            "user": self.get_user(user_id),
            "learning_progress": self.get_progress(user_id),
            "submissions": self._req("GET", "submissions", params={"user_id": f"eq.{uid}", "order": "created_at.desc"}) or [],
            "quiz_results": self._req("GET", "quiz_results", params={"user_id": f"eq.{uid}", "order": "created_at.desc"}) or [],
            "ai_history": self._req("GET", "ai_history", params={"user_id": f"eq.{uid}", "order": "created_at.desc"}) or [],
            "interview_sessions": self._req("GET", "interview_sessions", params={"user_id": f"eq.{uid}", "order": "created_at.desc"}) or [],
            "saved_snippets": self.list_snippets(user_id),
            "bookmarked_problems": self.get_bookmarked_problem_ids(user_id),
            "revision_schedules": self.get_revision_schedules(user_id),
        }

    def create_password_reset_token(self, email: str, token_hash: str, expires_at: int) -> bool:
        norm_email = email.strip().lower()
        rows = self._req("GET", "users", params={"email": f"eq.{norm_email}", "select": "id", "limit": 1}) or []
        if not rows:
            return False
        self._req(
            "POST",
            "password_reset_tokens",
            json_body={"token_hash": token_hash, "user_id": rows[0]["id"], "expires_at": int(expires_at), "used": False, "created_at": _now_iso()},
            prefer="resolution=merge-duplicates,return=minimal",
        )
        return True

    def consume_password_reset_token(self, token_hash: str, new_password: str) -> str | None:
        now = int(datetime.now(timezone.utc).timestamp())
        # Atomic single-use claim via conditional PostgREST PATCH (prevents TOCTOU race)
        claimed = self._req(
            "PATCH",
            "password_reset_tokens",
            params={
                "token_hash": f"eq.{token_hash}",
                "used": "eq.false",
                "expires_at": f"gte.{now}",
            },
            json_body={"used": True},
            prefer="return=representation",
        ) or []
        if len(claimed) != 1:
            return None
        uid = str(claimed[0]["user_id"])
        self._req("PATCH", "users", params={"id": f"eq.{uid}"}, json_body={"password_hash": hash_password(new_password)}, prefer="return=minimal")
        return uid
