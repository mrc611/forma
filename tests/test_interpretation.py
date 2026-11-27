from __future__ import annotations

import unittest
from datetime import UTC, date, datetime

from hd_core.chart import calculate_chart
from hd_core.ephemeris import BODY_NAMES
from hd_core.gates import GATE_SEQUENCE, GATE_WIDTH_DEGREES, WHEEL_START_DEGREES
from hd_core.interpretation import build_interpretation
from hd_core.models import BirthData, TimeAccuracy


class FixedEphemeris:
    """Deterministic positions so the reading can be tested without JPL data."""

    def __init__(self) -> None:
        self.reference = datetime(1990, 5, 17, 10, tzinfo=UTC)
        self.sun = self._gate_longitude(34)

    @staticmethod
    def _gate_longitude(gate: int) -> float:
        return (WHEEL_START_DEGREES + GATE_SEQUENCE.index(gate) * GATE_WIDTH_DEGREES + 1.2) % 360

    def longitude(self, instant: datetime, body: str) -> float:
        if body == "sun":
            elapsed = (instant - self.reference).total_seconds() / 86_400
            return (self.sun + elapsed * 0.98564736) % 360
        return self._gate_longitude(20 if body == "moon" else 34)

    def longitudes(self, instant: datetime) -> dict[str, float]:
        return {name: self.longitude(instant, name) for name in BODY_NAMES}


def sample_chart() -> dict:
    birth = BirthData(
        birth_date=date(1990, 5, 17),
        birth_time=datetime(1990, 5, 17, 10).time(),
        tz_id="UTC",
        time_accuracy=TimeAccuracy.EXACT,
    )
    return calculate_chart(birth, FixedEphemeris())


class InterpretationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.chart = sample_chart()
        self.reading = build_interpretation(self.chart)

    def test_reading_covers_every_chart_layer(self) -> None:
        ids = [section["id"] for section in self.reading["sections"]]
        self.assertEqual(
            ids,
            [
                "type",
                "authority",
                "profile",
                "definition",
                "centers",
                "channels",
                "gates",
                "cross",
                "spheres",
                "method",
            ],
        )
        blocks = [block for section in self.reading["sections"] for block in section["blocks"]]
        self.assertGreaterEqual(len(blocks), 50)
        self.assertTrue(all(block["title"].strip() for block in blocks))
        self.assertTrue(all(block["body"].strip() for block in blocks))

    def test_every_sphere_has_a_concrete_practice(self) -> None:
        spheres = next(
            section for section in self.reading["sections"] if section["id"] == "spheres"
        )
        self.assertEqual(
            [block["key"] for block in spheres["blocks"]],
            [
                "sphere.work",
                "sphere.relationships",
                "sphere.home",
                "sphere.communication",
                "sphere.rhythm",
                "sphere.worldview",
            ],
        )
        for block in spheres["blocks"]:
            self.assertTrue(block.get("practice"), block["key"])
            self.assertTrue(block["personal"].strip(), block["key"])

    def test_core_chapters_include_an_action(self) -> None:
        strategies = [
            block
            for section in self.reading["sections"]
            for block in section["blocks"]
            if block["key"].startswith("strategy.") or block["key"].endswith(".how")
        ]
        self.assertEqual(len(strategies), 2)
        self.assertTrue(all(block.get("practice") for block in strategies))

    def test_reading_is_deterministic_and_explains_the_method(self) -> None:
        self.assertEqual(self.reading, build_interpretation(self.chart))
        method = next(section for section in self.reading["sections"] if section["id"] == "method")
        text = " ".join(block["body"] for block in method["blocks"]).lower()
        self.assertIn("jpl de440", text)
        for banned in ("диагноз", "приговор", "прогноз", "не подтверждена"):
            self.assertNotIn(banned, text)
        personal = next(
            block["personal"] for block in method["blocks"] if block["key"] == "method.design"
        )
        self.assertIn("17.05.1990, 10:00 (UTC)", personal)
        self.assertNotIn("Z", personal)


if __name__ == "__main__":
    unittest.main()
