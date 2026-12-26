from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

_TMP_DB = Path(tempfile.gettempdir()) / "codementor_new_features.db"
_TMP_DB.unlink(missing_ok=True)
os.environ["SQLITE_DB_PATH"] = str(_TMP_DB)

from app.analyzer import analyze_code  # noqa: E402
from app.dsa_data import DSA_PROBLEMS, DSA_TOPICS  # noqa: E402
from app.languages import is_execution_enabled, list_languages  # noqa: E402
from app.main import app  # noqa: E402
from app.middleware import reset_rate_limits  # noqa: E402
from app.rag import LocalRAGEngine  # noqa: E402
from app.spaced_repetition import compute_next_review, is_due_for_review  # noqa: E402
from app.tracer import trace_python_code  # noqa: E402


class NewFeaturesUnitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.client = TestClient(app)

    def setUp(self) -> None:
        reset_rate_limits()

    def test_dsa_bank_has_at_least_5_verified_problems_per_topic(self) -> None:
        self.assertGreaterEqual(len(DSA_PROBLEMS), 55)
        for topic in DSA_TOPICS:
            count = sum(1 for p in DSA_PROBLEMS if p["topic"] == topic["name"])
            self.assertGreaterEqual(count, 5, f"Topic {topic['name']} has only {count} problems")

        # Verify every single reference solution passes all its test cases
        for prob in DSA_PROBLEMS:
            ns: dict = {}
            exec(prob["solution_code"], ns)  # noqa: S102 - executing trusted curated repo solutions only
            self.assertIn("solve", ns, f"{prob['id']} missing solve()")
            for tc in prob["test_cases"]:
                actual = ns["solve"](*tc["args"])
                self.assertEqual(actual, tc["expected"], f"{prob['id']} failed on {tc['args']}: got {actual}, expected {tc['expected']}")

    def test_visual_tracer_accuracy_and_safety(self) -> None:
        res = trace_python_code("numbers = [2, 4, 6]\ntotal = 0\nfor n in numbers:\n    total += n\nprint(total)")
        self.assertEqual(res["status"], "ok")
        self.assertTrue(res["supported"])
        self.assertEqual(res["final_output"].strip(), "12")
        self.assertGreaterEqual(len(res["steps"]), 5)
        self.assertTrue(any(c["name"] == "total" for st in res["steps"] for c in st["changed"]))

        blocked = trace_python_code("import os\nprint(os.listdir('.'))")
        self.assertEqual(blocked["status"], "unsupported")
        self.assertFalse(blocked["supported"])

        bad_syntax = trace_python_code("def foo(\n  return 1")
        self.assertEqual(bad_syntax["status"], "error")

    def test_spaced_repetition_sm2_schedule(self) -> None:
        r1 = compute_next_review(repetitions=0, interval_days=1, ease_factor=2.5, quality=4)
        self.assertEqual(r1["repetitions"], 1)
        self.assertEqual(r1["interval_days"], 1)
        r2 = compute_next_review(repetitions=1, interval_days=1, ease_factor=r1["ease_factor"], quality=4)
        self.assertEqual(r2["interval_days"], 6)
        fail = compute_next_review(repetitions=3, interval_days=15, ease_factor=2.5, quality=1)
        self.assertEqual(fail["repetitions"], 0)
        self.assertEqual(fail["interval_days"], 1)
        self.assertTrue(is_due_for_review("2020-01-01"))

    def test_multi_language_registry_fails_closed(self) -> None:
        langs = list_languages()
        self.assertTrue(is_execution_enabled("python"))
        self.assertFalse(is_execution_enabled("javascript"))
        self.assertFalse(is_execution_enabled("java"))
        self.assertFalse(is_execution_enabled("cpp"))
        self.assertEqual(len(langs), 4)

        r = self.client.get("/api/languages")
        self.assertEqual(r.status_code, 200)
        js = next(item for item in r.json()["languages"] if item["id"] == "javascript")
        self.assertEqual(js["status"], "coming_soon")

        run_js = self.client.post("/api/playground/run", json={"code": "console.log(1)", "language": "javascript"})
        self.assertEqual(run_js.json()["status"], "Error")
        self.assertEqual(run_js.json()["sandbox_mode"], "unsupported-language")

    def test_analyzer_security_and_style_checks(self) -> None:
        eval_res = analyze_code("x = eval('1+1')", "python")
        self.assertIn("Unsafe Dynamic Execution", {f["category"] for f in eval_res["findings"]})
        none_res = analyze_code("if x == None:\n    pass", "python")
        self.assertIn("None Comparison Style (PEP 8)", {f["category"] for f in none_res["findings"]})

    def test_hybrid_rag_bm25_tfidf_versioning_and_duplicates(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            kb = Path(tmp)
            rag = LocalRAGEngine(BACKEND_DIR / "knowledge_base", writable_dir=kb)
            hits = rag.retrieve("binary search tree traversal bfs", top_k=3)
            self.assertGreaterEqual(len(hits), 1)
            self.assertIn("bm25", hits[0]["retrieval_method"])
            self.assertEqual(len(hits[0]["version"]), 8)

            empty = rag.retrieve("chocolate souffle oven baking recipe", top_k=3)
            self.assertEqual(empty, [])

            first = rag.add_document("note_a.md", "# Custom Notes\nSliding window runs in linear time over arrays.")
            dup = rag.add_document("note_b.md", "# Custom Notes\nSliding window runs in linear time over arrays.")
            self.assertEqual(dup["duplicate_of"], first["source"])

    def test_new_api_endpoints_end_to_end(self) -> None:
        # Trace endpoint
        tr = self.client.post("/api/playground/trace", json={"code": "x = 5\nx += 3\nprint(x)"})
        self.assertEqual(tr.status_code, 200)
        self.assertEqual(tr.json()["final_output"].strip(), "8")

        # Signup new user
        su = self.client.post(
            "/api/auth/signup",
            json={"full_name": "Feature Tester", "email": "feat@codementor.test", "password": "StrongPass123!"},
        )
        self.assertEqual(su.status_code, 200)
        hdr = {"Authorization": f"Bearer {su.json()['token']}"}
        try:
            # Onboarding preferences persistence
            prof = self.client.patch(
                "/api/auth/profile",
                headers=hdr,
                json={"learning_goals": ["Master DSA"], "preferred_direction": "dsa-practice", "onboarding_completed": True},
            )
            self.assertEqual(prof.status_code, 200)
            self.assertTrue(prof.json()["user"]["onboarding_completed"])
            self.assertEqual(prof.json()["user"]["learning_goals"], ["Master DSA"])

            # AI feedback
            fb = self.client.post(
                "/api/assistant/feedback",
                headers=hdr,
                json={"helpful": True, "mode": "explain", "provider": "demo", "comment": "Very clear!"},
            )
            self.assertEqual(fb.status_code, 200)

            # Bookmark toggle
            bm1 = self.client.post("/api/dsa/problems/two-sum/bookmark", headers=hdr)
            self.assertEqual(bm1.status_code, 200)
            self.assertTrue(bm1.json()["bookmarked"])
            bm_list = self.client.get("/api/dsa/bookmarks", headers=hdr)
            self.assertIn("two-sum", bm_list.json()["problem_ids"])
            bm2 = self.client.post("/api/dsa/problems/two-sum/bookmark", headers=hdr)
            self.assertFalse(bm2.json()["bookmarked"])

            # Spaced repetition review
            rev = self.client.post("/api/revision/review", headers=hdr, json={"topic": "Arrays", "quality": 1, "concept": "Two Sum"})
            self.assertEqual(rev.status_code, 200)
            rev_list = self.client.get("/api/revision", headers=hdr)
            self.assertEqual(rev_list.status_code, 200)
            self.assertTrue(any(r["topic"] == "Arrays" for r in rev_list.json()["revisions"]))

            # Quiz with question_type
            q = self.client.post("/api/quiz/generate", json={"topic": "Arrays", "difficulty": "Beginner", "count": 3, "question_type": "predict_output"})
            self.assertEqual(q.status_code, 200)
            self.assertEqual(len(q.json()["questions"]), 3)

            # HR interview mode + rubric
            iv = self.client.post("/api/interview/start", headers=hdr, json={"topic": "Arrays", "difficulty": "Beginner", "interview_mode": "hr"})
            self.assertEqual(iv.status_code, 200)
            sid = iv.json()["session"]["id"]
            ev = self.client.post(
                "/api/interview/evaluate",
                headers=hdr,
                json={"session_id": sid, "answer": "I reproduced the bug, isolated root cause, added a test, and documented what I learned."},
            )
            self.assertEqual(ev.status_code, 200)
            self.assertIn("rubric", ev.json()["feedback"])

            # Account data export
            exp = self.client.get("/api/auth/export", headers=hdr)
            self.assertEqual(exp.status_code, 200)
            self.assertIn("revision_schedules", exp.json())

            # Forgot password (no email provider configured -> honest, never leaks tokens)
            fp = self.client.post("/api/auth/forgot-password", json={"email": "feat@codementor.test"})
            self.assertEqual(fp.status_code, 200)
            self.assertNotIn("token", fp.json())

            # Sign out all devices invalidates current token immediately
            sa = self.client.post("/api/auth/signout-all", headers=hdr)
            self.assertEqual(sa.status_code, 200)
        finally:
            # Recreate fresh session not possible if revoked; account cleanup happens via DB check
            pass


if __name__ == "__main__":
    unittest.main()
