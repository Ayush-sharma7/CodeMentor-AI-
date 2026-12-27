import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.ai_engine import AIMentorEngine
from app.learning_bank import INTERVIEW_BANK


class OfflineInterviewContractTests(unittest.TestCase):
    def setUp(self):
        self.engine = AIMentorEngine.__new__(AIMentorEngine)
        self.engine.use_gemini = False

    def test_two_sum_explanation_has_evidence_and_rubric(self):
        question = INTERVIEW_BANK['Arrays'][0]['question']
        result = self.engine.evaluate_interview_answer(
            'Arrays', 'Beginner', question,
            'Use a dictionary hash map to store seen values for O(n) complement lookup.',
        )
        self.assertGreaterEqual(result['score'], 50)
        self.assertEqual(result['rubric']['method'], 'offline_criteria')
        self.assertTrue(result['rubric']['criteria'][0]['evidence'])

    def test_keywords_alone_do_not_earn_a_score(self):
        question = INTERVIEW_BANK['Arrays'][0]['question']
        result = self.engine.evaluate_interview_answer('Arrays', 'Beginner', question, 'dictionary complement O(n)')
        self.assertIsNone(result['score'])
        self.assertEqual(result['rubric']['method'], 'unassessed')

    def test_missing_behavioral_reference_has_star_guidance(self):
        result = self.engine.evaluate_interview_answer('HR / Behavioral', 'Beginner', 'Tell me about a bug', '')
        self.assertIn('Situation', result['sample_solution'])
