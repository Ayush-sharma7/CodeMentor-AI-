from __future__ import annotations

import base64
import concurrent.futures
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402

from app import auth as auth_mod  # noqa: E402
from app import main as main_mod  # noqa: E402
from app import sandbox as sandbox_mod  # noqa: E402
from app.ai_guards import user_quota  # noqa: E402
from app.db import LocalDatabase  # noqa: E402


class Phase1SecurityTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self._tmpdir.name) / "phase1.db"
        self.orig_db = main_mod.db
        self.orig_store = auth_mod._REVOCATION_STORE
        self.test_db = LocalDatabase(db_path=self.db_path)
        main_mod.db = self.test_db
        auth_mod.configure_revocation_store(self.test_db)
        auth_mod.reset_revocations(clear_store=True)
        if hasattr(user_quota, "configure_store"):
            user_quota.configure_store(self.test_db)
        user_quota.reset()
        self.client = TestClient(main_mod.app)

    def tearDown(self) -> None:
        main_mod.db = self.orig_db
        auth_mod.configure_revocation_store(self.orig_store)
        if hasattr(user_quota, "configure_store"):
            user_quota.configure_store(self.orig_db)
        user_quota.reset()
        auth_mod.reset_revocations(clear_store=False)
        self._tmpdir.cleanup()

    def _signup(self, email: str) -> tuple[str, dict]:
        resp = self.client.post(
            "/api/auth/signup",
            json={
                "full_name": "Phase One Tester",
                "email": email,
                "password": "StrongPassword123!",
                "skill_level": "Beginner",
            },
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        return data["user"]["id"], {"Authorization": f"Bearer {data['token']}"}

    # ── 1. Atomic quiz double-submit & retry on save failure ────────────────
    def test_quiz_concurrent_double_submit_allows_exactly_one(self) -> None:
        _, hdr = self._signup("race@test.dev")
        gen = self.client.post(
            "/api/quiz/generate",
            headers=hdr,
            json={"topic": "Arrays", "difficulty": "Beginner", "count": 3},
        ).json()
        payload = {
            "topic": "Arrays",
            "difficulty": "Beginner",
            "quiz_token": gen["quiz_token"],
            "answers": [{"id": q["id"], "selected_index": 0} for q in gen["questions"]],
        }

        def submit_once(_: int) -> int:
            return self.client.post("/api/quiz/submit", headers=hdr, json=payload).status_code

        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            statuses = list(pool.map(submit_once, range(6)))

        self.assertEqual(statuses.count(200), 1, f"Expected exactly 1 success, got {statuses}")
        self.assertEqual(statuses.count(409), 5, f"Expected 5 conflicts, got {statuses}")

    def test_quiz_save_failure_releases_lock_for_retry(self) -> None:
        _, hdr = self._signup("retry@test.dev")
        gen = self.client.post(
            "/api/quiz/generate",
            headers=hdr,
            json={"topic": "Arrays", "difficulty": "Beginner", "count": 3},
        ).json()
        payload = {
            "topic": "Arrays",
            "difficulty": "Beginner",
            "quiz_token": gen["quiz_token"],
            "answers": [{"id": q["id"], "selected_index": 0} for q in gen["questions"]],
        }

        safe_client = TestClient(main_mod.app, raise_server_exceptions=False)
        with patch.object(self.test_db, "record_quiz_result", side_effect=RuntimeError("simulated DB outage")):
            fail_resp = safe_client.post("/api/quiz/submit", headers=hdr, json=payload)
        self.assertGreaterEqual(fail_resp.status_code, 500)

        # User MUST still be able to retry once DB recovers
        retry_resp = self.client.post("/api/quiz/submit", headers=hdr, json=payload)
        self.assertEqual(retry_resp.status_code, 200, retry_resp.text)

    # ── 2. Quiz token uses standard AES-GCM from cryptography (no custom CTR)
    def test_quiz_token_uses_aesgcm_not_custom_ctr(self) -> None:
        self.assertFalse(hasattr(auth_mod, "_ctr_xor"), "Custom SHA-256 CTR keystream must be removed.")
        sample_qs = [
            {
                "id": "q1",
                "topic": "Arrays",
                "question": "What is O(1)?",
                "answer_index": 2,
                "explanation": "Constant time lookup.",
            }
        ]
        tok = auth_mod.create_quiz_token(sample_qs)
        self.assertTrue(tok.startswith("cmq2."), f"Expected cmq2 AES-GCM token prefix, got {tok[:12]}")
        parts = tok.split(".")
        self.assertEqual(len(parts), 3, "AES-GCM token must be cmq2.<nonce>.<ciphertext_and_tag>")

        # Ensure base64 decoding reveals zero plaintext answer/explanation
        for part in parts[1:]:
            raw = base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))
            self.assertNotIn(b"answer_index", raw)
            self.assertNotIn(b"explanation", raw)
            self.assertNotIn(b"Constant time", raw)

        verified = auth_mod.verify_quiz_token(tok)
        self.assertIsNotNone(verified)
        self.assertEqual(verified["questions"][0]["answer_index"], 2)

        # Tampering with ciphertext must fail AEAD authentication
        ct_bytes = bytearray(base64.urlsafe_b64decode(parts[2] + "=" * (-len(parts[2]) % 4)))
        ct_bytes[0] ^= 0xFF
        tampered = f"{parts[0]}.{parts[1]}.{base64.urlsafe_b64encode(bytes(ct_bytes)).rstrip(b'=').decode('ascii')}"
        self.assertIsNone(auth_mod.verify_quiz_token(tampered))

    # ── 3. Persistent DB AI quota applied to ALL Gemini endpoints ───────────
    def test_ai_quota_persists_across_db_instances(self) -> None:
        from app.ai_guards import UserAIQuota

        db_a = LocalDatabase(db_path=self.db_path)
        db_b = LocalDatabase(db_path=self.db_path)
        quota_a = UserAIQuota(max_requests=2, max_tokens=5000)
        quota_b = UserAIQuota(max_requests=2, max_tokens=5000)
        quota_a.configure_store(db_a)
        quota_b.configure_store(db_b)

        quota_a.record("user:shared", 100)
        quota_b.record("user:shared", 150)

        ok, msg = quota_a.check("user:shared")
        self.assertFalse(ok, "Quota must persist across separate instances sharing the DB.")
        self.assertIn("quota", msg.lower())

    def test_ai_quota_enforced_on_quiz_and_interview_and_tracks_real_tokens(self) -> None:
        _, hdr = self._signup("quota@test.dev")
        orig_max_req = user_quota.max_requests
        user_quota.max_requests = 2
        try:
            real_usage = {"prompt_tokens": 111, "completion_tokens": 222, "total_tokens": 333, "estimated": False}
            with patch.object(main_mod.ai_engine, "use_gemini", True), \
                 patch.object(
                     main_mod.ai_engine,
                     "_call_gemini",
                     return_value=(
                         '{"questions":[{"topic":"Arrays","question_type":"mcq","question":"Q?","options":["A","B","C","D"],"answer_index":0,"explanation":"E"}]}',
                         real_usage,
                     ),
                 ):
                r1 = self.client.post("/api/quiz/generate", headers=hdr, json={"topic": "Arrays", "difficulty": "Beginner", "count": 1})
                self.assertEqual(r1.status_code, 200)
                self.assertEqual(r1.json().get("usage", {}).get("total_tokens"), 333)
                self.assertFalse(r1.json().get("usage", {}).get("estimated", True))

            with patch.object(main_mod.ai_engine, "use_gemini", True), \
                 patch.object(
                     main_mod.ai_engine,
                     "_call_gemini",
                     return_value=(
                         '{"question":"Explain hashing and collision handling","hint":"Use O(1) lookup","key_points":["hash function","collision handling"],"full_credit_anchors":["amortized O(1)","load factor"],"sample_solution":"Use a Python dict backed by a hash table."}',
                         {"prompt_tokens": 50, "completion_tokens": 70, "total_tokens": 120, "estimated": False},
                     ),
                 ):
                r2 = self.client.post("/api/interview/start", headers=hdr, json={"topic": "Arrays", "difficulty": "Beginner"})
                self.assertEqual(r2.status_code, 200)
                session_id = r2.json()["session"]["id"]

            # 3rd AI call (evaluate) MUST be blocked with 429
            r3 = self.client.post("/api/interview/evaluate", headers=hdr, json={"session_id": session_id, "answer": "Use a dict."})
            self.assertEqual(r3.status_code, 429, f"Expected 429 when daily quota exhausted, got {r3.status_code}")

            # Quiz generate should also be blocked with 429
            r4 = self.client.post("/api/quiz/generate", headers=hdr, json={"topic": "Arrays", "difficulty": "Beginner", "count": 1})
            self.assertEqual(r4.status_code, 429, f"Expected 429 on quiz generate when quota exhausted, got {r4.status_code}")

            # Verify real summed tokens (333 + 120 = 453) persisted in DB
            today = main_mod._time.strftime("%Y-%m-%d", main_mod._time.gmtime())
            reqs, toks = self.test_db.get_ai_quota_usage(next(iter(self._get_subjects())), today)
            self.assertEqual(reqs, 2)
            self.assertEqual(toks, 453)
        finally:
            user_quota.max_requests = orig_max_req

    def _get_subjects(self) -> list[str]:
        with self.test_db._connect() as conn:
            return [r["subject"] for r in conn.execute("SELECT subject FROM ai_daily_usage").fetchall()]

    # ── 4. Sandbox: document AST bypass & hard-block unisolated prod run ────
    def test_sandbox_ast_guard_is_not_boundary_and_prod_refuses_local(self) -> None:
        # Proves collections._sys.modules['os'] bypasses the AST guard
        bypass_code = "import collections\nx = collections._sys.modules['os'].name\nprint(x)"
        self.assertIsNone(
            sandbox_mod._validate_safe_python(bypass_code),
            "AST guard is intentionally documented as non-boundary (collections._sys bypasses it).",
        )

        # In local mode, info MUST clearly label trusted development only
        with patch.object(sandbox_mod, "SANDBOX_MODE", "local"):
            info = sandbox_mod.get_sandbox_info()
            self.assertFalse(info["is_hard_isolated"])
            self.assertIn("trusted", info["isolation_note"].lower())

            # Production MUST refuse local-restricted execution even if REQUIRE_ISOLATED_SANDBOX=False
            with patch.object(sandbox_mod, "IS_PRODUCTION", True), \
                 patch.object(sandbox_mod, "REQUIRE_ISOLATED_SANDBOX", False):
                res = sandbox_mod.execute_python("print('should-not-run')")
                self.assertEqual(res.get("http_status"), 503)
                self.assertFalse(res["is_hard_isolated"])
                self.assertNotIn("should-not-run", res.get("stdout", ""))

    # ── 5. Visible ai_unavailable flag on chat, quiz, interview endpoints ───
    def test_ai_unavailable_returned_for_chat_quiz_and_interview(self) -> None:
        _, hdr = self._signup("fallback@test.dev")
        with patch.object(main_mod.ai_engine, "use_gemini", True), \
             patch.object(main_mod.ai_engine, "_call_gemini", return_value=(None, None)):
            chat_res = self.client.post("/api/chat", headers=hdr, json={"question": "Why is this slow?", "code": "print(1)"})
            self.assertEqual(chat_res.status_code, 200)
            self.assertTrue(chat_res.json().get("ai_unavailable"))

            quiz_res = self.client.post("/api/quiz/generate", headers=hdr, json={"topic": "Arrays", "difficulty": "Beginner", "count": 2})
            self.assertEqual(quiz_res.status_code, 200)
            self.assertTrue(quiz_res.json().get("ai_unavailable"))

            start_res = self.client.post("/api/interview/start", headers=hdr, json={"topic": "Arrays", "difficulty": "Beginner"})
            self.assertEqual(start_res.status_code, 200)
            self.assertTrue(start_res.json().get("ai_unavailable"))
            session_id = start_res.json()["session"]["id"]

            eval_res = self.client.post("/api/interview/evaluate", headers=hdr, json={"session_id": session_id, "answer": "Use a hashmap for O(n) time."})
            self.assertEqual(eval_res.status_code, 200)
            self.assertTrue(eval_res.json().get("ai_unavailable"))

    # ── 6. Atomic AI quota reserve before Gemini + no call on store failure ─
    def test_ai_quota_concurrent_reserve_blocks_overflow_before_gemini(self) -> None:
        import threading

        _, hdr = self._signup("concurrent_quota@test.dev")
        orig_max_req = user_quota.max_requests
        user_quota.max_requests = 2
        gemini_calls = []
        call_lock = threading.Lock()

        def slow_gemini(prompt: str, model_name: str | None = None, **_kwargs):
            with call_lock:
                gemini_calls.append(1)
            main_mod._time.sleep(0.08)
            return (
                '{"questions":[{"topic":"Arrays","question_type":"mcq","question":"Q?","options":["A","B","C","D"],"answer_index":0,"explanation":"E"}]}',
                {"prompt_tokens": 40, "completion_tokens": 60, "total_tokens": 100, "estimated": False},
            )

        try:
            with patch.object(main_mod.ai_engine, "use_gemini", True), \
                 patch.object(main_mod.ai_engine, "_call_gemini", side_effect=slow_gemini):

                def hit_quiz(_: int) -> int:
                    return self.client.post(
                        "/api/quiz/generate",
                        headers=hdr,
                        json={"topic": "Arrays", "difficulty": "Beginner", "count": 1},
                    ).status_code

                with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
                    statuses = list(pool.map(hit_quiz, range(6)))

            self.assertEqual(statuses.count(200), 2, f"Expected exactly 2 allowed requests, got {statuses}")
            self.assertEqual(statuses.count(429), 4, f"Expected 4 quota-blocked requests, got {statuses}")
            self.assertEqual(len(gemini_calls), 2, f"Gemini must only be called for reserved requests, got {len(gemini_calls)}")

            today = main_mod._time.strftime("%Y-%m-%d", main_mod._time.gmtime())
            reqs, toks = self.test_db.get_ai_quota_usage(self._get_subjects()[0], today)
            self.assertEqual(reqs, 2)
            self.assertEqual(toks, 200)
        finally:
            user_quota.max_requests = orig_max_req

    def test_ai_quota_store_failure_returns_503_and_skips_gemini(self) -> None:
        _, hdr = self._signup("quota_down@test.dev")
        with patch.object(self.test_db, "reserve_ai_quota", side_effect=RuntimeError("db unreachable")), \
             patch.object(main_mod.ai_engine, "use_gemini", True), \
             patch.object(main_mod.ai_engine, "_call_gemini") as mock_gemini:
            for endpoint, body in (
                ("/api/assistant", {"mode": "explain", "code": "print(1)", "level": "beginner"}),
                ("/api/chat", {"question": "Why?", "code": "print(1)"}),
                ("/api/quiz/generate", {"topic": "Arrays", "difficulty": "Beginner", "count": 1}),
                ("/api/interview/start", {"topic": "Arrays", "difficulty": "Beginner"}),
            ):
                resp = self.client.post(endpoint, headers=hdr, json=body)
                self.assertEqual(resp.status_code, 503, f"Expected 503 on {endpoint}, got {resp.status_code}")
            mock_gemini.assert_not_called()

    def test_ai_quota_atomic_reserve_then_add_tokens_db_parity(self) -> None:
        from app.ai_guards import UserAIQuota

        db_a = LocalDatabase(db_path=self.db_path)
        db_b = LocalDatabase(db_path=self.db_path)
        qa = UserAIQuota(max_requests=2, max_tokens=150)
        qb = UserAIQuota(max_requests=2, max_tokens=150)
        qa.configure_store(db_a)
        qb.configure_store(db_b)

        ok1, _ = qa.reserve("user:tok")
        self.assertTrue(ok1)
        qa.add_tokens("user:tok", 160)  # Exceeds token budget of 150

        ok2, msg2 = qb.reserve("user:tok")
        self.assertFalse(ok2, "Second reserve across instance must reject when token budget exceeded.")
        self.assertIn("token", msg2.lower())


if __name__ == "__main__":
    unittest.main()
