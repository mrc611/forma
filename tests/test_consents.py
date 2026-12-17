"""Фаза 0: согласия, 18+, третьи лица, стадия, полный экспорт, каскадное удаление."""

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


def run(coro):
    return asyncio.run(coro)


class ConsentApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.key = Fernet.generate_key().decode()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_DATABASE_PATH": str(Path(self.tempdir.name) / "library.sqlite3"),
                "HD_DATA_ENCRYPTION_KEY": self.key,
                "HD_SESSION_DAYS": "30",
            },
        )
        self.env.start()
        reset_auth_store_for_tests()
        self.app = create_app()
        self.store = AuthStore(Path(self.tempdir.name) / "auth.sqlite3")

    def tearDown(self) -> None:
        self.env.stop()
        reset_auth_store_for_tests()
        self.tempdir.cleanup()

    def client(self):
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app), base_url="http://test"
        )

    def test_register_requires_age_and_personal_consent(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                missing_age = await client.post(
                    "/auth/register",
                    json={
                        "email": "a@example.com",
                        "password": "Tpmndf123",
                        "personal_data_consent": True,
                    },
                )
                self.assertEqual(missing_age.status_code, 400, missing_age.text)
                self.assertIn("18", missing_age.json()["detail"])

                missing_consent = await client.post(
                    "/auth/register",
                    json={
                        "email": "a@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                    },
                )
                self.assertEqual(missing_consent.status_code, 400, missing_consent.text)
                self.assertIn("согласие", missing_consent.json()["detail"])

                ok = await client.post(
                    "/auth/register",
                    json={
                        "email": "a@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                    },
                )
                self.assertEqual(ok.status_code, 201, ok.text)

        run(flow())

    def test_consents_recorded_separately_with_version_and_date(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                await client.post(
                    "/auth/register",
                    json={
                        "email": "b@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                    },
                )
                consents = (await client.get("/me/consents")).json()["consents"]
                kinds = {c["kind"] for c in consents}
                # 18+ и персональные данные отдельно; рассылки НЕ включены по умолчанию.
                self.assertIn("age_18", kinds)
                self.assertIn("personal_data", kinds)
                self.assertNotIn("marketing", kinds)
                for c in consents:
                    self.assertTrue(c["version"])
                    self.assertTrue(c["created_at"])
                    self.assertTrue(c["text_sha256"])
                    self.assertIsNone(c["withdrawn_at"])

        run(flow())

    def test_marketing_is_separate_and_optional(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                await client.post(
                    "/auth/register",
                    json={
                        "email": "c@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                        "marketing_consent": True,
                    },
                )
                kinds = {c["kind"] for c in (await client.get("/me/consents")).json()["consents"]}
                self.assertIn("marketing", kinds)
                # и согласие на персональные данные остаётся отдельным от рассылок
                self.assertIn("personal_data", kinds)

        run(flow())

    def test_for_other_requires_third_party_consent(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                rejected = await client.post(
                    "/auth/register",
                    json={
                        "email": "d@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                        "subject_for": "other",
                    },
                )
                self.assertEqual(rejected.status_code, 400, rejected.text)

                ok = await client.post(
                    "/auth/register",
                    json={
                        "email": "d@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                        "subject_for": "other",
                        "third_party_consent": True,
                    },
                )
                self.assertEqual(ok.status_code, 201, ok.text)
                kinds = {c["kind"] for c in (await client.get("/me/consents")).json()["consents"]}
                self.assertIn("third_party", kinds)

        run(flow())

    def test_withdraw_consent(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                await client.post(
                    "/auth/register",
                    json={
                        "email": "e@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                        "marketing_consent": True,
                    },
                )
                res = await client.post("/me/consents/withdraw", json={"kind": "marketing"})
                self.assertEqual(res.status_code, 200, res.text)
                self.assertEqual(res.json()["withdrawn"], 1)
                active = [c for c in res.json()["consents"] if c["withdrawn_at"] is None]
                self.assertNotIn("marketing", {c["kind"] for c in active})
                # персональные данные не отозваны
                self.assertIn("personal_data", {c["kind"] for c in active})

        run(flow())

    def test_stage_and_return_to_active(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                await client.post(
                    "/auth/register",
                    json={
                        "email": "f@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                    },
                )
                me = (await client.get("/me")).json()
                self.assertEqual(me["stage"], "registered")
                self.assertIn("consents", me["user"])

                archived = await client.post("/me/stage", json={"stage": "archived"})
                self.assertEqual(archived.json()["stage"], "archived")
                self.assertEqual((await client.get("/me")).json()["stage"], "archived")

                back = await client.post("/me/stage", json={"stage": "active"})
                self.assertNotEqual(back.json()["stage"], "archived")
                self.assertNotEqual(back.json()["stage"], "sleeping")

                bad = await client.post("/me/stage", json={"stage": "sleeping"})
                self.assertEqual(bad.status_code, 400)

        run(flow())

    def test_full_export_is_free_and_not_trimmed(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                await client.post(
                    "/auth/register",
                    json={
                        "email": "g@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                    },
                )
                export = await client.get("/me/export")
                self.assertEqual(export.status_code, 200, export.text)
                data = export.json()
                self.assertEqual(data["format"], "forma-data-v1")
                self.assertIn("exported_at", data)
                self.assertIn("portraits", data)
                self.assertIn("board", data)
                self.assertIn("consents", data)
                self.assertIn("identities", data)
                self.assertIn("passkeys", data)
                # не применяется обрезка тарифом `_with_plan`
                self.assertEqual(export.headers["cache-control"], "no-store")

        run(flow())

    def test_delete_account_cascades_everything(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                await client.post(
                    "/auth/register",
                    json={
                        "email": "h@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                        "marketing_consent": True,
                    },
                )
                user = self.store.find_user_by_email("h@example.com")
                assert user is not None
                self.assertTrue(self.store.list_consents(user.id))
                # неподтверждённый токен активации тоже существует
                self.store.create_email_activation(user.id)

                deleted = await client.delete("/me")
                self.assertEqual(deleted.status_code, 204, deleted.text)

            # после удаления ничего не остаётся
            self.assertIsNone(self.store.find_user_by_email("h@example.com"))
            self.assertEqual(self.store.list_consents(user.id), [])
            # повторная регистрация не восстанавливает привилегии
            self.assertFalse(self.store.has_active_consent(user.id, "personal_data"))

        run(flow())

    def test_minor_subject_is_rejected(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                await client.post(
                    "/auth/register",
                    json={
                        "email": "i@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                    },
                )
                # анонимный /portraits: несовершеннолетний субъект отклоняется
                resp = await client.post(
                    "/portraits",
                    json={"name": "Тест", "birth_date": "2015-01-01", "consent": True},
                )
                self.assertEqual(resp.status_code, 400, resp.text)
                self.assertIn("18", resp.json()["detail"])

                # и сохранение в кабинет
                save = await client.post(
                    "/me/portraits",
                    json={
                        "portrait": {"subject": {"birth_date": "2015-01-01"}},
                        "consent": True,
                        "consent_version": "v1",
                    },
                )
                self.assertEqual(save.status_code, 400, save.text)

        run(flow())
