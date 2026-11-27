from __future__ import annotations

import math
import unittest

from hd_core.gates import (
    GATE_SEQUENCE,
    GATE_WIDTH_DEGREES,
    LINE_WIDTH_DEGREES,
    WHEEL_START_DEGREES,
    activation_from_longitude,
)


class ActivationTests(unittest.TestCase):
    def test_gate_wheel_wraps_and_follows_specified_order(self) -> None:
        self.assertEqual(GATE_SEQUENCE[0], 41)
        self.assertEqual(GATE_SEQUENCE[-1], 60)
        self.assertEqual(activation_from_longitude(WHEEL_START_DEGREES).gate, 41)
        next_gate = activation_from_longitude(WHEEL_START_DEGREES + GATE_WIDTH_DEGREES)
        self.assertEqual(next_gate.gate, 19)
        self.assertEqual(activation_from_longitude(WHEEL_START_DEGREES - 0.001).gate, 60)
        self.assertEqual(
            activation_from_longitude(WHEEL_START_DEGREES + 360).gate,
            activation_from_longitude(WHEEL_START_DEGREES).gate,
        )

    def test_nested_activation_subdivisions(self) -> None:
        activation = activation_from_longitude(WHEEL_START_DEGREES + 0.2)
        self.assertEqual(activation.gate, 41)
        self.assertEqual(activation.line, 1)
        self.assertEqual(activation.color, 2)
        self.assertEqual(activation.tone, 2)
        self.assertEqual(activation.base, 4)

    def test_gate_and_line_boundaries_warn(self) -> None:
        gate_boundary = activation_from_longitude(WHEEL_START_DEGREES)
        self.assertTrue(gate_boundary.boundary_warning)
        line_boundary = activation_from_longitude(WHEEL_START_DEGREES + LINE_WIDTH_DEGREES)
        self.assertTrue(line_boundary.boundary_warning)
        far_from_boundary = activation_from_longitude(WHEEL_START_DEGREES + 0.4)
        self.assertFalse(far_from_boundary.boundary_warning)

    def test_invalid_longitudes_are_rejected(self) -> None:
        for longitude in (math.nan, math.inf, -math.inf):
            with self.subTest(longitude=longitude), self.assertRaises(ValueError):
                activation_from_longitude(longitude)


if __name__ == "__main__":
    unittest.main()
