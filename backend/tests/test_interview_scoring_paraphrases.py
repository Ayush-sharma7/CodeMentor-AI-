"""Scoring contract tests and opt-in live semantic regression checks."""

import json
import os
import unittest
from unittest.mock import Mock

from app.ai_engine import AIMentorEngine
from app.config import GEMINI_API_KEY


CASES = [
    {
        "topic": "Strings",
        "question": "How would you return a string with all vowels removed, ignoring case?",
        "key_points": [
            "Visit each input character",
            "Exclude vowels regardless of case",
            "Return the remaining characters as a string",
        ],
        "full_credit_anchors": [
            "Consider every character, by iteration or an equivalent filter.",
            "Remove both uppercase and lowercase vowels.",
            "Construct and return the remaining characters in their original order.",
        ],
        "sample_solution": "Filter characters using a case-insensitive vowel check, then join them in order.",
        "answers": [
            "Loop over the characters, keep each one whose lowercase form is not in 'aeiou', and join the kept characters into a string.",
            "Build a list by filtering out characters that are vowels, using a case-insensitive check. Join the remaining characters and return the result.",
        ],
        "evidence": [
            ["Loop over the characters", "whose lowercase form is not in 'aeiou'", "join the kept characters into a string"],
            ["Build a list by filtering out characters", "using a case-insensitive check", "Join the remaining characters and return the result"],
        ],
    },
    {
        "topic": "Graphs",
        "question": "How would you count connected components in an undirected graph?",
        "key_points": ["Track visited vertices", "Traverse each component", "Count new traversals"],
        "full_credit_anchors": [
            "Remember which vertices have been visited.",
            "Use a traversal such as DFS or BFS to mark reachable vertices.",
            "Count one component for each traversal started at an unvisited vertex.",
        ],
        "sample_solution": "Start a traversal from each unvisited vertex, mark its reachable vertices, and count starts.",
        "answers": [
            "Keep a visited set and a counter. For every node not visited, increment the counter and run DFS to mark all reachable nodes.",
            "Scan the vertices with a set of seen nodes. Start BFS only at unseen nodes, marking their neighbors as seen, and count each BFS start.",
        ],
        "evidence": [
            ["Keep a visited set", "run DFS to mark all reachable nodes", "For every node not visited, increment the counter"],
            ["a set of seen nodes", "marking their neighbors as seen", "count each BFS start"],
        ],
    },
]


def reference_for(case):
    return {k: case[k] for k in ("key_points", "full_credit_anchors", "sample_solution")}


class ParaphraseContractTests(unittest.TestCase):
    def test_grading_recovers_after_two_failed_attempts(self):
        engine = AIMentorEngine.__new__(AIMentorEngine)
        engine.use_gemini = True
        case = CASES[0]
        good = {
            "criteria": [
                {"index": i, "rating": 2, "evidence": e, "missing_elements": []}
                for i, e in enumerate(case["evidence"][0])
            ],
            "strengths": [], "mistakes": [], "improvements": ["Check empty input."],
        }
        engine._call_gemini = Mock(side_effect=[(None, None), ("invalid JSON", None), (json.dumps(good), {})])
        result = engine.evaluate_interview_answer(
            case["topic"], "Beginner", case["question"], case["answers"][0], reference_for(case),
        )
        self.assertEqual(result["score"], 100)
        self.assertEqual(engine._call_gemini.call_count, 3)
        self.assertTrue(all(c.kwargs["timeout_ms"] <= 14000 for c in engine._call_gemini.call_args_list))

    def test_case_normalization_cannot_be_marked_missing_without_retry(self):
        engine = AIMentorEngine.__new__(AIMentorEngine)
        engine.use_gemini = True
        case = CASES[0]
        bad = {
            "criteria": [
                {"index": 0, "rating": 2, "evidence": "Loop over the characters", "missing_elements": []},
                {"index": 1, "rating": 1, "evidence": "whose lowercase form is not in 'aeiou'",
                 "missing_elements": ["Check for uppercase vowels"]},
                {"index": 2, "rating": 2, "evidence": "join the kept characters into a string", "missing_elements": []},
            ],
            "strengths": [], "mistakes": [], "improvements": ["Consider empty input."],
        }
        good = json.loads(json.dumps(bad))
        good["criteria"][1].update(rating=2, missing_elements=[])
        engine._call_gemini = Mock(side_effect=[(json.dumps(bad), {}), (json.dumps(good), {})])
        result = engine.evaluate_interview_answer(
            case["topic"], "Beginner", case["question"], case["answers"][0], reference_for(case),
        )
        self.assertEqual(result["score"], 100)
        self.assertEqual(engine._call_gemini.call_count, 2)
        retry_prompt = engine._call_gemini.call_args_list[1].args[0]
        self.assertIn("Lowercasing or a case-insensitive vowel check covers both cases", retry_prompt)

    def test_equivalent_ratings_are_scored_equally_with_credit_anchors(self):
        engine = AIMentorEngine.__new__(AIMentorEngine)
        engine.use_gemini = True
        for case in CASES:
            with self.subTest(topic=case["topic"]):
                def response(prompt, case=case, **kwargs):
                    answer_index = 0 if case["answers"][0] in prompt else 1
                    self.assertIn("full_credit", prompt)
                    self.assertIn("Rate 2 when its essential meaning is conveyed", prompt)
                    return json.dumps({
                        "criteria": [
                            {"index": i, "rating": 2, "evidence": e, "missing_elements": []}
                            for i, e in enumerate(case["evidence"][answer_index])
                        ],
                        "strengths": ["The approach is explained."], "mistakes": [],
                        "improvements": ["Consider an edge case."],
                    }), {"total_tokens": 10}

                engine._call_gemini = Mock(side_effect=response)
                scores = [
                    engine.evaluate_interview_answer(
                        case["topic"], "Beginner", case["question"], answer, reference_for(case),
                    )["score"]
                    for answer in case["answers"]
                ]
                self.assertEqual(scores, [100, 100])


@unittest.skipUnless(
    os.getenv("RUN_LIVE_INTERVIEW_SCORING") == "1" and bool(GEMINI_API_KEY),
    "Set RUN_LIVE_INTERVIEW_SCORING=1 and configure Gemini to run paid live checks.",
)
class LiveParaphraseTests(unittest.TestCase):
    def test_independent_equivalent_answers_receive_similar_full_credit(self):
        engine = AIMentorEngine(rag=None)
        for case in CASES:
            with self.subTest(topic=case["topic"]):
                scores = []
                for answer in [*case["answers"], case["answers"][0]]:
                    result = engine.evaluate_interview_answer(
                        case["topic"], "Beginner", case["question"], answer, reference_for(case),
                    )
                    self.assertEqual(result["scoring_method"], "ai_criteria")
                    scores.append(result["score"])
                self.assertGreaterEqual(min(scores), 90, scores)
                self.assertLessEqual(max(scores) - min(scores), 10, scores)


if __name__ == "__main__":
    unittest.main()
