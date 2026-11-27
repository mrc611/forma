from __future__ import annotations

import unittest

from hd_core.chart import (
    CENTER_ORDER,
    JUXTAPOSITION_PROFILES,
    LEFT_ANGLE_PROFILES,
    RIGHT_ANGLE_PROFILES,
    _derive_cross,
    _derive_definition,
    _derive_type_authority,
)


class DerivedFieldTests(unittest.TestCase):
    def test_all_valid_profile_lines_have_exactly_one_cross_angle(self) -> None:
        profiles = {
            "1/3",
            "1/4",
            "2/4",
            "2/5",
            "3/5",
            "3/6",
            "4/1",
            "4/6",
            "5/1",
            "5/2",
            "6/2",
            "6/3",
        }
        self.assertEqual(
            len(RIGHT_ANGLE_PROFILES | LEFT_ANGLE_PROFILES | JUXTAPOSITION_PROFILES), 12
        )
        self.assertEqual(
            RIGHT_ANGLE_PROFILES | LEFT_ANGLE_PROFILES | JUXTAPOSITION_PROFILES, profiles
        )

        activations = [
            {"side": side, "body": body, "gate": gate}
            for side, body, gate in (
                ("personality", "sun", 1),
                ("personality", "earth", 2),
                ("design", "sun", 3),
                ("design", "earth", 4),
            )
        ]
        for profile in profiles:
            with self.subTest(profile=profile):
                cross = _derive_cross(activations, profile)
                if profile in RIGHT_ANGLE_PROFILES:
                    expected_angle = "right"
                elif profile in LEFT_ANGLE_PROFILES:
                    expected_angle = "left"
                else:
                    expected_angle = "juxtaposition"
                self.assertEqual(cross["angle"], expected_angle)
                self.assertEqual(
                    set(cross["gates"]),
                    {
                        "personality_sun",
                        "personality_earth",
                        "design_sun",
                        "design_earth",
                    },
                )

    def test_reflector_has_lunar_authority_and_no_definition(self) -> None:
        centers = {center: "open" for center in CENTER_ORDER}
        adjacency = {center: set() for center in CENTER_ORDER}
        self.assertEqual(_derive_type_authority(centers, adjacency), ("reflector", "lunar"))
        self.assertEqual(_derive_definition(adjacency, centers), "none")

    def test_manifestor_authority_follows_hierarchy(self) -> None:
        centers = {center: "open" for center in CENTER_ORDER}
        adjacency = {center: set() for center in CENTER_ORDER}
        centers["root"] = "defined"
        centers["throat"] = "defined"
        adjacency["root"].add("throat")
        adjacency["throat"].add("root")
        self.assertEqual(_derive_type_authority(centers, adjacency), ("manifestor", "ego"))

    def test_ego_manifestor_gets_ego_authority_when_spleen_is_open(self) -> None:
        centers = {center: "open" for center in CENTER_ORDER}
        adjacency = {center: set() for center in CENTER_ORDER}
        centers["heart"] = "defined"
        centers["throat"] = "defined"
        adjacency["heart"].add("throat")
        adjacency["throat"].add("heart")
        self.assertEqual(_derive_type_authority(centers, adjacency), ("manifestor", "ego"))

    def test_generator_authority_is_not_always_sacral(self) -> None:
        centers = {center: "open" for center in CENTER_ORDER}
        adjacency = {center: set() for center in CENTER_ORDER}
        centers["sacral"] = "defined"
        centers["solar_plexus"] = "defined"
        self.assertEqual(_derive_type_authority(centers, adjacency), ("generator", "emotional"))


if __name__ == "__main__":
    unittest.main()
