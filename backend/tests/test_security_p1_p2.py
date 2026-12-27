from __future__ import annotations

import asyncio
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

_TMP_DB = Path(tempfile.gettempdir()) / "codementor_p1p2_test.db"
_TMP_DB.unlink(missing_ok=True)
os.environ["SQLITE_DB_PATH"] = str(_TMP_DB)

from app import auth as auth_mod  # noqa: E402
from app import middleware as mw_mod  # noqa: E402
from app import sandbox as sb_mod  # noqa: E402
from app.ai_guards import UserAIQuota  # noqa: E402
from app.db import LocalDatabase  # noqa: E402
from app.dsa_data import DSA_PROBLEMS  # noqa: E402
from app.main import app  # noqa: E402


class SecurityP1P2Test(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.client = TestClient(app)

    def setUp(self) -> None:
        mw_mod.reset_rate_limits()

    # ── 1. X-Forwarded-For trust hardening ──────────────────────────────────
    def test_resolve_client_ip_rejects_spoofed_xff(self) -> None:
        # Default: ignore arbitrary client X-Forwarded-For completely
        ip = mw_mod.resolve_client_ip(
            "203.0.113.10",
            {"x-forwarded-for": "1.2.3.4, 5.6.7.8"},
            trusted_proxy_ips=[],
            trust_proxy_headers=False,
            is_vercel=False,
        )
        self.assertEqual(ip, "203.0.113.10")

        # Untrusted peer cannot spoof XFF even when TRUSTED_PROXY_IPS is set
        ip2 = mw_mod.resolve_client_ip(
            "198.51.100.55",
            {"x-forwarded-for": "8.8.8.8"},
            trusted_proxy_ips=["10.0.0.0/8"],
            trust_proxy_headers=False,
            is_vercel=False,
        )
        self.assertEqual(ip2, "198.51.100.55")

        # Trusted proxy peer walks right-to-left skipping trusted hops (blocks left-side spoof)
        ip3 = mw_mod.resolve_client_ip(
            "10.0.0.2",
            {"x-forwarded-for": "1.1.1.1, 203.0.113.99, 10.0.0.5"},
            trusted_proxy_ips=["10.0.0.0/8"],
            trust_proxy_headers=False,
            is_vercel=False,
        )
        self.assertEqual(ip3, "203.0.113.99")

        # Vercel edge uses x-vercel-forwarded-for rightmost hop when enabled
        ip4 = mw_mod.resolve_client_ip(
            "127.0.0.1",
            {"x-vercel-forwarded-for": "9.9.9.9, 198.51.100.20"},
            trusted_proxy_ips=[],
            trust_proxy_headers=True,
            is_vercel=True,
        )
        self.assertEqual(ip4, "198.51.100.20")

    # ── 2. Persistent cross-instance session revocation ─────────────────────
    def test_persistent_session_revocation_across_instances(self) -> None:
        shared_path = Path(tempfile.gettempdir()) / "codementor_revocation_shared.db"
        shared_path.unlink(missing_ok=True)
        orig_store = auth_mod._REVOCATION_STORE
        try:
            db_instance_1 = LocalDatabase(db_path=shared_path)
            auth_mod.configure_revocation_store(db_instance_1)

            tok_logout = auth_mod.create_token("user-a", "a@test.dev")
            self.assertIsNotNone(auth_mod.verify_token(tok_logout))
            self.assertTrue(auth_mod.revoke_token(tok_logout))

            # Simulate completely fresh worker process (clear all in-memory state + new DB handle)
            auth_mod.reset_revocations(clear_store=False)
            db_instance_2 = LocalDatabase(db_path=shared_path)
            auth_mod.configure_revocation_store(db_instance_2)
            self.assertIsNone(auth_mod.verify_token(tok_logout))

            # Simulate password change session invalidation across instances
            tok_pwd = auth_mod.create_token("user-b", "b@test.dev")
            self.assertIsNotNone(auth_mod.verify_token(tok_pwd))
            auth_mod.invalidate_user_sessions("user-b")

            auth_mod.reset_revocations(clear_store=False)
            db_instance_3 = LocalDatabase(db_path=shared_path)
            auth_mod.configure_revocation_store(db_instance_3)
            self.assertIsNone(auth_mod.verify_token(tok_pwd))
        finally:
            auth_mod.configure_revocation_store(orig_store)
            shared_path.unlink(missing_ok=True)

    # ── 3. Bounded streaming sandbox output (no OOM on runaway output) ──────
    def test_sandbox_streaming_kills_runaway_stdout_early(self) -> None:
        with patch.object(sb_mod, "SANDBOX_TIMEOUT_SECONDS", 3):
            t0 = time.perf_counter()
            res = sb_mod.execute_python("while True:\n    print('X' * 4096)\n")
            elapsed = time.perf_counter() - t0
            self.assertEqual(res["status"], "Error")
            self.assertLessEqual(len(res["stdout"]), sb_mod.MAX_OUTPUT_CHARS)
            self.assertIn("truncated", res["stdout"].lower())
            self.assertLess(elapsed, 2.5, "Runaway output should be killed before full timeout")

    # ── 4. Actual chunked body size enforcement (no Content-Length header) ──
    def test_chunked_request_body_over_limit_rejected_413(self) -> None:
        async def run_chunked_request(chunks: list[bytes]) -> int:
            sent_status = 0

            async def app_stub(scope, receive, send):
                while True:
                    msg = await receive()
                    if not msg.get("more_body", False):
                        break
                await send({"type": "http.response.start", "status": 200, "headers": []})
                await send({"type": "http.response.body", "body": b"ok"})

            mw = mw_mod.ProductionMiddleware(app_stub)
            idx = 0

            async def fake_receive():
                nonlocal idx
                if idx < len(chunks):
                    c = chunks[idx]
                    idx += 1
                    return {"type": "http.request", "body": c, "more_body": idx < len(chunks)}
                return {"type": "http.request", "body": b"", "more_body": False}

            async def fake_send(msg):
                nonlocal sent_status
                if msg["type"] == "http.response.start":
                    sent_status = msg["status"]

            # No Content-Length header at all (simulates Transfer-Encoding: chunked)
            scope = {
                "type": "http",
                "method": "POST",
                "path": "/api/analyze",
                "headers": [(b"content-type", b"application/json")],
                "client": ("127.0.0.1", 12345),
            }
            await mw(scope, fake_receive, fake_send)
            return sent_status

        with patch.object(mw_mod, "MAX_REQUEST_BYTES", 500):
            # Over limit across multiple chunks -> 413
            st_big = asyncio.run(run_chunked_request([b"a" * 300, b"b" * 300]))
            self.assertEqual(st_big, 413)
            # Legitimate payload under limit -> 200
            st_ok = asyncio.run(run_chunked_request([b'{"code":"print(1)"}']))
            self.assertEqual(st_ok, 200)

    # ── 5. Strong password policy ───────────────────────────────────────────
    def test_password_policy_enforced(self) -> None:
        for weak in ("short", "alllowercase123", "NoDigitsOrSymbols", "password", "12345678"):
            r = self.client.post(
                "/api/auth/signup",
                json={"full_name": "Weak Test", "email": "weak@test.dev", "password": weak},
            )
            self.assertIn(r.status_code, (400, 422), f"Should reject weak password: {weak}")

        strong = self.client.post(
            "/api/auth/signup",
            json={"full_name": "Strong Test", "email": "strong@test.dev", "password": "StrongPass123!"},
        )
        self.assertEqual(strong.status_code, 200)
        self.client.delete("/api/auth/account", headers={"Authorization": f"Bearer {strong.json()['token']}"})

    # ── 6. Remote sandbox URL validation & streaming response cap ───────────
    def test_remote_sandbox_url_validation_and_oversized_response(self) -> None:
        with patch.object(sb_mod, "IS_PRODUCTION", True), \
             patch.object(sb_mod, "ALLOW_INSECURE_REMOTE_SANDBOX_HTTP", False), \
             patch.object(sb_mod, "REMOTE_SANDBOX_API_KEY", "a" * 24):
            self.assertIsNotNone(sb_mod._validate_remote_url("http://insecure.example.com/run"))
            self.assertIsNone(sb_mod._validate_remote_url("https://secure.example.com/run"))
            self.assertIsNotNone(sb_mod._validate_remote_url("ftp://bad.example.com/run"))

        health_resp = MagicMock()
        health_resp.status_code = 200
        health_resp.json.return_value = {"status": "ok", "isolated": True, "network_disabled": True, "languages": ["python"]}
        fake_resp = MagicMock()
        fake_resp.raise_for_status.return_value = None
        fake_resp.iter_content.return_value = [b"A" * 4096] * 30  # > 64 KB cap
        with patch.object(sb_mod, "SANDBOX_MODE", "remote"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_URL", "https://sandbox.example.com/run"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_API_KEY", "a" * 24), \
             patch("app.sandbox.requests.get", return_value=health_resp), \
             patch("app.sandbox.requests.post", return_value=fake_resp):
            sb_mod.reset_remote_probe_cache()
            res = sb_mod.execute_python("print(1)")
            self.assertEqual(res["status"], "Error")
            self.assertEqual(res.get("http_status"), 503)
            self.assertIn("exceeded maximum allowed size", res["stderr"].lower())

    # ── 7. Bounded in-memory rate-limit & quota stores ──────────────────────
    def test_in_memory_bounds_eviction(self) -> None:
        with patch.object(mw_mod, "MAX_RATE_LIMIT_KEYS", 5):
            now = time.time()
            for i in range(12):
                mw_mod._buckets[f"api:10.0.0.{i}"] = mw_mod.deque([now])
            mw_mod._last_prune_ts = 0.0
            mw_mod._prune_buckets(now)
            self.assertLessEqual(len(mw_mod._buckets), 5)

        q = UserAIQuota(max_requests=5, max_tokens=1000)
        q.MAX_TRACKED_USERS = 4
        for i in range(10):
            q.record(f"u-{i}", 10)
        self.assertLessEqual(len(q._usage), 4)

    # ── 8. Shared multi-instance rate limiting (fail-closed) ────────────────
    def test_shared_rate_limit_across_instances_and_fail_closed(self) -> None:
        shared_path = Path(tempfile.gettempdir()) / "codementor_rl_shared.db"
        shared_path.unlink(missing_ok=True)
        try:
            db1 = LocalDatabase(db_path=shared_path)
            db2 = LocalDatabase(db_path=shared_path)

            # Instance 1 consumes 2 slots; Instance 2 sees count=2 and blocks the 3rd
            self.assertTrue(db1.check_and_increment_rate_limit("api:203.0.113.7", limit=2, window_seconds=60))
            self.assertTrue(db1.check_and_increment_rate_limit("api:203.0.113.7", limit=2, window_seconds=60))
            self.assertFalse(db2.check_and_increment_rate_limit("api:203.0.113.7", limit=2, window_seconds=60))

            # Store outage fails closed with 503 (never silently allows unlimited traffic)
            broken_store = MagicMock()
            broken_store.check_and_increment_rate_limit.side_effect = RuntimeError("db down")
            orig = mw_mod._RATE_LIMIT_STORE
            mw_mod.configure_rate_limit_store(broken_store)
            try:
                r = self.client.post("/api/quiz/generate", json={"topic": "Arrays", "difficulty": "Beginner", "count": 3})
                self.assertEqual(r.status_code, 503)
            finally:
                mw_mod.configure_rate_limit_store(orig)
        finally:
            shared_path.unlink(missing_ok=True)

    # ── 9. Separate public liveness & readiness probes ──────────────────────
    def test_liveness_and_readiness_endpoints(self) -> None:
        live = self.client.get("/api/health/live")
        self.assertEqual(live.status_code, 200)
        self.assertEqual(live.json(), {"status": "ok"})

        ready = self.client.get("/api/health/ready")
        self.assertEqual(ready.status_code, 200)
        self.assertEqual(ready.json()["status"], "ready")
        self.assertEqual(ready.json()["checks"]["database"], "ok")

        # Readiness returns 503 when isolation is required but unavailable
        from app import main as main_mod
        with patch.object(main_mod, "REQUIRE_ISOLATED_SANDBOX", True):
            not_ready = self.client.get("/api/health/ready")
            self.assertEqual(not_ready.status_code, 503)
            self.assertEqual(not_ready.json()["status"], "not_ready")
            self.assertEqual(not_ready.json()["checks"]["sandbox"], "not_isolated")

    # ── 10. Controlled seeding & AI history failure resilience ──────────────
    def test_supabase_seed_on_init_disabled_skips_writes(self) -> None:
        from app import db_supabase as db_supa

        writes = []

        def fake_req(method, url, params=None, json=None, headers=None, timeout=None):
            if method == "POST" and not url.endswith("/rpc/check_security_deps"):
                writes.append(url)
            resp = MagicMock()
            resp.status_code = 200
            if url.endswith("/rpc/check_security_deps"):
                payload = {
                    "increment_rate_limit": True,
                    "delete_user_and_invalidate": True,
                    "consume_once": True,
                    "release_consumed": True,
                    "record_ai_quota_usage": True,
                    "reserve_ai_quota": True,
                    "add_ai_quota_tokens": True,
                }
                resp.text = str(payload)
                resp.json.return_value = payload
            else:
                resp.text = "[]"
                resp.json.return_value = []
            return resp

        with patch.object(db_supa.requests.Session, "request", side_effect=fake_req):
            sdb = db_supa.SupabaseDatabase(
                url="https://example.supabase.co",
                service_key="svc-test",
                seed_on_init=False,
            )
            self.assertEqual(writes, [], "Cold start must not run problem upserts when seed_on_init=False")
            self.assertFalse(sdb.seed_status["ok"])
            self.assertIn("incomplete", sdb.seed_status["error"].lower())

    def test_ai_assistant_and_stream_survive_history_write_failure(self) -> None:
        from app import main as main_mod

        su = self.client.post(
            "/api/auth/signup",
            json={"full_name": "Hist Fail", "email": "histfail@test.dev", "password": "StrongPass123!"},
        )
        self.assertEqual(su.status_code, 200)
        hdr = {"Authorization": f"Bearer {su.json()['token']}"}
        try:
            with patch.object(main_mod.db, "record_ai_history", side_effect=RuntimeError("db write failed")):
                r = self.client.post(
                    "/api/assistant",
                    headers=hdr,
                    json={"mode": "explain", "code": "x = 1", "level": "beginner"},
                )
                self.assertEqual(r.status_code, 200)
                self.assertFalse(r.json()["history_saved"])
                self.assertIn("history_warning", r.json())

                rs = self.client.post(
                    "/api/assistant/stream",
                    headers=hdr,
                    json={"mode": "explain", "code": "y = 2", "level": "beginner"},
                )
                self.assertEqual(rs.status_code, 200)
                done_evts = [
                    json.loads(line[6:])["result"]
                    for line in rs.text.splitlines()
                    if line.startswith("data: ") and '"type": "done"' in line
                ]
                self.assertEqual(len(done_evts), 1)
                self.assertFalse(done_evts[0]["history_saved"])
        finally:
            self.client.delete("/api/auth/account", headers=hdr)

    # ── 11. Security schema check, revocation outage 503, remote handshake ──
    def test_supabase_security_deps_and_atomic_delete(self) -> None:
        from app import db_supabase as db_supa

        # Missing security table rate_limit_counters must fail health_check
        def fake_missing_sec(method, url, params=None, json=None, headers=None, timeout=None):
            table = url.split("/rest/v1/")[-1]
            resp = MagicMock()
            if table == "rate_limit_counters":
                resp.status_code = 404
                resp.text = '{"message":"not found"}'
            elif table == "rpc/check_security_deps":
                resp.status_code = 200
                resp.text = '{"increment_rate_limit":true,"delete_user_and_invalidate":true}'
                resp.json.return_value = {"increment_rate_limit": True, "delete_user_and_invalidate": True}
            else:
                resp.status_code = 200
                resp.text = "[]"
                resp.json.return_value = []
            return resp

        with patch.object(db_supa.requests.Session, "request", side_effect=fake_missing_sec):
            with self.assertRaises(RuntimeError) as ctx:
                db_supa.SupabaseDatabase(url="https://example.supabase.co", service_key="svc-test", seed_on_init=False)
            self.assertIn("rate_limit_counters", str(ctx.exception))

        # Full schema (13 tables + RPCs) succeeds and uses atomic delete_user_and_invalidate
        rpc_calls = []

        def fake_full(method, url, params=None, json=None, headers=None, timeout=None):
            table = url.split("/rest/v1/")[-1]
            if table.startswith("rpc/"):
                rpc_calls.append(table)
            resp = MagicMock()
            resp.status_code = 200
            if table == "rpc/check_security_deps":
                payload = {
                    "increment_rate_limit": True,
                    "delete_user_and_invalidate": True,
                    "consume_once": True,
                    "release_consumed": True,
                    "record_ai_quota_usage": True,
                    "reserve_ai_quota": True,
                    "add_ai_quota_tokens": True,
                }
                resp.text = str(payload)
                resp.json.return_value = payload
            elif table == "problems":
                rows = [{"id": p["id"]} for p in DSA_PROBLEMS]
                resp.text = "[]"
                resp.json.return_value = rows
            else:
                resp.text = "true"
                resp.json.return_value = True
            return resp

        with patch.object(db_supa.requests.Session, "request", side_effect=fake_full):
            sdb = db_supa.SupabaseDatabase(url="https://example.supabase.co", service_key="svc-test", seed_on_init=False)
            self.assertEqual(sdb.last_health["checked_tables"], 13)
            self.assertTrue(sdb.seed_status["ok"])
            sdb.delete_user("user-uuid-1")
            self.assertIn("rpc/delete_user_and_invalidate", rpc_calls)

    def test_revocation_store_outage_returns_503_not_401(self) -> None:
        tok = auth_mod.create_token("u-outage", "o@test.dev")
        hdr = {"Authorization": f"Bearer {tok}"}
        broken = MagicMock()
        broken.is_jti_revoked.side_effect = RuntimeError("postgres offline")
        orig = auth_mod._REVOCATION_STORE
        auth_mod.configure_revocation_store(broken)
        try:
            r = self.client.get("/api/auth/me", headers=hdr)
            self.assertEqual(r.status_code, 503)
        finally:
            auth_mod.configure_revocation_store(orig)

    def test_remote_sandbox_authenticated_handshake_states(self) -> None:
        sb_mod.reset_remote_probe_cache()
        # 1. Production requires REMOTE_SANDBOX_API_KEY
        with patch.object(sb_mod, "IS_PRODUCTION", True), \
             patch.object(sb_mod, "REMOTE_SANDBOX_URL", "https://sandbox.example.com/run"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_API_KEY", ""):
            self.assertIsNotNone(sb_mod._validate_remote_url("https://sandbox.example.com/run"))

        # 2. Reachable but unverified (missing isolated/network_disabled flags)
        unverified_resp = MagicMock()
        unverified_resp.status_code = 200
        unverified_resp.json.return_value = {"status": "ok", "isolated": False, "network_disabled": False, "languages": ["python"]}
        with patch.object(sb_mod, "SANDBOX_MODE", "remote"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_URL", "https://sandbox.example.com/run"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_API_KEY", "a" * 24), \
             patch("app.sandbox.requests.get", return_value=unverified_resp):
            sb_mod.reset_remote_probe_cache()
            info = sb_mod.get_sandbox_info()
            self.assertEqual(info["mode"], "remote-unverified")
            self.assertTrue(info["configured"])
            self.assertTrue(info["reachable"])
            self.assertFalse(info["is_hard_isolated"])

        # 3. Reachable + auth rejected (401)
        auth_fail_resp = MagicMock()
        auth_fail_resp.status_code = 401
        with patch.object(sb_mod, "SANDBOX_MODE", "remote"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_URL", "https://sandbox.example.com/run"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_API_KEY", "a" * 24), \
             patch("app.sandbox.requests.get", return_value=auth_fail_resp):
            sb_mod.reset_remote_probe_cache()
            info = sb_mod.get_sandbox_info()
            self.assertEqual(info["mode"], "remote-unverified")
            self.assertFalse(info["is_hard_isolated"])

        # 4. Unreachable (timeout)
        with patch.object(sb_mod, "SANDBOX_MODE", "remote"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_URL", "https://sandbox.example.com/run"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_API_KEY", "a" * 24), \
             patch("app.sandbox.requests.get", side_effect=TimeoutError("timed out")):
            sb_mod.reset_remote_probe_cache()
            info = sb_mod.get_sandbox_info()
            self.assertEqual(info["mode"], "remote-unreachable")
            self.assertTrue(info["configured"])
            self.assertFalse(info["reachable"])
            self.assertFalse(info["is_hard_isolated"])

        # 5. Authenticated handshake + valid isolation capabilities -> verified!
        ok_resp = MagicMock()
        ok_resp.status_code = 200
        ok_resp.json.return_value = {"status": "ok", "isolated": True, "network_disabled": True, "languages": ["python"]}
        with patch.object(sb_mod, "SANDBOX_MODE", "remote"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_URL", "https://sandbox.example.com/run"), \
             patch.object(sb_mod, "REMOTE_SANDBOX_API_KEY", "a" * 24), \
             patch("app.sandbox.requests.get", return_value=ok_resp) as mock_get:
            sb_mod.reset_remote_probe_cache()
            info = sb_mod.get_sandbox_info()
            self.assertEqual(info["mode"], "remote")
            self.assertTrue(info["is_hard_isolated"])
            sent_headers = mock_get.call_args.kwargs.get("headers", {})
            self.assertIn("Authorization", sent_headers)


if __name__ == "__main__":
    unittest.main()
