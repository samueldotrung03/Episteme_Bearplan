"""Read-only CLI contracts: ASGI/transport fixtures only, never real sockets."""

import json
import socket
import subprocess

from fastapi.testclient import TestClient
import pytest

import bearplans_cli as cli
from backend.app import create_app
from backend.domain.tasks import create_task
from backend.platform.ollama import OllamaProvider


PORT = "19000"
HEALTH = {"status": "ok", "schema_version": 6}


@pytest.fixture(autouse=True)
def no_external_io(monkeypatch):
    def refused(*args, **kwargs):
        raise AssertionError("A CLI test attempted real external I/O.")

    monkeypatch.setattr(socket.socket, "connect", refused)
    monkeypatch.setattr(socket, "create_connection", refused)
    monkeypatch.setattr(subprocess, "Popen", refused)
    monkeypatch.setattr(OllamaProvider, "_json", refused)


class FakeResponse:
    def __init__(self, raw, status=200, **headers):
        self.raw = raw
        self.status = status
        self.headers = {"Content-Type": "application/json", **headers}
        self.read_sizes = []

    def __enter__(self):
        return self

    def __exit__(self, *ignored):
        pass

    def getheader(self, name, default=None):
        return self.headers.get(name, default)

    def read(self, size):
        self.read_sizes.append(size)
        return self.raw[:size]


@pytest.fixture
def install_transport(monkeypatch):
    def install(reply):
        calls = []

        class FakeConnection:
            def __init__(self, host, port, *, timeout):
                assert (host, port, timeout) == ("127.0.0.1", int(PORT), cli.REQUEST_SECONDS)
                self.sock = self

            def __enter__(self):
                return self

            def __exit__(self, *ignored):
                pass

            def connect(self):
                pass

            def shutdown(self, how):
                assert how == socket.SHUT_RDWR
                calls.append(("shutdown", how))

            def request(self, method, path, *, headers):
                assert method == "GET"
                assert headers == {
                    "Accept": "application/json", "Accept-Encoding": "identity", "Connection": "close",
                }
                self.path = path
                calls.append((method, path))

            def getresponse(self):
                return reply(self.path)

        monkeypatch.setattr(cli, "HTTPConnection", FakeConnection)
        return calls

    return install


def result(data):
    return FakeResponse(json.dumps(data).encode())


def snapshot(db):
    with db.read() as connection:
        return tuple(connection.iterdump())


def test_tools_is_offline_and_does_not_advertise_actions(capsys):
    assert cli.main(["tools"]) == 0
    out, err = capsys.readouterr()
    assert json.loads(out)["commands"] == [
        {"name": name, "description": command.description, "requires_port": command.path is not None}
        for name, command in cli.COMMANDS.items()
    ]
    assert set(cli.COMMANDS) == {"tools", "status", "tasks"}
    assert not err


@pytest.mark.parametrize("args", [
    ["status"], ["tasks"], ["--port", "0", "status"], ["--port", "65536", "status"],
    ["--port", "http://127.0.0.1:19000", "tasks"], ["--port", "１２３", "status"],
    ["--port", PORT, "apply"], ["--port", PORT, "undo"], ["--port", PORT, "shell"],
    ["--port", PORT, "status", "--url", "https://example.invalid"],
    ["--port", PORT, "tasks", "--limit", "0"], ["--port", PORT, "tasks", "--limit", "51"],
    ["--po", PORT, "tasks"],
])
def test_missing_invalid_or_mutating_input_is_refused_without_transport(monkeypatch, capsys, args):
    monkeypatch.setenv("BEARPLANS_PORT", PORT)
    monkeypatch.setenv("HTTP_PROXY", "http://example.invalid")
    try:
        returned = cli.main(args)
    except SystemExit as exc:
        returned = exc.code
    assert returned == 2
    out, err = capsys.readouterr()
    assert out == ""
    assert err and "example.invalid" not in err


def test_route_parity_and_private_projection_without_state_change(db, install_transport, monkeypatch, capsys):
    first = create_task(db, "Fixture 1", notes="Synthetic note must not appear", deadline="2030-12-31")
    create_task(db, "Fixture 2", notes="Another synthetic note")
    app = create_app(db)
    # In-process ASGI, no lifespan or listening socket.
    asgi = TestClient(app, base_url=f"http://127.0.0.1:{PORT}")

    def reply(path):
        response = asgi.get(path)
        return FakeResponse(response.content, response.status_code, **{
            "Content-Type": response.headers["content-type"],
            "Content-Length": response.headers["content-length"],
        })

    calls = install_transport(reply)
    monkeypatch.setenv("HTTP_PROXY", "http://example.invalid")
    monkeypatch.setenv("ALL_PROXY", "http://example.invalid")
    before = snapshot(db)
    assert cli.main(["--port", PORT, "status"]) == 0
    health = json.loads(capsys.readouterr().out)
    assert health == asgi.get("/api/health").json()
    assert cli.main(["--port", PORT, "tasks", "--limit", "1"]) == 0
    out, err = capsys.readouterr()
    assert not err and "notes" not in out and "Synthetic note" not in out
    assert json.loads(out) == {"total": 2, "truncated": True, "tasks": [{
        "id": first.id, "title": "Fixture 1", "completed": False, "deadline": "2030-12-31",
    }]}
    assert calls == [("GET", "/api/health"), ("GET", "/api/health"), ("GET", "/api/tasks")]
    assert snapshot(db) == before


