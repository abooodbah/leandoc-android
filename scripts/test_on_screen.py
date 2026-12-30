#!/usr/bin/env python3
"""Checks scripts/on-screen.py's order and its reading of the captures."""

import importlib.util
import unittest
from collections import Counter
from pathlib import Path

spec = importlib.util.spec_from_file_location("on_screen", Path(__file__).with_name("on-screen.py"))
on_screen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(on_screen)


def picture(ink=0, bar=False, tint=255):
    """600 rows of the screen: `ink` dark pixels, and a scroll bar or not."""
    pixels = bytearray(bytes([255, tint, 255, 255]) * (1080 * 600))
    for index in range(ink):
        pixels[(index % 1000 + 1080 * (index // 1000)) * 4 + 1] = 20
    if bar:
        for row in range(600):
            pixels[(row * 1080 + 1070) * 4 + 1] = 20
    return on_screen.shades(bytes(pixels))


class Order(unittest.TestCase):
    def test_every_build_is_timed_in_every_place(self):
        for names in (["base", "branch"], ["base", "branch", "again"]):
            rounds = [on_screen.order(names, turn) for turn in range(12)]
            for place in range(len(names)):
                self.assertEqual(set(Counter(turn[place] for turn in rounds).values()), {12 // len(names)})

    def test_two_builds_swap(self):
        for turn in range(0, 12, 2):
            self.assertNotEqual(on_screen.order(["a", "b"], turn), on_screen.order(["a", "b"], turn + 1))


class Reading(unittest.TestCase):
    def test_first_text_and_the_last_change(self):
        pictures = {"blank": picture(), "black": picture(600000), "half": picture(2500), "tinted": picture(4000, tint=250),
                    "done": picture(4000), "bar": picture(4000, bar=True)}
        captures = [(0, "blank"), (100, "black"), (200, "blank"), (300, "half"), (400, "tinted"), (500, "bar"), (600, "done")]
        self.assertEqual(on_screen.read(captures, pictures), (300, 500))

    def test_a_picture_that_goes_away_again_is_not_settled(self):
        pictures = {"blank": picture(), "done": picture(4000)}
        self.assertEqual(on_screen.read([(0, "done"), (100, "blank"), (200, "done")], pictures), (0, 200))

    def test_no_text_is_an_error(self):
        with self.assertRaises(ValueError):
            on_screen.read([(0, "blank")], {"blank": picture()})


if __name__ == "__main__":
    unittest.main()
