import json
import unittest
from unittest.mock import Mock, patch

from app.ai_engine import AIMentorEngine, InterviewEvaluationOutput, InterviewQuestionOutput


QUESTION = {
    "question": "How would you handle duplicate values in a sorted array?",
    "hint": "Consider how adjacent values can be compared.",
    "key_points": ["adjacent", "linear scan"],
    "sample_solution": "Scan adjacent elements and track repeated values in linear time.",
}
EVALUATION = {
    "score": 78, "verdict": "Strong", "strengths": ["Explained the scan."],
    "mistakes": [], "improvements": ["Discuss edge cases."],
    "sample_solution": "Scan adjacent elements and track repeated values.",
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

    def test_evaluation_uses_structured_response(self):
        self.engine._call_gemini = Mock(return_value=(json.dumps(EVALUATION), USAGE))
        result = self.engine.evaluate_interview_answer("Arrays", "Beginner", QUESTION["question"], "Scan adjacent values.")
        self.assertEqual(result["score"], 78)
        self.assertEqual(result["provider"], "gemini")
        self.assertIs(self.engine._call_gemini.call_args.kwargs["response_schema"], InterviewEvaluationOutput)

    def test_generated_question_offline_does_not_use_unrelated_answer_key(self):
        self.engine._call_gemini = Mock(return_value=(None, None))
        result = self.engine.evaluate_interview_answer("Arrays", "Beginner", QUESTION["question"], "Scan adjacent values.")
        self.assertEqual(result["provider"], "demo")
        self.assertTrue(result["ai_unavailable"])
        self.assertIn("unavailable", result["sample_solution"])

    def test_mixed_behavioral_question_has_correct_topic(self):
        self.engine.use_gemini = False
        result = self.engine.pick_interview_question(interview_mode="mixed", exclude_questions=["previous"])
        self.assertEqual(result["topic"], "HR / Behavioral")


if __name__ == "__main__":
    unittest.main()