def test_default_limit_empty_results_and_untrusted_unknown_fields(install_transport, capsys):
    row = {
        "id": "test-task", "title": "Fixture \x1b[31m", "completed": True,
        "deadline": None, "notes": "Synthetic note", "unknown": "Do not print",
    }
    queue = iter([
        result(HEALTH), result({"tasks": [row.copy() for _ in range(25)], "extra": "ignore"}),
        result(HEALTH), result({"tasks": []}),
    ])
    install_transport(lambda path: next(queue))
    assert cli.main(["--port", PORT, "tasks"]) == 0
    out, _ = capsys.readouterr()
    data = json.loads(out)
    assert data["truncated"] and data["total"] == 25 and len(data["tasks"]) == 20
    assert data["tasks"][0] == {key: row[key] for key in ("id", "title", "completed", "deadline")}
    assert "\x1b" not in out and "notes" not in out and "Do not print" not in out
    assert cli.main(["--port", PORT, "tasks"]) == 0
    assert json.loads(capsys.readouterr().out) == {"truncated": False, "total": 0, "tasks": []}


@pytest.mark.parametrize("error", [ConnectionRefusedError, TimeoutError])
def test_offline_or_timed_out_service_has_stable_exit(install_transport, capsys, error):
    def reply(_path):
        raise error("Opaque exception with local details")
    install_transport(reply)
    assert cli.main(["--port", PORT, "status"]) == 3
    out, err = capsys.readouterr()
    assert not out and "unavailable or timed out" in err and "Opaque" not in err


def test_total_deadline_shuts_down_only_the_request_socket(install_transport, monkeypatch, capsys):
    clock = [100.0]

    class ImmediateAlarm:
        def __init__(self, seconds, callback, args):
            assert seconds == cli.REQUEST_SECONDS
            self.stop = lambda: callback(*args)

        def start(self):
            clock[0] += cli.REQUEST_SECONDS
            self.stop()

        def cancel(self):
            pass

    calls = install_transport(lambda _path: result(HEALTH))
    monkeypatch.setattr(cli, "monotonic", lambda: clock[0])
    monkeypatch.setattr(cli, "Timer", ImmediateAlarm)
    assert cli.main(["--port", PORT, "status"]) == 3
    assert calls.count(("shutdown", socket.SHUT_RDWR)) == 1
    assert not capsys.readouterr().out


@pytest.mark.parametrize("constructor,read_expected", [
    (lambda: FakeResponse(b"", status=302, Location="https://example.invalid"), False),
    (lambda: FakeResponse(b"", **{"Content-Type": "text/html"}), False),
    (lambda: FakeResponse(b"", **{"Content-Encoding": "gzip"}), False),
    (lambda: FakeResponse(b"", **{"Content-Length": str(cli.MAX_BODY_BYTES + 1)}), False),
    (lambda: FakeResponse(b"{}", **{"Content-Length": "20"}), True),
    (lambda: FakeResponse(b"{}", **{"Content-Length": "2", "Transfer-Encoding": "chunked"}), False),
    (lambda: FakeResponse(b"x" * (cli.MAX_BODY_BYTES + 2)), True),
    (lambda: FakeResponse(b"\xff"), True),
    (lambda: FakeResponse(b'{"status":"ok","schema_version": NaN}'), True),
    (lambda: FakeResponse(b"[" * 2000 + b"]" * 2000), True),
    (lambda: result({"status": "ok", "schema_version": True}), True),
    (lambda: result({"status": "ok"}), True),
])
def test_incompatible_response_stops_before_tasks_and_never_prints_payload(
    install_transport, capsys, constructor, read_expected,
):
    response = constructor()
    calls = install_transport(lambda _: response)
    assert cli.main(["--port", PORT, "tasks"]) == 4
    out, err = capsys.readouterr()
    assert out == "" and "incompatible or oversized response" in err
    assert "example.invalid" not in err
    assert calls == [("GET", "/api/health")]
    assert response.read_sizes == ([cli.MAX_BODY_BYTES + 1] if read_expected else [])


@pytest.mark.parametrize("bad", [
    None, [], {"tasks": {"id": "x"}}, {"tasks": ["bad"]},
    {"tasks": [{"id": "x", "title": "x", "completed": 1, "deadline": None}]},
    {"tasks": [{"id": "x", "title": "x", "completed": False}]},
    {"tasks": [{"id": "x", "title": "x", "completed": False, "deadline": "2030-02-31"}]},
])
def test_invalid_task_response_fails_closed_after_health(install_transport, capsys, bad):
    calls = install_transport(lambda path: result(HEALTH if path == "/api/health" else bad))
    assert cli.main(["--port", PORT, "tasks"]) == 4
    assert capsys.readouterr().out == ""
    assert calls == [("GET", "/api/health"), ("GET", "/api/tasks")]
