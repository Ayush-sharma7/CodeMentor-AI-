import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.ai_engine import AIMentorEngine
from app.db import LocalDatabase


class InterviewRecoveryHttpTests(unittest.TestCase):
    def test_saved_answer_recovers_after_simulated_provider_failure(self):
        from app import main

        answer = "Loop through each character, check its lowercase form against vowels, and join the rest."
        assessment = {
            "criteria": [
                {"index": 0, "rating": 2, "evidence": "Loop through each character", "missing_elements": []},
                {"index": 1, "rating": 2, "evidence": "check its lowercase form against vowels", "missing_elements": []},
                {"index": 2, "rating": 2, "evidence": "join the rest", "missing_elements": []},
            ],
            "strengths": ["Explains filtering and joining."], "mistakes": [],
            "improvements": ["Consider an empty string."],
        }
        engine = AIMentorEngine.__new__(AIMentorEngine)
        engine.use_gemini = True
        with (
            tempfile.TemporaryDirectory() as temp,
            patch.object(main, "ai_engine", engine),
            patch.object(main, "_require_user_id", return_value="test-user"),
            patch.object(main, "_reserve_ai_quota_or_raise", return_value="test"),
            patch.object(main, "_add_ai_quota_tokens_safe"),
            patch.object(main.metrics, "record_ai"),
            patch.object(engine, "_call_gemini", side_effect=[
                (None, None), (None, None), (None, None),
                (json.dumps(assessment), {"total_tokens": 42}),
            ]),
        ):
            db = LocalDatabase(Path(temp) / "interviews.db")
            with patch.object(main, "db", db), TestClient(main.app) as client:
                start = client.post("/api/interview/start", json={
                    "topic": "Strings", "difficulty": "Beginner", "interview_mode": "technical",
                    "question_id": "strings-remove-vowels",
                })
                self.assertEqual(start.status_code, 200)
                self.assertEqual(start.json()["session"]["evaluation_status"], "pending")
                sid = start.json()["session"]["id"]
                failed = client.post("/api/interview/evaluate", json={"session_id": sid, "answer": answer})
                self.assertEqual(failed.status_code, 200)
                self.assertIsNone(failed.json()["score"])
                self.assertEqual(failed.json()["evaluation_status"], "unscored")
                self.assertTrue(failed.json()["ai_unavailable"])
                history_response = client.get("/api/interview/history")
                self.assertEqual(history_response.headers["cache-control"], "no-store")
                history = history_response.json()["history"]
                self.assertEqual(history[0]["id"], sid)
                self.assertIsNone(history[0]["score"])
                self.assertEqual(history[0]["evaluation_status"], "unscored")
                recovered = client.post("/api/interview/retry", json={"session_id": sid})
                self.assertEqual(recovered.status_code, 200)
                self.assertEqual(recovered.json()["score"], 100)
                self.assertEqual(recovered.json()["evaluation_status"], "scored")
                self.assertEqual(recovered.json()["usage"]["total_tokens"], 42)
                self.assertEqual(db.get_interview_session(sid, "test-user")["user_answer"], answer)
                updated = client.get("/api/interview/history").json()["history"][0]
                self.assertEqual(updated["score"], 100)
                self.assertEqual(updated["evaluation_status"], "scored")


if __name__ == "__main__":
    unittest.main()
