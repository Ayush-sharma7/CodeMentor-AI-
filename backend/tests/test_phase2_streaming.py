from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402

from app import auth as auth_mod  # noqa: E402
from app import main as main_mod  # noqa: E402
from app.ai_guards import response_cache, user_quota  # noqa: E402
from app.db import LocalDatabase  # noqa: E402


def _make_chunk(text: str, prompt_tokens: int | None = None, completion_tokens: int | None = None, total_tokens: int | None = None):
    meta = None
    if prompt_tokens is not None and completion_tokens is not None:
        meta = SimpleNamespace(
            prompt_token_count=prompt_tokens,
            candidates_token_count=completion_tokens,
            total_token_count=total_tokens if total_tokens is not None else prompt_tokens + completion_tokens,
        )
    return SimpleNamespace(text=text, usage_metadata=meta)


def _parse_sse(raw_events: list[str]) -> list[dict]:
    out = []
    for ev in raw_events:
        line = ev.strip()
        if line.startswith("data: "):
            out.append(json.loads(line[6:]))
    return out


class Phase2StreamingTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self._tmpdir.name) / "phase2_stream.db"
        self.orig_db = main_mod.db
        self.orig_store = auth_mod._REVOCATION_STORE
        self.test_db = LocalDatabase(db_path=self.db_path)
        main_mod.db = self.test_db
        auth_mod.configure_revocation_store(self.test_db)
        auth_mod.reset_revocations(clear_store=True)
        user_quota.configure_store(self.test_db)
        user_quota.reset()
        response_cache.clear()
        self.client = TestClient(main_mod.app)

    def tearDown(self) -> None:
        main_mod.db = self.orig_db
        auth_mod.configure_revocation_store(self.orig_store)
        user_quota.configure_store(self.orig_db)
        user_quota.reset()
        response_cache.clear()
        auth_mod.reset_revocations(clear_store=False)
        self._tmpdir.cleanup()

    def _signup(self, email: str) -> tuple[str, dict]:
        resp = self.client.post(
            "/api/auth/signup",
            json={
                "full_name": "Stream Tester",
                "email": email,
                "password": "StrongPassword123!",
                "skill_level": "Beginner",
            },
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        return data["user"]["id"], {"Authorization": f"Bearer {data['token']}"}

    def test_stream_run_streams_prose_incrementally_and_strips_sentinel_split_across_chunks(self) -> None:
        chunks = [
            _make_chunk("First check your loop bounds. ", 50, 10, 60),
            _make_chunk("Then update left to mid + 1.\n\n<<<META", 50, 20, 70),
            _make_chunk('DATA_JSON>>>\n{"mentor_note":"Good catch!","hints":["H1","H2"],', 50, 35, 85),
            _make_chunk('"optimized_complexity":{"time":"O(log n)","space":"O(1)"},"improved_code":"left = mid + 1"}', 50, 60, 110),
        ]

        with patch.object(main_mod.ai_engine, "use_gemini", True), \
             patch.object(main_mod.ai_engine, "_stream_gemini", return_value=iter(chunks)):
            raw_events = list(
                main_mod.ai_engine.stream_run(
                    mode="debug",
                    code="left = mid",
                    level="beginner",
                )
            )

        events = _parse_sse(raw_events)
        deltas = [e["text"] for e in events if e["type"] == "delta"]
        combined_delta = "".join(deltas)

        self.assertGreaterEqual(len(deltas), 2, "Expected incremental delta chunks.")
        self.assertIn("First check your loop bounds.", combined_delta)
        self.assertIn("Then update left to mid + 1.", combined_delta)
        self.assertNotIn("<<<METADATA_JSON>>>", combined_delta)
        self.assertNotIn("<<<META", combined_delta)
        self.assertNotIn("mentor_note", combined_delta)

        done_evts = [e for e in events if e["type"] == "done"]
        self.assertEqual(len(done_evts), 1)
        result = done_evts[0]["result"]
        self.assertEqual(result["provider"], "gemini")
        self.assertFalse(result["ai_unavailable"])
        self.assertEqual(result["mentor_note"], "Good catch!")
        self.assertEqual(result["hints"], ["H1", "H2"])
        self.assertEqual(result["improved_code"], "left = mid + 1")
        self.assertEqual(result["optimized_complexity"], {"time": "O(log n)", "space": "O(1)"})
        self.assertEqual(result["usage"]["total_tokens"], 110)
        self.assertFalse(result["usage"]["estimated"])

    def test_stream_run_buffers_silently_when_gemini_ignores_delimiter_and_returns_raw_json(self) -> None:
        chunks = [
            _make_chunk('{"summary": "Use a hashmap for O(n) lookup.", ', 20, 15, 35),
            _make_chunk('"mentor_note": "Trade space for time.", "hints": ["Store seen values"], ', 20, 28, 48),
            _make_chunk('"optimized_complexity": {"time": "O(n)", "space": "O(n)"}, "improved_code": "seen = {}"}', 20, 40, 60),
        ]

        with patch.object(main_mod.ai_engine, "use_gemini", True), \
             patch.object(main_mod.ai_engine, "_stream_gemini", return_value=iter(chunks)):
            raw_events = list(main_mod.ai_engine.stream_run(mode="optimize", code="for i in a: pass", level="beginner"))

        events = _parse_sse(raw_events)
        combined_delta = "".join(e["text"] for e in events if e["type"] == "delta")
        self.assertNotIn('{"summary"', combined_delta)
        self.assertNotIn('"improved_code"', combined_delta)

        result = [e for e in events if e["type"] == "done"][0]["result"]
        self.assertEqual(result["provider"], "gemini")
        self.assertFalse(result["ai_unavailable"])
        self.assertEqual(result["summary"], "Use a hashmap for O(n) lookup.")
        self.assertEqual(result["improved_code"], "seen = {}")
        self.assertEqual(result["usage"]["total_tokens"], 60)

    def test_stream_failure_mid_stream_emits_reset_ai_unavailable_and_never_caches(self) -> None:
        def failing_gen():
            yield _make_chunk("Partial answer started ", 30, 10, 40)
            raise RuntimeError("upstream stream reset")

        code = "def unique_stream_fail(): return 1"
        cache_key = response_cache.make_key("explain", "beginner", code, "")

        with patch.object(main_mod.ai_engine, "use_gemini", True), \
             patch.object(main_mod.ai_engine, "_stream_gemini", return_value=failing_gen()):
            raw_events = list(main_mod.ai_engine.stream_run(mode="explain", code=code, level="beginner"))

        events = _parse_sse(raw_events)
        types = [e["type"] for e in events]
        self.assertIn("reset", types, "Expected reset event to clear partial streamed text before fallback.")
        done_result = [e for e in events if e["type"] == "done"][0]["result"]
        self.assertTrue(done_result["ai_unavailable"])
        self.assertEqual(done_result["provider"], "demo")
        self.assertIsNone(response_cache.get(cache_key), "Failed/partial stream must NEVER be cached.")

    def test_client_disconnect_mid_stream_records_real_tokens_and_does_not_cache_or_save_history(self) -> None:
        user_id, hdr = self._signup("disconnect@test.dev")
        state = {"closed": False, "chunk1_yielded": False}

        def multi_chunk_gen():
            try:
                state["chunk1_yielded"] = True
                yield _make_chunk("First chunk sent before disconnect. ", 80, 45, 125)
                yield _make_chunk("Second chunk never delivered.", 80, 90, 170)
            finally:
                state["closed"] = True

        # Deterministically disconnect right after chunk 1 has been received from Gemini
        async def fake_is_disconnected(self):
            return state["chunk1_yielded"]

        code = "def disconnect_test(x): return x * 2"
        cache_key = response_cache.make_key("explain", "beginner", code, "")

        with patch.object(main_mod.ai_engine, "use_gemini", True), \
             patch.object(main_mod.ai_engine, "_stream_gemini", return_value=multi_chunk_gen()), \
             patch("starlette.requests.Request.is_disconnected", fake_is_disconnected):
            with self.client.stream(
                "POST",
                "/api/assistant/stream",
                headers=hdr,
                json={"mode": "explain", "code": code, "level": "beginner"},
            ) as resp:
                self.assertEqual(resp.status_code, 200)
                _ = resp.read()

        # Verify atomic quota reserved (1 request) AND real tokens (125) were recorded even on disconnect
        today = main_mod._time.strftime("%Y-%m-%d", main_mod._time.gmtime())
        reqs, toks = self.test_db.get_ai_quota_usage(f"user:{user_id}", today)
        self.assertEqual(reqs, 1, "Atomic quota reservation must persist on disconnect.")
        self.assertEqual(toks, 125, f"Real token usage must be recorded on disconnect, got {toks}.")
        self.assertTrue(state["closed"], "Underlying Gemini stream generator must be closed on disconnect.")
        self.assertIsNone(response_cache.get(cache_key), "Interrupted stream must NEVER be cached.")
        self.assertEqual(len(self.test_db.get_ai_history(limit=10, user_id=user_id)), 0, "Interrupted stream must NOT save history.")


if __name__ == "__main__":
    unittest.main()
