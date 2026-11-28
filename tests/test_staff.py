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
from hd_api.auth import (
    ROLE_FREE_UNLIMITED,
    ROLE_STAFF,
    AuthStore,
    is_staff,
    reset_auth_store_for_tests,
    user_entitlement,
)

PAYLOAD = {
    "portrait": {"level": "basic", "sections": []},
    "numerology": {"primary_writing": "Анна"},
    "subject": {"birth_date": "1990-01-01"},
}


class StaffAndPortraitLimitTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_DATABASE_PATH": str(Path(self.tempdir.name) / "library.sqlite3"),
                "HD_DATA_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
                "HD_ENV": "development",
                "HD_STAFF_IDENTIFIERS": "boss@example.com",
                "HD_PUBLIC_ORIGIN": "https://611.su",
            },
        )
        self.env.start()
        reset_auth_store_for_tests()
        self.app = create_app()
        self.store = AuthStore(Path(self.tempdir.name) / "auth.sqlite3")
        self.boss = self.store.ensure_user("boss@example.com", "Tpmndf123")
        self.user = self.store.ensure_user("client@example.com", "Tpmndf123")
        self.unlimited = self.store.ensure_user("vip@example.com", "Tpmndf123")
        self.boss_session = self.store.create_session(self.boss.id)
        self.user_session = self.store.create_session(self.user.id)
        self.unlimited_session = self.store.create_session(self.unlimited.id)

    def tearDown(self) -> None:
        reset_auth_store_for_tests()
        self.env.stop()
        self.tempdir.cleanup()

    def client(self, session: str) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app),
            base_url="http://test",
            cookies={"forma_session": session},
        )

    def test_bootstrap_role_and_unlimited_defaults(self) -> None:
        self.assertEqual(self.boss.role, ROLE_STAFF)
        self.assertTrue(is_staff(self.boss))
        self.assertIn(self.boss.id, [item.id for item in self.store.list_staff()])
        self.assertEqual(user_entitlement(self.boss, self.store), "extended")
        self.assertEqual(self.user.role, "user")
        self.assertFalse(is_staff(self.user))
        self.assertIsNone(user_entitlement(self.user, self.store))
        self.store.add_unlimited("+7 (999) 123-45-67", "boss@example.com")
        self.assertIn("+79991234567", self.store.list_unlimited())
        self.assertEqual(user_entitlement(self.user, self.store), None)
        self.store.add_unlimited("client@example.com", "boss@example.com")
        self.assertEqual(user_entitlement(self.user, self.store), "extended")
        self.assertTrue(self.store.remove_unlimited("client@example.com"))
        self.assertIsNone(user_entitlement(self.user, self.store))

    def test_invite_is_single_use_and_grants_free_unlimited_without_admin(self) -> None:
        code, invite = self.store.create_invite("client@example.com", self.boss.id)
        self.assertEqual(invite["target"], "client@example.com")
        self.assertEqual(invite["role"], ROLE_FREE_UNLIMITED)
        self.assertEqual(len(self.store.list_invites()), 1)
        self.assertNotIn(code, str(self.store.list_invites()))
        with self.assertRaises(ValueError):
            self.store.redeem_invite(code, self.unlimited.id)
        promoted = self.store.redeem_invite(code, self.user.id)
        self.assertEqual(promoted.role, ROLE_FREE_UNLIMITED)
        self.assertFalse(is_staff(promoted))
        self.assertEqual(user_entitlement(promoted, self.store), "extended")
        self.assertIn(promoted.id, [item.id for item in self.store.list_free_unlimited()])
        self.assertNotIn(promoted.id, [item.id for item in self.store.list_staff()])
        with self.assertRaises(ValueError):
            self.store.redeem_invite(code, self.user.id)
        with self.assertRaises(ValueError):
            self.store.redeem_invite("unknown", self.user.id)

    def test_role_can_be_granted_by_phone(self) -> None:
        self.store.set_phone(self.user.id, "+7 (916) 111-22-33")
        target = self.store.find_user("+79161112233")
        self.assertIsNotNone(target)
        assert target is not None
        updated = self.store.set_role(target.id, ROLE_FREE_UNLIMITED)
        self.assertEqual(updated.role, ROLE_FREE_UNLIMITED)
        self.assertEqual(user_entitlement(updated, self.store), "extended")
        self.assertFalse(is_staff(updated))
        self.assertIn(updated.id, [item.id for item in self.store.list_free_unlimited()])
        self.assertNotIn(updated.id, [item.id for item in self.store.list_staff()])

    def test_api_rejects_non_staff_and_manages_unlimited(self) -> None:
        async def flow() -> None:
            async with self.client(self.user_session) as client:
                denied = await client.get("/staff/overview")
                self.assertEqual(denied.status_code, 403)
            async with self.client(self.boss_session) as client:
                overview = await client.get("/staff/overview")
                self.assertEqual(overview.status_code, 200, overview.text)
                self.assertIn("client@example.com", [u["email"] for u in overview.json()["users"]])
                self.assertIn("free_unlimited", overview.json())
                granted = await client.post(
                    "/staff/roles", json={"identifier": "client@example.com"}
                )
                self.assertEqual(granted.status_code, 200, granted.text)
                self.assertEqual(granted.json()["user"]["role"], ROLE_FREE_UNLIMITED)
                self.assertEqual(granted.json()["user"]["entitlement"], "extended")
                added = await client.post(
                    "/staff/unlimited", json={"identifier": "client@example.com"}
                )
                self.assertEqual(added.status_code, 200, added.text)
                self.assertIn("client@example.com", added.json()["items"])
                removed = await client.post(
                    "/staff/unlimited/remove", json={"identifier": "client@example.com"}
                )
                self.assertEqual(removed.status_code, 200, removed.text)
                self.assertNotIn("client@example.com", removed.json()["items"])
                invited = await client.post(
                    "/staff/invites", json={"target": "new@example.com"}
                )
                self.assertEqual(invited.status_code, 200, invited.text)
                invite_url = invited.json()["url"]
                self.assertTrue(invite_url.startswith("https://611.su/staff?invite="))
                sent = await client.post(
                    "/staff/invites/send", json={"email": "new@example.com"}
                )
                self.assertEqual(sent.status_code, 200, sent.text)
                self.assertFalse(sent.json()["sent"])
            async with self.client(self.user_session) as client:
                still_denied = await client.get("/staff/overview")
                self.assertEqual(still_denied.status_code, 403)
                me = await client.get("/auth/me")
                self.assertEqual(me.json()["user"]["entitlement"], "extended")

        asyncio.run(flow())

    def test_redeem_endpoint_grants_access_without_admin(self) -> None:
        code, _ = self.store.create_invite("client@example.com", self.boss.id)
        async def flow() -> None:
            async with self.client(self.user_session) as client:
                result = await client.post("/staff/invites/redeem", json={"code": code})
                self.assertEqual(result.status_code, 200, result.text)
                self.assertEqual(result.json()["user"]["role"], ROLE_FREE_UNLIMITED)
                self.assertEqual(result.json()["user"]["entitlement"], "extended")
                overview = await client.get("/staff/overview")
                self.assertEqual(overview.status_code, 403)

        asyncio.run(flow())

    def test_existing_admin_roles_and_invites_are_migrated(self) -> None:
        old = self.store.ensure_user("old@example.com", "Tpmndf123")
        with self.store._connect() as connection:
            connection.execute(
                "UPDATE users SET role = ? WHERE id = ?", (ROLE_STAFF, old.id)
            )
            connection.execute(
                "INSERT INTO staff_invites "
                "(code_hash, target, role, created_by, created_at, expires_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (
                    "legacy-code-hash",
                    "client@example.com",
                    ROLE_STAFF,
                    self.boss.id,
                    "2026-01-01T00:00:00+00:00",
                    "2099-01-01T00:00:00+00:00",
                ),
            )
        migrated = AuthStore(Path(self.tempdir.name) / "auth.sqlite3")
        migrated_old = migrated.get_user_by_id(old.id)
        migrated_boss = migrated.get_user_by_id(self.boss.id)
        self.assertIsNotNone(migrated_old)
        self.assertIsNotNone(migrated_boss)
        assert migrated_old is not None
        assert migrated_boss is not None
        self.assertEqual(migrated_old.role, ROLE_FREE_UNLIMITED)
        self.assertEqual(migrated_boss.role, ROLE_STAFF)
        self.assertIn(migrated_boss.id, [item.id for item in migrated.list_staff()])
        invites = migrated.list_invites()
        self.assertEqual(invites[0]["role"], ROLE_FREE_UNLIMITED)

    def test_api_enforces_one_portrait_but_allows_recalculation(self) -> None:
        async def flow() -> None:
            async with self.client(self.user_session) as client:
                first = await client.post(
                    "/me/portraits",
                    json={"portrait": PAYLOAD, "consent": True, "consent_version": "1"},
                )
                self.assertEqual(first.status_code, 201, first.text)
                portrait_id = first.json()["portrait"]["id"]
                second = await client.post(
                    "/me/portraits",
                    json={"portrait": PAYLOAD, "consent": True, "consent_version": "1"},
                )
                self.assertEqual(second.status_code, 409, second.text)
                replaced = await client.post(
                    "/me/portraits",
                    json={
                        "portrait": PAYLOAD,
                        "consent": True,
                        "consent_version": "1",
                        "replace_id": portrait_id,
                    },
                )
                self.assertEqual(replaced.status_code, 201, replaced.text)
                self.assertEqual(replaced.json()["portrait"]["id"], portrait_id)
                items = await client.get("/me/portraits")
                self.assertEqual(len(items.json()["items"]), 1)
                missing = await client.post(
                    "/me/portraits",
                    json={
                        "portrait": PAYLOAD,
                        "consent": True,
                        "consent_version": "1",
                        "replace_id": "unknown",
                    },
                )
                self.assertEqual(missing.status_code, 404)

            async with self.client(self.unlimited_session) as client:
                self.store.add_unlimited("vip@example.com", "boss@example.com")
                for _ in range(2):
                    allowed = await client.post(
                        "/me/portraits",
                        json={"portrait": PAYLOAD, "consent": True, "consent_version": "1"},
                    )
                    self.assertEqual(allowed.status_code, 201, allowed.text)

        asyncio.run(flow())
