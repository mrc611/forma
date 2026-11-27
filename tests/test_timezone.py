from __future__ import annotations

import unittest
from datetime import UTC, datetime

from hd_core.models import BirthData, ChartInputError, LocalTimeError, TimeAccuracy
from hd_core.timezone import resolve_birth_datetime, resolve_local_datetime


class TimezoneTests(unittest.TestCase):
    def test_converts_latvian_winter_time(self) -> None:
        utc = resolve_local_datetime(datetime(2024, 1, 15, 12, 0), "Europe/Riga")
        self.assertEqual(utc, datetime(2024, 1, 15, 10, 0, tzinfo=UTC))

    def test_rejects_daylight_saving_gap(self) -> None:
        with self.assertRaisesRegex(LocalTimeError, "does not exist"):
            resolve_local_datetime(datetime(2024, 3, 31, 3, 30), "Europe/Riga")

    def test_rejects_daylight_saving_fold_without_selection(self) -> None:
        with self.assertRaisesRegex(LocalTimeError, "ambiguous"):
            resolve_local_datetime(datetime(2024, 10, 27, 3, 30), "Europe/Riga")

    def test_allows_explicit_selection_of_either_fold(self) -> None:
        local = datetime(2024, 10, 27, 3, 30)
        first = resolve_local_datetime(local, "Europe/Riga", fold=0)
        second = resolve_local_datetime(local, "Europe/Riga", fold=1)
        self.assertEqual(first, datetime(2024, 10, 27, 0, 30, tzinfo=UTC))
        self.assertEqual(second, datetime(2024, 10, 27, 1, 30, tzinfo=UTC))
        self.assertNotEqual(first, second)

    def test_unknown_birth_time_is_represented_but_cannot_be_resolved(self) -> None:
        birth = BirthData(
            birth_date=datetime(1990, 1, 1).date(),
            birth_time=None,
            tz_id="Europe/Riga",
            time_accuracy=TimeAccuracy.UNKNOWN,
        )
        with self.assertRaisesRegex(LocalTimeError, "unknown"):
            resolve_birth_datetime(birth)

    def test_rejects_inconsistent_unknown_time(self) -> None:
        with self.assertRaisesRegex(ChartInputError, "must be omitted"):
            BirthData(
                birth_date=datetime(1990, 1, 1).date(),
                birth_time=datetime(1990, 1, 1, 12).time(),
                tz_id="Europe/Riga",
                time_accuracy=TimeAccuracy.UNKNOWN,
            )


if __name__ == "__main__":
    unittest.main()
