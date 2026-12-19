"""The evaluation must report model errors, not crash while naming their route."""

import asyncio
from datetime import date
import json
from types import SimpleNamespace

import pytest

from tools import m5_evaluation as evaluation


@pytest.mark.parametrize("reply", [
    {}, {"route": None}, {"route": {}}, {"route": {"agents": []}},
    {"route": {"agents": None}},
])
def test_agents_handles_absent_or_empty_error_route(reply):
    assert evaluation.agents(reply) == "none"


def test_agents_keeps_final_agent_for_valid_routes():
    assert evaluation.agents({"route": {"agents": ["router", "reader"]}}) == "reader"


def test_failed_empty_route_is_saved_and_later_case_runs(tmp_path, monkeypatch):
    class Provider:
        async def check_model(self, model):
            assert model == "fixture:model"

        async def _json(self, method, path, payload):
            assert (method, path, payload) == ("POST", "/api/show", {"model": "fixture:model"})
            return {"details": {"family": "fixture"}}

        async def models(self):
            return [{"name": "fixture:model", "digest": "fixture-digest"}]

    world = SimpleNamespace(
        service=SimpleNamespace(provider=Provider()),
        today=date(2026, 12, 18), turns=[], unauthorized=[],
    )

    async def model_error(w):
        # Same shape as World.ask's AssistantError path after a failed local model call.
        w.turns.append({"case": "A4", "seconds": 0.25, "route": {"agents": []}})
        raise AssertionError("expected answer, got ai_incomplete")

    async def subsequent_case(w):
        reply = {"route": {"agents": ["router", "direct"]}}
        w.turns.append({"case": "R3", "seconds": 0.1, **reply})
        return reply

    async def fails_before_turn(w):
        raise RuntimeError("fixture fails before asking")

    async def extras(w):
        assert w is world
        return {"malformed_proposal_refused": True, "unavailable_model_reported": True,
                "timer_commands_under_1s": True}

    monkeypatch.setattr(evaluation, "build", lambda model: world)
    monkeypatch.setattr(evaluation, "application_today", lambda: (world.today, "America/Los_Angeles"))
    monkeypatch.setattr(evaluation, "extras", extras)
    monkeypatch.setattr(evaluation, "CASES", [
        evaluation.Case("A4", "source", "Local model returns incomplete answer", ("reader",), model_error),
        evaluation.Case("R3", "read", "Later case still executes", ("direct",), subsequent_case),
        evaluation.Case("C1", "edit", "No new turn must not reuse an old route", ("gate",), fails_before_turn),
    ])
    output = tmp_path / "evidence.json"
    assert asyncio.run(evaluation.main_async(SimpleNamespace(model="fixture:model", output=str(output)))) == 1
    evidence = json.loads(output.read_text())
    assert evidence["cases"][0]["path"] == "none"
    assert evidence["cases"][0]["passed"] is False
    assert evidence["cases"][0]["route_ok"] is False
    assert evidence["cases"][0]["error"] == "expected answer, got ai_incomplete"
    assert evidence["cases"][1]["passed"] is True
    assert evidence["summary"]["passed"] == 1
    assert evidence["summary"]["total"] == 3
    assert evidence["cases"][2]["path"] == "none"
    assert evidence["cases"][2]["passed"] is False
    assert evidence["cases"][2]["error"] == "RuntimeError: fixture fails before asking"
    assert evidence["summary"]["gate_passed"] is False
    assert evidence["summary"]["unauthorized_changes"] == []
