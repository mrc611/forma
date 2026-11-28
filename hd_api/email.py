"""Optional SMTP transport for Free Unlimited invites.

Nothing is sent unless the deployment configures SMTP explicitly; the admin UI
still gets a one-time link it can forward manually.
"""

from __future__ import annotations

import os
import smtplib
from email.message import EmailMessage


class EmailUnavailable(RuntimeError):
    """Raised when mail delivery is not configured or failed."""


def invite_url(code: str) -> str:
    origin = os.getenv("HD_PUBLIC_ORIGIN", "https://611.su").rstrip("/")
    return f"{origin}/staff?invite={code}"


def send_staff_invite(to: str, code: str, *, hours: int = 168) -> None:
    host = os.getenv("HD_SMTP_HOST", "").strip()
    if not host:
        raise EmailUnavailable("SMTP не настроен — отправьте ссылку приглашения вручную.")
    try:
        port = int(os.getenv("HD_SMTP_PORT", "587"))
    except ValueError:
        port = 587
    user = os.getenv("HD_SMTP_USER", "").strip()
    password = os.getenv("HD_SMTP_PASSWORD", "")
    sender = os.getenv("HD_SMTP_FROM", "").strip() or user
    if not sender:
        raise EmailUnavailable("Не задан адрес отправителя HD_SMTP_FROM.")

    message = EmailMessage()
    message["Subject"] = "Forma — Free Unlimited"
    message["From"] = sender
    message["To"] = to
    message.set_content(
        "Откройте ссылку ниже и войдите в свой аккаунт — доступ Free Unlimited "
        "применится автоматически.\n\n"
        f"{invite_url(code)}\n\n"
        f"Ссылка одноразовая, действует {hours} часов. Никому её не передавайте.\n"
    )
    try:
        if port == 465:
            with smtplib.SMTP_SSL(host, port, timeout=10) as client:
                if user:
                    client.login(user, password)
                client.send_message(message)
        else:
            with smtplib.SMTP(host, port, timeout=10) as client:
                client.starttls()
                if user:
                    client.login(user, password)
                client.send_message(message)
    except (OSError, smtplib.SMTPException) as exc:
        raise EmailUnavailable("Не удалось отправить письмо. Проверьте настройки SMTP.") from exc
