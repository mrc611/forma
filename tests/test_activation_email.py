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


class ActivationEmailTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_DATABASE_PATH": str(Path(self.tempdir.name) / "library.sqlite3"),
                "HD_DATA_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
                "HD_ENV": "development",
                "HD_PUBLIC_ORIGIN": "https://611.su",
            },
        )
        self.env.start()
        reset_auth_store_for_tests()
        self.app = create_app()
        self.store = AuthStore(Path(self.tempdir.name) / "auth.sqlite3")

    def tearDown(self) -> None:
        reset_auth_store_for_tests()
        self.env.stop()
        self.tempdir.cleanup()

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app), base_url="http://test"
        )

    def test_activation_token_is_single_use_and_marks_email_verified(self) -> None:
        user = self.store.create_user("new@example.com", "Tpmndf123", email_verified=False)
        self.assertFalse(user.email_verified)
        self.assertFalse(self.store.get_user_by_id(user.id).email_verified)  # type: ignore[union-attr]
        token = self.store.create_email_activation(user.id)
        self.assertTrue(self.store.recent_email_activation(user.id))
        confirmed = self.store.verify_email_activation(token)
        self.assertIsNotNone(confirmed)
        self.assertTrue(confirmed.email_verified)  # type: ignore[union-attr]
        self.assertIsNone(self.store.verify_email_activation(token))
        self.assertTrue(self.store.get_user_by_id(user.id).email_verified)  # type: ignore[union-attr]

    def test_register_sends_activation_and_activation_endpoint_confirms(self) -> None:
        async def flow() -> None:
            with mock.patch("hd_api.email.send_activation_email") as deliver:
                async with self.client() as client:
                    registered = await client.post(
                        "/auth/register",
                        json={
                            "email": "fresh@example.com",
                            "password": "Tpmndf123",
                            "age_18_confirmed": True,
                            "personal_data_consent": True,
                        },
                    )
                    self.assertEqual(registered.status_code, 201, registered.text)
                    payload = registered.json()
                    self.assertTrue(payload["email_sent"], payload)
                    self.assertFalse(payload["user"]["email_verified"])
                    deliver.assert_called_once()
                    token = deliver.call_args.args[1]

                async with self.client() as client:
                    activated = await client.post("/auth/activate", json={"token": token})
                    self.assertEqual(activated.status_code, 200, activated.text)
                    self.assertTrue(activated.json()["user"]["email_verified"])
                    me = await client.get("/auth/me")
                    self.assertTrue(me.json()["user"]["email_verified"])

                async with self.client() as registered_client:
                    await registered_client.post(
                        "/auth/register",
                        json={
                            "email": "second@example.com",
                            "password": "Tpmndf123",
                            "age_18_confirmed": True,
                            "personal_data_consent": True,
                        },
                    )
                    resent = await registered_client.post("/auth/activation/resend")
                    self.assertEqual(resent.status_code, 200, resent.text)
                    self.assertFalse(resent.json()["sent"])
                    too_soon = await registered_client.post("/auth/activation/resend")
                    self.assertEqual(too_soon.json()["detail"], "Письмо уже отправлено недавно.")

        asyncio.run(flow())

    def test_activation_retry_from_same_session_is_harmless(self) -> None:
        async def flow() -> None:
            with mock.patch("hd_api.email.send_activation_email") as deliver:
                async with self.client() as client:
                    registered = await client.post(
                        "/auth/register",
                        json={
                            "email": "retry@example.com",
                            "password": "Tpmndf123",
                            "age_18_confirmed": True,
                            "personal_data_consent": True,
                        },
                    )
                    self.assertEqual(registered.status_code, 201, registered.text)
                    token = deliver.call_args.args[1]
                    first = await client.post("/auth/activate", json={"token": token})
                    second = await client.post("/auth/activate", json={"token": token})
                    self.assertEqual(first.status_code, 200, first.text)
                    self.assertEqual(second.status_code, 200, second.text)
                    self.assertTrue(second.json()["user"]["email_verified"])

                async with self.client() as other_client:
                    reused = await other_client.post("/auth/activate", json={"token": token})
                    self.assertEqual(reused.status_code, 400, reused.text)

        asyncio.run(flow())

    def test_registration_returns_manual_link_when_smtp_fails(self) -> None:
        from hd_api.email import EmailUnavailable

        async def flow() -> None:
            with mock.patch(
                "hd_api.email.send_activation_email",
                side_effect=EmailUnavailable("SMTP недоступен"),
            ):
                async with self.client() as client:
                    registered = await client.post(
                        "/auth/register",
                        json={
                            "email": "manual@example.com",
                            "password": "Tpmndf123",
                            "age_18_confirmed": True,
                            "personal_data_consent": True,
                        },
                    )
                    self.assertEqual(registered.status_code, 201, registered.text)
                    payload = registered.json()
                    self.assertFalse(payload["email_sent"])
                    url = payload["activation_url"]
                    self.assertTrue(url.startswith("https://611.su/?activate="), url)
                    token = url.split("activate=", 1)[1]

                async with self.client() as client:
                    activated = await client.post("/auth/activate", json={"token": token})
                    self.assertEqual(activated.status_code, 200, activated.text)
                    self.assertTrue(activated.json()["user"]["email_verified"])

        asyncio.run(flow())

    def test_smtp_settings_can_come_from_private_env_file(self) -> None:
        from hd_api.email import send_activation_email

        with tempfile.TemporaryDirectory() as directory:
            env_file = Path(directory) / "smtp.env"
            env_file.write_text(
                "HD_SMTP_HOST=611.su\n"
                "HD_SMTP_PORT=587\n"
                "HD_SMTP_USER=noreply@611.su\n"
                "HD_SMTP_PASSWORD=file-secret\n"
                "HD_SMTP_FROM=noreply@611.su\n",
                encoding="utf-8",
            )
            environ = {
                "HD_SMTP_ENV_FILE": str(env_file),
                "HD_SMTP_HOST": "",
                "HD_SMTP_PORT": "",
                "HD_SMTP_USER": "",
                "HD_SMTP_PASSWORD": "",
                "HD_SMTP_FROM": "",
            }
            with (
                mock.patch.dict(os.environ, environ),
                mock.patch("hd_api.email.smtplib.SMTP") as smtp,
            ):
                client = smtp.return_value.__enter__.return_value
                send_activation_email("client@example.com", "token")
                client.login.assert_called_once_with("noreply@611.su", "file-secret")
                message = client.send_message.call_args.args[0]
                self.assertEqual(message["From"], "noreply@611.su")
                self.assertIn("https://611.su/?activate=token", message.get_content())

    def test_invite_sender_defaults_to_noreply(self) -> None:
        from hd_api.email import send_staff_invite

        with (
            mock.patch.dict(os.environ, {"HD_SMTP_HOST": "611.su", "HD_SMTP_PORT": "587"}),
            mock.patch("hd_api.email.smtplib.SMTP") as smtp,
        ):
            client = smtp.return_value.__enter__.return_value
            send_staff_invite("client@example.com", "code")
            message = client.send_message.call_args.args[0]
            self.assertEqual(message["From"], "noreply@611.su")
            self.assertIn("https://611.su/staff?invite=code", message.get_content())
            client.starttls.assert_called_once()

    def test_outbound_mail_has_deliverability_headers(self) -> None:
        from hd_api.email import send_email_login

        with (
            mock.patch.dict(
                os.environ,
                {
                    "HD_SMTP_HOST": "611.su",
                    "HD_SMTP_PORT": "587",
                    "HD_SMTP_FROM": "noreply@611.su",
                },
            ),
            mock.patch("hd_api.email.smtplib.SMTP") as smtp,
        ):
            client = smtp.return_value.__enter__.return_value
            send_email_login("client@example.com", "login-token")
            message = client.send_message.call_args.args[0]

        self.assertEqual(message["From"], "noreply@611.su")
        self.assertEqual(message["To"], "client@example.com")
        self.assertEqual(message["Reply-To"], "noreply@611.su")
        self.assertEqual(message["Auto-Submitted"], "auto-generated")
        self.assertEqual(message["Precedence"], "bulk")
        self.assertIn("611.su", message["Message-ID"])
        self.assertIn("Date", message)
        self.assertIn("https://611.su/vhod?email_login=login-token", message.get_content())


if __name__ == "__main__":
    unittest.main()
