"""The connector as an AI app starts it: a child process speaking JSON lines."""
import http.server
import json
import os
from pathlib import Path
import subprocess
import threading
import urllib.request
from uuid import uuid4

import pytest

from backend.domain.ai_connector import SCRIPT_SOURCE, TOKEN_HEADER, install_script
from tests.conftest import http_json, running_service

TASKS = {"project": "Biology Final", "tasks": [{"title": "Review chapters", "deadline": "2099-12-25"}]}


class Connector:
    def __init__(self, view, *extra):
        self.process = subprocess.Popen([view["command"], *view["args"], *extra], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        stderr=subprocess.PIPE, text=True, encoding="utf-8")
        self.number = 0

    def raw(self, text):
        self.process.stdin.write(text + "\n")
        self.process.stdin.flush()
        return json.loads(self.process.stdout.readline())

    def ask(self, method, params=None):
        self.number += 1
        reply = self.raw(json.dumps({"jsonrpc": "2.0", "id": self.number, "method": method, "params": params or {}}))
        assert reply["id"] == self.number and reply["jsonrpc"] == "2.0"
        return reply

    def hello(self, name="claude-ai", version="2025-06-18"):
        return self.ask("initialize", {"protocolVersion": version, "clientInfo": {"name": name, "version": "1"}, "capabilities": {}})["result"]

    def call(self, name, arguments=None):
        result = self.ask("tools/call", {"name": name, "arguments": arguments or {}})["result"]
        return result["isError"], result["content"][0]["text"]

    def close(self):
        out, err = self.process.communicate(timeout=10)
        return out, err


@pytest.fixture
def start():
    opened = []

    def begin(view, *extra):
        opened.append(Connector(view, *extra))
        return opened[-1]
    yield begin
    for connector in opened:
        connector.process.kill()
        connector.process.communicate()


def connect(service):
    status, view = http_json("POST", f"{service.url}/api/ai/connection")
    assert status == 200
    return view


def test_whole_exchange_then_restart_on_another_port(tmp_path, start):
    data = tmp_path / "data folder"
    with running_service(data) as service:
        view = connect(service)
        connector = start(view)
        hello = connector.hello()
        assert hello["protocolVersion"] == "2025-06-18" and hello["serverInfo"]["name"] == "bearplans" and "tools" in hello["capabilities"]
        assert connector.hello(version="1999-01-01")["protocolVersion"] == "2025-11-25"
        connector.process.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n\n')
        assert connector.ask("ping")["result"] == {}
        tools = {tool["name"]: tool for tool in connector.ask("tools/list")["result"]["tools"]}
        assert set(tools) == {"list_projects", "propose_tasks"}
        assert tools["list_projects"]["annotations"]["readOnlyHint"] is True
        assert tools["propose_tasks"]["annotations"] == {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False}
        assert connector.ask("resources/list")["error"]["code"] == -32601
        assert connector.raw("not json")["error"]["code"] == -32700
        assert connector.raw("[]")["error"]["code"] == -32600
        assert connector.ask("tools/call", {"name": "add_now"})["error"]["code"] == -32602
        assert connector.ask("tools/call", {"name": "propose_tasks", "arguments": "text"})["error"]["code"] == -32602
        failed, text = connector.call("list_projects")
        assert not failed and set(json.loads(text)) == {"today", "projects"}
        failed, text = connector.call("propose_tasks", TASKS)
        assert not failed and "Inbox" in text and "Add" in text
        assert "already waiting" in connector.call("propose_tasks", TASKS)[1]
        failed, text = connector.call("propose_tasks", {"tasks": [{"title": "Late", "deadline": "2001-01-01"}]})
        assert failed and "Task 1 (Late)" in text
        [waiting] = http_json("GET", f"{service.url}/api/ai/proposals")[1]["proposals"]
        assert waiting["client"] == "Claude" and http_json("GET", f"{service.url}/api/tasks")[1]["tasks"] == []
        assert service.stop() == 0
    assert connector.call("list_projects") == (True, "BearPlans isn't open. Open BearPlans, then try again.")
    with running_service(data) as service:
        assert connector.call("list_projects")[0] is False
        assert http_json("POST", f"{service.url}/api/ai/proposals/{waiting['id']}/add", {"operation_id": str(uuid4()), "selected": [0]})[0] == 200
        assert "already reviewed" in connector.call("propose_tasks", TASKS)[1]
        urllib.request.urlopen(urllib.request.Request(f"{service.url}/api/ai/connection", method="DELETE")).close()
        failed, text = connector.call("list_projects")
        assert failed and "Settings" in text
    out, err = connector.close()
    assert out == "" and err == ""


@pytest.fixture
def listener():
    """A stand-in local server that records what it receives."""
    seen = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append(dict(self.headers))
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{server.server_port}/elsewhere")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *args):
            pass
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server.server_port, seen
    server.shutdown()
    server.server_close()


def view_for(folder):
    import sys
    script = install_script(folder)
    token = folder / "token"
    token.write_text("t" * 43)
    return {"command": sys.executable, "args": [str(script), "--data-dir", str(folder), "--token-file", str(token)]}


