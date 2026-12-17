from __future__ import annotations

import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from cryptography.fernet import Fernet

from hd_api.app import create_app
from hd_api.auth import AuthStore, reset_auth_store_for_tests
from hd_api.board import BoardStore, BoardUnavailable

ITEM = {
    "kind": "thought",
    "title": "Заметил закономерность",
    "note": "Проверить в обычном дне.",
    "status": "new",
    "source": "portrait",
    "source_section": "Сильные стороны",
    "quote": "Гибкость и быстрая обучаемость.",
    "position": {"x": 120, "y": 80},
    "parent_id": None,
}


def _key() -> str:
    return Fernet.generate_key().decode("ascii")


class BoardStoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.path = Path(self.tempdir.name) / "library.sqlite3"
        self.store = BoardStore(self.path, _key())

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def test_payload_is_encrypted_at_rest(self) -> None:
        item = self.store.create("user-a", ITEM)
        raw = self.path.read_bytes()
        self.assertNotIn("Заметил закономерность".encode(), raw)
        self.assertNotIn("Гибкость и быстрая обучаемость".encode(), raw)
        restored = self.store.get("user-a", item.id)
        self.assertIsNotNone(restored)
        assert restored is not None
        self.assertEqual(restored.as_dict()["title"], ITEM["title"])
        self.assertEqual(restored.payload["position"], ITEM["position"])

    def test_update_keeps_created_at_and_merges_payload(self) -> None:
        item = self.store.create("user-a", ITEM)
        updated = self.store.update(
            "user-a", item.id, {"status": "done", "position": {"x": 400, "y": 220}}
        )
        self.assertIsNotNone(updated)
        assert updated is not None
        self.assertEqual(updated.created_at, item.created_at)
        self.assertEqual(updated.payload["title"], ITEM["title"])
        self.assertEqual(updated.payload["status"], "done")
        self.assertEqual(updated.payload["position"], {"x": 400, "y": 220})

    def test_growth_fields_are_stored_and_merged(self) -> None:
        item = self.store.create(
            "user-a",
            {
                **ITEM,
                "kind": "hypothesis",
                "direction": "self",
                "evidence": "explore",
                "outcome": "partial",
                "due_on": "2026-12-05",
                "checkins": ["2026-11-29", "2026-11-28"],
            },
        )
        raw = self.path.read_bytes()
        self.assertNotIn(b"2026-12-05", raw)
        restored = self.store.get("user-a", item.id)
        assert restored is not None
        self.assertEqual(restored.payload["direction"], "self")
        self.assertEqual(restored.payload["evidence"], "explore")
        self.assertEqual(restored.payload["outcome"], "partial")
        self.assertEqual(restored.payload["due_on"], "2026-12-05")
        self.assertEqual(restored.payload["checkins"], ["2026-11-29", "2026-11-28"])

        updated = self.store.update("user-a", item.id, {"outcome": "confirmed"})
        assert updated is not None
        self.assertEqual(updated.payload["outcome"], "confirmed")
        self.assertEqual(updated.payload["direction"], "self")

    def test_other_accounts_cannot_read_update_or_delete(self) -> None:
        item = self.store.create("user-a", ITEM)
        self.assertIsNone(self.store.get("user-b", item.id))
        self.assertIsNone(self.store.update("user-b", item.id, {"status": "done"}))
        self.assertFalse(self.store.delete("user-b", item.id))
        self.assertEqual(self.store.list("user-b"), [])
        self.assertTrue(self.store.delete("user-a", item.id))
        self.assertEqual(self.store.list("user-a"), [])

    def test_deleting_parent_returns_children_to_the_surface(self) -> None:
        parent = self.store.create("user-a", ITEM)
        child = self.store.create("user-a", {**ITEM, "title": "Шаг", "parent_id": parent.id})
        self.assertEqual(child.payload["parent_id"], parent.id)

        self.assertTrue(self.store.delete("user-a", parent.id))
        restored = self.store.get("user-a", child.id)
        assert restored is not None
        self.assertIsNone(restored.payload["parent_id"])

    def test_invalid_key_is_reported(self) -> None:
        with self.assertRaises(BoardUnavailable):
            BoardStore(Path(self.tempdir.name) / "other.sqlite3", "not-a-fernet-key")


class BoardApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_DATABASE_PATH": str(Path(self.tempdir.name) / "library.sqlite3"),
                "HD_DATA_ENCRYPTION_KEY": _key(),
                "HD_ENV": "development",
                "HD_PUBLIC_ORIGIN": "",
                "HD_YANDEX_CLIENT_ID": "",
                "HD_YANDEX_CLIENT_SECRET": "",
                "HD_TELEGRAM_BOT_TOKEN": "",
                "HD_TELEGRAM_BOT_USERNAME": "",
            },
        )
        self.env.start()
        reset_auth_store_for_tests()
        self.app = create_app()
        self.auth = AuthStore(Path(self.tempdir.name) / "auth.sqlite3")
        alice = self.auth.ensure_user("alice@example.com", "Tpmndf123")
        bob = self.auth.ensure_user("bob@example.com", "Tpmndf123")
        self.alice = self.auth.create_session(alice.id)
        self.bob = self.auth.create_session(bob.id)

    def tearDown(self) -> None:
        reset_auth_store_for_tests()
        self.env.stop()
        self.tempdir.cleanup()

    def client(self, session: str | None = None) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app),
            base_url="http://test",
            cookies={"forma_session": session} if session else {},
        )

    def test_board_requires_login(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                self.assertEqual((await client.get("/me/board")).status_code, 401)

        asyncio.run(flow())

    def test_create_update_list_export_and_delete_are_owner_scoped(self) -> None:
        async def flow() -> None:
            async with self.client(self.alice) as client:
                created = await client.post("/me/board", json=ITEM)
                self.assertEqual(created.status_code, 201, created.text)
                item_id = created.json()["item"]["id"]
                self.assertEqual(created.json()["item"]["source"], "portrait")
                self.assertIsNone(created.json()["item"]["parent_id"])

                nested = await client.post(
                    "/me/board", json={**ITEM, "title": "Шаг", "parent_id": item_id}
                )
                self.assertEqual(nested.status_code, 201, nested.text)
                self.assertEqual(nested.json()["item"]["parent_id"], item_id)
                self_loop = await client.patch(f"/me/board/{item_id}", json={"parent_id": item_id})
                self.assertEqual(self_loop.status_code, 400)
                await client.delete(f"/me/board/{nested.json()['item']['id']}")

                listed = await client.get("/me/board")
                self.assertEqual(len(listed.json()["items"]), 1)

                patched = await client.patch(
                    f"/me/board/{item_id}", json={"status": "done", "title": "Проверил"}
                )
                self.assertEqual(patched.status_code, 200, patched.text)
                self.assertEqual(patched.json()["item"]["status"], "done")
                self.assertEqual(patched.json()["item"]["quote"], ITEM["quote"])

                empty = await client.patch(f"/me/board/{item_id}", json={})
                self.assertEqual(empty.status_code, 400)

                export = await client.get("/me/export")
                self.assertEqual(export.status_code, 200)
                self.assertEqual(export.json()["board"][0]["id"], item_id)

            async with self.client(self.bob) as other:
                self.assertEqual((await other.get("/me/board")).json()["items"], [])
                denied = await other.patch(f"/me/board/{item_id}", json={"status": "done"})
                self.assertEqual(denied.status_code, 404)
                self.assertEqual((await other.delete(f"/me/board/{item_id}")).status_code, 404)

            async with self.client(self.alice) as client:
                deleted = await client.delete(f"/me/board/{item_id}")
                self.assertEqual(deleted.status_code, 204)
                self.assertEqual((await client.get("/me/board")).json()["items"], [])

        asyncio.run(flow())

    def test_invalid_payload_is_rejected(self) -> None:
        async def flow() -> None:
            async with self.client(self.alice) as client:
                too_long = await client.post("/me/board", json={**ITEM, "title": "x" * 200})
                self.assertEqual(too_long.status_code, 422)
                unknown_user = await client.post(
                    "/me/board", json={**ITEM, "user_id": "someone-else"}
                )
                self.assertEqual(unknown_user.status_code, 422)
                bad_counter = await client.post(
                    "/me/board",
                    json={**ITEM, "kind": "counter", "counter_started_at": "not-a-date"},
                )
                self.assertEqual(bad_counter.status_code, 422)

        asyncio.run(flow())

    def test_growth_card_fields_round_trip(self) -> None:
        async def flow() -> None:
            async with self.client(self.alice) as client:
                created = await client.post(
                    "/me/board",
                    json={
                        **ITEM,
                        "kind": "hypothesis",
                        "title": "Самостоятельность в решениях",
                        "direction": "self",
                        "evidence": "explore",
                        "outcome": "partial",
                        "due_on": "2026-12-05",
                        "checkins": ["2026-11-29", "2026-11-28", "2026-11-29"],
                    },
                )
                self.assertEqual(created.status_code, 201, created.text)
                item = created.json()["item"]
                self.assertEqual(item["kind"], "hypothesis")
                self.assertEqual(item["direction"], "self")
                self.assertEqual(item["evidence"], "explore")
                self.assertEqual(item["outcome"], "partial")
                self.assertEqual(item["due_on"], "2026-12-05")
                self.assertEqual(item["checkins"], ["2026-11-28", "2026-11-29"])

                patched = await client.patch(
                    f"/me/board/{item['id']}",
                    json={"outcome": "confirmed", "checkins": ["2026-11-29"]},
                )
                self.assertEqual(patched.status_code, 200, patched.text)
                self.assertEqual(patched.json()["item"]["outcome"], "confirmed")
                self.assertEqual(patched.json()["item"]["checkins"], ["2026-11-29"])

                listed = await client.get("/me/board")
                self.assertEqual(listed.json()["items"][0]["direction"], "self")
                export = await client.get("/me/export")
                self.assertEqual(export.json()["board"][0]["evidence"], "explore")

                habit = await client.post(
                    "/me/board",
                    json={**ITEM, "kind": "habit", "title": "15 минут письма"},
                )
                self.assertEqual(habit.status_code, 201, habit.text)
                self.assertEqual(habit.json()["item"]["evidence"], "experience")

        asyncio.run(flow())

    def test_growth_card_fields_are_validated(self) -> None:
        async def flow() -> None:
            async with self.client(self.alice) as client:
                for invalid in (
                    {"direction": "money"},
                    {"evidence": "rumour"},
                    {"outcome": "maybe"},
                    {"axis": "money"},
                    {"pole": "c"},
                    {"due_on": "5 декабря"},
                    {"checkins": ["2026-11-29", "29.11.2026"]},
                    {"checkins": ["2026-11-29"] * 401},
                ):
                    response = await client.post("/me/board", json={**ITEM, **invalid})
                    self.assertEqual(response.status_code, 422, (invalid, response.text))

        asyncio.run(flow())

    def test_axis_card_fields_round_trip(self) -> None:
        async def flow() -> None:
            async with self.client(self.alice) as client:
                created = await client.post(
                    "/me/board",
                    json={
                        **ITEM,
                        "kind": "hypothesis",
                        "title": "Проверить структуру",
                        "axis": "structure",
                        "pole": "a",
                        "outcome": "confirmed",
                    },
                )
                self.assertEqual(created.status_code, 201, created.text)
                item = created.json()["item"]
                self.assertEqual(item["axis"], "structure")
                self.assertEqual(item["pole"], "a")

                patched = await client.patch(
                    f"/me/board/{item['id']}", json={"axis": "bonding", "pole": "b"}
                )
                self.assertEqual(patched.status_code, 200, patched.text)
                self.assertEqual(patched.json()["item"]["axis"], "bonding")
                self.assertEqual(patched.json()["item"]["pole"], "b")

                listed = await client.get("/me/board")
                self.assertEqual(listed.json()["items"][0]["axis"], "bonding")
                export = await client.get("/me/export")
                self.assertEqual(export.json()["board"][0]["pole"], "b")

        asyncio.run(flow())

    def test_counter_card_keeps_start_time(self) -> None:
        async def flow() -> None:
            async with self.client(self.alice) as client:
                created = await client.post(
                    "/me/board",
                    json={
                        **ITEM,
                        "kind": "counter",
                        "title": "Не курю",
                        "note": "",
                        "quote": "",
                        "counter_started_at": "2026-11-29T10:00:00+03:00",
                    },
                )
                self.assertEqual(created.status_code, 201, created.text)
                item = created.json()["item"]
                self.assertEqual(item["kind"], "counter")
                self.assertEqual(item["counter_started_at"], "2026-11-29T07:00:00Z")

                restarted = await client.patch(
                    f"/me/board/{item['id']}",
                    json={"counter_started_at": "2026-11-30T09:30:00Z"},
                )
                self.assertEqual(restarted.status_code, 200, restarted.text)
                self.assertEqual(
                    restarted.json()["item"]["counter_started_at"],
                    "2026-11-30T09:30:00Z",
                )
                self.assertEqual(restarted.json()["item"]["title"], "Не курю")

        asyncio.run(flow())

    def test_account_deletion_removes_board(self) -> None:
        async def flow() -> None:
            async with self.client(self.alice) as client:
                await client.post("/me/board", json=ITEM)
                me = await client.get("/me")
                user_id = me.json()["user"]["id"]
                deleted = await client.delete("/me")
                self.assertEqual(deleted.status_code, 204)

            async with self.client(self.alice) as client:
                self.assertEqual((await client.get("/me/board")).status_code, 401)

            store = BoardStore(
                Path(self.tempdir.name) / "library.sqlite3",
                os.environ["HD_DATA_ENCRYPTION_KEY"],
            )
            self.assertEqual(store.list(user_id), [])

        asyncio.run(flow())
