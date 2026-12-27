import unittest

from app.ai_engine import AIMentorEngine
from app.interview_scoring_cache import public_feedback, remember_evaluation, saved_evaluations


class InterviewReproducibilityTests(unittest.TestCase):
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
