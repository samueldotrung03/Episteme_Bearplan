"""A pretend Gmail and a pretend local model. Every name and message here is made up."""
from __future__ import annotations

import base64
import json
from contextlib import contextmanager
from datetime import UTC, datetime
from io import BytesIO
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

from backend.platform import gmail

CLIENT = {"installed": {
    "client_id": "1-a.apps.googleusercontent.com", "client_secret": "fake-secret",
    "auth_uri": "https://accounts.google.com/o/oauth2/auth", "token_uri": "https://oauth2.googleapis.com/token"}}
ADDRESSES = {"personal": "student@example.com", "berkeley": "student@berkeley.edu"}


def part(text: str, mime: str = "text/plain", **extra: object) -> dict:
    return {"mimeType": mime, "headers": [{"name": "Content-Type", "value": f"{mime}; charset=utf-8"}],
            "body": {"data": base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")}, **extra}


class FakeGmail:
    """One mailbox. Answers the four allowed requests and records every one of them."""

    def __init__(self, address: str) -> None:
        self.address = address
        self.labels = {"BearPlans": "Label_7", "Other": "Label_8"}
        self.messages: dict[str, dict] = {}
        self.requests: list[tuple[str, str, dict]] = []
        self.fail: tuple[int, str] | None = None

    def add(self, message_id: str, subject: str, text: str | dict, *, when: datetime | None = None,
            sender: str = "Prof Example <prof@berkeley.edu>", labels: tuple[str, ...] = ("Label_7", "INBOX"),
            header_id: str | None = None) -> None:
        body = text if isinstance(text, dict) else part(text)
        headers = [{"name": "Subject", "value": subject}, {"name": "From", "value": sender},
                   {"name": "Message-ID", "value": header_id or f"<{self.address}-{message_id}>"}]
        moment = when or datetime(2026, 12, 23, 14, 0, tzinfo=UTC)
        self.messages[message_id] = {
            "id": message_id, "labelIds": list(labels), "internalDate": str(int(moment.timestamp() * 1000)),
            "payload": {**body, "headers": headers + body.get("headers", [])}}

    def reply(self, method: str, path: str, query: dict) -> dict:
        self.requests.append((method, path, query))
        if self.fail:
            status, reason = self.fail
            raise HTTPError("https://gmail.googleapis.com/", status, "Refused", {}, BytesIO(
                json.dumps({"error": {"errors": [{"reason": reason}]}}).encode()))
        if path == "profile":
            return {"emailAddress": self.address}
        if path == "labels":
            return {"labels": [{"id": key, "name": name, "type": "user"} for name, key in self.labels.items()]}
        if path == "messages":
            label = query["labelIds"][0]
            return {"messages": [{"id": key} for key, item in self.messages.items() if label in item["labelIds"]]}
        return self.messages[path.removeprefix("messages/")]


class FakeGoogle:
    """Both mailboxes behind the one opener BearPlans uses. The access token names the mailbox."""

    def __init__(self) -> None:
        self.boxes = {name: FakeGmail(address) for name, address in ADDRESSES.items()}

    @contextmanager
    def open(self, request, timeout):
        address = urlsplit(request.full_url)
        assert f"{address.scheme}://{address.netloc}" == "https://gmail.googleapis.com"
        name = request.get_header("Authorization").removeprefix("Bearer access-")
        path = address.path.removeprefix("/gmail/v1/users/me/")
        reply = self.boxes[name].reply(request.get_method(), path, parse_qs(address.query))
        yield BytesIO(json.dumps(reply).encode())


class FakeModel:
    """Stands in for Ollama: answers from a table of phrase -> tasks."""

    def __init__(self, answers: dict[str, list[dict]] | None = None) -> None:
        self.answers = answers or {}
        self.names = ["qwen3:8b"]
        self.seen: list[list[dict]] = []
        self.error: Exception | None = None

    async def models(self) -> list[dict]:
        if self.error:
            raise self.error
        return [{"name": name} for name in self.names]

    async def check_model(self, model: str) -> None:
        assert model in self.names

    async def classify(self, model, messages, schema, **limits) -> dict:
        self.seen.append(messages)
        text = messages[-1]["content"]
        found = [answer for phrase, answer in self.answers.items() if phrase in text]
        for answer in found:
            if isinstance(answer, Exception):
                raise answer
        return {"tasks": [task for answer in found for task in answer]}


def sign_in(mailbox: str) -> None:
    """Save a finished pretend sign-in, as the real flow would."""
    gmail.write_private_file(gmail.mail_client_file(), json.dumps({**CLIENT, "authorization_key": "k"}).encode())
    gmail.write_private_file(gmail.mail_token_file(mailbox), json.dumps({
        "refresh_token": f"refresh-{mailbox}", "scope": gmail.SCOPE, "authorization_key": "k",
        "address": ADDRESSES[mailbox], "connection": f"c-{mailbox}"}).encode())


def exchange(url: str, fields: dict) -> dict:
    """Google's token endpoint: a refresh, or a code that names the account chosen."""
    chosen = fields.get("refresh_token", "").removeprefix("refresh-") or fields["code"]
    return {"refresh_token": f"refresh-{chosen}", "access_token": f"access-{chosen}", "expires_in": 3600, "scope": gmail.SCOPE}
