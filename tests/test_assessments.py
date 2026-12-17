"""Оценка по всем 29 методикам Research Core: ordered-adapter, честно, не валидированный счёт."""

from __future__ import annotations

import tempfile
from pathlib import Path

from cryptography.fernet import Fernet

from hd_api.assessments import (
    METHOD_ORDER,
    AssessmentStore,
    assessment_template,
    hypothesis_from_assessment,
    ordered_methods,
)
from hd_api.research_core import ALL_METHODS, CLASS_RESEARCH, CLASS_SYMBOLIC

TOTAL = 29


def test_all_29_methods_ordered() -> None:
    assert len(METHOD_ORDER) == TOTAL
    assert len(ordered_methods()) == TOTAL
    assert len(ALL_METHODS) == TOTAL
    # 3 класса B + 26 класса A
    assert sum(1 for m in ALL_METHODS if m.klass == CLASS_SYMBOLIC) == 3
    assert sum(1 for m in ALL_METHODS if m.klass == CLASS_RESEARCH) == 26
    # порядок совпадает с регистрацией
    assert METHOD_ORDER == tuple(m.id for m in ALL_METHODS)


def test_every_method_has_template_and_honest_scoring() -> None:
    for mid in METHOD_ORDER:
        t = assessment_template(mid)
        assert t is not None, mid
        assert t["scoring_status"] in ("symbolic", "not_validated", "open_source_validated"), mid
        assert t["instrument"] in (None, "Mini-IPIP", "ORVIS"), mid
        assert len(t["adapter_steps"]) == 6, mid
        assert t["honesty"], mid


def test_unknown_method_rejected() -> None:
    assert assessment_template("nope") is None
    try:
        hypothesis_from_assessment("nope", {})
    except ValueError:
        pass
    else:  # pragma: no cover
        raise AssertionError("expected ValueError")


def test_hypothesis_is_not_a_label_and_has_formula() -> None:
    answers = {"ope_1": 5, "ope_2": 1, "ope_3": 1, "ope_4": 1}
    h = hypothesis_from_assessment("big_five_ocean", answers, "замечаю детали")
    assert h["not_a_label"] is True
    assert h["scoring_status"] == "open_source_validated"
    assert h["instrument_result"]["scores"]["openness"]["score"] == 20
    assert "Когда [условие]" in h["formula"]
    assert h["class"] == CLASS_RESEARCH
    assert h["responses_received"] is True


def test_symbolic_class_is_not_scientific() -> None:
    h = hypothesis_from_assessment("natal", {})
    assert h["scoring_status"] == "symbolic"
    assert h["scientific_status"] == "symbolic"


def test_store_roundtrip_and_delete() -> None:
    with tempfile.TemporaryDirectory() as d:
        store = AssessmentStore(Path(d) / "lib.sqlite3", Fernet.generate_key().decode())
        saved = store.record("u1", "woop", {"wish": "x"}, "note")
        assert saved["method_id"] == "woop"
        assert saved["assessment"]["not_a_label"] is True
        got = store.get("u1", "woop")
        assert got and got["responses"] == {"wish": "x"}
        # encrypted at rest
        raw = (Path(d) / "lib.sqlite3").read_bytes().decode("latin-1")
        assert "wish" not in raw
        assert store.delete("u1", "woop") is True
        assert store.get("u1", "woop") is None


def test_all_29_recordable() -> None:
    with tempfile.TemporaryDirectory() as d:
        store = AssessmentStore(Path(d) / "lib.sqlite3", Fernet.generate_key().decode())
        for mid in METHOD_ORDER:
            store.record("u", mid, {"x": 1})
        listed = store.list("u")
        assert len(listed) == TOTAL
        store.delete_all("u")
        assert store.list("u") == []


def test_mini_ipip_real_scoring_open_public_domain() -> None:
    from hd_api.instruments import mini_ipip

    q = mini_ipip.questionnaire()
    assert q["instrument"] == "Mini-IPIP"
    assert "public domain" in str(q["license"])
    assert q["source"].startswith("https://ipip.ori.org")
    assert len(q["items"]) == 20  # type: ignore[arg-type]
    # + keyed as-is, - keyed reversed (1<->5); factor = sum of 4
    # extraversion: ext_1=5(+), ext_2=4(+), ext_3=1(- reversed->5), ext_4=2(- reversed->4) => 18
    answers = {"ext_1": 5, "ext_2": 4, "ext_3": 1, "ext_4": 2}
    out = mini_ipip.score(answers)
    assert out["scoring_status"] == "open_source_validated"
    assert out["scores"]["extraversion"]["score"] == 18  # type: ignore[index]
    assert out["scores"]["extraversion"]["max"] == 20  # type: ignore[index]
    assert out["not_a_diagnosis"] is True
    assert out["ru_validation"] == "not_verified"

    partial = mini_ipip.score({"ext_1": 5, "ext_2": 4})
    assert partial["scores"]["extraversion"]["score"] == 9  # type: ignore[index]
    assert partial["scores"]["extraversion"]["max"] == 10  # type: ignore[index]


def test_orvis_real_scoring_open_public_domain_not_riasec6() -> None:
    from hd_api.instruments import orvis

    q = orvis.questionnaire()
    assert q["instrument"] == "ORVIS"
    assert "public domain" in str(q["license"])
    assert q["not_riasec_6"] is True
    assert len(q["items"]) == 92  # type: ignore[arg-type]
    assert len(q["scales"]) == 8  # type: ignore[arg-type]
    answers = {"orvis_1": 5, "orvis_9": 4, "orvis_17": 5}
    out = orvis.score(answers)
    assert out["scoring_status"] == "open_source_validated"
    assert out["scores"]["leadership"]["score"] == 14  # type: ignore[index]
    assert out["not_riasec_6"] is True
    assert out["not_a_diagnosis"] is True
    assert out["not_occupation_prediction"] is True
    assert out["ru_validation"] == "not_verified"
