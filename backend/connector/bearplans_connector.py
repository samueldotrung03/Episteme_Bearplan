"""BearPlans connector for ChatGPT and Claude on this Mac.

The AI app starts this file and talks to it with one JSON message per line (MCP over stdio).
It passes requests to the running BearPlans on this computer. It can read project names and
send a list of tasks for review. It cannot add, change or delete anything.

BearPlans copies this file into its data folder, so it uses only the standard library.
"""
import argparse
import http.client
import json
import os
from pathlib import Path
import shutil
import sys
from urllib.parse import urlsplit

VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
TOKEN_HEADER = "X-BearPlans-Connector"
LIMIT = 1024 * 1024
NOT_OPEN = "BearPlans isn't open. Open BearPlans, then try again."
NOT_CONNECTED = "BearPlans is disconnected. In BearPlans, open Settings > Connections > ChatGPT and Claude and press Connect, then try again."
INSTRUCTIONS = (
    "Use list_projects to get existing project names and today's date, then propose_tasks once with the whole list. "
    "The user reviews the list in the BearPlans Inbox. Never say tasks were added: they are saved only when the user presses Add."
)
DAY = {"type": "string", "description": "YYYY-MM-DD, today or later"}
TOOLS = [
    {
        "name": "list_projects", "title": "List BearPlans projects",
        "description": "Get the names of the user's BearPlans projects and today's date.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "annotations": {"readOnlyHint": True, "openWorldHint": False},
    },
    {
        "name": "propose_tasks", "title": "Send tasks to BearPlans for review",
        "description": "Send one project and its tasks to the BearPlans Inbox for the user to review. Nothing is saved until the user presses Add there.",
        "inputSchema": {
            "type": "object", "required": ["tasks"], "additionalProperties": False,
            "properties": {
                "project": {"type": "string", "maxLength": 100, "description": "A new project name, or an existing one from list_projects. Leave out for the default project."},
                "tasks": {"type": "array", "minItems": 1, "maxItems": 50, "items": {
                    "type": "object", "required": ["title"], "additionalProperties": False,
                    "properties": {
                        "title": {"type": "string", "maxLength": 200},
                        "notes": {"type": "string", "maxLength": 2000},
                        "deadline": {**DAY, "description": "When it is due: YYYY-MM-DD, today or later"},
                        "estimate_minutes": {"type": "integer", "minimum": 1, "maximum": 10080},
                        "planned_date": {**DAY, "description": "The day to work on it: YYYY-MM-DD"},
                    },
                }},
            },
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False},
    },
]


class Refused(Exception):
    """A plain message for the AI app and the user."""


