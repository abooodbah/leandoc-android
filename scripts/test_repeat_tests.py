#!/usr/bin/env python3
"""Checks how scripts/repeat-tests.py reads the runner's output and the record."""

import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("repeat", Path(__file__).with_name("repeat-tests.py"))
repeat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(repeat)

OUTPUT = """INSTRUMENTATION_STATUS: class=a.b.ReaderTest
INSTRUMENTATION_STATUS: test=scrolls
INSTRUMENTATION_STATUS_CODE: 1
INSTRUMENTATION_STATUS: class=a.b.ReaderTest
INSTRUMENTATION_STATUS: test=scrolls
INSTRUMENTATION_STATUS_CODE: 0
INSTRUMENTATION_STATUS: class=a.b.ReaderTest
INSTRUMENTATION_STATUS: stack=java.lang.AssertionError: no
	at a.b
INSTRUMENTATION_STATUS: test=turns
INSTRUMENTATION_STATUS_CODE: -2
"""

LOG = """I/TestRunner( 9): started: scrolls(a.b.ReaderTest)
D/LeanDocPage( 9): LOG REC 10 SET 0 to 5 by early (reader.js:1:2) (3)
D/LeanDocPage( 9): LOG REC 20 touchstart at 0 of 900 (3)
D/LeanDocPage( 9): LOG REC 30 scroll 400 of 900 (3)
D/LeanDocPage( 9): LOG REC 40 SET 400 to 400 by same (reader.js:1:2) (3)
D/LeanDocPage( 9): LOG REC 50 SET 400 to 0 by show (reader.js:1:2) (3)
D/LeanDocPage( 9): LOG REC 60 scroll 0 of 900 (3)
I/TestRunner( 9): started: turns(a.b.ReaderTest)
"""


class Reading(unittest.TestCase):
    def test_outcomes(self):
        found = repeat.outcomes(OUTPUT)
        self.assertEqual({test: value[0] for test, value in found.items()}, {"ReaderTest#scrolls": "passed", "ReaderTest#turns": "failed"})
        self.assertIn("\tat a.b", found["ReaderTest#turns"][1])

    def test_a_script_that_moves_the_document_back_is_named(self):
        found = repeat.records(LOG)
        self.assertEqual(found["ReaderTest#turns"], [])
        self.assertEqual(repeat.movement(found["ReaderTest#scrolls"]), {
            "touches": 1, "before": 0, "furthest": 400, "last": 0, "moved by scripts": ["50 SET 400 to 0 by show (reader.js:1:2)"]})
        self.assertEqual(repeat.movement([]), {"touches": 0})

    def test_three_builds_come_in_every_place_equally_often(self):
        rounds = [repeat.on_screen.order(["a", "b", "c"], turn) for turn in range(18)]
        for place in range(3):
            self.assertEqual([sum(turn[place] == name for turn in rounds) for name in "abc"], [6, 6, 6])


if __name__ == "__main__":
    unittest.main()
