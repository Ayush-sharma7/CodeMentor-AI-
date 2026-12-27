import json
import unittest
from unittest.mock import Mock, patch

from app.ai_engine import AIMentorEngine, GeneratedQuiz


def question():
    return {
        "topic": "Arrays",
        "question_type": "mcq",
        "question": "How many elements are in [1, 2]?",
        "options": ["1", "2", "3", "4"],
        "answer_index": 1,
        "explanation": "The list has two elements.",
    }


class QuizGenerationTests(unittest.TestCase):
    def setUp(self):
        self.engine = AIMentorEngine.__new__(AIMentorEngine)
        self.engine.use_gemini = True
        self.engine.rag = Mock()
        self.engine.rag.retrieve.return_value = []

    def test_quiz_uses_local_context_without_retrieval(self):
        self.engine.rag.retrieve.side_effect = RuntimeError("context unavailable")
        self.engine._call_gemini = Mock(return_value=(json.dumps({"questions": [question()]}), None))
        result = self.engine.generate_quiz_with_meta(count=1)
        self.assertEqual(result["provider"], "gemini")
        self.assertTrue(result["usage"]["estimated"])
        self.engine._call_gemini.assert_called_once()
        self.engine.rag.retrieve.assert_not_called()

    @patch("app.ai_engine.GEMINI_LITE_MODEL", "lite")
    @patch("app.ai_engine.GEMINI_MODEL", "primary")
    def test_retries_invalid_response_with_lite(self):
        usage = {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}
        self.engine._call_gemini = Mock(side_effect=[
            ("invalid JSON", usage),
            (json.dumps({"questions": [question()]}), usage),
        ])
        result = self.engine.generate_quiz_with_meta(count=1)
        self.assertEqual(result["provider"], "gemini")
        self.assertFalse(result["ai_unavailable"])
        self.assertEqual(result["questions"][0]["id"], "ai-q1")
        self.assertEqual(result["usage"]["total_tokens"], 30)
        calls = self.engine._call_gemini.call_args_list
        self.assertEqual([c.kwargs["model_name"] for c in calls], ["lite", "primary"])
        self.assertTrue(all(c.kwargs["response_schema"] is GeneratedQuiz for c in calls))
        self.assertTrue(all(0 < c.kwargs["timeout_ms"] <= 11000 for c in calls))

    @patch("app.ai_engine.GEMINI_LITE_MODEL", "lite")
    @patch("app.ai_engine.GEMINI_MODEL", "primary")
    def test_unavailable_models_return_curated_questions(self):
        self.engine._call_gemini = Mock(return_value=(None, None))
        result = self.engine.generate_quiz_with_meta(topic="Arrays", count=3)
        self.assertEqual(result["provider"], "demo")
        self.assertTrue(result["ai_unavailable"])
        self.assertEqual(len(result["questions"]), 3)
        self.assertEqual(self.engine._call_gemini.call_count, 2)

    @patch("app.ai_engine.GEMINI_LITE_MODEL", "lite")
    @patch("app.ai_engine.GEMINI_MODEL", "primary")
    @patch("app.ai_engine.time.monotonic", side_effect=[0, 0, 0, 17, 17])
    def test_skips_retry_after_budget_expires(self, _clock):
        self.engine._call_gemini = Mock(return_value=(None, None))
        result = self.engine.generate_quiz_with_meta(count=1)
        self.assertTrue(result["ai_unavailable"])
        self.engine._call_gemini.assert_called_once()

    def test_rejects_incomplete_or_invalid_batches(self):
        parse = self.engine._parse_generated_quiz
        self.assertIsNone(parse(json.dumps({"questions": [question()]}), "Mixed", "mixed", 2))
        for changes in (
            {"options": ["1", "1", "3", "4"]},
            {"answer_index": 4},
            {"answer_index": "1"},
            {"topic": "Unknown topic"},
            {"explanation": ""},
        ):
            with self.subTest(changes=changes):
                item = {**question(), **changes}
                self.assertIsNone(parse(json.dumps({"questions": [item]}), "Mixed", "mixed", 1))
        duplicate = json.dumps({"questions": [question(), question()]})
        self.assertIsNone(parse(duplicate, "Mixed", "mixed", 2))

    def test_accepts_fenced_json_and_preserves_requested_topic(self):
        raw = "\x60\x60\x60json\n" + json.dumps([question()]) + "\n\x60\x60\x60"
        result = self.engine._parse_generated_quiz(raw, "Arrays", "mcq", 1)
        self.assertEqual(result[0]["topic"], "Arrays")
        self.assertIsNone(self.engine._parse_generated_quiz(raw, "Arrays", "find_bug", 1))


if __name__ == "__main__":
    unittest.main()
