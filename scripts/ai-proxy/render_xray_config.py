#!/usr/bin/env python3
"""Render an Xray config from a VLESS URL.

The generated inbound listens on 127.0.0.1 only and routes exclusively the
configured LLM provider hosts through the VLESS outbound. Nothing else on the
server uses it.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

TARGET_HOSTS = ["api.mistral.ai", "openrouter.ai", "api.openrouter.ai"]
LISTEN_PORT = 1080
OUTPUT = Path(os.getenv("XRAY_CONFIG_PATH", "/usr/local/etc/xray/config.json"))


def render(url: str) -> dict:
    parsed = urlparse(url)
    if parsed.scheme != "vless" or not parsed.hostname or not parsed.port or not parsed.username:
        raise ValueError("FORMA_VLESS_URL must be a vless://uuid@host:port?... link")
    query = {key: values[0] for key, values in parse_qs(parsed.query).items()}
    uuid = unquote(parsed.username)
    security = query.get("security", "none")
    network = query.get("type", "raw") if query.get("type") not in (None, "tcp") else "raw"
    flow = query.get("flow", "")

    user: dict[str, str] = {"id": uuid, "encryption": "none"}
    if security == "reality" and flow:
        user["flow"] = flow
    outbound: dict = {
        "tag": "vless-out",
        "protocol": "vless",
        "settings": {"vnext": [{"address": parsed.hostname, "port": parsed.port, "users": [user]}]},
        "streamSettings": {"network": network, "security": security},
    }
    stream = outbound["streamSettings"]
    if security == "tls":
        stream["tlsSettings"] = {
            "serverName": query.get("sni", parsed.hostname),
            "allowInsecure": False,
        }
    elif security == "reality":
        stream["realitySettings"] = {
            "serverName": query.get("sni", parsed.hostname),
            "publicKey": query.get("pbk", ""),
            "shortId": query.get("sid", ""),
            "fingerprint": query.get("fp", "firefox"),
        }
    elif security != "none":
        raise ValueError(f"Unsupported VLESS security: {security}")

    if network == "ws":
        stream["wsSettings"] = {
            "path": query.get("path", "/"),
            "headers": {"Host": query.get("host", parsed.hostname)},
        }
    elif network == "grpc":
        stream["grpcSettings"] = {"serviceName": query.get("serviceName", query.get("path", ""))}
    elif network not in ("raw", "h2", "httpupgrade"):
        raise ValueError(f"Unsupported VLESS transport: {network}")

    return {
        "log": {"loglevel": "warning"},
        "inbounds": [
            {
                "tag": "http-in",
                "listen": "127.0.0.1",
                "port": LISTEN_PORT,
                "protocol": "http",
                "settings": {"auth": "noauth", "udp": False},
                "sniffing": {"enabled": True, "destOverride": ["http", "tls"]},
            }
        ],
        "outbounds": [
            outbound,
            {"tag": "direct", "protocol": "freedom"},
            {"tag": "block", "protocol": "blackhole"},
        ],
        "routing": {
            "rules": [
                {
                    "type": "field",
                    "inboundTag": ["http-in"],
                    "domain": TARGET_HOSTS,
                    "outboundTag": "vless-out",
                },
                {
                    "type": "field",
                    "inboundTag": ["http-in"],
                    "network": "tcp,udp",
                    "outboundTag": "block",
                },
            ]
        },
    }


def main() -> int:
    url = os.getenv("FORMA_VLESS_URL", "")
    if not url:
        print("FORMA_VLESS_URL is not set", file=sys.stderr)
        return 1
    config = render(url)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {OUTPUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
