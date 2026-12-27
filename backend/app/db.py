from __future__ import annotations

import contextlib
import json
import os
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List

from .auth import hash_password, verify_password
from .config import SQLITE_DB_PATH
from .dsa_data import DSA_PROBLEMS, DSA_TOPICS
from .spaced_repetition import compute_next_review, is_due_for_review


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class LocalDatabase:
    """SQLite database mirroring the exact 6-table Supabase PostgreSQL schema."""

    def __init__(self, db_path: Path | None = None) -> None:
        env_override = os.getenv("SQLITE_DB_PATH", "").strip()
        self.db_path = db_path or (Path(env_override) if env_override else SQLITE_DB_PATH)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()
        self._seed_if_empty()

    @contextlib.contextmanager
    def _connect(self):
        conn = sqlite3.connect(str(self.db_path))
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def health_check(self, force: bool = False) -> bool:
        with self._connect() as conn:
            conn.execute("SELECT 1").fetchone()
        return True

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    email TEXT UNIQUE NOT NULL,
                    full_name TEXT NOT NULL,
                    password_hash TEXT DEFAULT '',
                    skill_level TEXT NOT NULL DEFAULT 'Beginner',
                    goal TEXT DEFAULT 'Master DSA & ace coding interviews',
                    bio TEXT DEFAULT '',
                    current_streak INTEGER NOT NULL DEFAULT 0,
                    best_streak INTEGER NOT NULL DEFAULT 0,
                    last_active_date TEXT,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS problems (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    difficulty TEXT NOT NULL,
                    description TEXT NOT NULL,
                    constraints TEXT,
                    examples TEXT NOT NULL,
                    hints TEXT NOT NULL,
                    starter_code TEXT NOT NULL,
                    solution_code TEXT NOT NULL,
                    solution_explanation TEXT NOT NULL,
                    time_complexity TEXT,
                    space_complexity TEXT,
                    test_cases TEXT NOT NULL,
                    tags TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS submissions (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    problem_id TEXT,
                    problem_title TEXT,
                    topic TEXT,
                    language TEXT NOT NULL,
                    code TEXT NOT NULL,
                    status TEXT NOT NULL,
                    passed_tests INTEGER NOT NULL DEFAULT 0,
                    total_tests INTEGER NOT NULL DEFAULT 0,
                    runtime_ms REAL DEFAULT 0,
                    stdout TEXT DEFAULT '',
                    stderr TEXT DEFAULT '',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS learning_progress (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    problems_attempted INTEGER NOT NULL DEFAULT 0,
                    problems_solved INTEGER NOT NULL DEFAULT 0,
                    quiz_accuracy REAL NOT NULL DEFAULT 0,
                    mastery_score REAL NOT NULL DEFAULT 0,
                    last_practiced_at TEXT NOT NULL,
                    UNIQUE(user_id, topic)
                );

                CREATE TABLE IF NOT EXISTS quiz_results (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    difficulty TEXT NOT NULL,
                    score INTEGER NOT NULL,
                    total_questions INTEGER NOT NULL,
                    accuracy REAL NOT NULL,
                    answers TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS ai_history (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    prompt_or_code TEXT NOT NULL,
                    language TEXT NOT NULL,
                    response TEXT NOT NULL,
                    rag_sources TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS interview_sessions (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    difficulty TEXT NOT NULL,
                    question TEXT NOT NULL,
                    hint TEXT DEFAULT '',
                    user_answer TEXT DEFAULT '',
                    score INTEGER,
                    verdict TEXT DEFAULT '',
                    feedback TEXT DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    evaluated_at TEXT
                );

                CREATE TABLE IF NOT EXISTS saved_snippets (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    topic TEXT DEFAULT 'General',
                    code TEXT NOT NULL,
                    notes TEXT DEFAULT '',
                    is_favorite INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS feedback (
                    id TEXT PRIMARY KEY,
                    user_id TEXT,
                    category TEXT NOT NULL DEFAULT 'suggestion',
                    rating INTEGER NOT NULL DEFAULT 5,
                    message TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS revoked_tokens (
                    jti TEXT PRIMARY KEY,
                    user_id TEXT,
                    expires_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS user_session_versions (
                    user_id TEXT PRIMARY KEY,
                    invalid_before INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS rate_limit_counters (
                    bucket_key TEXT PRIMARY KEY,
                    window_start INTEGER NOT NULL,
                    hit_count INTEGER NOT NULL DEFAULT 1
                );

                CREATE TABLE IF NOT EXISTS ai_daily_usage (
                    subject TEXT NOT NULL,
                    usage_date TEXT NOT NULL,
                    requests INTEGER NOT NULL DEFAULT 0,
                    tokens INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (subject, usage_date)
                );

                CREATE TABLE IF NOT EXISTS ai_feedback (
                    id TEXT PRIMARY KEY,
                    user_id TEXT,
                    history_id TEXT DEFAULT '',
                    mode TEXT NOT NULL DEFAULT 'explain',
                    provider TEXT NOT NULL DEFAULT 'demo',
                    helpful INTEGER NOT NULL,
                    comment TEXT DEFAULT '',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS problem_bookmarks (
                    user_id TEXT NOT NULL,
                    problem_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, problem_id)
                );

                CREATE TABLE IF NOT EXISTS revision_schedules (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    concept TEXT DEFAULT '',
                    repetitions INTEGER NOT NULL DEFAULT 0,
                    interval_days INTEGER NOT NULL DEFAULT 1,
                    ease_factor REAL NOT NULL DEFAULT 2.5,
                    mistake_count INTEGER NOT NULL DEFAULT 0,
                    last_quality INTEGER NOT NULL DEFAULT 2,
                    next_review_date TEXT NOT NULL,
                    last_reviewed_at TEXT,
                    updated_at TEXT NOT NULL,
                    UNIQUE(user_id, topic)
                );

                CREATE TABLE IF NOT EXISTS password_reset_tokens (
                    token_hash TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    expires_at INTEGER NOT NULL,
                    used INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_submissions_user_created ON submissions(user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_quiz_results_user_created ON quiz_results(user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_ai_history_user_created ON ai_history(user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_interview_user_created ON interview_sessions(user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_snippets_user_created ON saved_snippets(user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_ai_feedback_user_created ON ai_feedback(user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_revision_user_due ON revision_schedules(user_id, next_review_date);
                """
            )
            # Safe migration for existing SQLite databases created before auth/onboarding fields
            existing_cols = {r[1] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
            for col_name, col_def in (
                ("password_hash", "TEXT DEFAULT ''"),
                ("goal", "TEXT DEFAULT 'Master DSA & ace coding interviews'"),
                ("bio", "TEXT DEFAULT ''"),
                ("learning_goals", "TEXT DEFAULT '[]'"),
                ("preferred_direction", "TEXT DEFAULT ''"),
                ("onboarding_completed", "INTEGER DEFAULT 0"),
            ):
                if col_name not in existing_cols:
                    conn.execute(f"ALTER TABLE users ADD COLUMN {col_name} {col_def}")

            # Ensure demo user has a valid demo password hash (demo1234)
            demo_row = conn.execute("SELECT id, password_hash FROM users WHERE id = 'demo-student'").fetchone()
            if demo_row and not demo_row["password_hash"]:
                conn.execute(
                    "UPDATE users SET password_hash = ? WHERE id = 'demo-student'",
                    (hash_password("demo1234"),),
                )

    def _seed_if_empty(self) -> None:
        with self._connect() as conn:
            # Always upsert curated DSA problems
            for p in DSA_PROBLEMS:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO problems
                    (id, title, topic, difficulty, description, constraints, examples, hints,
                     starter_code, solution_code, solution_explanation, time_complexity,
                     space_complexity, test_cases, tags)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        p["id"],
                        p["title"],
                        p["topic"],
                        p["difficulty"],
                        p["description"],
                        p["constraints"],
                        json.dumps(p["examples"]),
                        json.dumps(p["hints"]),
                        p["starter_code"],
                        p["solution_code"],
                        p["solution_explanation"],
                        p["time_complexity"],
                        p["space_complexity"],
                        json.dumps(p["test_cases"]),
                        json.dumps(p["tags"]),
                    ),
                )

            existing = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            if existing > 0:
                return

            user_id = "demo-student"
            now = datetime.now(timezone.utc)
            conn.execute(
                """
                INSERT INTO users (id, email, full_name, password_hash, skill_level, goal, bio, current_streak, best_streak, last_active_date, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    "student@codementor.ai",
                    "Newbie Coder:)",
                    hash_password("demo1234"),
                    "Intermediate",
                    "Master DSA & ace coding interviews",
                    "CS undergrad exploring algorithms, AI & full-stack dev.",
                    6,
                    11,
                    now.date().isoformat(),
                    now.isoformat(),
                ),
            )

            starter_progress = {
                "Arrays": (5, 4, 85.0, 82.0),
                "Strings": (4, 3, 78.0, 74.0),
                "Searching": (3, 2, 75.0, 70.0),
                "Sorting": (2, 1, 65.0, 56.0),
                "Recursion": (2, 1, 58.0, 48.0),
                "Linked Lists": (2, 1, 60.0, 48.0),
                "Stacks": (2, 2, 80.0, 71.0),
                "Queues": (2, 1, 65.0, 54.0),
                "Trees": (2, 1, 50.0, 38.0),
                "Graphs": (1, 0, 40.0, 22.0),
                "Dynamic Programming": (2, 0, 35.0, 24.0),
            }
            for topic in DSA_TOPICS:
                t_name = topic["name"]
                att, sol, qacc, mastery = starter_progress.get(t_name, (0, 0, 0.0, 0.0))
                conn.execute(
                    """
                    INSERT INTO learning_progress
                    (id, user_id, topic, problems_attempted, problems_solved, quiz_accuracy, mastery_score, last_practiced_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (str(uuid.uuid4()), user_id, t_name, att, sol, qacc, mastery, (now - timedelta(days=1)).isoformat()),
                )

            starter_subs = [
                ("binary-search", "Binary Search", "Searching", "Passed", 3, 3, 42.1, 1),
                ("two-sum", "Two Sum", "Arrays", "Passed", 3, 3, 38.4, 2),
                ("longest-unique-substring", "Longest Substring Without Repeating Characters", "Strings", "Failed", 2, 4, 51.0, 3),
                ("valid-parentheses", "Valid Parentheses", "Stacks", "Passed", 4, 4, 35.2, 4),
                ("coin-change", "Coin Change (Min Coins)", "Dynamic Programming", "Error", 0, 3, 48.6, 5),
            ]
            for pid, title, topic, status, passed, total, rt, days_ago in starter_subs:
                conn.execute(
                    """
                    INSERT INTO submissions
                    (id, user_id, problem_id, problem_title, topic, language, code, status, passed_tests, total_tests, runtime_ms, stdout, stderr, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(uuid.uuid4()),
                        user_id,
                        pid,
                        title,
                        topic,
                        "python",
                        "# Previous attempt",
                        status,
                        passed,
                        total,
                        rt,
                        "",
                        "",
                        (now - timedelta(days=days_ago)).isoformat(),
                    ),
                )

            starter_quizzes = [
                ("Arrays", "Beginner", 4, 5, 80.0, 6),
                ("HashMap", "Beginner", 5, 5, 100.0, 4),
                ("Sliding Window", "Intermediate", 3, 5, 60.0, 2),
                ("Dynamic Programming", "Advanced", 2, 5, 40.0, 1),
            ]
            for topic, diff, score, total, acc, days_ago in starter_quizzes:
                conn.execute(
                    """
                    INSERT INTO quiz_results
                    (id, user_id, topic, difficulty, score, total_questions, accuracy, answers, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (str(uuid.uuid4()), user_id, topic, diff, score, total, acc, "[]", (now - timedelta(days=days_ago)).isoformat()),
                )

    def _sanitize_user(self, row: sqlite3.Row | Dict[str, Any]) -> Dict[str, Any]:
        d = dict(row)
        d.pop("password_hash", None)
        raw_goals = d.get("learning_goals")
        if isinstance(raw_goals, str):
            try:
                d["learning_goals"] = json.loads(raw_goals) if raw_goals else []
            except Exception:
                d["learning_goals"] = []
        elif not isinstance(raw_goals, list):
            d["learning_goals"] = []
        d["onboarding_completed"] = bool(d.get("onboarding_completed"))
        d["preferred_direction"] = d.get("preferred_direction") or ""
        return d

    def get_user(self, user_id: str = "demo-student") -> Dict[str, Any]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if row:
                return self._sanitize_user(row)
            return {
                "id": user_id,
                "email": "guest@codementor.ai",
                "full_name": "Guest Coder",
                "skill_level": "Beginner",
                "goal": "Explore CodeMentor AI",
                "bio": "",
                "current_streak": 0,
                "best_streak": 0,
            }

    def create_user(
        self,
        email: str,
        full_name: str,
        password: str,
        skill_level: str = "Beginner",
    ) -> Dict[str, Any]:
        norm_email = email.strip().lower()
        clean_name = full_name.strip() or "Student"
        lvl = skill_level if skill_level in ("Beginner", "Intermediate", "Advanced") else "Beginner"
        user_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc)
        with self._connect() as conn:
            existing = conn.execute("SELECT id FROM users WHERE email = ?", (norm_email,)).fetchone()
            if existing:
                raise ValueError("An account with this email already exists.")
            conn.execute(
                """
                INSERT INTO users (id, email, full_name, password_hash, skill_level, goal, bio, current_streak, best_streak, last_active_date, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    norm_email,
                    clean_name,
                    hash_password(password),
                    lvl,
                    "Master DSA & ace coding interviews",
                    "",
                    1,
                    1,
                    now.date().isoformat(),
                    now.isoformat(),
                ),
            )
            # Initialize all 11 DSA topics at 0% for the new learner
            for topic in DSA_TOPICS:
                conn.execute(
                    """
                    INSERT INTO learning_progress
                    (id, user_id, topic, problems_attempted, problems_solved, quiz_accuracy, mastery_score, last_practiced_at)
                    VALUES (?, ?, ?, 0, 0, 0.0, 0.0, ?)
                    """,
                    (str(uuid.uuid4()), user_id, topic["name"], now.isoformat()),
                )
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            return self._sanitize_user(row)

    def authenticate_user(self, email: str, password: str) -> Dict[str, Any] | None:
        norm_email = email.strip().lower()
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE email = ?", (norm_email,)).fetchone()
            if not row:
                return None
            if not verify_password(password, row["password_hash"] or ""):
                return None
            return self._sanitize_user(row)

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
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not row:
                raise ValueError("User not found.")
            new_name = (full_name.strip()[:80] if full_name is not None else row["full_name"]) or row["full_name"]
            new_level = (
                skill_level
                if (skill_level in ("Beginner", "Intermediate", "Advanced"))
                else row["skill_level"]
            )
            new_goal = goal.strip()[:160] if goal is not None else (row["goal"] or "")
            new_bio = bio.strip()[:500] if bio is not None else (row["bio"] or "")
            keys = row.keys()
            cur_goals = row["learning_goals"] if "learning_goals" in keys and row["learning_goals"] else "[]"
            new_goals_json = (
                json.dumps([str(g).strip()[:80] for g in learning_goals if str(g).strip()][:8])
                if learning_goals is not None
                else cur_goals
            )
            cur_dir = row["preferred_direction"] if "preferred_direction" in keys and row["preferred_direction"] else ""
            new_dir = preferred_direction.strip()[:80] if preferred_direction is not None else cur_dir
            cur_onb = int(row["onboarding_completed"] or 0) if "onboarding_completed" in keys else 0
            new_onb = int(bool(onboarding_completed)) if onboarding_completed is not None else cur_onb
            conn.execute(
                "UPDATE users SET full_name = ?, skill_level = ?, goal = ?, bio = ?, learning_goals = ?, preferred_direction = ?, onboarding_completed = ? WHERE id = ?",
                (new_name, new_level, new_goal, new_bio, new_goals_json, new_dir, new_onb, user_id),
            )
            updated = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            conn.commit()
            return self._sanitize_user(updated)

    def change_password(self, user_id: str, current_password: str, new_password: str) -> None:
        with self._connect() as conn:
            row = conn.execute("SELECT password_hash FROM users WHERE id = ?", (user_id,)).fetchone()
            if not row:
                raise ValueError("User not found.")
            if not verify_password(current_password, row["password_hash"] or ""):
                raise PermissionError("Current password is incorrect.")
            conn.execute(
                "UPDATE users SET password_hash = ? WHERE id = ?",
                (hash_password(new_password), user_id),
            )
            conn.commit()

    def delete_user(self, user_id: str) -> None:
        if user_id == "demo-student":
            raise ValueError("The built-in demo account cannot be deleted.")
        with self._connect() as conn:
            conn.execute("DELETE FROM submissions WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM learning_progress WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM quiz_results WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM ai_history WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM interview_sessions WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM saved_snippets WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM problem_bookmarks WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM revision_schedules WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM password_reset_tokens WHERE user_id = ?", (user_id,))
            conn.execute("UPDATE ai_feedback SET user_id = NULL WHERE user_id = ?", (user_id,))
            conn.execute("UPDATE feedback SET user_id = NULL WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
            conn.commit()

    def create_interview_session(
        self,
        user_id: str,
        topic: str,
        difficulty: str,
        question: str,
        hint: str = "",
        reference: Dict[str, Any] | None = None,
    ) -> Dict[str, Any]:
        sid = str(uuid.uuid4())
        now = _now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO interview_sessions (id, user_id, topic, difficulty, question, hint, feedback, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (sid, user_id, topic, difficulty, question, hint, json.dumps({"_reference": reference} if reference else {}), now),
            )
        return {"id": sid, "topic": topic, "difficulty": difficulty, "question": question, "hint": hint, "created_at": now}

    def save_interview_evaluation(
        self,
        session_id: str,
        user_id: str,
        user_answer: str,
        score: int | None,
        verdict: str,
        feedback: Dict[str, Any],
    ) -> Dict[str, Any]:
        now_dt = datetime.now(timezone.utc)
        now = now_dt.isoformat()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM interview_sessions WHERE id = ? AND user_id = ?",
                (session_id, user_id),
            ).fetchone()
            if not row:
                raise ValueError("Interview session not found.")
            conn.execute(
                """
                UPDATE interview_sessions
                SET user_answer = ?, score = ?, verdict = ?, feedback = ?, evaluated_at = ?
                WHERE id = ? AND user_id = ?
                """,
                (user_answer[:4000], score, verdict, json.dumps(feedback), now, session_id, user_id),
            )
            self._touch_streak(conn, user_id, now_dt)
        return {
            "id": session_id,
            "topic": row["topic"],
            "difficulty": row["difficulty"],
            "question": row["question"],
            "score": score,
            "verdict": verdict,
            "feedback": feedback,
            "evaluated_at": now,
        }

    def get_interview_session(self, session_id: str, user_id: str) -> Dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM interview_sessions WHERE id = ? AND user_id = ?", (session_id, user_id),
            ).fetchone()
        if not row:
            return None
        result = dict(row)
        try:
            result["feedback"] = json.loads(result["feedback"] or "{}")
        except (TypeError, ValueError):
            result["feedback"] = {}
        return result

    def get_interview_history(self, limit: int = 12, user_id: str = "demo-student", offset: int = 0) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, topic, difficulty, question, score, verdict, created_at, evaluated_at, feedback, user_answer "
                "FROM interview_sessions WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
                (user_id, limit, offset),
            ).fetchall()
            result = [dict(r) for r in rows]
            for row in result:
                try:
                    row["feedback"] = json.loads(row["feedback"] or "{}")
                except (TypeError, ValueError):
                    row["feedback"] = {}
            return result

    def _touch_streak(self, conn: sqlite3.Connection, user_id: str, now_dt: datetime) -> None:
        row = conn.execute(
            "SELECT current_streak, best_streak, last_active_date FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        if not row:
            return
        today = now_dt.date()
        last_str = row["last_active_date"]
        cur = int(row["current_streak"] or 0)
        best = int(row["best_streak"] or 0)
        if last_str == today.isoformat():
            new_cur = max(1, cur)
        elif last_str == (today - timedelta(days=1)).isoformat():
            new_cur = cur + 1
        else:
            new_cur = 1
        new_best = max(best, new_cur)
        conn.execute(
            "UPDATE users SET current_streak = ?, best_streak = ?, last_active_date = ? WHERE id = ?",
            (new_cur, new_best, today.isoformat(), user_id),
        )

    def get_problem_status_map(self, user_id: str = "demo-student") -> Dict[str, str]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT problem_id, status FROM submissions WHERE user_id = ? AND problem_id IS NOT NULL",
                (user_id,),
            ).fetchall()
            status_map: Dict[str, str] = {}
            for r in rows:
                pid, st = r["problem_id"], r["status"]
                if status_map.get(pid) == "Passed":
                    continue
                status_map[pid] = "Passed" if st == "Passed" else "Attempted"
            return status_map

    def list_problem_ids(self) -> set[str]:
        with self._connect() as conn:
            return {row["id"] for row in conn.execute("SELECT id FROM problems")}

    def problem_topic_counts(self) -> Dict[str, int]:
        with self._connect() as conn:
            return {
                row["topic"]: row["count"]
                for row in conn.execute("SELECT topic, COUNT(*) AS count FROM problems GROUP BY topic")
            }

    def list_problems(self, topic: str | None = None, difficulty: str | None = None) -> List[Dict[str, Any]]:
        query = "SELECT * FROM problems WHERE 1=1"
        params: List[Any] = []
        if topic and topic != "All":
            query += " AND topic = ?"
            params.append(topic)
        if difficulty and difficulty != "All":
            query += " AND difficulty = ?"
            params.append(difficulty)
        with self._connect() as conn:
            rows = conn.execute(query, params).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                for key in ("examples", "hints", "test_cases", "tags"):
                    d[key] = json.loads(d[key])
                out.append(d)
            return out

    def get_problem(self, problem_id: str) -> Dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM problems WHERE id = ?", (problem_id,)).fetchone()
            if not row:
                return None
            d = dict(row)
            for key in ("examples", "hints", "test_cases", "tags"):
                d[key] = json.loads(d[key])
            return d

    def get_progress(self, user_id: str = "demo-student") -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM learning_progress WHERE user_id = ? ORDER BY topic ASC", (user_id,)
            ).fetchall()
            return [dict(r) for r in rows]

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
        sub_id = str(uuid.uuid4())
        now = _now_iso()
        with self._connect() as conn:
            already_solved = False
            if problem_id and status == "Passed":
                prior = conn.execute(
                    "SELECT 1 FROM submissions WHERE user_id = ? AND problem_id = ? AND status = 'Passed' LIMIT 1",
                    (user_id, problem_id),
                ).fetchone()
                already_solved = prior is not None

            conn.execute(
                """
                INSERT INTO submissions
                (id, user_id, problem_id, problem_title, topic, language, code, status, passed_tests, total_tests, runtime_ms, stdout, stderr, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (sub_id, user_id, problem_id, problem_title, topic, language, code, status, passed_tests, total_tests, runtime_ms, stdout, stderr, now),
            )
            # Update topic mastery (only count unique new problem solves toward problems_solved)
            existing = conn.execute(
                "SELECT * FROM learning_progress WHERE user_id = ? AND topic = ?", (user_id, topic)
            ).fetchone()
            if existing:
                att = existing["problems_attempted"] + 1
                sol = existing["problems_solved"] + (1 if (status == "Passed" and not already_solved) else 0)
                qacc = existing["quiz_accuracy"]
                solve_ratio = min(100.0, (sol / att) * 100.0) if att else 0.0
                mastery = min(100.0, round(0.6 * solve_ratio + 0.4 * qacc, 1))
                conn.execute(
                    """
                    UPDATE learning_progress
                    SET problems_attempted = ?, problems_solved = ?, mastery_score = ?, last_practiced_at = ?
                    WHERE id = ?
                    """,
                    (att, sol, mastery, now, existing["id"]),
                )
            elif topic:
                sol = 1 if status == "Passed" else 0
                conn.execute(
                    """
                    INSERT INTO learning_progress
                    (id, user_id, topic, problems_attempted, problems_solved, quiz_accuracy, mastery_score, last_practiced_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (str(uuid.uuid4()), user_id, topic, 1, sol, 0.0, 60.0 if sol else 15.0, now),
                )
            self._touch_streak(conn, user_id, datetime.now(timezone.utc))
            conn.commit()
        return {"id": sub_id, "status": status, "created_at": now}

    def get_recent_submissions(self, limit: int = 10, user_id: str = "demo-student") -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, problem_id, problem_title, topic, language, status, passed_tests, total_tests, runtime_ms, created_at "
                "FROM submissions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
                (user_id, limit),
            ).fetchall()
            return [dict(r) for r in rows]

    def record_quiz_result(
        self,
        topic: str,
        difficulty: str,
        score: int,
        total_questions: int,
        answers: List[Dict[str, Any]],
        user_id: str = "demo-student",
    ) -> Dict[str, Any]:
        qid = str(uuid.uuid4())
        accuracy = round((score / total_questions) * 100.0, 1) if total_questions else 0.0
        now = _now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO quiz_results
                (id, user_id, topic, difficulty, score, total_questions, accuracy, answers, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (qid, user_id, topic, difficulty, score, total_questions, accuracy, json.dumps(answers), now),
            )
            # Blend quiz accuracy into topic progress if specific topic
            if topic and topic != "Mixed":
                self._blend_topic_quiz(conn, user_id, topic, accuracy, now)
            self._touch_streak(conn, user_id, datetime.now(timezone.utc))
            conn.commit()
        return {"id": qid, "score": score, "total_questions": total_questions, "accuracy": accuracy, "created_at": now}

    def _blend_topic_quiz(self, conn: sqlite3.Connection, user_id: str, topic: str, accuracy: float, now: str) -> None:
        existing = conn.execute(
            "SELECT * FROM learning_progress WHERE user_id = ? AND topic = ?", (user_id, topic)
        ).fetchone()
        if existing:
            new_qacc = round((existing["quiz_accuracy"] + accuracy) / 2.0, 1) if existing["quiz_accuracy"] else accuracy
            att = existing["problems_attempted"]
            sol = existing["problems_solved"]
            solve_ratio = min(100.0, (sol / att) * 100.0) if att else new_qacc
            mastery = min(100.0, round(0.55 * solve_ratio + 0.45 * new_qacc, 1))
            conn.execute(
                "UPDATE learning_progress SET quiz_accuracy = ?, mastery_score = ?, last_practiced_at = ? WHERE id = ?",
                (new_qacc, mastery, now, existing["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO learning_progress
                (id, user_id, topic, problems_attempted, problems_solved, quiz_accuracy, mastery_score, last_practiced_at)
                VALUES (?, ?, ?, 0, 0, ?, ?, ?)
                """,
                (str(uuid.uuid4()), user_id, topic, accuracy, round(accuracy * 0.45, 1), now),
            )

    def update_topic_quiz_accuracy(self, topic: str, accuracy: float, user_id: str = "demo-student") -> None:
        with self._connect() as conn:
            self._blend_topic_quiz(conn, user_id, topic, accuracy, _now_iso())
            conn.commit()

    def get_quiz_results(self, limit: int = 12, user_id: str = "demo-student") -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, topic, difficulty, score, total_questions, accuracy, created_at "
                "FROM quiz_results WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
                (user_id, limit),
            ).fetchall()
            return [dict(r) for r in rows]

    def record_ai_history(
        self,
        mode: str,
        prompt_or_code: str,
        language: str,
        response: Dict[str, Any],
        rag_sources: List[Dict[str, Any]],
        provider: str,
        user_id: str = "demo-student",
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO ai_history
                (id, user_id, mode, prompt_or_code, language, response, rag_sources, provider, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    user_id,
                    mode,
                    prompt_or_code[:4000],
                    language,
                    json.dumps(response),
                    json.dumps(rag_sources),
                    provider,
                    _now_iso(),
                ),
            )
            conn.commit()

    def get_ai_history(
        self,
        limit: int = 15,
        user_id: str = "demo-student",
        query: str = "",
    ) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            if query.strip():
                like = f"%{query.strip()}%"
                rows = conn.execute(
                    "SELECT id, mode, language, provider, created_at, substr(prompt_or_code, 1, 180) AS preview "
                    "FROM ai_history WHERE user_id = ? AND (prompt_or_code LIKE ? OR mode LIKE ? OR response LIKE ?) "
                    "ORDER BY created_at DESC LIMIT ?",
                    (user_id, like, like, like, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT id, mode, language, provider, created_at, substr(prompt_or_code, 1, 180) AS preview "
                    "FROM ai_history WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
                    (user_id, limit),
                ).fetchall()
            return [dict(r) for r in rows]

    def create_snippet(
        self,
        user_id: str,
        title: str,
        code: str,
        topic: str = "General",
        notes: str = "",
        is_favorite: bool = False,
    ) -> Dict[str, Any]:
        sid = str(uuid.uuid4())
        now = _now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO saved_snippets (id, user_id, title, topic, code, notes, is_favorite, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (sid, user_id, title.strip()[:100] or "Untitled Snippet", topic[:40], code[:20000], notes[:500], 1 if is_favorite else 0, now),
            )
            row = conn.execute("SELECT * FROM saved_snippets WHERE id = ?", (sid,)).fetchone()
            d = dict(row)
            d["is_favorite"] = bool(d["is_favorite"])
            return d

    def list_snippets(
        self,
        user_id: str = "demo-student",
        query: str = "",
        favorites_only: bool = False,
    ) -> List[Dict[str, Any]]:
        sql = "SELECT * FROM saved_snippets WHERE user_id = ?"
        params: List[Any] = [user_id]
        if favorites_only:
            sql += " AND is_favorite = 1"
        if query.strip():
            like = f"%{query.strip()}%"
            sql += " AND (title LIKE ? OR topic LIKE ? OR code LIKE ? OR notes LIKE ?)"
            params.extend([like, like, like, like])
        sql += " ORDER BY is_favorite DESC, created_at DESC"
        with self._connect() as conn:
            rows = conn.execute(sql, params).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["is_favorite"] = bool(d["is_favorite"])
                out.append(d)
            return out

    def toggle_snippet_favorite(self, user_id: str, snippet_id: str) -> Dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM saved_snippets WHERE id = ? AND user_id = ?",
                (snippet_id, user_id),
            ).fetchone()
            if not row:
                return None
            new_val = 0 if row["is_favorite"] else 1
            conn.execute("UPDATE saved_snippets SET is_favorite = ? WHERE id = ?", (new_val, snippet_id))
            d = dict(row)
            d["is_favorite"] = bool(new_val)
            return d

    def update_snippet(
        self,
        user_id: str,
        snippet_id: str,
        title: str | None = None,
        code: str | None = None,
        topic: str | None = None,
        notes: str | None = None,
    ) -> Dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM saved_snippets WHERE id = ? AND user_id = ?",
                (snippet_id, user_id),
            ).fetchone()
            if not row:
                return None
            new_title = title.strip()[:100] or row["title"] if title is not None else row["title"]
            new_code = code[:20000] if code is not None else row["code"]
            new_topic = topic.strip()[:40] or "General" if topic is not None else row["topic"]
            new_notes = notes.strip()[:500] if notes is not None else row["notes"]
            conn.execute(
                "UPDATE saved_snippets SET title = ?, topic = ?, code = ?, notes = ? WHERE id = ? AND user_id = ?",
                (new_title, new_topic, new_code, new_notes, snippet_id, user_id),
            )
            d = dict(row)
            d.update({"title": new_title, "topic": new_topic, "code": new_code, "notes": new_notes, "is_favorite": bool(row["is_favorite"])})
            return d

    def delete_snippet(self, user_id: str, snippet_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM saved_snippets WHERE id = ? AND user_id = ?",
                (snippet_id, user_id),
            )
            return cur.rowcount > 0

    def record_feedback(
        self,
        user_id: str | None,
        category: str,
        rating: int,
        message: str,
    ) -> Dict[str, Any]:
        fid = str(uuid.uuid4())
        now = _now_iso()
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO feedback (id, user_id, category, rating, message, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (fid, user_id, category[:32], max(1, min(5, int(rating))), message.strip()[:2000], now),
            )
        return {"id": fid, "category": category, "rating": rating, "created_at": now}

    def get_activity_chart(self, user_id: str = "demo-student", days: int = 7) -> List[Dict[str, Any]]:
        today = datetime.now(timezone.utc).date()
        buckets = {
            (today - timedelta(days=offset)).isoformat(): {
                "date": (today - timedelta(days=offset)).isoformat(),
                "day": (today - timedelta(days=offset)).strftime("%a"),
                "submissions": 0,
                "quizzes": 0,
                "ai_sessions": 0,
                "total": 0,
            }
            for offset in range(days - 1, -1, -1)
        }
        with self._connect() as conn:
            queries = (
                ("SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS c FROM submissions WHERE user_id = ? GROUP BY d", "submissions"),
                ("SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS c FROM quiz_results WHERE user_id = ? GROUP BY d", "quizzes"),
                ("SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS c FROM ai_history WHERE user_id = ? GROUP BY d", "ai_sessions"),
            )
            for sql, field in queries:
                rows = conn.execute(sql, (user_id,)).fetchall()
                for r in rows:
                    if r["d"] in buckets:
                        buckets[r["d"]][field] += int(r["c"])
                        buckets[r["d"]]["total"] += int(r["c"])
        return list(buckets.values())

    def get_dashboard_summary(self, user_id: str = "demo-student") -> Dict[str, Any]:
        user = self.get_user(user_id)
        progress = self.get_progress(user_id)
        submissions = self.get_recent_submissions(limit=10, user_id=user_id)
        quizzes = self.get_quiz_results(limit=20, user_id=user_id)
        activity = self.get_activity_chart(user_id=user_id, days=7)

        total_solved = sum(p["problems_solved"] for p in progress)
        total_attempted = sum(p["problems_attempted"] for p in progress)
        coding_accuracy = round((total_solved / total_attempted) * 100.0, 1) if total_attempted else 0.0
        overall_progress = round(sum(p["mastery_score"] for p in progress) / len(progress), 1) if progress else 0.0
        recently_studied = sorted(
            [p for p in progress if p["problems_attempted"] > 0 or p["quiz_accuracy"] > 0],
            key=lambda x: x.get("last_practiced_at") or "",
            reverse=True,
        )[:4]

        with self._connect() as conn:
            ai_count = conn.execute("SELECT COUNT(*) FROM ai_history WHERE user_id = ?", (user_id,)).fetchone()[0]
            quiz_count, quiz_avg_raw = conn.execute(
                "SELECT COUNT(*), AVG(accuracy) FROM quiz_results WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            avg_quiz_accuracy = round(float(quiz_avg_raw), 1) if quiz_avg_raw is not None else 0.0
            interview_count = conn.execute(
                "SELECT COUNT(*) FROM interview_sessions WHERE user_id = ? AND evaluated_at IS NOT NULL",
                (user_id,),
            ).fetchone()[0]
            snippets_count = conn.execute("SELECT COUNT(*) FROM saved_snippets WHERE user_id = ?", (user_id,)).fetchone()[0]

        return {
            "user": user,
            "stats": {
                "total_problems_solved": total_solved,
                "total_problems_attempted": total_attempted,
                "coding_accuracy": coding_accuracy,
                "quizzes_completed": quiz_count,
                "quiz_accuracy": avg_quiz_accuracy,
                "interviews_completed": interview_count,
                "snippets_count": snippets_count,
                "overall_progress": overall_progress,
                "current_streak": user.get("current_streak", 0),
                "best_streak": user.get("best_streak", 0),
                "ai_sessions": ai_count,
            },
            "progress": progress,
            "recently_studied_topics": recently_studied,
            "activity_chart": activity,
            "recent_submissions": submissions,
            "quiz_results": quizzes[:10],
        }

    # ── Persistent Shared Session Revocation Store ───────────────────────────
    def revoke_jti(self, jti: str, user_id: str, expires_at: int) -> None:
        now = int(datetime.now(timezone.utc).timestamp())
        with self._connect() as conn:
            conn.execute("DELETE FROM revoked_tokens WHERE expires_at < ?", (now,))
            conn.execute(
                "INSERT OR REPLACE INTO revoked_tokens (jti, user_id, expires_at) VALUES (?, ?, ?)",
                (jti, user_id, int(expires_at)),
            )

    def is_jti_revoked(self, jti: str) -> bool:
        with self._connect() as conn:
            row = conn.execute("SELECT 1 FROM revoked_tokens WHERE jti = ? LIMIT 1", (jti,)).fetchone()
            return row is not None

    def set_user_invalid_before(self, user_id: str, ts: int) -> None:
        with self._connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO user_session_versions (user_id, invalid_before) VALUES (?, ?)",
                (user_id, int(ts)),
            )

    def get_user_invalid_before(self, user_id: str) -> int | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT invalid_before FROM user_session_versions WHERE user_id = ? LIMIT 1",
                (user_id,),
            ).fetchone()
            return int(row["invalid_before"]) if row else None

    def clear_revocations(self) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM revoked_tokens")
            conn.execute("DELETE FROM user_session_versions")

    def consume_once(self, jti: str, user_id: str, expires_at: int) -> bool:
        """Atomically insert a single-use marker via plain INSERT on PRIMARY KEY.

        Returns True when newly consumed, False if already consumed (conflict).
        """
        now = int(datetime.now(timezone.utc).timestamp())
        with self._connect() as conn:
            conn.execute("DELETE FROM revoked_tokens WHERE expires_at < ?", (now,))
            try:
                conn.execute(
                    "INSERT INTO revoked_tokens (jti, user_id, expires_at) VALUES (?, ?, ?)",
                    (jti, user_id, int(expires_at)),
                )
                return True
            except sqlite3.IntegrityError:
                return False

    def release_consumed(self, jti: str) -> bool:
        """Release a previously consumed marker (e.g., if saving quiz results failed)."""
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM revoked_tokens WHERE jti = ?", (jti,))
            return cur.rowcount > 0

    # ── Persistent Cross-Instance Daily AI Quota ─────────────────────────────
    def get_ai_quota_usage(self, subject: str, usage_date: str) -> tuple[int, int]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT requests, tokens FROM ai_daily_usage WHERE subject = ? AND usage_date = ?",
                (subject, usage_date),
            ).fetchone()
            if not row:
                return 0, 0
            return int(row["requests"]), int(row["tokens"])

    def record_ai_quota_usage(self, subject: str, usage_date: str, add_tokens: int) -> tuple[int, int]:
        now_iso = _now_iso()
        delta = max(0, int(add_tokens))
        with self._connect() as conn:
            cutoff = (datetime.now(timezone.utc) - timedelta(days=30)).strftime("%Y-%m-%d")
            conn.execute("DELETE FROM ai_daily_usage WHERE usage_date < ?", (cutoff,))
            conn.execute(
                """
                INSERT INTO ai_daily_usage (subject, usage_date, requests, tokens, updated_at)
                VALUES (?, ?, 1, ?, ?)
                ON CONFLICT(subject, usage_date) DO UPDATE SET
                    requests = ai_daily_usage.requests + 1,
                    tokens = ai_daily_usage.tokens + excluded.tokens,
                    updated_at = excluded.updated_at
                """,
                (subject, usage_date, delta, now_iso),
            )
            row = conn.execute(
                "SELECT requests, tokens FROM ai_daily_usage WHERE subject = ? AND usage_date = ?",
                (subject, usage_date),
            ).fetchone()
            return int(row["requests"]), int(row["tokens"])

    def clear_ai_quota(self) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM ai_daily_usage")

    def reserve_ai_quota(
        self,
        subject: str,
        usage_date: str,
        max_requests: int,
        max_tokens: int,
    ) -> tuple[bool, str, int, int]:
        """Atomically reserve 1 AI request slot BEFORE calling Gemini.

        Returns (allowed, reason, current_requests, current_tokens).
        Uses BEGIN IMMEDIATE + single conditional UPSERT so concurrent threads
        and processes cannot exceed max_requests or max_tokens.
        """
        if max_requests <= 0:
            return False, "request_limit", 0, 0
        if max_tokens <= 0:
            return False, "token_limit", 0, 0

        now_iso = _now_iso()
        cutoff = (datetime.now(timezone.utc) - timedelta(days=30)).strftime("%Y-%m-%d")
        conn = sqlite3.connect(str(self.db_path), timeout=10.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("BEGIN IMMEDIATE")
            conn.execute("DELETE FROM ai_daily_usage WHERE usage_date < ?", (cutoff,))
            cur = conn.execute(
                """
                INSERT INTO ai_daily_usage (subject, usage_date, requests, tokens, updated_at)
                VALUES (?, ?, 1, 0, ?)
                ON CONFLICT(subject, usage_date) DO UPDATE SET
                    requests = ai_daily_usage.requests + 1,
                    updated_at = excluded.updated_at
                WHERE ai_daily_usage.requests < ? AND ai_daily_usage.tokens < ?
                """,
                (subject, usage_date, now_iso, int(max_requests), int(max_tokens)),
            )
            row = conn.execute(
                "SELECT requests, tokens FROM ai_daily_usage WHERE subject = ? AND usage_date = ?",
                (subject, usage_date),
            ).fetchone()
            conn.execute("COMMIT")
            reqs = int(row["requests"]) if row else 0
            toks = int(row["tokens"]) if row else 0
            if cur.rowcount > 0:
                return True, "", reqs, toks
            reason = "request_limit" if reqs >= max_requests else "token_limit"
            return False, reason, reqs, toks
        except Exception:
            with contextlib.suppress(Exception):
                conn.execute("ROLLBACK")
            raise
        finally:
            conn.close()

    def add_ai_quota_tokens(self, subject: str, usage_date: str, add_tokens: int) -> tuple[int, int]:
        """Add real consumed token count AFTER Gemini responds (does NOT increment requests)."""
        now_iso = _now_iso()
        delta = max(0, int(add_tokens))
        conn = sqlite3.connect(str(self.db_path), timeout=10.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("BEGIN IMMEDIATE")
            conn.execute(
                """
                INSERT INTO ai_daily_usage (subject, usage_date, requests, tokens, updated_at)
                VALUES (?, ?, 0, ?, ?)
                ON CONFLICT(subject, usage_date) DO UPDATE SET
                    tokens = ai_daily_usage.tokens + excluded.tokens,
                    updated_at = excluded.updated_at
                """,
                (subject, usage_date, delta, now_iso),
            )
            row = conn.execute(
                "SELECT requests, tokens FROM ai_daily_usage WHERE subject = ? AND usage_date = ?",
                (subject, usage_date),
            ).fetchone()
            conn.execute("COMMIT")
            return (int(row["requests"]), int(row["tokens"])) if row else (0, 0)
        except Exception:
            with contextlib.suppress(Exception):
                conn.execute("ROLLBACK")
            raise
        finally:
            conn.close()

    # ── Shared Multi-Instance Rate Limiting ──────────────────────────────────
    def check_and_increment_rate_limit(self, bucket_key: str, limit: int, window_seconds: int = 60) -> bool:
        """Atomically increment fixed-window counter. Returns True if allowed, False if limited."""
        now = int(datetime.now(timezone.utc).timestamp())
        win = (now // max(1, window_seconds)) * max(1, window_seconds)
        with self._connect() as conn:
            conn.execute(
                "DELETE FROM rate_limit_counters WHERE window_start < ?",
                (now - max(120, window_seconds * 2),),
            )
            row = conn.execute(
                "SELECT window_start, hit_count FROM rate_limit_counters WHERE bucket_key = ?",
                (bucket_key,),
            ).fetchone()
            if row and int(row["window_start"]) == win:
                new_count = int(row["hit_count"]) + 1
                conn.execute(
                    "UPDATE rate_limit_counters SET hit_count = ? WHERE bucket_key = ?",
                    (new_count, bucket_key),
                )
            else:
                new_count = 1
                conn.execute(
                    "INSERT OR REPLACE INTO rate_limit_counters (bucket_key, window_start, hit_count) VALUES (?, ?, ?)",
                    (bucket_key, win, new_count),
                )
            return new_count <= limit

    def clear_rate_limits(self) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM rate_limit_counters")

    # ── AI Response Feedback ────────────────────────────────────────────────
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
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO ai_feedback (id, user_id, history_id, mode, provider, helpful, comment, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (fid, user_id, (history_id or "")[:80], (mode or "explain")[:32], (provider or "demo")[:32], 1 if helpful else 0, (comment or "").strip()[:1000], now),
            )
        return {"id": fid, "helpful": bool(helpful), "mode": mode, "created_at": now}

    def get_ai_feedback_stats(self) -> Dict[str, Any]:
        with self._connect() as conn:
            total, helpful_cnt = conn.execute(
                "SELECT COUNT(*), COALESCE(SUM(helpful), 0) FROM ai_feedback"
            ).fetchone()
            total = int(total or 0)
            helpful_cnt = int(helpful_cnt or 0)
            return {
                "total": total,
                "helpful": helpful_cnt,
                "not_helpful": total - helpful_cnt,
                "helpful_rate": round((helpful_cnt / total) * 100.0, 1) if total else None,
            }

    # ── Problem Bookmarks ───────────────────────────────────────────────────
    def get_bookmarked_problem_ids(self, user_id: str) -> List[str]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT problem_id FROM problem_bookmarks WHERE user_id = ? ORDER BY created_at DESC",
                (user_id,),
            ).fetchall()
            return [str(r["problem_id"]) for r in rows]

    def toggle_problem_bookmark(self, user_id: str, problem_id: str) -> bool:
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT 1 FROM problem_bookmarks WHERE user_id = ? AND problem_id = ?",
                (user_id, problem_id),
            ).fetchone()
            if existing:
                conn.execute("DELETE FROM problem_bookmarks WHERE user_id = ? AND problem_id = ?", (user_id, problem_id))
                return False
            conn.execute(
                "INSERT INTO problem_bookmarks (user_id, problem_id, created_at) VALUES (?, ?, ?)",
                (user_id, problem_id, _now_iso()),
            )
            return True

    def get_problem_attempts_map(self, user_id: str) -> Dict[str, int]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT problem_id, COUNT(*) AS cnt FROM submissions WHERE user_id = ? AND problem_id IS NOT NULL GROUP BY problem_id",
                (user_id,),
            ).fetchall()
            return {str(r["problem_id"]): int(r["cnt"]) for r in rows}

    def get_difficulty_stats(self, user_id: str) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT p.difficulty,
                       COUNT(DISTINCT CASE WHEN s.status = 'Passed' THEN s.problem_id END) AS solved,
                       COUNT(s.id) AS attempts
                FROM submissions s
                JOIN problems p ON p.id = s.problem_id
                WHERE s.user_id = ?
                GROUP BY p.difficulty
                """,
                (user_id,),
            ).fetchall()
            by_diff = {r["difficulty"]: {"difficulty": r["difficulty"], "solved": int(r["solved"]), "attempts": int(r["attempts"])} for r in rows}
            return [by_diff.get(d, {"difficulty": d, "solved": 0, "attempts": 0}) for d in ("Easy", "Medium", "Hard")]

    # ── Spaced Repetition Schedules (SM-2) ──────────────────────────────────
    def record_revision_outcome(self, user_id: str, topic: str, quality: int, concept: str = "") -> Dict[str, Any]:
        if not topic or topic == "Mixed":
            return {}
        now_dt = datetime.now(timezone.utc)
        now = now_dt.isoformat()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM revision_schedules WHERE user_id = ? AND topic = ?",
                (user_id, topic),
            ).fetchone()
            prev_reps = int(row["repetitions"]) if row else 0
            prev_int = int(row["interval_days"]) if row else 1
            prev_ef = float(row["ease_factor"]) if row else 2.5
            prev_mistakes = int(row["mistake_count"]) if row else 0
            sched = compute_next_review(
                repetitions=prev_reps,
                interval_days=prev_int,
                ease_factor=prev_ef,
                quality=quality,
                now=now_dt,
            )
            new_mistakes = prev_mistakes + (1 if quality < 3 else 0)
            new_concept = (concept or (row["concept"] if row else "") or topic)[:120]
            if row:
                conn.execute(
                    """
                    UPDATE revision_schedules
                    SET concept = ?, repetitions = ?, interval_days = ?, ease_factor = ?,
                        mistake_count = ?, last_quality = ?, next_review_date = ?, last_reviewed_at = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        new_concept, sched["repetitions"], sched["interval_days"], sched["ease_factor"],
                        new_mistakes, sched["last_quality"], sched["next_review_date"], sched["last_reviewed_at"],
                        now, row["id"],
                    ),
                )
                rid = row["id"]
            else:
                rid = str(uuid.uuid4())
                conn.execute(
                    """
                    INSERT INTO revision_schedules
                    (id, user_id, topic, concept, repetitions, interval_days, ease_factor, mistake_count, last_quality, next_review_date, last_reviewed_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        rid, user_id, topic, new_concept, sched["repetitions"], sched["interval_days"],
                        sched["ease_factor"], new_mistakes, sched["last_quality"], sched["next_review_date"],
                        sched["last_reviewed_at"], now,
                    ),
                )
            return {"id": rid, "topic": topic, "concept": new_concept, "mistake_count": new_mistakes, **sched}

    def get_revision_schedules(self, user_id: str) -> List[Dict[str, Any]]:
        today = datetime.now(timezone.utc).date().isoformat()
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM revision_schedules WHERE user_id = ? ORDER BY next_review_date ASC, mistake_count DESC",
                (user_id,),
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["is_due"] = is_due_for_review(d.get("next_review_date"), today)
                out.append(d)
            return out

    # ── Account Data Export ─────────────────────────────────────────────────
    def export_user_data(self, user_id: str) -> Dict[str, Any]:
        with self._connect() as conn:
            user = self.get_user(user_id)
            subs = [dict(r) for r in conn.execute("SELECT * FROM submissions WHERE user_id = ? ORDER BY created_at DESC", (user_id,)).fetchall()]
            prog = self.get_progress(user_id)
            quizzes = [dict(r) for r in conn.execute("SELECT * FROM quiz_results WHERE user_id = ? ORDER BY created_at DESC", (user_id,)).fetchall()]
            ai_hist = [dict(r) for r in conn.execute("SELECT * FROM ai_history WHERE user_id = ? ORDER BY created_at DESC", (user_id,)).fetchall()]
            interviews = [dict(r) for r in conn.execute("SELECT * FROM interview_sessions WHERE user_id = ? ORDER BY created_at DESC", (user_id,)).fetchall()]
            snippets = self.list_snippets(user_id)
            bookmarks = self.get_bookmarked_problem_ids(user_id)
            revisions = self.get_revision_schedules(user_id)
        return {
            "exported_at": _now_iso(),
            "user": user,
            "learning_progress": prog,
            "submissions": subs,
            "quiz_results": quizzes,
            "ai_history": ai_hist,
            "interview_sessions": interviews,
            "saved_snippets": snippets,
            "bookmarked_problems": bookmarks,
            "revision_schedules": revisions,
        }

    # ── Password Reset Tokens (Hashed, Single-Use, Expiring) ────────────────
    def create_password_reset_token(self, email: str, token_hash: str, expires_at: int) -> bool:
        norm_email = email.strip().lower()
        with self._connect() as conn:
            row = conn.execute("SELECT id FROM users WHERE email = ?", (norm_email,)).fetchone()
            if not row:
                return False
            conn.execute(
                "INSERT OR REPLACE INTO password_reset_tokens (token_hash, user_id, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?)",
                (token_hash, row["id"], int(expires_at), _now_iso()),
            )
            return True

    def consume_password_reset_token(self, token_hash: str, new_password: str) -> str | None:
        now = int(datetime.now(timezone.utc).timestamp())
        conn = sqlite3.connect(str(self.db_path), timeout=10.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("BEGIN IMMEDIATE")
            cur = conn.execute(
                "UPDATE password_reset_tokens SET used = 1 WHERE token_hash = ? AND used = 0 AND expires_at >= ?",
                (token_hash, now),
            )
            if cur.rowcount != 1:
                conn.execute("ROLLBACK")
                return None
            row = conn.execute(
                "SELECT user_id FROM password_reset_tokens WHERE token_hash = ?",
                (token_hash,),
            ).fetchone()
            if not row:
                conn.execute("ROLLBACK")
                return None
            uid = str(row["user_id"])
            conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(new_password), uid))
            conn.execute("COMMIT")
            return uid
        except Exception:
            with contextlib.suppress(Exception):
                conn.execute("ROLLBACK")
            raise
        finally:
            conn.close()
