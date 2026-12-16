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
from hd_api.auth import AuthStore, IdentityConflict, hash_password, reset_auth_store_for_tests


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

    def test_oauth_identity_is_keyed_by_subject_not_by_email(self) -> None:
        with tempfile.TemporaryDirectory() as tempdir:
            store = AuthStore(Path(tempdir) / "auth.sqlite3")
            local = store.create_user("shared@example.com", "Tpmndf123")

            with self.assertRaises(IdentityConflict):
                store.find_or_create_oauth_user("vk", "vk-42", "shared@example.com")

            oauth = store.find_or_create_oauth_user("vk", "vk-42", "fresh@example.com")
            self.assertEqual(oauth.email, "fresh@example.com")
            self.assertEqual(store.find_or_create_oauth_user("vk", "vk-42", "").id, oauth.id)
            self.assertEqual(store.list_identities(oauth.id), ["vk"])

            linked = store.link_identity("yandex", "ya-7", oauth.id)
            self.assertEqual(linked.id, oauth.id)
            self.assertEqual(set(store.list_identities(oauth.id)), {"vk", "yandex"})

            with self.assertRaises(IdentityConflict):
                store.link_identity("vk", "vk-42", local.id)
            with self.assertRaises(IdentityConflict):
                store.link_identity("telegram", "tg-1", local.id, "fresh@example.com")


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

    def test_session_cookie_can_span_the_app_subdomain(self) -> None:
        """Один cookie на 611.su и app.611.su, чтобы вход не терялся при переходе."""

        async def flow() -> None:
            with mock.patch.dict(os.environ, {"HD_COOKIE_DOMAIN": ".611.su"}):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=self.app), base_url="http://test"
                ) as client:
                    login = await client.post(
                        "/auth/login",
                        json={"email": "markazhusin@gmail.com", "password": "Tpmndf123"},
                    )
                    self.assertEqual(login.status_code, 200, login.text)
                    self.assertIn("Domain=.611.su", login.headers["set-cookie"])
                    logout = await client.post("/auth/logout")
                    self.assertEqual(logout.status_code, 200, logout.text)
                    self.assertIn("Domain=.611.su", logout.headers["set-cookie"])

        asyncio.run(flow())

    def test_register_creates_an_account_and_session(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                created = await client.post(
                    "/auth/register",
                    json={
                        "email": "new@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                    },
                )
                self.assertEqual(created.status_code, 201, created.text)
                self.assertEqual(created.json()["user"]["email"], "new@example.com")
                self.assertIn("forma_session=", created.headers["set-cookie"])

                me = await client.get("/auth/me")
                self.assertEqual(me.status_code, 200, me.text)
                self.assertEqual(me.json()["user"]["email"], "new@example.com")

                duplicate = await client.post(
                    "/auth/register",
                    json={
                        "email": "NEW@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                    },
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

    def test_profile_updates_validate_and_never_auto_merge(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                await client.post(
                    "/auth/login",
                    json={"email": "markazhusin@gmail.com", "password": "Tpmndf123"},
                )
                bad_email = await client.post("/me/email", json={"email": "bad@@mail"})
                self.assertEqual(bad_email.status_code, 400, bad_email.text)
                bad_phone = await client.post("/me/phone", json={"phone": "123"})
                self.assertEqual(bad_phone.status_code, 400, bad_phone.text)

                other = await client.post(
                    "/auth/register",
                    json={
                        "email": "other@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                    },
                )
                other_token = other.cookies["forma_session"]

            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app),
                base_url="http://test",
                cookies={"forma_session": other_token},
            ) as client:
                phone_conflict = await client.post(
                    "/me/phone", json={"phone": "+7 (999) 123-45-67"}
                )
                self.assertEqual(phone_conflict.status_code, 409, phone_conflict.text)
                email_conflict = await client.post(
                    "/me/email", json={"email": "markazhusin@gmail.com"}
                )
                self.assertEqual(email_conflict.status_code, 409, email_conflict.text)

            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                await client.post(
                    "/auth/login",
                    json={"email": "markazhusin@gmail.com", "password": "Tpmndf123"},
                )
                updated = await client.post("/me/email", json={"email": "New.Address@Example.com"})
                self.assertEqual(updated.status_code, 200, updated.text)
                self.assertEqual(updated.json()["user"]["email"], "new.address@example.com")

        asyncio.run(flow())

    def test_privileged_phone_grants_extended_entitlement(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                await client.post(
                    "/auth/login",
                    json={"email": "markazhusin@gmail.com", "password": "Tpmndf123"},
                )
                updated = await client.post("/me/phone", json={"phone": "+7 912 245-55-21"})
                self.assertEqual(updated.status_code, 200, updated.text)
                self.assertEqual(updated.json()["user"]["phone"], "+79122455521")
                self.assertEqual(updated.json()["user"]["entitlement"], "extended")

        asyncio.run(flow())


class EmailLoginAndPasskeyTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_ENV": "development",
                "HD_PUBLIC_ORIGIN": "https://611.su",
            },
        )
        self.env.start()
        reset_auth_store_for_tests()
        self.app = create_app()
        self.store = AuthStore(Path(self.tempdir.name) / "auth.sqlite3")
        self.store.ensure_user("login@example.com", "Tpmndf123")

    def tearDown(self) -> None:
        reset_auth_store_for_tests()
        self.env.stop()
        self.tempdir.cleanup()

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app), base_url="http://test"
        )

    def test_email_login_link_is_single_use_and_does_not_reveal_unknown_users(self) -> None:
        async def flow() -> None:
            with mock.patch("hd_api.email.send_email_login") as deliver:
                async with self.client() as client:
                    unknown = await client.post(
                        "/auth/email/login", json={"email": "nobody@example.com"}
                    )
                    self.assertEqual(unknown.status_code, 200, unknown.text)
                    self.assertTrue(unknown.json()["ok"])
                    deliver.assert_not_called()

                    sent = await client.post(
                        "/auth/email/login", json={"email": "login@example.com"}
                    )
                    self.assertEqual(sent.status_code, 200, sent.text)
                    deliver.assert_called_once()
                    token = deliver.call_args.args[1]

                    await client.post("/auth/email/login", json={"email": "login@example.com"})
                    deliver.assert_called_once()

                async with self.client() as signed_in:
                    verified = await signed_in.post("/auth/email/verify", json={"token": token})
                    self.assertEqual(verified.status_code, 200, verified.text)
                    self.assertEqual(verified.json()["user"]["email"], "login@example.com")
                    me = await signed_in.get("/auth/me")
                    self.assertEqual(me.status_code, 200, me.text)

                async with self.client() as reused:
                    again = await reused.post("/auth/email/verify", json={"token": token})
                    self.assertEqual(again.status_code, 401, again.text)

        asyncio.run(flow())

    def test_password_can_be_added_only_after_email_is_verified(self) -> None:
        from hd_api.auth import AuthError

        unverified = self.store.create_user(
            "pending@example.com", "Tpmndf123", email_verified=False
        )
        with self.assertRaises(AuthError):
            self.store.set_own_password(unverified.id, "NewPassword123")

        async def flow() -> None:
            async with self.client() as client:
                weak = await client.post(
                    "/auth/login",
                    json={"identifier": "login@example.com", "password": "Tpmndf123"},
                )
                self.assertEqual(weak.status_code, 200, weak.text)
                short = await client.post("/me/password", json={"password": "short"})
                self.assertEqual(short.status_code, 400, short.text)

                current_session = client.cookies.get("forma_session")
                account = self.store.find_user_by_email("login@example.com")
                assert account is not None
                other_session = self.store.create_session(account.id)

                saved = await client.post("/me/password", json={"password": "NewPassword123"})
                self.assertEqual(saved.status_code, 200, saved.text)
                self.assertIsNotNone(self.store.user_for_session(current_session))
                self.assertIsNone(self.store.user_for_session(other_session))

            async with self.client() as fresh:
                logged = await fresh.post(
                    "/auth/login",
                    json={"identifier": "login@example.com", "password": "NewPassword123"},
                )
                self.assertEqual(logged.status_code, 200, logged.text)

        asyncio.run(flow())

    def test_passkey_challenges_are_scoped_and_credentials_round_trip(self) -> None:
        user = self.store.find_user_by_email("login@example.com")
        assert user is not None
        self.store.create_passkey_challenge("challenge-1", "register", user.id)
        self.assertFalse(
            self.store.consume_passkey_challenge("challenge-1", "register", "someone-else")
        )
        self.assertTrue(self.store.consume_passkey_challenge("challenge-1", "register", user.id))
        self.assertFalse(self.store.consume_passkey_challenge("challenge-1", "register", user.id))

        self.store.add_passkey(
            user.id, "credential-1", b"public-key-bytes", 0, "internal", "Ключ на этом устройстве"
        )
        listed = self.store.list_passkeys(user.id)
        self.assertEqual(len(listed), 1)
        self.assertEqual(listed[0]["credential_id"], "credential-1")
        record = self.store.get_passkey("credential-1")
        assert record is not None
        self.assertEqual(record["public_key"], b"public-key-bytes")
        self.store.update_passkey("credential-1", 3)
        self.assertEqual(self.store.get_passkey("credential-1")["sign_count"], 3)  # type: ignore[index]
        self.assertTrue(self.store.delete_passkey(user.id, "credential-1"))
        self.assertIsNone(self.store.get_passkey("credential-1"))

    def test_passkey_option_endpoints_are_available(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                denied = await client.post("/me/passkeys/options")
                self.assertEqual(denied.status_code, 401, denied.text)

                await client.post(
                    "/auth/login",
                    json={"identifier": "login@example.com", "password": "Tpmndf123"},
                )
                empty = await client.get("/me/passkeys")
                self.assertEqual(empty.status_code, 200, empty.text)
                self.assertEqual(empty.json()["passkeys"], [])

                registration = await client.post("/me/passkeys/options")
                self.assertEqual(registration.status_code, 200, registration.text)
                self.assertEqual(registration.json()["rp"]["id"], "611.su")
                self.assertTrue(registration.json()["challenge"])

                authentication = await client.post("/auth/passkey/options")
                self.assertEqual(authentication.status_code, 200, authentication.text)
                self.assertEqual(authentication.json()["rpId"], "611.su")

                missing = await client.delete("/me/passkeys/does-not-exist")
                self.assertEqual(missing.status_code, 404, missing.text)

        asyncio.run(flow())


if __name__ == "__main__":
    unittest.main()
