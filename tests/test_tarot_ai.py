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
    last_body: dict | None = None

    def __init__(self, *_args, **_kwargs):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return None

    def post(self, *_args, **kwargs):
        type(self).calls += 1
        type(self).last_body = kwargs.get("json")
        content = json.dumps(
            {
                "lead": "Расклад смотрит на тему через символы.",
                "cards": [
                    {"position": "Ситуация", "text": "Карта описывает текущий слой."},
                    {"position": "Шаг", "text": "Карта предлагает наблюдение."},
                ],
                "connections": "Карты перекликаются.",
                "tension": "Есть лёгкое напряжение.",
                "questions": ["Что откликается?", "Что хочется уточнить?"],
                "practice": "Заметить один маленький шаг.",
            },
            ensure_ascii=False,
        )
        return _FakeResponse({"choices": [{"message": {"content": content}}]})


def _context() -> dict:
    return {
        "topic": "Свой вопрос",
        "question": "Анна anna@example.com +79122455521 https://example.test что заметить?",
        "spread": "three",
        "cards": [
            {
                "position": "Ситуация",
                "name": "Маг",
                "orientation": "upright",
                "meaning": "инициатива",
            },
            {
                "position": "Шаг",
                "name": "Жрица",
                "orientation": "reversed",
                "meaning": "спешка",
            },
        ],
    }


def test_sanitize_tarot_context_scrubs_contacts_and_keeps_card_facts():
    context = ai.sanitize_tarot_context(_context())
    dumped = json.dumps(context, ensure_ascii=False)
    assert "anna@example.com" not in dumped
    assert "+79122455521" not in dumped
    assert "https://example.test" not in dumped
    assert context["topic"] == "Свой вопрос"
    assert [card["name"] for card in context["cards"]] == ["Маг", "Жрица"]
    assert context["cards"][1]["orientation"] == "reversed"

    injected = _context()
    injected["cards"][0]["name"] = "Анна"
    assert len(ai.sanitize_tarot_context(injected)["cards"]) == 1


def test_tarot_prompt_forbids_prediction_and_personal_data():
    assert "ровно один JSON-объект" in ai.TAROT_SYSTEM_PROMPT
    assert "не предсказание" in ai.TAROT_SYSTEM_PROMPT
    assert "не пишите имена" in ai.TAROT_SYSTEM_PROMPT
    prompt = ai.build_tarot_user_prompt(ai.sanitize_tarot_context(_context()))
    assert "Вопрос: что заметить?" in prompt
    assert "anna@example.com" not in prompt


def test_fetch_tarot_reading_calls_provider_once(monkeypatch, tmp_path):
    monkeypatch.setenv("MISTRAL_API_KEY", "test-key")
    monkeypatch.setenv("FORMA_AI_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(ai.httpx, "Client", _FakeClient)
    _FakeClient.calls = 0

    first = ai.fetch_tarot_reading(_context())
    second = ai.fetch_tarot_reading(_context())

    assert _FakeClient.calls == 1
    assert first == second
    assert first["prompt_version"] == ai.TAROT_PROMPT_VERSION
    assert [card["position"] for card in first["cards"]] == ["Ситуация", "Шаг"]
    assert first["cards"][0]["name"] == "Маг"
    body = _FakeClient.last_body
    assert body is not None
    assert body["max_tokens"] == 900
