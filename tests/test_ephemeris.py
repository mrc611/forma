from __future__ import annotations

import unittest
from datetime import UTC, date, datetime, time
from pathlib import Path

from hd_core.chart import calculate_chart, find_design_time
from hd_core.ephemeris import EphemerisError, SkyfieldEphemeris
from hd_core.models import BirthData

EPHEMERIS_PATH = Path(__file__).resolve().parents[1] / "ephemeris" / "de440s.bsp"


class EphemerisTests(unittest.TestCase):
    def test_requires_an_explicit_local_ephemeris_file(self) -> None:
        with self.assertRaisesRegex(EphemerisError, "not found"):
            SkyfieldEphemeris(EPHEMERIS_PATH.with_name("missing-de440s.bsp"))

    @unittest.skipUnless(
        EPHEMERIS_PATH.is_file(), "Download JPL DE440s locally to run integration test"
    )
    def test_local_de440s_calculates_a_complete_chart(self) -> None:
        ephemeris = SkyfieldEphemeris(EPHEMERIS_PATH)
        longitudes = ephemeris.longitudes(datetime(1990, 5, 17, 10, tzinfo=UTC))
        self.assertEqual(len(longitudes), 11)
        self.assertTrue(all(0 <= longitude < 360 for longitude in longitudes.values()))

        chart = calculate_chart(BirthData(date(1990, 5, 17), time(13), "Europe/Riga"), ephemeris)
        self.assertEqual(len(chart["activations"]), 26)
        self.assertEqual(chart["utc_birth"], "1990-05-17T10:00:00Z")
        self.assertEqual(chart["utc_design"], "1990-02-17T04:27:11Z")

    @unittest.skipUnless(
        EPHEMERIS_PATH.is_file(), "Download JPL DE440s locally to run integration test"
    )
    def test_solar_bisection_uses_single_body_api(self) -> None:
        ephemeris = SkyfieldEphemeris(EPHEMERIS_PATH)
        with self.assertRaisesRegex(EphemerisError, "timezone-aware"):
            ephemeris.longitude(datetime(2000, 1, 1), "sun")

    @unittest.skipUnless(
        EPHEMERIS_PATH.is_file(), "Download JPL DE440s locally to run integration test"
    )
    def test_design_time_accepts_seasonally_slow_solar_arc(self) -> None:
        ephemeris = SkyfieldEphemeris(EPHEMERIS_PATH)
        birth = datetime(2024, 8, 17, 12, tzinfo=UTC)
        design = find_design_time(birth, ephemeris)
        elapsed_days = (birth - design).total_seconds() / 86_400
        self.assertGreater(elapsed_days, 92.0)
        self.assertLess(elapsed_days, 92.6)

        chart = calculate_chart(BirthData(date(2024, 8, 17), time(12), "UTC"), ephemeris)
        self.assertEqual(
            chart["utc_design"], design.isoformat(timespec="seconds").replace("+00:00", "Z")
        )


if __name__ == "__main__":
    unittest.main()
