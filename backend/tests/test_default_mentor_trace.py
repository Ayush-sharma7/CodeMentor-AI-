from pathlib import Path
import re
import sys
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'backend'))

from app.tracer import trace_python_code  # noqa: E402


class DefaultMentorTraceTests(unittest.TestCase):
    def test_default_example_completes_for_found_and_missing_targets(self):
        source = (ROOT / 'frontend/src/mentorExamples.js').read_text(encoding='utf-8')
        match = re.search(r'export const DEFAULT_PYTHON_SNIPPET = `([^`]*)`', source)
        self.assertIsNotNone(match)
        example = match.group(1)
        self.assertIn('], 8))', example)
        for target, expected in [(8, '-1\n'), (1, '0\n'), (3, '1\n'), (9, '4\n'), (0, '-1\n')]:
            with self.subTest(target=target):
                code = example.replace('], 8))', f'], {target}))')
                trace = trace_python_code(code)
                self.assertEqual(trace['status'], 'ok', trace.get('error'))
                self.assertFalse(trace['truncated'])
                self.assertEqual(trace['final_output'], expected)
                self.assertTrue(trace['steps'])
