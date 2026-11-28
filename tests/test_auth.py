from __future__ import annotations

import asyncio
import os
import tempfile
import unittest
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest import mock

import httpx

from hd_api.app import create_app
from hd_api.auth import AuthStore, hash_password, reset_auth_store_for_tests


class AuthStoreTests(unittest.TestCase):
    def test_password_hash_is_salted_and_sessions_are_hashed(self) -> None:
        with tempfile.TemporaryDirectory() as tempdir:
            store = AuthStore(Path(tempdir) / "auth.sqlite3")
            user = store.create_user("Mark@Example.com", "Tpmndf123")
            self.assertEqual(user.email, "mark@example.com")
            self.assertNotEqual(hash_password("Tpmndf123"), hash_password("Tpmndf123"))
            self.assertIsNotNone(store.authenticate("MARK@example.com", "Tpmndf123"))
            self.assertIsNone(store.authenticate("mark@example.com", "wrong-password"))
            token = store.create_session(user.id)
            self.assertNotIn(token, (Path(tempdir) / "auth.sqlite3").read_bytes().decode("latin-1"))
            self.assertEqual(store.user_for_session(token).email, "mark@example.com")  # type: ignore[union-attr]
            store.delete_session(token)
            self.assertIsNone(store.user_for_session(token))

    def test_phone_can_be_used_as_a_login_alias(self) -> None:
        with tempfile.TemporaryDirectory() as tempdir:
            store = AuthStore(Path(tempdir) / "auth.sqlite3")
            user = store.create_user("mark@example.com", "Tpmndf123", "+7 (999) 123-45-67")
            self.assertEqual(user.phone, "+79991234567")
            self.assertIsNotNone(store.authenticate("8 999 123-45-67", "Tpmndf123"))
            self.assertIsNotNone(store.authenticate("+7 999 123 45 67", "Tpmndf123"))
            self.assertIsNone(store.authenticate("+7 999 123 45 67", "wrong-password"))
            self.assertIsNone(store.authenticate("+7 999 000 00 00", "Tpmndf123"))

    def test_password_reset_revokes_existing_sessions(self) -> None:
        with tempfile.TemporaryDirectory() as tempdir:
            store = AuthStore(Path(tempdir) / "auth.sqlite3")
            user = store.ensure_user("mark@example.com", "old-password")
            token = store.create_session(user.id)
            updated = store.set_password("mark@example.com", "new-password")
            self.assertEqual(updated.email, "mark@example.com")
            self.assertIsNone(store.authenticate("mark@example.com", "old-password"))
            self.assertIsNotNone(store.authenticate("mark@example.com", "new-password"))
            self.assertIsNone(store.user_for_session(token))

    def test_expired_session_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tempdir:
            path = Path(tempdir) / "auth.sqlite3"
            store = AuthStore(path)
            user = store.ensure_user("mark@example.com", "Tpmndf123")
            token = store.create_session(user.id, days=1)
            expired = (datetime.now(UTC) - timedelta(minutes=1)).isoformat()
            with store._connect() as connection:
                connection.execute(
                    "UPDATE sessions SET expires_at = ? WHERE user_id = ?", (expired, user.id)
                )
            self.assertIsNone(store.user_for_session(token))


class AuthApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_SESSION_DAYS": "30",
            },
        )
        self.env.start()
        reset_auth_store_for_tests()
        self.app = create_app()
        self.store = AuthStore(Path(self.tempdir.name) / "auth.sqlite3")
        self.store.ensure_user("markazhusin@gmail.com", "Tpmndf123", phone="+7 (999) 123-45-67")

    def tearDown(self) -> None:
        reset_auth_store_for_tests()
        self.env.stop()
        self.tempdir.cleanup()

    def test_login_me_and_logout_keep_a_cookie_session(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                bad = await client.post(
                    "/auth/login",
                    json={"email": "markazhusin@gmail.com", "password": "nope"},
                )
                self.assertEqual(bad.status_code, 401)
                self.assertNotIn("set-cookie", bad.headers)

                login = await client.post(
                    "/auth/login",
                    json={"email": "MARKAZHUSIN@gmail.com", "password": "Tpmndf123"},
                )
                self.assertEqual(login.status_code, 200, login.text)
                self.assertEqual(login.json()["user"]["email"], "markazhusin@gmail.com")
                cookie = login.headers["set-cookie"]
                self.assertIn("forma_session=", cookie)
                self.assertIn("HttpOnly", cookie)
                self.assertIn("Max-Age=2592000", cookie)

                me = await client.get("/auth/me")
                self.assertEqual(me.status_code, 200, me.text)
                self.assertEqual(me.json()["user"]["email"], "markazhusin@gmail.com")

                logout = await client.post("/auth/logout")
                self.assertEqual(logout.status_code, 200, logout.text)
                after = await client.get("/auth/me")
                self.assertEqual(after.status_code, 401)

        asyncio.run(flow())

    def test_register_creates_an_account_and_session(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                created = await client.post(
                    "/auth/register",
                    json={"email": "new@example.com", "password": "Tpmndf123"},
                )
                self.assertEqual(created.status_code, 201, created.text)
                self.assertEqual(created.json()["user"]["email"], "new@example.com")
                self.assertIn("forma_session=", created.headers["set-cookie"])

                me = await client.get("/auth/me")
                self.assertEqual(me.status_code, 200, me.text)
                self.assertEqual(me.json()["user"]["email"], "new@example.com")

                duplicate = await client.post(
                    "/auth/register",
                    json={"email": "NEW@example.com", "password": "Tpmndf123"},
                )
                self.assertEqual(duplicate.status_code, 400)
                self.assertIn("уже существует", duplicate.json()["detail"])

        asyncio.run(flow())

    def test_login_by_phone_identifier(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                login = await client.post(
                    "/auth/login",
                    json={"identifier": "8 (999) 123-45-67", "password": "Tpmndf123"},
                )
                self.assertEqual(login.status_code, 200, login.text)
                self.assertEqual(login.json()["user"]["phone"], "+79991234567")

                bad = await client.post(
                    "/auth/login",
                    json={"identifier": "8 (999) 000-00-00", "password": "Tpmndf123"},
                )
                self.assertEqual(bad.status_code, 401)
                self.assertEqual(bad.json()["detail"], "Неверный телефон или пароль.")

        asyncio.run(flow())

    def test_session_cookie_survives_a_new_client(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                login = await client.post(
                    "/auth/login",
                    json={"email": "markazhusin@gmail.com", "password": "Tpmndf123"},
                )
                token = login.cookies["forma_session"]
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app),
                base_url="http://test",
                cookies={"forma_session": token},
            ) as client:
                me = await client.get("/auth/me")
                self.assertEqual(me.status_code, 200, me.text)

        asyncio.run(flow())


if __name__ == "__main__":
    unittest.main()