def test_token_only_goes_to_this_computer_and_redirects_are_refused(tmp_path, start, listener, monkeypatch):
    port, seen = listener
    monkeypatch.setenv("http_proxy", f"http://127.0.0.1:{port}")
    connector = start(view_for(tmp_path))
    connector.hello()
    instance = tmp_path / "instance.json"
    for url in ("http://example.com/", f"https://127.0.0.1:{port}/", f"http://user@127.0.0.1:{port}/", f"http://127.0.0.1:{port}/path", "file:///etc/hosts", 7):
        instance.write_text(json.dumps({"url": url, "pid": os.getpid()}))
        assert connector.call("list_projects")[0] is True
    instance.write_text("[]")
    assert connector.call("list_projects")[0] is True and seen == []
    ended = subprocess.Popen(["true"])
    ended.wait()
    for pid in (ended.pid, 1, None, True, 0, -1):  # BearPlans crashed and another program took its port.
        instance.write_text(json.dumps({"url": f"http://127.0.0.1:{port}/", "pid": pid}))
        failed, text = connector.call("list_projects")
        assert failed and "isn't open" in text and seen == []
    connector.process.stdin.write("[" * 200_000 + "\n")
    connector.process.stdin.flush()
    assert json.loads(connector.process.stdout.readline())["error"]["code"] == -32700
    instance.write_text(json.dumps({"url": f"http://127.0.0.1:{port}/", "pid": os.getpid()}))
    failed, text = connector.call("list_projects")
    assert failed and len(seen) == 1 and "t" * 43 not in text and TOKEN_HEADER.lower() in {name.lower() for name in seen[0]}


def test_installed_copy_is_replaced_and_needs_nothing_from_the_app(tmp_path):
    folder = tmp_path / "connector"
    folder.mkdir()
    (folder / "bearplans_connector.py").write_text("old")
    script = install_script(tmp_path)
    assert script == folder / "bearplans_connector.py" and script.read_bytes() == SCRIPT_SOURCE.read_bytes()
    source = SCRIPT_SOURCE.read_text(encoding="utf-8")
    assert "import backend" not in source and "from backend" not in source


def test_startup_refreshes_the_copy_only_while_connected(tmp_path):
    copy = tmp_path / "connector" / "bearplans_connector.py"
    with running_service(tmp_path) as service:
        assert not copy.exists()
        connect(service)
        copy.write_text("old")
        assert service.stop() == 0
    with running_service(tmp_path):
        assert Path(copy).read_bytes() == SCRIPT_SOURCE.read_bytes()


def test_add_to_claude_keeps_other_settings_and_a_backup(tmp_path):
    view = view_for(tmp_path)
    home = tmp_path / "home"
    folder = home / "Library/Application Support/Claude"
    settings = folder / "claude_desktop_config.json"

    def run():
        return subprocess.run([view["command"], *view["args"], "--add-to-claude"], env={"HOME": str(home)}, capture_output=True, text=True)
    missing = run()
    assert missing.returncode == 1 and "Claude app" in missing.stderr and not folder.exists()
    folder.mkdir(parents=True)
    assert run().returncode == 0
    entry = {"command": view["command"], "args": view["args"]}
    assert json.loads(settings.read_text()) == {"mcpServers": {"bearplans": entry}}
    before = {"preferences": {"name": "é"}, "mcpServers": {"other": {"command": "x"}, "bearplans": {"command": "old"}}}
    settings.write_text(json.dumps(before))
    settings.chmod(0o600)
    done = run()
    assert done.returncode == 0 and "reopen" in done.stdout
    assert json.loads(settings.read_text()) == {**before, "mcpServers": {"other": {"command": "x"}, "bearplans": entry}}
    assert settings.stat().st_mode & 0o777 == 0o600
    assert json.loads((folder / "claude_desktop_config.json.before-bearplans").read_text()) == before
    assert run().returncode == 0  # A second run keeps the copy from before BearPlans.
    assert json.loads((folder / "claude_desktop_config.json.before-bearplans").read_text()) == before
    settings.write_text('{"a": "\\ud800"}')
    assert run().returncode == 0 and json.loads(settings.read_text())["a"] == "\ud800"
    elsewhere = tmp_path / "dotfiles.json"
    elsewhere.write_text(json.dumps(before))
    settings.unlink()
    settings.symlink_to(elsewhere)
    assert run().returncode == 0 and settings.is_symlink()
    assert json.loads(elsewhere.read_text())["mcpServers"]["bearplans"] == entry
    assert not list(tmp_path.rglob("*.bearplans-tmp"))
    settings.unlink()
    settings.symlink_to(settings)
    looped = run()
    assert looped.returncode == 1 and "nothing was changed" in looped.stderr and "Traceback" not in looped.stderr
    settings.unlink()
    for damaged in ("{ not json", "[]", '{"mcpServers": []}'):
        settings.write_text(damaged)
        assert run().returncode == 1 and settings.read_text() == damaged
