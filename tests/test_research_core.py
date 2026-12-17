"""Forma Research Core (Фаза 1): честный каркас, классы A/B, контекст, не-ярлык."""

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
from hd_api.auth import reset_auth_store_for_tests
from hd_api.research_core import (
    ADAPTER_STEPS,
    CLASS_RESEARCH,
    CLASS_SYMBOLIC,
    PRINCIPLES,
    RESEARCH_CORE_MVP_IDS,
    RESEARCH_CORE_VERSION,
    knowledge_base,
    method,
    research_core_info,
)


class ResearchCoreUnitTests(unittest.TestCase):
    def test_three_groups_and_two_classes(self) -> None:
        kb = knowledge_base()
        groups = {m["group"] for m in kb}
        classes = {m["class"] for m in kb}
        self.assertEqual(groups, {"personality", "behavior", "dynamics"})
        self.assertEqual(classes, {CLASS_RESEARCH, CLASS_SYMBOLIC})

    def test_symbolic_systems_present_and_marked_not_scientific(self) -> None:
        for mid in ("natal", "numerology", "human_design"):
            m = method(mid)
            assert m is not None
            self.assertEqual(m["class"], CLASS_SYMBOLIC)
            self.assertEqual(m["scientific_status"], "symbolic")
            self.assertEqual(m["adapter_status"], "implemented")

    def test_research_methods_are_honest_not_fabricated(self) -> None:
        mvp = [method(mid) for mid in RESEARCH_CORE_MVP_IDS]
        for m in mvp:
            assert m is not None
            self.assertEqual(m["class"], CLASS_RESEARCH)
            # НЕ выдумываем валидированные инструменты/лицензии
            if m["id"] not in ("big_five_ocean", "riasec_holland"):
                self.assertIsNone(m["instrument"])
                self.assertEqual(m["license"], "unverified")
            self.assertIn(m["adapter_status"], ("not_implemented", "partial", "implemented"))
            self.assertNotEqual(m["scientific_status"], "symbolic")

    def test_mvp_is_eight_methods(self) -> None:
        self.assertEqual(len(RESEARCH_CORE_MVP_IDS), 8)
        self.assertIn("big_five_ocean", RESEARCH_CORE_MVP_IDS)
        self.assertIn("metacognition", RESEARCH_CORE_MVP_IDS)

    def test_adapter_has_six_steps(self) -> None:
        self.assertEqual(
            list(ADAPTER_STEPS),
            [
                "collect_data",
                "ask_or_test",
                "calculate",
                "interpret",
                "generate_hypotheses",
                "create_cards",
            ],
        )

    def test_principles_encode_hypothesis_formula_and_no_labels(self) -> None:
        joined = " ".join(PRINCIPLES)
        self.assertIn("Когда [условие]", joined)
        self.assertIn("не определяет личность", joined)
        self.assertIn("не путать", joined.lower().replace("не путать", "не путать"))
        self.assertIn("Нет оснований", joined)
        self.assertIn("символическую интерпретацию", joined)
        self.assertIn("собственного опыта пользователя растёт", joined)

    def test_info_structure(self) -> None:
        info = research_core_info()
        self.assertEqual(info["version"], RESEARCH_CORE_VERSION)
        self.assertEqual(
            info["components"],
            ["knowledge_base", "user_context", "reasoning_engine", "suggestion_engine"],
        )
        self.assertEqual(len(info["context_layers"]), 6)
        self.assertEqual(info["mvp_ids"], list(RESEARCH_CORE_MVP_IDS))
        self.assertTrue(info["knowledge_base"])


class ResearchCoreApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_DATABASE_PATH": str(Path(self.tempdir.name) / "library.sqlite3"),
                "HD_DATA_ENCRYPTION_KEY": Fernet.generate_key().decode(),
                "HD_SESSION_DAYS": "30",
            },
        )
        self.env.start()
        reset_auth_store_for_tests()
        self.app = create_app()

    def tearDown(self) -> None:
        self.env.stop()
        reset_auth_store_for_tests()
        self.tempdir.cleanup()

    async def _registered_client(self):
        client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app), base_url="http://test"
        )
        await client.post(
            "/auth/register",
            json={
                "email": "rc@example.com",
                "password": "Tpmndf123",
                "age_18_confirmed": True,
                "personal_data_consent": True,
            },
        )
        return client

    def test_research_core_and_context_endpoints_require_auth(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as c:
                self.assertEqual((await c.get("/me/research-core")).status_code, 401)
                self.assertEqual((await c.get("/me/context")).status_code, 401)

        asyncio.run(flow())

    def test_research_core_endpoint(self) -> None:
        async def flow() -> None:
            client = await self._registered_client()
            try:
                resp = await client.get("/me/research-core")
                self.assertEqual(resp.status_code, 200, resp.text)
                data = resp.json()
                self.assertEqual(data["version"], RESEARCH_CORE_VERSION)
                self.assertEqual(len(data["mvp_ids"]), 8)
                self.assertTrue(data["honesty"])
            finally:
                await client.aclose()

        asyncio.run(flow())

    def test_context_endpoint_six_layers_no_secrets(self) -> None:
        async def flow() -> None:
            client = await self._registered_client()
            try:
                resp = await client.get("/me/context")
                self.assertEqual(resp.status_code, 200, resp.text)
                data = resp.json()
                self.assertEqual(len(data["context_layers"]), 6)
                self.assertEqual(data["identity"]["age_category"], "18+")
                self.assertFalse(data["psychology"]["implemented"])
                self.assertEqual(data["privacy"]["connections_sharing"], "none_by_default")
                self.assertTrue(data["privacy"]["symbolic_not_scientific"])
                self.assertIn("lifecycle", data)
                self.assertNotIn("password", resp.text.lower())
            finally:
                await client.aclose()

        asyncio.run(flow())
