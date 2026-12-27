import unittest
import json
import tempfile
from pathlib import Path
from unittest.mock import Mock, patch

from app.ai_engine import AIMentorEngine
from app.db import LocalDatabase
from app.interview_scoring_cache import public_feedback, remember_evaluation, saved_evaluations


class InterviewReproducibilityTests(unittest.TestCase):
    def test_recover_reference_uses_only_question(self):
        engine = AIMentorEngine.__new__(AIMentorEngine)
        engine.use_gemini = True
        output = {
            "key_points": ["Explain the base case", "Explain the recursive step"],
            "full_credit_anchors": ["Identify when recursion stops.", "Describe a smaller recursive call."],
            "sample_solution": "Stop at the base case and recurse on a smaller input.",
        }
        engine._call_gemini = Mock(return_value=(json.dumps(output), {"total_tokens": 12}))
        ref, usage = engine.recover_interview_reference("Recursion", "Beginner", "How does recursion terminate?")
        self.assertEqual(ref, output)
        self.assertEqual(usage["total_tokens"], 12)
        self.assertIn("How does recursion terminate?", engine._call_gemini.call_args.args[0])

    def test_saved_unscored_session_can_be_loaded_from_any_page(self):
        with tempfile.TemporaryDirectory() as temp:
            db = LocalDatabase(Path(temp) / "interviews.db")
            session = db.create_interview_session("test-user", "Strings", "Beginner", "Explain vowel removal.")
            db.save_interview_evaluation(
                session["id"], "test-user", "Filter vowels.", None, "Unscored", {"scoring_method": "unscored"},
            )
            db.create_interview_session("test-user", "Arrays", "Beginner", "Explain arrays.")
            row = db.get_interview_session(session["id"], "test-user")
            self.assertEqual(row["user_answer"], "Filter vowels.")
            self.assertIsNone(row["score"])
            self.assertEqual(db.get_interview_history(limit=1, user_id="test-user", offset=1)[0]["id"], session["id"])

    def test_retry_recovers_legacy_answer_and_preserves_reference(self):
        from app import main

        with tempfile.TemporaryDirectory() as temp:
            db = LocalDatabase(Path(temp) / "interviews.db")
            session = db.create_interview_session("test-user", "Strings", "Beginner", "Explain vowel removal.")
            db.save_interview_evaluation(session["id"], "test-user", "Filter vowels.", None, "Unscored", {})
            reference = {"key_points": ["Filter vowels", "Join characters"], "sample_solution": "Filter and join."}
            engine = Mock()
            engine.recover_interview_reference.return_value = (reference, {"total_tokens": 10})
            engine.evaluate_interview_answer.return_value = {
                "score": 100, "verdict": "Strong", "scoring_method": "ai_criteria",
                "provider": "gemini", "usage": {"total_tokens": 20},
            }
            with (
                patch.object(main, "db", db),
                patch.object(main, "ai_engine", engine),
                patch.object(main, "_require_user_id", return_value="test-user"),
                patch.object(main, "_reserve_ai_quota_or_raise", return_value="test"),
                patch.object(main, "_add_ai_quota_tokens_safe"),
                patch.object(main.metrics, "record_ai"),
            ):
                result = main.retry_interview(main.InterviewRetryRequest(session_id=session["id"]), None)
            self.assertEqual(result["score"], 100)
            self.assertEqual(result["usage"]["total_tokens"], 30)
            self.assertNotIn("_reference", result["feedback"])
            saved = db.get_interview_session(session["id"], "test-user")
            self.assertEqual(saved["user_answer"], "Filter vowels.")
            self.assertEqual(saved["feedback"]["_reference"], reference)
            engine.recover_interview_reference.assert_called_once_with("Strings", "Beginner", "Explain vowel removal.")
            self.assertEqual(engine.evaluate_interview_answer.call_args.kwargs["user_answer"], "Filter vowels.")

    def test_named_vowel_removal_question_is_repeatable(self):
        engine = AIMentorEngine.__new__(AIMentorEngine)
        engine.use_gemini = True
        first = engine.pick_interview_question("Strings", "Beginner", question_id="strings-remove-vowels")
        second = engine.pick_interview_question("Strings", "Beginner", question_id="strings-remove-vowels")
        self.assertEqual(first["question"], second["question"])
        self.assertEqual(first["full_credit_anchors"], second["full_credit_anchors"])
        self.assertEqual(first["provider"], "curated")
        with self.assertRaises(ValueError):
            engine.pick_interview_question("Arrays", "Beginner", question_id="strings-remove-vowels")

    def test_successful_scores_survive_other_answers_and_failures(self):
        a = {"score": 100, "scoring_method": "ai_criteria"}
        b = {"score": 83, "scoring_method": "ai_criteria"}
        entries = remember_evaluation([], "Answer A", a)
        entries = remember_evaluation(entries, "Answer B", b)
        stored = {"score": None, "scoring_method": "unscored", "_evaluations": entries}
        restored = saved_evaluations(stored, "Another answer")
        self.assertEqual([e["answer"] for e in restored], ["Answer A", "Answer B"])
        self.assertEqual(restored[0]["feedback"]["score"], 100)
        self.assertEqual(remember_evaluation(restored, "Another answer", stored), restored)
        self.assertNotIn("_evaluations", public_feedback(stored))

    def test_cache_is_bounded_and_legacy_scores_are_preserved(self):
        entries = []
        for i in range(10):
            entries = remember_evaluation(entries, f"Answer {i}", {"score": i, "scoring_method": "ai_criteria"})
        self.assertEqual(len(entries), 6)
        legacy = {"score": 90, "scoring_method": "ai_criteria", "_reference": {"key_points": []}}
        restored = saved_evaluations(legacy, "Legacy answer")
        self.assertEqual(restored[0]["feedback"]["score"], 90)
        self.assertNotIn("_reference", restored[0]["feedback"])


if __name__ == "__main__":
    unittest.main()
