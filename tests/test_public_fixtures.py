from __future__ import annotations

import json
import os
import unittest
from datetime import datetime
from pathlib import Path

from hd_core import BirthData, SkyfieldEphemeris, TimeAccuracy, calculate_chart

ROOT = Path(__file__).resolve().parents[1]
FIXTURE_FILE = ROOT / "docs" / "reference-fixtures.json"
EPHEMERIS_FILE = Path(os.getenv("HD_EPHEMERIS", ROOT / "ephemeris" / "de440s.bsp"))


class PublicReferenceFixtureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not EPHEMERIS_FILE.is_file():
            raise unittest.SkipTest(f"local JPL ephemeris not found: {EPHEMERIS_FILE}")
        cls.ephemeris = SkyfieldEphemeris(EPHEMERIS_FILE)
        cls.fixtures = json.loads(FIXTURE_FILE.read_text())

    def test_public_fixtures_match_documented_fields(self) -> None:
        for fixture in self.fixtures["charts"]:
            with self.subTest(chart=fixture["id"]):
                birth_utc = datetime.fromisoformat(fixture["birth_utc"].replace("Z", "+00:00"))
                birth = BirthData(
                    birth_date=birth_utc.date(),
                    birth_time=birth_utc.timetz().replace(tzinfo=None),
                    tz_id="UTC",
                    time_accuracy=TimeAccuracy.EXACT,
                )
                chart = calculate_chart(birth, self.ephemeris)
                activations = {
                    (row["side"], row["body"]): f"{row['gate']}.{row['line']}"
                    for row in chart["activations"]
                }
                expected = fixture["expected"]
                actual = {
                    "type": chart["type"],
                    "profile": chart["profile"],
                    "authority": chart["authority"],
                    "definition": chart["definition"],
                    "personality_sun": activations[("personality", "sun")],
                    "personality_earth": activations[("personality", "earth")],
                    "design_sun": activations[("design", "sun")],
                    "design_earth": activations[("design", "earth")],
                    "channels": sorted(chart["channels"]),
                    "defined_centers": sorted(
                        name for name, state in chart["centers"].items() if state == "defined"
                    ),
                }
                normalized_expected = {
                    **expected,
                    "channels": sorted(expected["channels"]),
                    "defined_centers": sorted(expected["defined_centers"]),
                }
                self.assertEqual(actual, normalized_expected, fixture["id"])


if __name__ == "__main__":
    unittest.main()
