from __future__ import annotations

import asyncio
import os
import tempfile
import unittest
from datetime import UTC, datetime
from pathlib import Path
from unittest import mock

import httpx

from hd_api.app import create_app
from hd_core.ephemeris import BODY_NAMES, EphemerisError
from hd_core.gates import GATE_SEQUENCE, GATE_WIDTH_DEGREES, WHEEL_START_DEGREES


class CountingEphemeris:
    """Synthetic provider which makes the request observable without real ephemerides."""

    def __init__(self) -> None:
        self.calls = 0
        self.reference = datetime(1990, 5, 17, 10, tzinfo=UTC)
        self.sun_at_reference = self._longitude_for_gate(34)

    @staticmethod
    def _longitude_for_gate(gate: int) -> float:
        return WHEEL_START_DEGREES + GATE_SEQUENCE.index(gate) * GATE_WIDTH_DEGREES + 1.2

    def longitude(self, instant: datetime, body: str) -> float:
        self.calls += 1
        if body == "sun":
            elapsed_days = (instant - self.reference).total_seconds() / 86_400
            return (self.sun_at_reference + elapsed_days * 0.98564736) % 360
        return self._longitude_for_gate(20 if body == "moon" else 34)

    def longitudes(self, instant: datetime) -> dict[str, float]:
        return {name: self.longitude(instant, name) for name in BODY_NAMES}


class FailingEphemeris:
    def longitudes(self, instant: datetime) -> dict[str, float]:
        raise EphemerisError("private path: /srv/private/de440s.bsp")


class ChartApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.ephemeris = CountingEphemeris()
        self.app = create_app()
        self.app.state.ephemeris = self.ephemeris
        self.payload = {
            "birth_date": "1990-05-17",
            "birth_time": "13:00",
            "consent": True,
            "tz_id": "Europe/Riga",
            "place_label": "Riga",
            "time_accuracy": "exact",
        }

    def request(self, method: str, path: str, **kwargs) -> httpx.Response:
        async def send() -> httpx.Response:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                return await client.request(method, path, **kwargs)

        return asyncio.run(send())

    def test_returns_full_anonymous_chart_without_persisting(self) -> None:
        response = self.request("POST", "/charts", json=self.payload)
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(len(body["chart"]["activations"]), 26)
        self.assertEqual(body["chart"]["utc_birth"], "1990-05-17T10:00:00Z")
        self.assertEqual(body["chart"]["calc_version"], "1.0.0")
        self.assertNotIn("set-cookie", response.headers)
        self.assertGreater(self.ephemeris.calls, 0)

    def test_chart_response_includes_the_full_reading(self) -> None:
        response = self.request("POST", "/charts", json=self.payload)
        self.assertEqual(response.status_code, 200, response.text)
        reading = response.json()["reading"]
        self.assertEqual(reading["title"], "Полный разбор карты")
        section_ids = [section["id"] for section in reading["sections"]]
        self.assertIn("spheres", section_ids)
        self.assertIn("gates", section_ids)
        spheres = next(section for section in reading["sections"] if section["id"] == "spheres")
        self.assertEqual(len(spheres["blocks"]), 6)
        self.assertTrue(all(block.get("practice") for block in spheres["blocks"]))

    def test_successful_chart_request_does_not_echo_consent_flag(self) -> None:
        response = self.request("POST", "/charts", json=self.payload)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertNotIn("consent", response.json()["chart"]["input"])

    def test_rejects_nonexistent_daylight_saving_time(self) -> None:
        payload = {
            **self.payload,
            "birth_date": "2024-03-31",
            "birth_time": "03:30",
        }
        response = self.request("POST", "/charts", json=payload)
        self.assertEqual(response.status_code, 422)
        self.assertIn("does not exist", response.text)

    def test_requires_an_explicit_fold_selection(self) -> None:
        payload = {
            **self.payload,
            "birth_date": "2024-10-27",
            "birth_time": "03:30",
        }
        ambiguous = self.request("POST", "/charts", json=payload)
        self.assertEqual(ambiguous.status_code, 422)
        self.assertIn("ambiguous", ambiguous.text)

        selected = self.request("POST", "/charts", json={**payload, "fold": 1})
        self.assertEqual(selected.status_code, 200, selected.text)
        self.assertEqual(selected.json()["chart"]["utc_birth"], "2024-10-27T01:30:00Z")

    def test_refuses_fabricated_point_chart_for_unknown_time(self) -> None:
        self.ephemeris.calls = 0
        response = self.request(
            "POST",
            "/charts",
            json={**self.payload, "birth_time": None, "time_accuracy": "unknown"},
        )
        self.assertEqual(response.status_code, 422)
        self.assertIn("укажите время", response.text.lower())
        self.assertEqual(self.ephemeris.calls, 0)

    def test_calculation_requires_explicit_consent(self) -> None:
        response = self.request("POST", "/charts", json={**self.payload, "consent": False})
        self.assertEqual(response.status_code, 400)
        self.assertIn("согласие", response.text.lower())

    def test_rejects_extra_fields_and_out_of_range_coordinates(self) -> None:
        extra = self.request(
            "POST", "/charts", json={**self.payload, "email": "private@example.test"}
        )
        self.assertEqual(extra.status_code, 422)

        invalid = self.request("POST", "/charts", json={**self.payload, "latitude": 120})
        self.assertEqual(invalid.status_code, 422)

    def test_healthcheck_does_not_initialize_ephemeris(self) -> None:
        response = self.request("GET", "/healthz")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.ephemeris.calls, 0)

    def test_ephemeris_failure_does_not_expose_internal_path(self) -> None:
        self.app.state.ephemeris = FailingEphemeris()
        response = self.request("POST", "/charts", json=self.payload)
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("/srv/private", response.text)
        self.assertIn("Проверьте конфигурацию", response.text)

    def test_place_search_works_without_a_provider_key(self) -> None:
        import os

        from hd_api.geocoding import get_geocoder

        previous = os.environ.pop("HD_GEOAPIFY_API_KEY", None)
        get_geocoder.cache_clear()
        try:
            response = self.request("GET", "/places", params={"q": "Riga"})
        finally:
            if previous is not None:
                os.environ["HD_GEOAPIFY_API_KEY"] = previous
            get_geocoder.cache_clear()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()[0]["tz_id"], "Europe/Riga")

    def test_save_chart_requires_consent_and_supports_private_export_and_delete(self) -> None:
        from cryptography.fernet import Fernet

        with (
            tempfile.TemporaryDirectory() as tempdir,
            mock.patch.dict(
                os.environ,
                {
                    "HD_DATA_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
                    "HD_DATABASE_PATH": str(Path(tempdir) / "charts.sqlite3"),
                    "HD_DATA_RETENTION_DAYS": "365",
                },
            ),
        ):
            no_consent = self.request(
                "POST",
                "/charts/saved",
                json={"chart": {"chart": "fixture"}, "consent": False, "consent_version": "v1"},
            )
            self.assertEqual(no_consent.status_code, 400)

            created = self.request(
                "POST",
                "/charts/saved",
                json={"chart": {"chart": "fixture"}, "consent": True, "consent_version": "v1"},
            )
            self.assertEqual(created.status_code, 201, created.text)
            saved = created.json()
            chart_path = f"/charts/saved/{saved['id']}"

            forbidden = self.request(
                "GET", f"{chart_path}/export", headers={"Authorization": "Bearer wrong"}
            )
            self.assertEqual(forbidden.status_code, 404)
            exported = self.request(
                "GET",
                f"{chart_path}/export",
                headers={"Authorization": f"Bearer {saved['access_token']}"},
            )
            self.assertEqual(exported.status_code, 200, exported.text)
            self.assertEqual(exported.json(), {"chart": {"chart": "fixture"}})
            self.assertEqual(exported.headers["cache-control"], "no-store")

            deleted = self.request(
                "DELETE", chart_path, headers={"Authorization": f"Bearer {saved['access_token']}"}
            )
            self.assertEqual(deleted.status_code, 204)
            self.assertEqual(
                self.request(
                    "GET",
                    f"{chart_path}/export",
                    headers={"Authorization": f"Bearer {saved['access_token']}"},
                ).status_code,
                404,
            )

    def test_rate_limit_response_keeps_security_headers(self) -> None:
        for _ in range(12):
            response = self.request("POST", "/charts", json=self.payload)
            self.assertEqual(response.status_code, 200)
        limited = self.request("POST", "/charts", json=self.payload)
        self.assertEqual(limited.status_code, 429)
        self.assertEqual(limited.headers["cache-control"], "no-store")
        self.assertEqual(limited.headers["x-content-type-options"], "nosniff")

    def test_charts_include_natal_chart_when_place_is_known(self) -> None:
        response = self.request(
            "POST",
            "/charts",
            json={**self.payload, "latitude": 56.9496, "longitude": 24.1052},
        )
        self.assertEqual(response.status_code, 200, response.text)
        natal = response.json()["natal"]
        self.assertEqual(natal["planets"][0]["body"], "sun")
        self.assertIsNotNone(natal["angles"]["ascendant"])
        self.assertEqual(natal["houses"]["system"], "whole_sign")

    def test_portrait_endpoint_builds_three_systems(self) -> None:
        response = self.request(
            "POST",
            "/portraits",
            json={
                "name": "Иван",
                "birth_date": "1990-05-17",
                "birth_time": "13:00",
                "tz_id": "Europe/Riga",
                "latitude": 56.9496,
                "longitude": 24.1052,
                "time_accuracy": "exact",
                "consent": True,
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["portrait"]["level"], "extended")
        self.assertEqual(body["numerology"]["life_path"]["value"], 5)
        self.assertEqual(body["design"]["calc_version"], "1.0.0")
        self.assertEqual(body["astrology"]["zodiac"], "tropical")
        # Без сессии сервер выдаёт только базовый тираж: паспортные факты есть,
        # а платные интерпретации и общий вывод остаются на сервере.
        self.assertEqual(body["order"]["plan"], "free")
        section_ids = [section["id"] for section in body["portrait"]["sections"]]
        self.assertEqual(
            section_ids, ["essence", "strengths", "growth", "week"]
        )
        self.assertTrue(all(claim["system"] for claim in body["portrait"]["sections"][0]["claims"]))
        self.assertTrue(
            all(claim["explanation"] for claim in body["portrait"]["sections"][0]["claims"])
        )
        for key in ("details", "themes", "numerology_reading", "natal_reading", "reading"):
            self.assertNotIn(key, body if key == "reading" else body["portrait"])
        self.assertEqual(body["subject"]["name"], "Иван")
        self.assertEqual(body["subject"]["birth_date"], "1990-05-17")
        self.assertEqual(body["subject"]["birth_time"], "13:00")
        self.assertEqual(body["subject"]["time_accuracy"], "exact")

    def test_portrait_accepts_name_variants_and_primary(self) -> None:
        response = self.request(
            "POST",
            "/portraits",
            json={
                "name": "Мария Ивановна",
                "name_short": "Мария",
                "name_latin": "Maria Ivanova",
                "name_primary": "short",
                "birth_date": "1990-05-17",
                "consent": True,
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(set(body["numerology"]["names"]), {"full", "short", "latin"})
        self.assertEqual(body["numerology"]["primary_name"], "short")
        self.assertEqual(body["numerology"]["primary_writing"], "Мария")

    def test_portrait_with_unknown_time_returns_range(self) -> None:
        response = self.request(
            "POST",
            "/portraits",
            json={"name": "Иван", "birth_date": "1990-05-17", "consent": True},
        )
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["range"]["kind"], "unknown_time")
        self.assertEqual(body["portrait"]["level"], "basic")
        self.assertIn("birth_time", body["portrait"]["missing"])
        self.assertTrue(body["design"]["partial"])
        self.assertNotIn("reading", body)
        self.assertIsNone(body["astrology"]["angles"])
        self.assertIsNone(body["subject"]["birth_time"])
        self.assertEqual(body["subject"]["time_accuracy"], "unknown")
        self.assertIsNone(body["subject"]["place_label"])

    def test_portrait_requires_consent(self) -> None:
        response = self.request(
            "POST",
            "/portraits",
            json={"name": "Иван", "birth_date": "1990-05-17", "consent": False},
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("согласие", response.text.lower())

    def test_portrait_rejects_approximate_time_without_time(self) -> None:
        response = self.request(
            "POST",
            "/portraits",
            json={
                "name": "Иван",
                "birth_date": "1990-05-17",
                "consent": True,
                "time_accuracy": "approximate",
            },
        )
        self.assertEqual(response.status_code, 422)

    def test_request_responses_have_security_and_no_store_headers(self) -> None:
        response = self.request("POST", "/charts", json=self.payload)
        self.assertEqual(response.headers["x-content-type-options"], "nosniff")
        self.assertEqual(response.headers["referrer-policy"], "no-referrer")
        self.assertEqual(response.headers["cache-control"], "no-store")


if __name__ == "__main__":
    unittest.main()
