from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

_TMP_DB = Path(tempfile.gettempdir()) / "codementor_unittest.db"
_TMP_DB.unlink(missing_ok=True)
os.environ["SQLITE_DB_PATH"] = str(_TMP_DB)

from app.dsa_data import DSA_PROBLEMS  # noqa: E402
from app.main import app  # noqa: E402
from app.middleware import reset_rate_limits  # noqa: E402


class CodeMentorAPITest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.client = TestClient(app)

    def setUp(self) -> None:
        reset_rate_limits()

    def test_topic_counts_match_available_problems(self) -> None:
        problems = self.client.get("/api/dsa/problems").json()["problems"]
        topics = self.client.get("/api/dsa/topics").json()["topics"]
        for topic in topics:
            self.assertEqual(topic["problem_count"], sum(p["topic"] == topic["name"] for p in problems))

    def test_similar_and_search_results_only_include_available_problems(self) -> None:
        by_title = {p["title"]: p["id"] for p in DSA_PROBLEMS}
        source_id = by_title["Two Sum"]
        available = {source_id, by_title["Binary Search"], by_title["Valid Anagram"]}
        with patch("app.main.db.list_problem_ids", return_value=available):
            response = self.client.get(f"/api/dsa/problems/{source_id}")
            self.assertEqual(response.status_code, 200)
            similar = response.json()["similar_problems"]
            self.assertTrue(similar)
            for problem in similar:
                self.assertIn(problem["id"], available)
                self.assertNotEqual(problem["id"], source_id)
                self.assertEqual(self.client.get(f"/api/dsa/problems/{problem['id']}").status_code, 200)

            search = self.client.get("/api/dsa/search", params={"q": "Two Sum", "top_k": 20})
            self.assertEqual(search.status_code, 200)
            self.assertTrue(search.json()["results"])
            self.assertTrue(all(p["id"] in available for p in search.json()["results"]))

        with patch("app.main.db.list_problem_ids", return_value=set()):
            response = self.client.get(f"/api/dsa/problems/{source_id}")
            self.assertEqual(response.json()["similar_problems"], [])

    def test_health_and_security_headers(self) -> None:
        r = self.client.get("/api/health")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["language_support"], ["python"])
        self.assertEqual(body["db_provider"], "sqlite")
        self.assertEqual(r.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(r.headers.get("x-frame-options"), "DENY")

    def test_auth_lifecycle(self) -> None:
        r = self.client.post(
            "/api/auth/signup",
            json={
                "full_name": "Unit Tester",
                "email": "unit@codementor.test",
                "password": "StrongPass123!",
                "skill_level": "Intermediate",
            },
        )
        self.assertEqual(r.status_code, 200)
        token = r.json()["token"]
        self.assertNotIn("password_hash", r.json()["user"])
        hdr = {"Authorization": f"Bearer {token}"}

        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)
        self.assertEqual(self.client.get("/api/auth/me", headers=hdr).status_code, 200)

        p = self.client.patch("/api/auth/profile", headers=hdr, json={"goal": "Ace Python"})
        self.assertEqual(p.status_code, 200)
        self.assertEqual(p.json()["user"]["goal"], "Ace Python")

        self.assertEqual(self.client.delete("/api/auth/account", headers=hdr).status_code, 200)

    def test_assistant_review_and_streaming(self) -> None:
        r = self.client.post(
            "/api/assistant",
            json={"mode": "review", "code": "def f(a=[]):\n    a.append(1)\n    return a\n", "level": "beginner"},
        )
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(len(body["tutor_steps"]), 7)
        self.assertGreater(body["usage"]["total_tokens"], 0)

        rs = self.client.post(
            "/api/assistant/stream",
            json={"mode": "explain", "code": "print(1 + 2)", "level": "beginner"},
        )
        self.assertEqual(rs.status_code, 200)
        types = {
            json.loads(line[6:])["type"]
            for line in rs.text.splitlines()
            if line.startswith("data: ")
        }
        self.assertTrue({"status", "trace", "delta", "done"}.issubset(types))

    def test_sandbox_stdin_and_guards(self) -> None:
        ok = self.client.post(
            "/api/playground/run",
            json={"code": "name = input()\nprint('Hi', name)", "stdin": "Dev"},
        )
        self.assertEqual(ok.json()["status"], "Passed")
        self.assertIn("Hi Dev", ok.json()["stdout"])

        blocked = self.client.post("/api/playground/run", json={"code": "import os\nprint(1)"})
        self.assertEqual(blocked.json()["status"], "Error")
        self.assertIn("Blocked", blocked.json()["stderr"])

    def test_all_11_topics_and_15_solutions(self) -> None:
        topics = self.client.get("/api/dsa/topics").json()["topics"]
        self.assertEqual(len(topics), 11)
        for prob in DSA_PROBLEMS:
            r = self.client.post(
                "/api/playground/run",
                json={"code": prob["solution_code"], "problem_id": prob["id"]},
            )
            self.assertEqual(r.json()["status"], "Passed", f"Failed: {prob['id']}")

    def test_quiz_interview_roadmap_snippets_feedback_report(self) -> None:
        su = self.client.post(
            "/api/auth/signup",
            json={"full_name": "Flow Tester", "email": "flow@codementor.test", "password": "StrongPass123!"},
        )
        self.assertEqual(su.status_code, 200)
        hdr = {"Authorization": f"Bearer {su.json()['token']}"}
        try:
            q = self.client.post("/api/quiz/generate", json={"topic": "Sorting", "difficulty": "Beginner", "count": 4})
            self.assertEqual(q.status_code, 200)
            self.assertEqual(len(q.json()["questions"]), 4)

            iv = self.client.post("/api/interview/start", headers=hdr, json={"topic": "Arrays", "difficulty": "Beginner"})
            self.assertEqual(iv.status_code, 200)
            sid = iv.json()["session"]["id"]
            ev = self.client.post(
                "/api/interview/evaluate",
                headers=hdr,
                json={"session_id": sid, "answer": "Use a dictionary hash map to store seen values for O(n) complement lookup."},
            )
            self.assertEqual(ev.status_code, 200)
            self.assertGreaterEqual(ev.json()["score"], 50)

            rm = self.client.get("/api/roadmap?level=Beginner", headers=hdr)
            self.assertEqual(len(rm.json()["steps"]), 11)

            sn = self.client.post("/api/snippets", headers=hdr, json={"title": "Test", "code": "print(1)", "topic": "Arrays"})
            self.assertEqual(sn.status_code, 200)
            sn_id = sn.json()["snippet"]["id"]
            self.assertEqual(self.client.patch(f"/api/snippets/{sn_id}/favorite", headers=hdr).json()["snippet"]["is_favorite"], True)
            self.assertEqual(self.client.delete(f"/api/snippets/{sn_id}", headers=hdr).status_code, 200)

            fb = self.client.post("/api/feedback", headers=hdr, json={"category": "suggestion", "rating": 5, "message": "Great!"})
            self.assertEqual(fb.status_code, 200)

            rep = self.client.get("/api/reports/progress?format=markdown", headers=hdr)
            self.assertEqual(rep.status_code, 200)
            self.assertIn("CodeMentor AI", rep.text)
        finally:
            self.client.delete("/api/auth/account", headers=hdr)


if __name__ == "__main__":
    unittest.main()
