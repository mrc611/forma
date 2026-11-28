import json

import pytest

from hd_api import sms


class _Response:
    def __init__(self, payload: dict):
        self._payload = json.dumps(payload).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return None

    def read(self) -> bytes:
        return self._payload


class _Urlopen:
    def __init__(self, payload: dict):
        self.payload = payload
        self.requests: list = []

    def __call__(self, request, timeout=None):
        self.requests.append(request)
        return _Response(self.payload)


def test_mock_mode_uses_stable_code_without_provider(monkeypatch):
    monkeypatch.delenv("HD_NOTIFICORE_API_KEY", raising=False)
    called = []

    def forbidden(*_args, **_kwargs):
        called.append(True)

    monkeypatch.setattr(sms.urllib.request, "urlopen", forbidden)
    assert sms.mock_mode() is True
    assert sms.make_code() == "1234"
    sms.send_code("+79122455521", "1234")
    assert called == []


def test_send_code_uses_notificore_rest_api(monkeypatch):
    monkeypatch.setenv("HD_NOTIFICORE_API_KEY", "test_key")
    monkeypatch.setenv("HD_NOTIFICORE_ORIGINATOR", "Forma")
    fake = _Urlopen({"result": {"error": 0, "id": "42"}})
    monkeypatch.setattr(sms.urllib.request, "urlopen", fake)

    assert sms.mock_mode() is False
    code = sms.make_code()
    assert len(code) == 4 and code.isdigit()
    sms.send_code("+79122455521", code)

    request = fake.requests[0]
    assert request.full_url == "https://api.notificore.ru/rest/sms/create"
    assert request.get_header("X-api-key") == "test_key"
    payload = json.loads(request.data)
    assert payload["destination"] == "phone"
    assert payload["msisdn"] == "79122455521"
    assert payload["originator"] == "Forma"
    assert code in payload["body"]
    assert payload["reference"]


def test_provider_error_is_generic(monkeypatch):
    monkeypatch.setenv("HD_NOTIFICORE_API_KEY", "test_key")
    fake = _Urlopen({"result": {"error": 41, "errorDescription": "Invalid MSISDN"}})
    monkeypatch.setattr(sms.urllib.request, "urlopen", fake)
    with pytest.raises(sms.SmsError) as exc:
        sms.send_code("+79122455521", "1234")
    assert "79122455521" not in str(exc.value)
    assert "1234" not in str(exc.value)
