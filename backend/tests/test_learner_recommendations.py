from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.dsa_data import DSA_TOPICS
from app.recommender import ProblemRecommender


def problem(pid, topic, difficulty='Easy'):
    return {'id': pid, 'title': pid, 'topic': topic, 'difficulty': difficulty,
            'description': f'Practice {topic}', 'tags': [topic]}


def progress(**scores):
    return [{'topic': t['name'], 'mastery_score': scores.get(t['name'], 0)}
            for t in DSA_TOPICS]


class LearnerRecommendationTests(unittest.TestCase):
    def test_excludes_passed_and_unavailable_problems(self):
        engine = ProblemRecommender([problem('passed', 'Arrays'), problem('missing', 'Arrays'),
                                     problem('next', 'Arrays')])
        rec = engine.recommend_next(progress(), 0, {'passed': 'Passed'}, {'passed', 'next'})
        self.assertEqual(rec['recommended_problem']['id'], 'next')
        self.assertEqual(rec['recommended_topic'], 'Arrays')

    def test_prefers_ready_topic_over_unmet_prerequisites(self):
        engine = ProblemRecommender([problem('graph', 'Graphs'), problem('array', 'Arrays')])
        rec = engine.recommend_next(progress(), 0)
        self.assertEqual(rec['recommended_problem']['id'], 'array')

    def test_does_not_link_to_blocked_topic_when_no_ready_problem_remains(self):
        engine = ProblemRecommender([problem('graph', 'Graphs')])
        rec = engine.recommend_next(progress(), 0)
        self.assertIsNone(rec['recommended_problem'])
        self.assertIn('prerequisite', rec['recommended_reason'])

    def test_uses_topic_mastery_for_difficulty_and_can_resume(self):
        engine = ProblemRecommender([problem('easy', 'Arrays'), problem('medium', 'Arrays', 'Medium'),
                                     problem('hard', 'Arrays', 'Hard')])
        rec = engine.recommend_next(progress(Arrays=55), 65, {'medium': 'Attempted'})
        self.assertEqual(rec['recommended_problem']['id'], 'medium')
        self.assertIn('Resume', rec['recommended_reason'])
        rec = engine.recommend_next(progress(Arrays=85), 90)
        self.assertEqual(rec['recommended_problem']['id'], 'hard')

    def test_no_unpassed_available_problem_has_no_link(self):
        engine = ProblemRecommender([problem('passed', 'Arrays')])
        self.assertIsNone(engine.recommend_next(progress(), 0, {'passed': 'Passed'})['recommended_problem'])
        self.assertIsNone(engine.recommend_next(progress(), 0, available_ids=set())['recommended_problem'])

    def test_learner_context_is_used_by_dashboard_helper(self):
        from app import main
        with patch.object(main.db, 'get_problem_status_map', return_value={'two-sum': 'Passed'}) as statuses, \
             patch.object(main.db, 'list_problem_ids', return_value={'two-sum', 'binary-search'}):
            rec = main._recommend_for_learner(progress(Arrays=45), 0, 'learner')
        statuses.assert_called_once_with(user_id='learner')
        self.assertEqual(rec['recommended_problem']['id'], 'binary-search')
