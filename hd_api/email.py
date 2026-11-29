"""Optional SMTP transport for account activation and Free Unlimited invites.

Nothing is sent unless the deployment configures SMTP explicitly; the admin UI
still gets a one-time link it can forward manually. The sender defaults to
``noreply@611.su`` so every message has a stable, recognizable identity.
"""

from __future__ import annotations

import os
import smtplib
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from pathlib import Path
from urllib.parse import urlparse

DEFAULT_FROM = "noreply@611.su"
DEFAULT_HOST = "611.su"
DEFAULT_PORT = 587
DEFAULT_ENV_FILE = "/var/www/fastuser/data/forma/private/smtp.env"


class EmailUnavailable(RuntimeError):
    """Raised when mail delivery is not configured or failed."""


def public_origin() -> str:
    return os.getenv("HD_PUBLIC_ORIGIN", "https://611.su").rstrip("/")


def invite_url(code: str) -> str:
    return f"{public_origin()}/staff?invite={code}"


def activation_url(token: str) -> str:
    return f"{public_origin()}/?activate={token}"


def email_login_url(token: str) -> str:
    return f"{public_origin()}/vhod?email_login={token}"


def _smtp_file_config() -> dict[str, str]:
    """Allow a deploy-owned secrets file when systemd env is not writable."""
    configured = os.getenv("HD_SMTP_ENV_FILE", DEFAULT_ENV_FILE)
    try:
        text = Path(configured).read_text(encoding="utf-8")
    except OSError:
        return {}
    values: dict[str, str] = {}
    for line in text.splitlines():
        if not line.strip() or line.lstrip().startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def _smtp_config() -> tuple[str, int, str, str, str]:
    file_values = _smtp_file_config()

    def value(name: str, default: str = "") -> str:
        return os.getenv(name, "").strip() or file_values.get(name, default).strip()

    host = value("HD_SMTP_HOST")
    if not host:
        raise EmailUnavailable("SMTP не настроен — отправьте ссылку вручную.")
    try:
        port = int(value("HD_SMTP_PORT", str(DEFAULT_PORT)))
    except ValueError:
        port = DEFAULT_PORT
    user = value("HD_SMTP_USER")
    password = value("HD_SMTP_PASSWORD")
    sender = value("HD_SMTP_FROM") or user or DEFAULT_FROM
    return host, port, user, password, sender


def _send(to: str, subject: str, text: str) -> None:
    host, port, user, password, sender = _smtp_config()
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = sender
    message["To"] = to
    message["Reply-To"] = sender
    message["Date"] = formatdate(localtime=True)
    message["Message-ID"] = make_msgid(domain=urlparse(public_origin()).hostname or "611.su")
    message["Auto-Submitted"] = "auto-generated"
    message["Precedence"] = "bulk"
    message.set_content(text)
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


def send_activation_email(to: str, token: str, *, hours: int = 24) -> None:
    _send(
        to,
        "Forma — подтвердите email",
        "Аккаунт Forma создан. Подтвердите email, чтобы завершить активацию.\n\n"
        f"{activation_url(token)}\n\n"
        f"Ссылка одноразовая, действует {hours} часов. Если письмо не подошло, "
        "запросите новое в кабинете.\n",
    )


def send_email_login(to: str, token: str, *, minutes: int = 15) -> None:
    _send(
        to,
        "Forma — ссылка для входа",
        "Откройте ссылку ниже, чтобы войти в Forma.\n\n"
        f"{email_login_url(token)}\n\n"
        f"Ссылка одноразовая, действует {minutes} минут. Если вы не запрашивали вход, "
        "просто удалите это письмо.\n",
    )


def send_staff_invite(to: str, code: str, *, hours: int = 168) -> None:
    _send(
        to,
        "Forma — Free Unlimited",
        "Откройте ссылку ниже и войдите в свой аккаунт — доступ Free Unlimited "
        "применится автоматически.\n\n"
        f"{invite_url(code)}\n\n"
        f"Ссылка одноразовая, действует {hours} часов. Никому её не передавайте.\n",
    )
