from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.ai_engine import AIMentorEngine, _build_code_diff, _detect_nlp_intent  # noqa: E402
from app.analyzer import analyze_code  # noqa: E402
from app.config import KNOWLEDGE_BASE_DIR  # noqa: E402
from app.db import LocalDatabase  # noqa: E402
from app.dsa_data import DSA_PROBLEMS, DSA_TOPICS  # noqa: E402
from app.rag import LocalRAGEngine  # noqa: E402
from app.sandbox import execute_python, run_test_cases  # noqa: E402


class AnalyzerComplexityTests(unittest.TestCase):
    def test_constant_complexity_high_confidence(self) -> None:
        res = analyze_code("x = 1 + 2\ny = x * 3\n")
        self.assertEqual(res["estimated_time_complexity"], "O(1)")
        self.assertEqual(res["complexity_confidence"], "high")
        self.assertFalse(res["complexity_uncertain"])
        self.assertTrue(res["complexity_explanation"])
        self.assertTrue(res["complexity_assumptions"])

    def test_logarithmic_binary_search(self) -> None:
        code = (
            "def bs(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left <= right:\n"
            "        mid = (left + right) // 2\n"
            "        if nums[mid] == target:\n"
            "            return mid\n"
            "        elif nums[mid] < target:\n"
            "            left = mid + 1\n"
            "        else:\n"
            "            right = mid - 1\n"
            "    return -1\n"
        )
        res = analyze_code(code)
        self.assertEqual(res["estimated_time_complexity"], "O(log n)")
        self.assertIn("binary_halving", res["detected_patterns"])

    def test_linear_and_space_complexity(self) -> None:
        code = (
            "def two_sum(nums, target):\n"
            "    seen = {}\n"
            "    for i, x in enumerate(nums):\n"
            "        if target - x in seen:\n"
            "            return [seen[target - x], i]\n"
            "        seen[x] = i\n"
            "    return []\n"
        )
        res = analyze_code(code)
        self.assertEqual(res["estimated_time_complexity"], "O(n)")
        self.assertEqual(res["estimated_space_complexity"], "O(n)")
        self.assertIn("hashmap_or_set", res["detected_patterns"])

    def test_n_log_n_sorting(self) -> None:
        res = analyze_code("def f(nums):\n    return sorted(nums)\n")
        self.assertEqual(res["estimated_time_complexity"], "O(n log n)")
        self.assertIn("sorting", res["detected_patterns"])

    def test_sort_inside_loop_uncertain(self) -> None:
        res = analyze_code("def f(rows):\n    return [sorted(r) for r in rows]\n" + "def g(rows):\n    for r in rows:\n        r.sort()\n")
        self.assertEqual(res["estimated_time_complexity"], "O(n^2 log n)")
        self.assertTrue(res["complexity_uncertain"])
        self.assertEqual(res["complexity_confidence"], "low")

    def test_quadratic_and_cubic_nested_loops(self) -> None:
        quad = "def q(a):\n    for i in a:\n        for j in a:\n            pass\n"
        cubic = "def c(a):\n    for i in a:\n        for j in a:\n            for k in a:\n                pass\n"
        self.assertEqual(analyze_code(quad)["estimated_time_complexity"], "O(n^2)")
        self.assertEqual(analyze_code(cubic)["estimated_time_complexity"], "O(n^3)")
        self.assertTrue(analyze_code(cubic)["complexity_uncertain"])

    def test_recursive_branching_and_memoized(self) -> None:
        fib = "def fib(n):\n    if n <= 1:\n        return n\n    return fib(n-1) + fib(n-2)\n"
        res = analyze_code(fib)
        self.assertEqual(res["estimated_time_complexity"], "O(2^n)")
        self.assertTrue(res["complexity_uncertain"])

        fib_memo = "from functools import lru_cache\n@lru_cache\ndef fib(n):\n    if n <= 1:\n        return n\n    return fib(n-1) + fib(n-2)\n"
        res_m = analyze_code(fib_memo)
        self.assertEqual(res_m["estimated_time_complexity"], "O(n)")
        self.assertIn("memoization", res_m["detected_patterns"])

    def test_syntax_error_reports_unknown(self) -> None:
        res = analyze_code("def broken(:\n    pass\n")
        self.assertEqual(res["estimated_time_complexity"], "Unknown")
        self.assertTrue(res["complexity_uncertain"])
        self.assertIsNotNone(res["syntax_error"])

    def test_constant_range_loop_marked_uncertain(self) -> None:
        res = analyze_code("for i in range(10):\n    print(i)\n")
        self.assertTrue(res["complexity_uncertain"])
        self.assertEqual(res["complexity_confidence"], "low")