class BadRequest(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def still_running(pid):
    if isinstance(pid, bool) or not isinstance(pid, int) or pid <= 0:
        return False
    try:
        os.kill(pid, 0)  # Signal 0 only asks whether the process exists.
    except (OSError, OverflowError):  # Ended, or it belongs to someone else, so it is not BearPlans.
        return False
    return True


def service_port(data_dir):
    """The running BearPlans' port. Only a plain address on this computer is accepted."""
    try:
        info = json.loads((data_dir / "instance.json").read_text(encoding="utf-8"))
        if not still_running(info["pid"]):  # After a crash another program could hold the old port.
            raise Refused(NOT_OPEN)
        url = urlsplit(info["url"])
        if (url.scheme == "http" and url.hostname == "127.0.0.1" and url.port and url.username is None
                and url.password is None and url.path in ("", "/") and not url.query and not url.fragment):
            return url.port
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        pass
    raise Refused(NOT_OPEN)


def request(options, method, path, body=None):
    port = service_port(options.data_dir)
    try:
        token = options.token_file.read_text(encoding="utf-8").strip()
    except (OSError, ValueError):
        token = ""
    if not token:
        raise Refused(NOT_CONNECTED)
    data = None if body is None else json.dumps(body).encode("utf-8")
    # http.client goes straight to the address: no proxy settings and no redirects.
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
    try:
        connection.request(method, path, body=data, headers={TOKEN_HEADER: token, "Content-Type": "application/json"})
        response = connection.getresponse()
        status, raw = response.status, response.read(LIMIT)
    except (OSError, ValueError, http.client.HTTPException):
        raise Refused(NOT_OPEN) from None
    finally:
        connection.close()
    if status == 401:
        raise Refused(NOT_CONNECTED)
    try:
        reply = json.loads(raw)
        if status == 200:
            return reply
        message = reply["error"]["message"]
    except (ValueError, KeyError, TypeError):
        message = "BearPlans could not answer. Restart BearPlans, then try again."
    raise Refused(str(message))


def run_tool(options, client, name, arguments):
    if name == "list_projects":
        return json.dumps(request(options, "GET", "/api/ai/connector/projects"), ensure_ascii=False)
    sent = request(options, "POST", "/api/ai/connector/proposals", {**arguments, "client": client})
    if sent.get("status") == "added":
        return ("The user already reviewed this same list in BearPlans a few minutes ago and added the tasks they chose. "
                "Nothing was sent again. If they want a task they left out, send only that task.")
    if sent.get("repeated"):
        return "This same list is already waiting in the BearPlans Inbox. Nothing is saved until the user presses Add there."
    count = len(arguments["tasks"])
    return f"Sent {count} task{'' if count == 1 else 's'} to the BearPlans Inbox for review. Nothing is saved until the user presses Add there."


def answer(options, state, message):
    method, params = message["method"], message.get("params") or {}
    if not isinstance(params, dict):
        raise BadRequest(-32602, "Invalid params")
    if method == "initialize":
        info = params.get("clientInfo")
        state["client"] = info.get("name") if isinstance(info, dict) and isinstance(info.get("name"), str) else None
        asked = params.get("protocolVersion")
        return {"protocolVersion": asked if asked in VERSIONS else VERSIONS[0], "capabilities": {"tools": {}},
                "serverInfo": {"name": "bearplans", "title": "BearPlans", "version": "1.0.0"}, "instructions": INSTRUCTIONS}
    if method == "ping":
        return {}
    if method == "tools/list":
        return {"tools": TOOLS}
    if method == "tools/call":
        name, arguments = params.get("name"), params.get("arguments")
        arguments = {} if arguments is None else arguments
        if name not in ("list_projects", "propose_tasks") or not isinstance(arguments, dict):
            raise BadRequest(-32602, "Unknown tool or invalid arguments")
        try:
            text, failed = run_tool(options, state["client"], name, arguments), False
        except Refused as exc:
            text, failed = str(exc), True
        return {"content": [{"type": "text", "text": text}], "isError": failed}
    raise BadRequest(-32601, "Method not found")


def reply_to(options, state, line):
    """The answer to one line, or None when it needs none."""
    try:
        message = json.loads(line)
    except (ValueError, RecursionError):
        return {"id": None, "error": {"code": -32700, "message": "Parse error"}}
    if not isinstance(message, dict) or not isinstance(message.get("method"), str):
        if isinstance(message, dict) and ("result" in message or "error" in message):
            return None
        return {"id": None, "error": {"code": -32600, "message": "Invalid request"}}
    if "id" not in message:
        return None  # A notification.
    try:
        return {"id": message["id"], "result": answer(options, state, message)}
    except BadRequest as exc:
        return {"id": message["id"], "error": {"code": exc.code, "message": str(exc)}}
    except Exception:  # One bad request must not end the conversation, and details stay here.
        return {"id": message["id"], "error": {"code": -32603, "message": "Internal error"}}


def add_to_claude(arguments):
    """Run by the user in Terminal: add this connector to the Claude app's settings, and nothing else."""
    folder = Path.home() / "Library/Application Support/Claude"
    path = folder / "claude_desktop_config.json"
    if not folder.is_dir():
        sys.exit("The Claude app was not found for this user. Install and open it once, then try again.")
    try:
        path = path.resolve()  # A linked settings file stays a link.
        if path.is_symlink():
            raise ValueError
        settings = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        servers = settings.setdefault("mcpServers", {})
        servers["bearplans"] = {"command": sys.executable, "args": arguments}
        if not isinstance(settings, dict) or not isinstance(servers, dict):
            raise ValueError
    except (OSError, ValueError, TypeError, AttributeError, RuntimeError):
        sys.exit("Claude's settings file could not be read, so nothing was changed.")
    temporary, backup = path.with_name(path.name + ".bearplans-tmp"), folder / "claude_desktop_config.json.before-bearplans"
    try:
        if path.exists():
            if not backup.exists():  # Keep the settings from before BearPlans.
                shutil.copy2(path, backup)
            shutil.copy2(path, temporary)
        temporary.write_text(json.dumps(settings, indent=2) + "\n", encoding="utf-8")
        os.replace(temporary, path)
    except OSError:
        temporary.unlink(missing_ok=True)
        sys.exit("Claude's settings could not be saved, so nothing was changed.")
    print("BearPlans was added to Claude. Quit Claude completely, then reopen it.")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--token-file", type=Path)
    parser.add_argument("--add-to-claude", action="store_true")
    options = parser.parse_args()
    if options.add_to_claude:
        add_to_claude([value for value in sys.argv if value != "--add-to-claude"])
        return
    if options.token_file is None:
        options.token_file = options.data_dir / "secrets" / "ai_connector_token"
    state = {"client": None}
    sys.stdin.reconfigure(encoding="utf-8", errors="replace")
    for line in sys.stdin:
        if line.strip():
            reply = reply_to(options, state, line)
            if reply is not None:
                sys.stdout.write(json.dumps({"jsonrpc": "2.0", **reply}) + "\n")
                sys.stdout.flush()


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, BrokenPipeError):
        pass
