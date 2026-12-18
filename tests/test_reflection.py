import json
from unittest.mock import patch

import pytest

from hd_api import ai, reflection

BODY = reflection.ReflectionRequest(
    consent=True,
    topic="Ваш выбор https://example.com",
    turns=[
        reflection.Turn(question="Что даёт силы?", answer="Тишина user@example.org"),
        reflection.Turn(question="Когда?", answer="Утром +7 (999) 111-22-33"),
    ],
)


@pytest.mark.parametrize(
    "message",
    [
        "Что дает СИЛЫ?",
        "Когда?",
        "Как часто? В какое время?",
        "Я люблю гулять.",
        "When do you go for a walk?",
        "Что даёт https://example.org ?",
        "Что " + "а" * 160 + "?",
    ],
)
def test_invalid_or_repeated_question_falls_back(message):
    with patch.object(
        ai, "call_provider_json", return_value={"message": message, "choices": ["Утром", "Днём"]}
    ) as call:
        assert reflection.respond(BODY) == {"unavailable": True}
        call.assert_called_once()


def test_choices_are_unique_and_context_is_clean():
    reply = {"message": " Что хочется изменить? ", "choices": [" Мой день ", "мой день.", "Режим"]}
    with patch.object(ai, "call_provider_json", return_value=reply) as call:
        assert reflection.respond(BODY) == {
            "message": "Что хочется изменить?",
            "choices": ["Мой день", "Режим"],
        }
        assert json.loads(call.call_args.args[1]) == {
            "topic": "Ваш выбор",
            "history": [{"question": "Что даёт силы?", "answer": "Тишина"}],
            "last_question": "Когда?",
            "last_answer": "Утром",
        }
        assert call.call_args.kwargs["timeout"] < 18
        reply["choices"] = ["Мой день", "Мой день."]
        assert reflection.respond(BODY) == {"unavailable": True}


def test_urgent_reply_stops_the_exercise_with_fixed_copy():
    with patch.object(ai, "call_provider_json", return_value={"urgent": True, "message": "Ещё?"}):
        assert reflection.respond(BODY) == {"message": reflection.URGENT_MESSAGE, "choices": []}
