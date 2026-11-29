import json

from hd_api import ai


class _FakeResponse:
    def __init__(self, payload: dict):
        self._payload = payload

    def raise_for_status(self) -> None:
        return None

    def json(self) -> dict:
        return self._payload


class _FakeClient:
    calls = 0

    def __init__(self, *_args, **_kwargs):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return None

    def post(self, *_args, **_kwargs):
        type(self).calls += 1
        content = json.dumps(
            {
                "lead": "ОбщийCb",
                "systems": [
                    {"system": "numerology", "title": "Числа", "text": "Числа"},
                    {"system": "astrology", "title": "Небо", "text": "Небо"},
                    {"system": "design", "title": "Дизайн", "text": "Дизайн"},
                ],
                "synthesis": "Связь",
                "experiments": ["Один", "Два", "Три"],
            },
            ensure_ascii=False,
        )
        return _FakeResponse({"choices": [{"message": {"content": content}}]})


def test_sanitize_context_drops_personal_data():
    portrait = {
        "level": "extended",
        "missing": [],
        "subject": {"name": "Анна", "birth_date": "1990-06-15"},
        "sections": [
            {
                "title": "Суть",
                "claims": [
                    {
                        "text": "Любопытство (астрология).",
                        "system": "astrology",
                        "system_label": "астрология",
                    }
                ],
            }
        ],
        "themes": [{"title": "Кто вы в целом", "blocks": [{"text": "Любопытство"}]}],
    }
    context = ai.sanitize_context(portrait)
    dumped = json.dumps(context, ensure_ascii=False)
    assert "Анна" not in dumped
    assert "1990-06-15" not in dumped
    assert "subject" not in context
    assert "астрология" in dumped


def test_sanitize_context_scrubs_contacts_from_claim_text():
    portrait = {
        "level": "extended",
        "sections": [
            {
                "title": "Суть",
                "claims": [
                    {
                        "text": "Любопытство. Пишите на anna@example.test или +79122455521.",
                        "system": "astrology",
                    }
                ],
            }
        ],
        "themes": [
            {
                "title": "Кто вы в целом",
                "blocks": [{"text": "Смотрите https://example.test/anna"}],
            }
        ],
    }
    dumped = json.dumps(ai.sanitize_context(portrait), ensure_ascii=False)
    assert "anna@example.test" not in dumped
    assert "+79122455521" not in dumped
    assert "https://example.test/anna" not in dumped
    assert "Любопытство" in dumped


def test_prompt_requests_one_json_and_editorial_style():
    assert "ровно один JSON-объект" in ai.SYSTEM_PROMPT
    assert "обращение на «вы»" in ai.SYSTEM_PROMPT
    assert "числа → небо → дизайн" in ai.SYSTEM_PROMPT
    prompt = ai.build_user_prompt(
        {"level": "extended", "missing": [], "sections": [], "themes": []}
    )
    assert "Уровень точности: extended" in prompt
    assert "нет данных" in prompt


def test_openrouter_config_is_used_when_key_is_set(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "openrouter-key")
    monkeypatch.setenv("HD_AI_MODEL", "test/model")
    monkeypatch.setenv("HD_AI_REFERER", "https://example.test")
    provider, endpoint, model, key, headers = ai.provider_config()
    assert provider == "openrouter"
    assert endpoint == "https://openrouter.ai/api/v1/chat/completions"
    assert model == "test/model"
    assert key == "openrouter-key"
    assert headers["HTTP-Referer"] == "https://example.test"
    assert headers["X-Title"] == "Forma"


def test_fetch_ai_summary_calls_provider_once(monkeypatch, tmp_path):
    monkeypatch.setenv("MISTRAL_API_KEY", "test-key")
    monkeypatch.setenv("FORMA_AI_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(ai.httpx, "Client", _FakeClient)
    _FakeClient.calls = 0
    portrait = {"level": "extended", "missing": [], "sections": [], "themes": []}
    first = ai.fetch_ai_summary(portrait)
    second = ai.fetch_ai_summary(portrait)
    assert _FakeClient.calls == 1
    assert first == second
    assert first["lead"] == "ОбщийCb"
    assert len(first["experiments"]) == 3


def test_cached_ai_summary_never_calls_provider(monkeypatch, tmp_path):
    monkeypatch.setenv("MISTRAL_API_KEY", "test-key")
    monkeypatch.setenv("FORMA_AI_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(ai.httpx, "Client", _FakeClient)
    _FakeClient.calls = 0
    portrait = {"level": "extended", "missing": [], "sections": [], "themes": []}
    summary = ai.fetch_ai_summary(portrait)

    assert ai.cached_ai_summary(portrait) == summary
    assert ai.cached_ai_summary(portrait) == summary
    assert _FakeClient.calls == 1


def test_cache_key_changes_with_versions(monkeypatch, tmp_path):
    monkeypatch.setenv("MISTRAL_API_KEY", "test-key")
    monkeypatch.setenv("FORMA_AI_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(ai.httpx, "Client", _FakeClient)
    _FakeClient.calls = 0
    base = {"level": "extended", "missing": [], "sections": [], "themes": []}
    ai.fetch_ai_summary({**base, "calc_version": "1.1.0", "content_version": "1.1.0"})
    ai.fetch_ai_summary({**base, "calc_version": "1.2.0", "content_version": "1.1.0"})
    assert _FakeClient.calls == 2


def test_summary_key_tracks_content_not_provider(monkeypatch):
    monkeypatch.setenv("MISTRAL_API_KEY", "test-key")
    base = {"level": "extended", "missing": [], "sections": [], "themes": []}
    key = ai.summary_key(base)

    monkeypatch.setenv("MISTRAL_API_KEY", "another-key")
    monkeypatch.setenv("HD_AI_MODEL", "another/model")
    assert ai.summary_key(base) == key

    changed = {
        **base,
        "sections": [
            {"title": "Суть", "claims": [{"system_label": "числа", "text": "Новый текст"}]}
        ],
    }
    assert ai.summary_key(changed) != key
