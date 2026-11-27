from __future__ import annotations

import io
import json
from unittest import TestCase, mock

from hd_api.geocoding import GeoapifyClient


class FakeResponse:
    status = 200

    def __init__(self, payload: object) -> None:
        self.buffer = io.BytesIO(json.dumps(payload).encode("utf-8"))

    def __enter__(self) -> FakeResponse:
        return self

    def __exit__(self, *args: object) -> None:
        return None

    def read(self, size: int = -1) -> bytes:
        return self.buffer.read(size)


class GeocodingTests(TestCase):
    @mock.patch("hd_api.geocoding.urlopen")
    def test_search_filters_missing_invalid_timezone_and_caches(
        self, mocked_urlopen: mock.Mock
    ) -> None:
        payload = {
            "results": [
                {
                    "formatted": "Riga, Latvia",
                    "lat": 56.9496,
                    "lon": 24.1052,
                    "timezone": {"name": "Europe/Riga"},
                    "place_id": "riga-id",
                },
                {
                    "formatted": "Bad time zone",
                    "lat": 1,
                    "lon": 2,
                    "timezone": {"name": "Mars/Olympus"},
                },
                {"formatted": "No zone", "lat": 1, "lon": 2},
            ]
        }
        features = []
        for result in payload["results"]:
            feature = {"properties": result}
            if "lat" in result:
                feature["geometry"] = {"coordinates": [result["lon"], result["lat"]]}
            features.append(feature)
        mocked_urlopen.return_value = FakeResponse({"features": features})
        client = GeoapifyClient("fake-key")
        first = client.search(" Riga  Latvia ")
        second = client.search("riga latvia")
        self.assertEqual(first, second)
        self.assertEqual(len(first), 1)
        self.assertEqual(first[0].tz_id, "Europe/Riga")
        self.assertEqual(first[0].lat, 56.9496)
        mocked_urlopen.assert_called_once()

    @mock.patch("hd_api.geocoding.urlopen")
    def test_non_success_provider_response_is_safe(self, mocked_urlopen: mock.Mock) -> None:
        response = FakeResponse({"results": []})
        response.status = 503
        mocked_urlopen.return_value = response
        with self.assertRaisesRegex(RuntimeError, "временно недоступен"):
            GeoapifyClient("fake-key").search("Tallinn")

    @mock.patch("hd_api.geocoding.urlopen")
    def test_bad_payload_is_rejected_as_temporary_provider_error(
        self, mocked_urlopen: mock.Mock
    ) -> None:
        mocked_urlopen.return_value = FakeResponse({"unexpected": "format"})
        self.assertEqual(GeoapifyClient("fake-key").search("Tallinn"), [])

    @mock.patch("hd_api.geocoding.urlopen")
    def test_open_meteo_ranks_exact_city_and_keeps_timezone(
        self, mocked_urlopen: mock.Mock
    ) -> None:
        mocked_urlopen.return_value = FakeResponse(
            {
                "results": [
                    {
                        "id": 1,
                        "name": "Тартус",
                        "country": "Сирия",
                        "latitude": 34.889,
                        "longitude": 35.886,
                        "timezone": "Asia/Damascus",
                        "population": 100000,
                    },
                    {
                        "id": 2,
                        "name": "Тарту",
                        "country": "Эстония",
                        "latitude": 58.38,
                        "longitude": 26.72,
                        "timezone": "Europe/Tallinn",
                        "population": 90000,
                    },
                ]
            }
        )
        from hd_api.geocoding import OpenMeteoClient

        results = OpenMeteoClient().search("Тарту")
        self.assertEqual(results[0].label, "Тарту, Эстония")
        self.assertEqual(results[0].tz_id, "Europe/Tallinn")

    @mock.patch("hd_api.geocoding.urlopen", side_effect=OSError("offline"))
    def test_local_city_index_works_offline(self, mocked_urlopen: mock.Mock) -> None:
        from hd_api.geocoding import OpenMeteoClient, ResilientGeocoder

        results = ResilientGeocoder([OpenMeteoClient()]).search("Рига")
        self.assertEqual(results[0].tz_id, "Europe/Riga")
        self.assertEqual(results[0].label, "Рига, Латвия")
        mocked_urlopen.assert_not_called()


if __name__ == "__main__":
    import unittest

    unittest.main()