class RAGQualityTests(unittest.TestCase):
    def setUp(self) -> None:
        self.rag = LocalRAGEngine(KNOWLEDGE_BASE_DIR)

    def test_retrieves_relevant_guide_with_metadata(self) -> None:
        hits = self.rag.retrieve("dynamic programming memoization overlapping subproblems", top_k=3)
        self.assertGreaterEqual(len(hits), 1)
        self.assertEqual(hits[0]["source"], "dynamic_programming.md")
        self.assertIn(hits[0]["retrieval_method"], ("hybrid-bm25+tfidf", "hybrid-rrf-semantic"))
        self.assertIn("heading_path", hits[0])
        self.assertGreater(hits[0]["char_count"], 0)

    def test_irrelevant_and_empty_queries_return_empty(self) -> None:
        self.assertEqual(self.rag.retrieve(""), [])
        self.assertEqual(self.rag.retrieve("   "), [])
        self.assertEqual(self.rag.retrieve("sourdough bread baking oven temperature recipe"), [])

    def test_long_section_chunking_with_overlap_and_dedup(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            kb = Path(tmp)
            long_body = "\n".join(f"Line {i}: python hash map dictionary lookup complexity explanation." for i in range(60))
            (kb / "guide.md").write_text(f"# Hash Maps\n## Details\n{long_body}\n", encoding="utf-8")
            (kb / "dup.md").write_text(f"# Hash Maps\n## Details\n{long_body}\n", encoding="utf-8")
            rag = LocalRAGEngine(kb)
            self.assertGreaterEqual(len(rag.chunks), 2)
            # Duplicate file chunks should be deduplicated
            contents = [c["content"] for c in rag.chunks]
            self.assertEqual(len(contents), len(set(contents)))
            self.assertIn("Hash Maps > Details", rag.chunks[0]["heading_path"])


class AIEngineHonestyTests(unittest.TestCase):
    def setUp(self) -> None:
        self.rag = LocalRAGEngine(KNOWLEDGE_BASE_DIR)
        self.engine = AIMentorEngine(self.rag)

    def test_rule_based_mixed_intent_detection(self) -> None:
        intent = _detect_nlp_intent("Fix this bug and optimize time complexity with unit test edge cases", "debug")
        self.assertEqual(intent["method"], "rule-based")
        self.assertTrue(intent["mixed_intent"])
        self.assertIn("debug", intent["detected_signals"])
        self.assertIn("optimize", intent["detected_signals"])
        self.assertIn("testcases", intent["detected_signals"])

    def test_fallback_includes_diff_and_unverified_metadata(self) -> None:
        buggy = (
            "def bs(nums, target):\n"
            "    left, right = 0, len(nums) - 1\n"
            "    while left <= right:\n"
            "        mid = (left + right) // 2\n"
            "        if nums[mid] == target:\n"
            "            return mid\n"
            "        elif nums[mid] < target:\n"
            "            left = mid\n"
            "        else:\n"
            "            right = mid\n"
            "    return -1\n"
        )
        res = self.engine.run(mode="debug", code=buggy, level="beginner")
        self.assertEqual(res["provider"], "demo")
        self.assertEqual(res["fix_source"], "heuristic")
        self.assertFalse(res["is_verified"])
        self.assertIn("mid + 1", res["code_diff"])
        self.assertTrue(res["syntax_check"]["valid"])
        self.assertIn("NOT been executed", res["verification_note"])
        self.assertEqual(res["agent_trace"][0]["step"], "Rule-Based Intent Detection")
        self.assertTrue(res["root_cause"])
        self.assertGreaterEqual(len(res["edge_cases"]), 1)

    def test_malformed_gemini_output_falls_back_with_ai_unavailable(self) -> None:
        with patch.object(self.engine, "use_gemini", True), \
             patch.object(self.engine, "_call_gemini", return_value=("not valid json {{{", None)):
            res = self.engine.run(mode="explain", code="x = 1\nprint(x)\n", level="beginner")
        self.assertEqual(res["provider"], "demo")
        self.assertTrue(res["ai_unavailable"])
        self.assertIsNotNone(res["ai_error"])

    def test_code_diff_empty_when_unchanged(self) -> None:
        self.assertEqual(_build_code_diff("x = 1", "x = 1"), "")
        self.assertEqual(_build_code_diff("x = 1", None), "")


class SandboxSafetyTests(unittest.TestCase):
    def test_executes_valid_python_and_stdin(self) -> None:
        res = execute_python("val = input()\nprint('hello', val)", stdin_data="world")
        self.assertEqual(res["status"], "Passed")
        self.assertIn("hello world", res["stdout"])

    def test_handles_syntax_and_runtime_errors(self) -> None:
        syn = execute_python("def x(:\n    pass")
        self.assertEqual(syn["status"], "Error")
        self.assertTrue(syn["error_summary"])

        rt = execute_python("print(1 / 0)")
        self.assertEqual(rt["status"], "Error")
        self.assertIn("ZeroDivisionError", rt["stderr"])

    def test_blocks_disallowed_imports_and_handles_timeout(self) -> None:
        blocked = execute_python("import os\nprint(os.getcwd())")
        self.assertEqual(blocked["status"], "Error")
        self.assertIn("Blocked import", blocked["stderr"])

        # Temporarily shorten timeout so the test completes quickly
        with patch("app.sandbox.SANDBOX_TIMEOUT_SECONDS", 1):
            to = execute_python("while True:\n    pass")
        self.assertEqual(to["status"], "Timeout")
        self.assertTrue(to["timed_out"])

    def test_truncates_excessive_output(self) -> None:
        res = execute_python("for _ in range(5000):\n    print('A' * 50)")
        self.assertIn("truncated", res["stdout"].lower())


class DatabaseAndCurriculumIntegrityTests(unittest.TestCase):
    def test_delete_user_anonymizes_feedback_and_quiz_avg_uses_all_rows(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "integrity.db"
            db = LocalDatabase(db_path=db_path)
            user = db.create_user("alice@example.com", "Alice", "StrongPass123!", "Beginner")
            uid = user["id"]

            # Insert 25 quizzes: first 5 scored 0%, latest 20 scored 100% -> true average MUST be 80.0% (not 100.0%)
            for i in range(25):
                score = 0 if i < 5 else 1
                db.record_quiz_result("Arrays", "Beginner", score, 1, [], user_id=uid)

            summary = db.get_dashboard_summary(user_id=uid)
            self.assertEqual(summary["stats"]["quizzes_completed"], 25)
            self.assertEqual(summary["stats"]["quiz_accuracy"], 80.0)

            db.record_feedback(user_id=uid, category="suggestion", rating=5, message="Helpful app")
            db.delete_user(uid)
            with db._connect() as conn:
                fb_row = conn.execute("SELECT user_id FROM feedback LIMIT 1").fetchone()
                self.assertIsNotNone(fb_row)
                self.assertIsNone(fb_row["user_id"])

    def test_demo_submissions_and_problems_use_canonical_topics_and_pass(self) -> None:
        canonical = {t["name"] for t in DSA_TOPICS}
        with tempfile.TemporaryDirectory() as tmp:
            db = LocalDatabase(db_path=Path(tmp) / "seed.db")
            subs = db.get_recent_submissions(limit=20, user_id="demo-student")
            self.assertGreaterEqual(len(subs), 1)
            for s in subs:
                self.assertIn(s["topic"], canonical, f"Non-canonical demo topic: {s['topic']}")
        for p in DSA_PROBLEMS:
            self.assertIn(p["topic"], canonical)
            res = run_test_cases(p["solution_code"], p["test_cases"])
            self.assertEqual(res["status"], "Passed", f"Reference solution failed: {p['id']}")

    def test_disabled_sandbox_mode_allowed_at_boot_but_fails_closed_at_run(self) -> None:
        from app import config as cfg_mod
        from app import sandbox as sb_mod

        with patch.object(cfg_mod, "IS_PRODUCTION", True), \
             patch.object(cfg_mod, "REQUIRE_PERSISTENT_DB", True), \
             patch.object(cfg_mod, "SUPABASE_CONFIGURED", True), \
             patch.object(cfg_mod, "REQUIRE_ISOLATED_SANDBOX", True), \
             patch.object(cfg_mod, "SANDBOX_MODE", "disabled"), \
             patch.object(cfg_mod, "FRONTEND_ORIGIN_REGEX", None), \
             patch.object(cfg_mod, "AUTH_SECRET", "x" * 40):
            cfg_mod.validate_production_config()

        with patch.object(sb_mod, "SANDBOX_MODE", "disabled"), \
             patch.object(sb_mod, "REQUIRE_ISOLATED_SANDBOX", True), \
             patch.object(sb_mod, "IS_PRODUCTION", True):
            info = sb_mod.get_sandbox_info()
            self.assertEqual(info["mode"], "disabled")
            self.assertFalse(info["is_hard_isolated"])
            res = sb_mod.execute_python("print(123)")
            self.assertEqual(res["status"], "Error")
            self.assertEqual(res["http_status"], 503)
            self.assertFalse(res["is_hard_isolated"])

    def test_update_snippet_and_supabase_health_ttl_cache(self) -> None:
        from unittest.mock import MagicMock

        from app import db_supabase as db_supa

        with tempfile.TemporaryDirectory() as tmp:
            db = LocalDatabase(db_path=Path(tmp) / "snip.db")
            user = db.create_user("bob@example.com", "Bob", "StrongPass123!", "Beginner")
            created = db.create_snippet(user["id"], "Old Title", "x = 1", "Arrays", "note1")
            updated = db.update_snippet(user["id"], created["id"], title="New Title", code="x = 2", notes="note2")
            self.assertIsNotNone(updated)
            self.assertEqual(updated["title"], "New Title")
            self.assertEqual(updated["code"], "x = 2")
            self.assertEqual(updated["notes"], "note2")
            self.assertIsNone(db.update_snippet("other-user", created["id"], title="Hijack"))

        call_count = {"n": 0}

        def fake_req(method, url, params=None, json=None, headers=None, timeout=None):
            call_count["n"] += 1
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
                resp.text = '[{"id":"two-sum"}]'
                resp.json.return_value = [{"id": "two-sum"}]
            return resp

        with patch.object(db_supa.requests.Session, "request", side_effect=fake_req):
            sdb = db_supa.SupabaseDatabase(url="https://example.supabase.co", service_key="svc-test", seed_on_init=False)
            initial_calls = call_count["n"]
            self.assertTrue(sdb.health_check())
            self.assertEqual(call_count["n"], initial_calls)
            self.assertTrue(sdb.health_check(force=True))
            self.assertGreater(call_count["n"], initial_calls)


if __name__ == "__main__":
    unittest.main()
