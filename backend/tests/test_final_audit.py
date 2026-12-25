from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

_TMP_DB = Path(tempfile.gettempdir()) / "codementor_final_audit_test.db"
_TMP_DB.unlink(missing_ok=True)
os.environ["SQLITE_DB_PATH"] = str(_TMP_DB)

from app import auth as auth_mod  # noqa: E402
from app import db_supabase as db_supabase_mod  # noqa: E402
from app import main as main_mod  # noqa: E402
from app import sandbox as sb_mod  # noqa: E402
from app.middleware import reset_rate_limits  # noqa: E402


class FinalSecurityAuditTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.client = TestClient(main_mod.app)

    def setUp(self) -> None:
        reset_rate_limits()
        auth_mod.reset_revocations()
        sb_mod.reset_docker_probe_cache()

    def _signup(self, email: str, name: str = "Audit User") -> tuple[str, dict]:
        r = self.client.post(
            "/api/auth/signup",
            json={"full_name": name, "email": email, "password": "strongpassword123"},
        )
        self.assertEqual(r.status_code, 200)
        token = r.json()["token"]
        return token, {"Authorization": f"Bearer {token}"}

    # ── 1. Production configuration fails closed ────────────────────────────
    def test_missing_auth_secret_fails_in_production(self) -> None:
        env = os.environ.copy()
        env["ENV"] = "production"
        env["AUTH_SECRET"] = ""
        proc = subprocess.run(
            [sys.executable, "-c", "import sys; sys.path.insert(0, '.'); import app.auth"],
            cwd=str(BACKEND_DIR),
            env=env,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("AUTH_SECRET", proc.stderr)

    def test_insecure_production_defaults_fail_startup(self) -> None:
        env = os.environ.copy()
        env["ENV"] = "production"
        env["AUTH_SECRET"] = "a" * 40
        env["REQUIRE_PERSISTENT_DB"] = "false"
        env["REQUIRE_ISOLATED_SANDBOX"] = "false"
        env["SANDBOX_MODE"] = "local"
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
        self.assertIn("REQUIRE_PERSISTENT_DB", proc.stderr)
        self.assertIn("REQUIRE_ISOLATED_SANDBOX", proc.stderr)
        self.assertIn("SANDBOX_MODE", proc.stderr)

    # ── 2. Invalid/expired/revoked tokens & session invalidation ────────────
    def test_invalid_and_expired_tokens_rejected(self) -> None:
        for bad_hdr in (
            {"Authorization": "Bearer not-a-real-token"},
            {"Authorization": "Basic abcdef"},
            {"Authorization": "Bearer "},
        ):
            self.assertEqual(self.client.get("/api/dashboard", headers=bad_hdr).status_code, 401)
            self.assertEqual(self.client.get("/api/dsa/topics", headers=bad_hdr).status_code, 401)
            self.assertEqual(self.client.post("/api/playground/run", headers=bad_hdr, json={"code": "print(1)"}).status_code, 401)

        expired = auth_mod.create_token("u-exp", "exp@test.dev", ttl_seconds=-5)
        self.assertIsNone(auth_mod.verify_token(expired))
        self.assertEqual(
            self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"}).status_code,
            401,
        )

    def test_signout_and_password_change_invalidate_sessions(self) -> None:
        token, hdr = self._signup("revoke@test.dev")
        self.assertEqual(self.client.get("/api/auth/me", headers=hdr).status_code, 200)

        # Signout revokes this exact token
        self.assertEqual(self.client.post("/api/auth/signout", headers=hdr).status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me", headers=hdr).status_code, 401)

        # Sign back in, change password -> old token invalidated
        si = self.client.post("/api/auth/signin", json={"email": "revoke@test.dev", "password": "strongpassword123"})
        self.assertEqual(si.status_code, 200)
        hdr2 = {"Authorization": f"Bearer {si.json()['token']}"}
        ch = self.client.post(
            "/api/auth/change-password",
            headers=hdr2,
            json={"current_password": "strongpassword123", "new_password": "newstrongpassword456"},
        )
        self.assertEqual(ch.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me", headers=hdr2).status_code, 401)

        # Cleanup using new password
        si2 = self.client.post("/api/auth/signin", json={"email": "revoke@test.dev", "password": "newstrongpassword456"})
        self.assertEqual(si2.status_code, 200)
        self.client.delete("/api/auth/account", headers={"Authorization": f"Bearer {si2.json()['token']}"})

    # ── 3. Anonymous access to private endpoints & demo isolation ───────────
    def test_anonymous_cannot_access_private_endpoints_or_mutate_demo(self) -> None:
        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)
        self.assertEqual(self.client.get("/api/assistant/history").status_code, 401)
        self.assertEqual(self.client.get("/api/snippets").status_code, 401)
        self.assertEqual(self.client.post("/api/snippets", json={"title": "x", "code": "print(1)"}).status_code, 401)
        self.assertEqual(self.client.get("/api/reports/progress").status_code, 401)
        self.assertEqual(self.client.post("/api/quiz/submit", json={"topic": "Arrays", "difficulty": "Beginner", "answers": []}).status_code, 401)
        self.assertEqual(self.client.post("/api/interview/start", json={"topic": "Arrays", "difficulty": "Beginner"}).status_code, 401)
        self.assertEqual(self.client.get("/api/interview/history").status_code, 401)

        # Anonymous dashboard is strictly read-only guest mode (NOT demo-student)
        dash = self.client.get("/api/dashboard").json()
        self.assertFalse(dash["is_authenticated"])
        self.assertEqual(dash["user"]["id"], "guest")
        self.assertEqual(dash["stats"]["total_problems_solved"], 0)
        self.assertEqual(dash["ai_history"], [])

        # Anonymous graded playground run grades without mutating demo-student DB
        run_res = self.client.post(
            "/api/playground/run",
            json={"code": "def solve(nums, target):\n    return [0, 1]", "problem_id": "two-sum"},
        )
        self.assertEqual(run_res.status_code, 200)
        self.assertFalse(run_res.json().get("persisted"))

    # ── 4. Admin authorization: /api/knowledge & /api/metrics ───────────────
    def test_knowledge_upload_authorization_and_validation(self) -> None:
        _, user_hdr = self._signup("nonadmin_kb@test.dev")
        try:
            with patch.object(main_mod, "ADMIN_API_KEY", "super-admin-test-key"), \
                 patch.object(main_mod, "ADMIN_EMAILS", set()):
                # Unauthenticated -> 401
                self.assertEqual(
                    self.client.post("/api/knowledge", json={"filename": "note.md", "content": "# Hi\nSome guide content here."}).status_code,
                    401,
                )
                # Regular user -> 403
                self.assertEqual(
                    self.client.post("/api/knowledge", headers=user_hdr, json={"filename": "note.md", "content": "# Hi\nSome guide content here."}).status_code,
                    403,
                )
                # Wrong admin key -> 403
                self.assertEqual(
                    self.client.post("/api/knowledge", headers={"X-Admin-Key": "wrong"}, json={"filename": "note.md", "content": "# Hi\nSome guide content here."}).status_code,
                    403,
                )

                admin_hdr = {"X-Admin-Key": "super-admin-test-key"}
                # Validation checks
                self.assertEqual(
                    self.client.post("/api/knowledge", headers=admin_hdr, json={"filename": "../evil.md", "content": "# Hi\nValid content here."}).status_code,
                    400,
                )
                self.assertEqual(
                    self.client.post("/api/knowledge", headers=admin_hdr, json={"filename": "evil.py", "content": "print(1)"}).status_code,
                    400,
                )
                self.assertEqual(
                    self.client.post("/api/knowledge", headers=admin_hdr, json={"filename": "xss.md", "content": "<script>alert(1)</script>"}).status_code,
                    400,
                )
                self.assertEqual(
                    self.client.post("/api/knowledge", headers=admin_hdr, json={"filename": "huge.md", "content": "A" * 120000}).status_code,
                    413,
                )
                # Valid upload with temp writable dir
                with tempfile.TemporaryDirectory() as tmpdir:
                    orig_writable = main_mod.rag.writable_dir
                    main_mod.rag.writable_dir = Path(tmpdir)
                    try:
                        ok = self.client.post(
                            "/api/knowledge",
                            headers=admin_hdr,
                            json={"filename": "audit_guide.md", "content": "# Audit Guide\nBinary search runs in O(log n) time."},
                        )
                        self.assertEqual(ok.status_code, 200)
                        self.assertEqual(ok.json()["status"], "indexed")
                    finally:
                        main_mod.rag.writable_dir = orig_writable
                        main_mod.rag.reload()
        finally:
            self.client.delete("/api/auth/account", headers=user_hdr)

    def test_metrics_requires_admin_and_redacts_email(self) -> None:
        _, user_hdr = self._signup("nonadmin_m@test.dev")
        try:
            with patch.object(main_mod, "ADMIN_API_KEY", "metrics-admin-key"), \
                 patch.object(main_mod, "ADMIN_EMAILS", set()):
                self.assertEqual(self.client.get("/api/metrics").status_code, 401)
                self.assertEqual(self.client.get("/api/metrics", headers=user_hdr).status_code, 403)
                ok = self.client.get("/api/metrics", headers={"X-Admin-Key": "metrics-admin-key"})
                self.assertEqual(ok.status_code, 200)
                self.assertNotIn("nonadmin_m@test.dev", ok.text)
        finally:
            self.client.delete("/api/auth/account", headers=user_hdr)

    # ── 5. Request size limit middleware ────────────────────────────────────
    def test_oversized_request_rejected_with_413(self) -> None:
        with patch("app.middleware.MAX_REQUEST_BYTES", 512):
            r = self.client.post("/api/analyze", json={"code": "x = '" + ("A" * 1000) + "'"})
            self.assertEqual(r.status_code, 413)

    # ── 6. Supabase atomic registration rollback & health checks ────────────
    def test_supabase_registration_rollback_and_duplicate_conflict(self) -> None:
        deleted_users = []

        def fake_request(method, url, params=None, json=None, headers=None, timeout=None):
            table = url.split("/rest/v1/")[-1]
            resp = MagicMock()
            if method == "GET":
                resp.status_code = 200
                resp.text = "[]"
                resp.json.return_value = []
            elif table == "problems" and method == "POST":
                resp.status_code = 201
                resp.text = ""
            elif table == "rpc/create_user_with_progress":
                resp.status_code = 404
                resp.text = '{"message":"not found"}'
            elif table == "users" and method == "POST":
                resp.status_code = 201
                resp.text = f'[{{"id":"{json["id"]}","email":"{json["email"]}","full_name":"{json["full_name"]}"}}]'
                resp.json.return_value = [{"id": json["id"], "email": json["email"], "full_name": json["full_name"]}]
            elif table == "learning_progress" and method == "POST":
                resp.status_code = 500
                resp.text = '{"message":"boom"}'
            elif table == "users" and method == "DELETE":
                deleted_users.append(params.get("id"))
                resp.status_code = 200
                resp.text = ""
            else:
                resp.status_code = 200
                resp.text = "[]"
                resp.json.return_value = []
            return resp

        with patch.object(db_supabase_mod.requests, "request", side_effect=fake_request):
            sdb = db_supabase_mod.SupabaseDatabase(url="https://example.supabase.co", service_key="svc-test")
            self.assertTrue(sdb.seed_status["ok"])
            with self.assertRaises(RuntimeError):
                sdb.create_user("fail@test.dev", "Fail User", "password1234", "Beginner")
            self.assertEqual(len(deleted_users), 1, "Expected compensating DELETE rollback for orphan user")

    def test_supabase_health_check_detects_missing_table_and_seed_error(self) -> None:
        def fake_missing(method, url, params=None, json=None, headers=None, timeout=None):
            table = url.split("/rest/v1/")[-1]
            resp = MagicMock()
            if table == "feedback":
                resp.status_code = 404
                resp.text = '{"message":"missing"}'
            else:
                resp.status_code = 200
                resp.text = "[]"
                resp.json.return_value = []
            return resp

        with patch.object(db_supabase_mod.requests, "request", side_effect=fake_missing):
            with self.assertRaises(RuntimeError) as ctx:
                db_supabase_mod.SupabaseDatabase(url="https://example.supabase.co", service_key="svc-test")
            self.assertIn("feedback", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
