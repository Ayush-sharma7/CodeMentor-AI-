from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

_TMP_DB = Path(tempfile.gettempdir()) / "codementor_crit_test.db"
_TMP_DB.unlink(missing_ok=True)
os.environ["SQLITE_DB_PATH"] = str(_TMP_DB)

from app import db_supabase as db_supabase_mod  # noqa: E402
from app import sandbox as sb_mod  # noqa: E402
from app.db import LocalDatabase  # noqa: E402
from app.main import app  # noqa: E402
from app.middleware import reset_rate_limits  # noqa: E402


class CriticalBugfixesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.client = TestClient(app)

    def setUp(self) -> None:
        reset_rate_limits()
        sb_mod.reset_docker_probe_cache()
        sb_mod.reset_remote_probe_cache()

    # ── 1. Docker unavailable & startup failure (no silent local fallback) ──
    def test_docker_unavailable_never_falls_back_to_local(self) -> None:
        with patch.object(sb_mod, "SANDBOX_MODE", "docker"), \
             patch.object(sb_mod, "REQUIRE_ISOLATED_SANDBOX", False), \
             patch("app.sandbox.shutil.which", return_value=None):
            info = sb_mod.get_sandbox_info()
            self.assertEqual(info["mode"], "docker-unavailable")
            self.assertFalse(info["is_hard_isolated"])

            res = sb_mod.execute_python("print('SHOULD_NOT_RUN')")
            self.assertEqual(res["status"], "Error")
            self.assertEqual(res["sandbox_mode"], "docker-unavailable")
            self.assertFalse(res["is_hard_isolated"])
            self.assertEqual(res.get("http_status"), 503)
            self.assertNotIn("SHOULD_NOT_RUN", res["stdout"])

            # API returns HTTP 503 instead of executing locally
            resp = self.client.post("/api/playground/run", json={"code": "print('NOPE')"})
            self.assertEqual(resp.status_code, 503)

    def test_docker_binary_missing_at_exec_never_falls_back(self) -> None:
        with patch.object(sb_mod, "SANDBOX_MODE", "docker"), \
             patch.object(sb_mod, "check_docker_available", return_value={"available": True, "reason": "ok"}), \
             patch("app.sandbox.subprocess.Popen", side_effect=FileNotFoundError("docker not found")):
            res = sb_mod.execute_python("print('NOPE')")
            self.assertEqual(res["status"], "Error")
            self.assertEqual(res["sandbox_mode"], "docker-unavailable")
            self.assertFalse(res["is_hard_isolated"])
            self.assertEqual(res.get("http_status"), 503)

    def test_docker_startup_failure_codes_return_503(self) -> None:
        import io
        for code in (125, 126, 127):
            fake_proc = MagicMock()
            fake_proc.stdin = io.BytesIO()
            fake_proc.stdout = io.BytesIO(b"")
            fake_proc.stderr = io.BytesIO(f"daemon error {code}".encode("utf-8"))
            fake_proc.returncode = code
            fake_proc.poll.return_value = code
            fake_proc.wait.return_value = code
            with patch.object(sb_mod, "SANDBOX_MODE", "docker"), \
                 patch.object(sb_mod, "check_docker_available", return_value={"available": True, "reason": "ok"}), \
                 patch("app.sandbox.subprocess.Popen", return_value=fake_proc):
                res = sb_mod.execute_python("print('hi')")
                self.assertEqual(res["status"], "Error")
                self.assertEqual(res["sandbox_mode"], "docker-startup-failed")
                self.assertFalse(res["is_hard_isolated"])
                self.assertEqual(res.get("http_status"), 503)
                self.assertIn(f"exit {code}", res["stderr"])

    # ── 2. REQUIRE_ISOLATED_SANDBOX enforcement ─────────────────────────────
    def test_require_isolated_sandbox_blocks_local_mode(self) -> None:
        with patch.object(sb_mod, "SANDBOX_MODE", "local"), \
             patch.object(sb_mod, "REQUIRE_ISOLATED_SANDBOX", True):
            r_run = self.client.post("/api/playground/run", json={"code": "print(1 + 1)"})
            self.assertEqual(r_run.status_code, 503)
            self.assertIn("Isolated sandbox required", r_run.json()["detail"])

            r_tc = sb_mod.run_test_cases("def solve(a, b): return a + b", [{"args": [1, 2], "expected": 3}])
            self.assertEqual(r_tc["status"], "Error")
            self.assertEqual(r_tc.get("http_status"), 503)
            self.assertFalse(r_tc["is_hard_isolated"])

    # ── 3. Remote sandbox unavailable & misconfigured ───────────────────────
    def test_remote_sandbox_misconfigured_and_unavailable(self) -> None:
        with patch.object(sb_mod, "SANDBOX_MODE", "remote"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_URL", ""):
            info = sb_mod.get_sandbox_info()
            self.assertEqual(info["mode"], "remote-misconfigured")
            self.assertFalse(info["is_hard_isolated"])
            res = sb_mod.execute_python("print(1)")
            self.assertEqual(res.get("http_status"), 503)
            self.assertFalse(res["is_hard_isolated"])

        with patch.object(sb_mod, "SANDBOX_MODE", "remote"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_URL", "http://127.0.0.1:9999/run"), \
             patch("app.sandbox.requests.post", side_effect=ConnectionError("connection refused")):
            res = sb_mod.execute_python("print(1)")
            self.assertEqual(res["status"], "Error")
            self.assertEqual(res["sandbox_mode"], "remote-unavailable")
            self.assertFalse(res["is_hard_isolated"])
            self.assertEqual(res.get("http_status"), 503)

    # ── 4. Concurrency semaphore, queue timeout & release on exception ──────
    def test_semaphore_shared_queue_timeout_and_exception_release(self) -> None:
        small_sem = threading.BoundedSemaphore(1)
        with patch.object(sb_mod, "_SANDBOX_SEMAPHORE", small_sem), \
             patch.object(sb_mod, "SANDBOX_QUEUE_TIMEOUT_SECONDS", 0.15):
            # Occupy the single slot
            self.assertTrue(small_sem.acquire(timeout=0.1))
            try:
                r1 = sb_mod.execute_python("print(1)")
                self.assertEqual(r1.get("http_status"), 429)
                self.assertIn("busy", r1["stderr"].lower())

                r2 = sb_mod.run_test_cases("def solve(x): return x", [{"args": [1], "expected": 1}])
                self.assertEqual(r2.get("http_status"), 429)
            finally:
                small_sem.release()

            # Ensure exception inside _run_subprocess STILL releases semaphore
            with patch.object(sb_mod, "_run_subprocess", side_effect=RuntimeError("boom")):
                with self.assertRaises(RuntimeError):
                    sb_mod.execute_python("print(1)")

            # Slot must be free again!
            r3 = sb_mod.execute_python("print('recovered')")
            self.assertEqual(r3["status"], "Passed")
            self.assertEqual(r3["stdout"].strip(), "recovered")

    def test_concurrent_executions_complete_cleanly(self) -> None:
        results = []
        lock = threading.Lock()

        def worker(i: int) -> None:
            if i % 2 == 0:
                r = sb_mod.execute_python(f"print({i})")
            else:
                r = sb_mod.run_test_cases("def solve(n): return n * 2", [{"args": [i], "expected": i * 2}])
            with lock:
                results.append(r)

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(6)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=15)

        self.assertEqual(len(results), 6)
        for r in results:
            self.assertEqual(r["status"], "Passed", f"Unexpected result: {r}")

    # ── 5. Timeout handling & resource/output exhaustion cap ────────────────
    def test_timeout_and_output_cap(self) -> None:
        with patch.object(sb_mod, "SANDBOX_TIMEOUT_SECONDS", 1):
            t0 = time.perf_counter()
            res = sb_mod.execute_python("while True:\n    pass\n")
            self.assertEqual(res["status"], "Timeout")
            self.assertTrue(res["timed_out"])
            self.assertLess(time.perf_counter() - t0, 5.0)

        out = sb_mod.execute_python("print('A' * 25000)")
        self.assertEqual(out["status"], "Passed")
        self.assertLessEqual(len(out["stdout"]), sb_mod.MAX_OUTPUT_CHARS)

    # ── 6. Unauthorized access on protected endpoints ───────────────────────
    def test_protected_endpoints_reject_unauthenticated(self) -> None:
        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)
        self.assertEqual(self.client.patch("/api/auth/profile", json={"full_name": "Alice"}).status_code, 401)
        self.assertEqual(
            self.client.post("/api/auth/change-password", json={"current_password": "a", "new_password": "newpassword123"}).status_code,
            401,
        )
        self.assertEqual(self.client.delete("/api/auth/account").status_code, 401)

    # ── 7. Public health is minimal; admin diagnostics reports full status ──
    def test_health_endpoint_reports_real_status(self) -> None:
        from app import main as main_mod

        r = self.client.get("/api/health")
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["db_provider"], "sqlite")
        self.assertFalse(data["sandbox_isolated"])
        # Internal security/config flags must NOT leak on public /api/health
        self.assertNotIn("auth_secret_configured", data)
        self.assertNotIn("admin_configured", data)
        self.assertNotIn("supabase_configured", data)

        # Admin diagnostics endpoint enforces admin auth and exposes real flags
        self.assertEqual(self.client.get("/api/health/diagnostics").status_code, 401)
        with patch.object(main_mod, "ADMIN_API_KEY", "diag-admin-key"):
            diag = self.client.get("/api/health/diagnostics", headers={"X-Admin-Key": "diag-admin-key"})
            self.assertEqual(diag.status_code, 200)
            dd = diag.json()
            self.assertTrue(dd["db_healthy"])
            self.assertEqual(dd["db_table_count"], 13)
            self.assertIn("auth_secret_configured", dd)

    # ── 8. REQUIRE_PERSISTENT_DB fails closed on startup ────────────────────
    def test_require_persistent_db_fails_without_supabase_creds(self) -> None:
        env = os.environ.copy()
        env["REQUIRE_PERSISTENT_DB"] = "true"
        env["SUPABASE_URL"] = ""
        env["SUPABASE_SERVICE_ROLE_KEY"] = ""
        proc = subprocess.run(
            [sys.executable, "-c", "import sys; sys.path.insert(0, '.'); import app.main"],
            cwd=str(BACKEND_DIR),
            env=env,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("REQUIRE_PERSISTENT_DB=true", proc.stderr)

    # ── 9. Local SQLite persistence across backend restart ──────────────────
    def test_sqlite_persistence_across_restart(self) -> None:
        persist_db = Path(tempfile.gettempdir()) / "codementor_restart_test.db"
        persist_db.unlink(missing_ok=True)
        try:
            db1 = LocalDatabase(db_path=persist_db)
            user = db1.create_user("restart@test.dev", "Restart User", "password1234", "Beginner")
            sn = db1.create_snippet(user["id"], "Saved Across Restart", "print(42)", "Arrays")
            del db1

            # Simulate backend restart with fresh instance
            db2 = LocalDatabase(db_path=persist_db)
            self.assertTrue(db2.health_check())
            found = db2.get_user(user["id"])
            self.assertEqual(found["email"], "restart@test.dev")
            snippets = db2.list_snippets(user_id=user["id"])
            self.assertTrue(any(s["id"] == sn["id"] for s in snippets))
        finally:
            persist_db.unlink(missing_ok=True)

    # ── 10. Mocked SupabaseDatabase CRUD, health check & activity chart ─────
    def test_supabase_adapter_crud_and_health_check(self) -> None:
        calls = []

        def fake_request(method, url, params=None, json=None, headers=None, timeout=None):
            calls.append((method, url.split("/rest/v1/")[-1], params, json))
            resp = MagicMock()
            resp.status_code = 200
            table = url.split("/rest/v1/")[-1]
            if table == "users" and method == "GET":
                resp.text = '[{"id":"u1","email":"s@test.dev","full_name":"Supa","current_streak":2,"best_streak":3,"last_active_date":"2026-12-23"}]'
                resp.json.return_value = [{"id": "u1", "email": "s@test.dev", "full_name": "Supa", "current_streak": 2, "best_streak": 3, "last_active_date": "2026-12-23"}]
            elif table == "learning_progress" and method == "GET":
                resp.text = "[]"
                resp.json.return_value = []
            elif table == "interview_sessions" and method == "PATCH":
                resp.text = '[{"id":"iv1","score":85,"verdict":"Strong"}]'
                resp.json.return_value = [{"id": "iv1", "score": 85, "verdict": "Strong"}]
            elif table in ("submissions", "quiz_results", "ai_history") and method == "GET":
                today = time.strftime("%Y-%m-%d", time.gmtime())
                resp.text = f'[{{"created_at":"{today}T10:00:00+00:00"}}]'
                resp.json.return_value = [{"created_at": f"{today}T10:00:00+00:00"}]
            else:
                resp.text = "[]"
                resp.json.return_value = []
            return resp

        with patch.object(db_supabase_mod.requests.Session, "request", side_effect=fake_request):
            sdb = db_supabase_mod.SupabaseDatabase(url="https://example.supabase.co", service_key="svc-test")
            self.assertTrue(sdb.health_check())

            # update_topic_quiz_accuracy inserts row when missing
            sdb.update_topic_quiz_accuracy("Graphs", 90.0, user_id="u1")
            self.assertTrue(any(m == "POST" and t == "learning_progress" for m, t, _, _ in calls))

            # save_interview_evaluation updates row and touches streak
            ev = sdb.save_interview_evaluation("iv1", "u1", "My answer", 85, "Strong", {"tip": "Good"})
            self.assertEqual(ev["verdict"], "Strong")
            self.assertTrue(any(m == "PATCH" and t == "users" for m, t, _, _ in calls))

            # get_activity_chart aggregates real rows across 3 tables
            chart = sdb.get_activity_chart(user_id="u1", days=7)
            self.assertEqual(len(chart), 7)
            self.assertEqual(chart[-1]["submissions"], 1)
            self.assertEqual(chart[-1]["quizzes"], 1)
            self.assertEqual(chart[-1]["ai_sessions"], 1)
            self.assertEqual(chart[-1]["total"], 3)


if __name__ == "__main__":
    unittest.main()
