import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from app.ai_engine import AIMentorEngine, InterviewAssessmentOutput, InterviewQuestionOutput
from app.db import LocalDatabase


QUESTION = {
    "question": "How would you handle duplicate values in a sorted array?",
    "hint": "Consider how adjacent values can be compared.",
    "key_points": ["adjacent", "linear scan"],
    "full_credit_anchors": ["Compare neighboring values.", "Scan the list once."],
    "sample_solution": "Scan adjacent elements and track repeated values in linear time.",
}
EVALUATION = {
    "criteria": [
        {"index": 0, "rating": 2, "evidence": "adjacent values", "missing_elements": []},
        {"index": 1, "rating": 1, "evidence": "scan", "missing_elements": ["Specify a single pass."]},
    ],
    "strengths": ["Explained the comparison."],
    "mistakes": [], "improvements": ["Discuss edge cases."],
}
USAGE = {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}


class InterviewGenerationTests(unittest.TestCase):
    def setUp(self):
        self.engine = AIMentorEngine.__new__(AIMentorEngine)
        self.engine.use_gemini = True

    @patch("app.ai_engine.GEMINI_LITE_MODEL", "lite")
    @patch("app.ai_engine.GEMINI_MODEL", "primary")
    def test_question_retries_invalid_response(self):
        self.engine._call_gemini = Mock(side_effect=[
            ('{"question": "Incomplete"}', USAGE), (json.dumps(QUESTION), USAGE),
        ])
        result = self.engine.pick_interview_question()
        self.assertEqual(result["provider"], "gemini")
        self.assertEqual(result["usage"]["total_tokens"], 30)
        calls = self.engine._call_gemini.call_args_list
        self.assertEqual([c.kwargs["model_name"] for c in calls], ["lite", "primary"])
        self.assertTrue(all(c.kwargs["response_schema"] is InterviewQuestionOutput for c in calls))

    @patch("app.ai_engine.GEMINI_LITE_MODEL", "lite")
    @patch("app.ai_engine.GEMINI_MODEL", "primary")
    def test_repeated_question_uses_curated_fallback(self):
        self.engine._call_gemini = Mock(return_value=(json.dumps(QUESTION), USAGE))
        result = self.engine.pick_interview_question(exclude_questions=[QUESTION["question"]])
        self.assertEqual(result["provider"], "demo")
        self.assertTrue(result["ai_unavailable"])
        self.assertNotEqual(result["question"], QUESTION["question"])

    def test_question_retries_mismatched_credit_anchors(self):
        bad = {**QUESTION, "full_credit_anchors": ["Compare neighbors."]}
        self.engine._call_gemini = Mock(side_effect=[
            (json.dumps(bad), USAGE), (json.dumps(QUESTION), USAGE),
        ])
        result = self.engine.pick_interview_question()
        self.assertEqual(result["full_credit_anchors"], QUESTION["full_credit_anchors"])
        self.assertEqual(self.engine._call_gemini.call_count, 2)

    def test_evaluation_uses_structured_response(self):
        self.engine._call_gemini = Mock(return_value=(json.dumps(EVALUATION), USAGE))
        result = self.engine.evaluate_interview_answer(
            "Arrays", "Beginner", QUESTION["question"], "Scan adjacent values.", reference=QUESTION,
        )
        self.assertEqual(result["score"], 75)
        self.assertEqual(result["provider"], "gemini")
        self.assertEqual(len(result["criteria"]), 2)
        self.assertIs(self.engine._call_gemini.call_args.kwargs["response_schema"], InterviewAssessmentOutput)

    def test_generated_question_offline_does_not_use_unrelated_answer_key(self):
        self.engine._call_gemini = Mock(return_value=(None, None))
        result = self.engine.evaluate_interview_answer("Arrays", "Beginner", QUESTION["question"], "Scan adjacent values.")
        self.assertEqual(result["provider"], "demo")
        self.assertIsNone(result["score"])
        self.assertEqual(result["verdict"], "Unscored")
        self.engine._call_gemini.assert_not_called()

    def test_invented_evidence_is_not_scored(self):
        bad = {**EVALUATION, "criteria": [{"index": 0, "rating": 2, "evidence": "invented quote", "missing_elements": []},
                                          {"index": 1, "rating": 2, "evidence": "scan", "missing_elements": []}]}
        self.engine._call_gemini = Mock(return_value=(json.dumps(bad), USAGE))
        result = self.engine.evaluate_interview_answer(
            "Arrays", "Beginner", QUESTION["question"], "Scan adjacent values.", reference=QUESTION,
        )
        self.assertIsNone(result["score"])

    def test_partial_credit_requires_a_specific_missing_element(self):
        bad = {**EVALUATION, "criteria": [
            EVALUATION["criteria"][0], {**EVALUATION["criteria"][1], "missing_elements": []},
        ]}
        self.engine._call_gemini = Mock(return_value=(json.dumps(bad), USAGE))
        result = self.engine.evaluate_interview_answer(
            "Arrays", "Beginner", QUESTION["question"], "Scan adjacent values.", reference=QUESTION,
        )
        self.assertIsNone(result["score"])
        self.assertTrue(result["ai_unavailable"])

    def test_duplicate_criteria_are_not_scored(self):
        bad = {**EVALUATION, "criteria": [EVALUATION["criteria"][0]] * 2}
        self.engine._call_gemini = Mock(return_value=(json.dumps(bad), USAGE))
        result = self.engine.evaluate_interview_answer(
            "Arrays", "Beginner", QUESTION["question"], "Scan adjacent values.", reference=QUESTION,
        )
        self.assertIsNone(result["score"])

    def test_offline_never_awards_points_for_length_or_keywords(self):
        self.engine.use_gemini = False
        result = self.engine.evaluate_interview_answer(
            "Arrays", "Beginner", QUESTION["question"], "adjacent linear scan " * 30, reference=QUESTION,
        )
        self.assertIsNone(result["score"])
        self.assertEqual(result["scoring_method"], "unscored")

    def test_curated_questions_use_concept_criteria(self):
        self.engine.use_gemini = False
        picked = self.engine.pick_interview_question(topic="Arrays", difficulty="Beginner")
        self.assertIn("lookup structure", picked["key_points"][0])
        result = self.engine.evaluate_interview_answer(
            "Arrays", "Beginner", picked["question"], "Use a dictionary.",
        )
        self.assertEqual(result["expected_criteria"], picked["key_points"])

    def test_mixed_behavioral_question_has_correct_topic(self):
        self.engine.use_gemini = False
        result = self.engine.pick_interview_question(interview_mode="mixed", exclude_questions=["previous"])
        self.assertEqual(result["topic"], "HR / Behavioral")

    def test_reference_survives_session_and_evaluation(self):
        with tempfile.TemporaryDirectory() as temp:
            db = LocalDatabase(Path(temp) / "interviews.db")
            session = db.create_interview_session(
                "test-user", "Arrays", "Beginner", QUESTION["question"], reference=QUESTION,
            )
            row = db.get_interview_history(user_id="test-user")[0]
            self.assertEqual(row["feedback"]["_reference"]["key_points"], QUESTION["key_points"])
            db.save_interview_evaluation(
                session["id"], "test-user", "Scan adjacent values.", None, "Unscored",
                {"_reference": QUESTION, "score": None},
            )
            row = db.get_interview_history(user_id="test-user")[0]
            self.assertIsNone(row["score"])
            self.assertEqual(row["feedback"]["_reference"], QUESTION)


if __name__ == "__main__":
    unittest.main()
