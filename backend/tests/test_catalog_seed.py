from __future__ import annotations

import sys
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.db_supabase import PROBLEM_DB_COLUMNS, SEED_BATCH_SIZE, SEED_WRITE_TIMEOUT, SupabaseDatabase  # noqa: E402
from app.dsa_data import DSA_PROBLEMS, DSA_TOPICS  # noqa: E402


class CatalogSeedTest(unittest.TestCase):
    def setUp(self) -> None:
        self.db = SupabaseDatabase.__new__(SupabaseDatabase)
        self.expected = {p["id"] for p in DSA_PROBLEMS}

    def test_curated_catalog_has_unique_ids_and_topic_coverage(self) -> None:
        self.assertEqual(len(self.expected), len(DSA_PROBLEMS))
        counts = Counter(p["topic"] for p in DSA_PROBLEMS)
        self.assertEqual(set(counts), {topic["name"] for topic in DSA_TOPICS})
        for topic, count in counts.items():
            with self.subTest(topic=topic):
                self.assertGreaterEqual(count, 5)

    def test_partial_catalog_is_reported(self) -> None:
        missing = sorted(self.expected)[0]
        with patch.object(self.db, "list_problem_ids", return_value=self.expected - {missing}):
            self.db._check_seed_state()
        self.assertFalse(self.db.seed_status["ok"])
        self.assertEqual(self.db.seed_status["missing_ids"], [missing])
        self.assertEqual(self.db.seed_status["count"], len(self.expected) - 1)

    def test_seed_preserves_existing_rows_and_verifies(self) -> None:
        with patch.object(self.db, "_req") as request, patch.object(
            self.db, "list_problem_ids", return_value=self.expected | {"custom-problem"}
        ):
            status = self.db.seed_problems()
        self.assertTrue(status["ok"])
        self.assertEqual(status["count"], len(self.expected))
        expected_batches = (len(DSA_PROBLEMS) + SEED_BATCH_SIZE - 1) // SEED_BATCH_SIZE
        self.assertEqual(request.call_count, expected_batches)
        seen_ids = []
        allowed_cols = set(PROBLEM_DB_COLUMNS)
        for call in request.call_args_list:
            args, kwargs = call
            self.assertEqual(args, ("POST", "problems"))
            self.assertEqual(kwargs["params"], {"on_conflict": "id"})
            self.assertEqual(kwargs["prefer"], "resolution=ignore-duplicates,return=minimal")
            self.assertGreaterEqual(kwargs["timeout"], SEED_WRITE_TIMEOUT)
            self.assertLessEqual(len(kwargs["json_body"]), SEED_BATCH_SIZE)
            for row in kwargs["json_body"]:
                self.assertTrue(set(row.keys()).issubset(allowed_cols))
                seen_ids.append(row["id"])
        self.assertEqual(len(seen_ids), len(DSA_PROBLEMS))
        self.assertEqual(set(seen_ids), self.expected)

    def test_seed_does_not_report_success_when_rows_are_missing(self) -> None:
        with patch.object(self.db, "_req"), patch.object(self.db, "list_problem_ids", return_value=set()):
            status = self.db.seed_problems()
        self.assertFalse(status["ok"])
        self.assertEqual(set(status["missing_ids"]), self.expected)

    def test_read_failure_is_not_reported_as_complete(self) -> None:
        with patch.object(self.db, "list_problem_ids", side_effect=RuntimeError("unavailable")):
            self.db._check_seed_state()
        self.assertFalse(self.db.seed_status["ok"])
        self.assertEqual(self.db.seed_status["error"], "unavailable")

    def test_topic_counts_request_only_topic_columns(self) -> None:
        rows = [{"topic": "Arrays"}, {"topic": "Arrays"}, {"topic": "Strings"}]
        with patch.object(self.db, "_req", return_value=rows) as request:
            self.assertEqual(self.db.problem_topic_counts(), {"Arrays": 2, "Strings": 1})
        request.assert_called_once_with("GET", "problems", params={"select": "topic"})


if __name__ == "__main__":
    unittest.main()
