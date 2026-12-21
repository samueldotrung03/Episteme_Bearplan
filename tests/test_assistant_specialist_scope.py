"""The specialist's declared read scope also governs its tool dispatcher."""
import asyncio
import json

from backend.domain import assistant
from tests.test_assistant import FakeProvider, lookup, rows


def test_specialist_dispatches_only_advertised_lookups(db, monkeypatch):
    dispatched = []

    def fixture_lookup(_db, name, arguments, *, now):
        dispatched.append((name, arguments))
        return {"fixture": True}

    # Instrument the dispatcher without running any actual lookup. The first
    # tool belongs to a different specialty; the second must still work.
    monkeypatch.setattr(assistant, "read_tool", fixture_lookup)
    provider = FakeProvider(
        routes=[{"intent": "question", "topic": "plan"}],
        replies=[lookup("get_time_summary"), lookup("get_day_plan"), {"content": "Fixture answer."}],
    )
    before = rows(db)
    answer = asyncio.run(assistant.AssistantService(db, provider).ask(
        "fixture:local", "What was planned this month?",
    ))
    assert answer["route"]["agents"] == ["router", "plan_specialist"]
    assert dispatched == [("get_day_plan", {})]
    error = json.loads(provider.messages[1][-1]["content"])["error"]
    assert error == "Tool unavailable. Available lookups: get_day_plan, get_week_plan. Nothing was changed."
    assert [source["tool"] for source in answer["sources"]] == ["get_day_plan"]
    assert rows(db) == before
