"""Opt-in, read-only terminal view of an already-running local BearPlans service."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import date
from http.client import HTTPConnection, HTTPException
import json
import re
import socket
import sys
from threading import Timer
from time import monotonic


LOOPBACK = "127.0.0.1"
REQUEST_SECONDS = 2.0
MAX_BODY_BYTES = 1024 * 1024
DEFAULT_TASKS = 20
MAX_TASKS = 50


@dataclass(frozen=True)
class Command:
    description: str
    path: str | None = None


COMMANDS = {
    "tools": Command("List the available read commands without contacting the app."),
    "status": Command("Check the existing service and report its schema version.", "/api/health"),
    "tasks": Command("Show a limited task list without notes.", "/api/tasks"),
}


class ServiceUnavailable(Exception):
    pass


class InvalidResponse(Exception):
    pass


def _stop_io(sock: socket.socket) -> None:
    try:
        sock.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass  # The request may already have ended and closed its socket.


def _fetch(port: int, name: str) -> object:
    path = COMMANDS[name].path
    if path is None:
        raise ValueError("This command has no service endpoint.")
    deadline = monotonic() + REQUEST_SECONDS
    with HTTPConnection(LOOPBACK, port, timeout=REQUEST_SECONDS) as connection:
        alarm = None
        try:
            connection.connect()
            remaining = deadline - monotonic()
            if remaining <= 0 or connection.sock is None:
                raise ServiceUnavailable
            # A socket inactivity timeout alone doesn't bound a slow response.
            # This timer shuts down the request's own socket at its total deadline.
            alarm = Timer(remaining, _stop_io, (connection.sock,))
            alarm.daemon = True
            alarm.start()
            connection.request("GET", path, headers={
                "Accept": "application/json",
                "Accept-Encoding": "identity",
                "Connection": "close",
            })
            with connection.getresponse() as response:
                # http.client talks directly to the supplied host, ignoring
                # environment proxies, and doesn't follow redirects.
                if response.status != 200:
                    raise InvalidResponse
                media_type = response.getheader("Content-Type", "").split(";", 1)[0].strip().lower()
                if media_type != "application/json" or response.getheader("Content-Encoding") not in (None, "identity"):
                    raise InvalidResponse
                raw_length = response.getheader("Content-Length")
                length = None
                if raw_length is not None:
                    if (not re.fullmatch(r"[0-9]{1,9}", raw_length)
                            or response.getheader("Transfer-Encoding") is not None):
                        raise InvalidResponse
                    length = int(raw_length)
                    if length > MAX_BODY_BYTES:
                        raise InvalidResponse
                raw = response.read(MAX_BODY_BYTES + 1)
                if monotonic() >= deadline:
                    raise ServiceUnavailable
                if len(raw) > MAX_BODY_BYTES or (length is not None and len(raw) != length):
                    raise InvalidResponse
        except OSError as exc:
            raise ServiceUnavailable from exc
        except HTTPException as exc:
            if monotonic() >= deadline:
                raise ServiceUnavailable from exc
            raise InvalidResponse from exc
        finally:
            if alarm is not None:
                alarm.cancel()
    try:
        return json.loads(raw.decode("utf-8"), parse_constant=_invalid_json_constant)
    except (ValueError, RecursionError) as exc:
        raise InvalidResponse from exc


def _invalid_json_constant(_value: str) -> None:
    raise InvalidResponse


def _status(value: object) -> dict:
    if (not isinstance(value, dict) or value.get("status") != "ok"
            or type(value.get("schema_version")) is not int or value["schema_version"] < 1):
        raise InvalidResponse
    return {"status": "ok", "schema_version": value["schema_version"]}


def _task_list(value: object, limit: int) -> dict:
    if not isinstance(value, dict) or not isinstance(rows := value.get("tasks"), list):
        raise InvalidResponse
    tasks = []
    for row in rows[:limit]:
        if not isinstance(row, dict):
            raise InvalidResponse
        task_id, title, complete, due = (
            row.get("id"), row.get("title"), row.get("completed"), row.get("deadline"),
        )
        if (not isinstance(task_id, str) or not 1 <= len(task_id) <= 100
                or not isinstance(title, str) or not 1 <= len(title) <= 200
                or type(complete) is not bool or "deadline" not in row):
            raise InvalidResponse
        if due is not None:
            if not isinstance(due, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", due):
                raise InvalidResponse
            try:
                date.fromisoformat(due)
            except ValueError as exc:
                raise InvalidResponse from exc
        tasks.append({"id": task_id, "title": title, "completed": complete, "deadline": due})
    return {"total": len(rows), "truncated": len(rows) > limit, "tasks": tasks}


def _bounded_integer(maximum: int):
    def parse(raw: str) -> int:
        if re.fullmatch(r"[0-9]{1,5}", raw):
            value = int(raw)
            if 1 <= value <= maximum:
                return value
        raise argparse.ArgumentTypeError(f"Expected a number from 1 to {maximum}.")
    return parse


class _Parser(argparse.ArgumentParser):
    def error(self, _message: str) -> None:
        # Do not echo user-supplied arguments into terminal diagnostics.
        self.exit(2, "Invalid command or option. Use --help for supported commands.\n")


def _parser() -> argparse.ArgumentParser:
    parser = _Parser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--port", type=_bounded_integer(65535),
                        help="Explicit port of the trusted local BearPlans instance.")
    commands = parser.add_subparsers(dest="command", required=True)
    for name, definition in COMMANDS.items():
        sub = commands.add_parser(name, help=definition.description, allow_abbrev=False)
        if name == "tasks":
            sub.add_argument("--limit", type=_bounded_integer(MAX_TASKS), default=DEFAULT_TASKS,
                             help=f"Maximum tasks to display (1–{MAX_TASKS}; default {DEFAULT_TASKS}).")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    if args.command == "tools":
        result = {"commands": [
            {"name": name, "description": definition.description, "requires_port": definition.path is not None}
            for name, definition in COMMANDS.items()
        ]}
    elif args.port is None:
        print("Supply --port for the trusted local BearPlans instance.", file=sys.stderr)
        return 2
    else:
        try:
            health = _status(_fetch(args.port, "status"))
            result = health if args.command == "status" else _task_list(_fetch(args.port, "tasks"), args.limit)
        except ServiceUnavailable:
            print("BearPlans is unavailable or timed out on the selected loopback port.", file=sys.stderr)
            return 3
        except InvalidResponse:
            print("The selected port returned an incompatible or oversized response.", file=sys.stderr)
            return 4
    print(json.dumps(result, ensure_ascii=True, allow_nan=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
