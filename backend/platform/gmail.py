"""Read-only Gmail: one sign-in per mailbox, and the four GET requests morning email needs.

Separate from Calendar and Tasks: its own Desktop app file, its own token files and one
permission, `gmail.readonly`. There is no code here that can send, change, label or delete
an email. Tokens and email text are never logged. Called outside any database transaction.
"""
from __future__ import annotations

import base64
import binascii
import json
import re
import secrets
import urllib.error
import urllib.parse
import urllib.request
from datetime import UTC, datetime
from email.errors import HeaderParseError
from email.header import decode_header, make_header
from email.message import Message
from email.utils import parseaddr
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

from backend.domain.mail_tasks import Mail
from backend.platform import google
from backend.platform.google import GoogleAuth, GoogleUnavailable
from backend.platform.secrets import secrets_file, write_private_file

__all__ = ["GmailReader", "MailAuth", "mail_client_file", "mail_token_file", "write_private_file"]

SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me/"
MAX_REPLY_BYTES = 12 * 1024 * 1024
MAX_PAGES = 10
RECENT = "newer_than:30d"
_ALLOWED = re.compile(r"profile|labels|messages|messages/(?!send$|import$)[A-Za-z0-9_-]{1,64}")
_ON_WROTE = re.compile(r"^On .{4,200} wrote:$")


def mail_client_file() -> Path:
    return secrets_file().parent / "google_mail_client.json"


def mail_token_file(mailbox: str) -> Path:
    return secrets_file().parent / f"google_mail_{mailbox}.json"


def _is_berkeley(address: str) -> bool:
    domain = address.rpartition("@")[2].casefold()
    return domain == "berkeley.edu" or domain.endswith(".berkeley.edu")


class MailAuth(GoogleAuth):
    """The read-only sign-in for one mailbox."""

    scopes = (SCOPE,)
    prompt = "select_account consent"
    button = "Connect"
    permission_names = "Gmail permission"

    def __init__(self, mailbox: str) -> None:
        super().__init__()
        self.mailbox = mailbox

    def client_path(self) -> Path:
        return mail_client_file()

    def token_path(self) -> Path:
        return mail_token_file(self.mailbox)

    def verify(self, access: str) -> dict[str, Any]:
        address = _request(access, "profile").get("emailAddress")
        if not isinstance(address, str) or "@" not in address:
            raise GoogleUnavailable("google_unexpected", "Gmail did not say which mailbox this is. Choose Connect to try again.")
        if _is_berkeley(address) != (self.mailbox == "berkeley"):
            raise GoogleUnavailable("mail_wrong_mailbox", (
                "That was not a berkeley.edu mailbox. Choose Connect and pick your Berkeley account."
                if self.mailbox == "berkeley" else
                "That was a berkeley.edu mailbox. Choose Connect and pick your personal account."))
        return {"address": address, "connection": secrets.token_urlsafe(12)}

    def details(self) -> tuple[str, str] | None:
        """(address, connection) of the current sign-in; a new sign-in has a new connection."""
        with self._lock:
            data = self._grant(self._client())
        if data is None or not isinstance(data.get("address"), str) or not isinstance(data.get("connection"), str):
            return None
        return data["address"], data["connection"]


def _request(access: str, path: str, params: dict[str, str] | None = None) -> dict[str, Any]:
    if not _ALLOWED.fullmatch(path):
        raise ValueError("Morning email tried a request it is not allowed to make.")
    url = GMAIL + path + (f"?{urllib.parse.urlencode(params)}" if params else "")
    request = urllib.request.Request(url, headers={"Authorization": f"Bearer {access}"}, method="GET")
    try:
        with google._OPENER.open(request, timeout=google.TIMEOUT_SECONDS) as response:
            raw = response.read(MAX_REPLY_BYTES + 1)
        data = json.loads(raw) if len(raw) <= MAX_REPLY_BYTES else None
    except urllib.error.HTTPError as error:
        raise _refusal(error) from None
    except (OSError, ValueError):
        raise GoogleUnavailable("google_unreachable", "Cannot reach Gmail. Check your internet connection.") from None
    if not isinstance(data, dict):
        raise GoogleUnavailable("google_unexpected", "Gmail sent an unexpected reply.")
    return data


def _refusal(error: urllib.error.HTTPError) -> GoogleUnavailable:
    try:
        reason = str(json.load(error)["error"]["errors"][0]["reason"])
    except (ValueError, KeyError, IndexError, TypeError, OSError):
        reason = ""
    if reason == "accessNotConfigured":
        return GoogleUnavailable("mail_api_off", "The Gmail API is turned off in your Google Cloud project. Turn it on there, then check again.")
    if error.code == 429 or reason in ("rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "dailyLimitExceeded"):
        return GoogleUnavailable("google_busy", "Gmail asked BearPlans to slow down.")
    if error.code == 404:
        return GoogleUnavailable("google_not_found", "That email is no longer in Gmail.")
    if error.code == 401 or reason in ("insufficientPermissions", "authError"):
        return GoogleUnavailable("google_signin_expired", "Google ended this sign-in.")
    return GoogleUnavailable("google_unavailable", f"Gmail replied with an error (HTTP {error.code}).")


class GmailReader:
    """Labels, the messages under one label, and one message's text."""

    def __init__(self, auth: MailAuth) -> None:
        self._auth = auth

    def _get(self, path: str, **params: str) -> dict[str, Any]:
        try:
            return _request(self._auth.access_token(), path, params)
        except GoogleUnavailable as error:
            if error.code != "google_signin_expired":
                raise
        self._auth.forget_access()  # The hour-long access may only have run out early.
        return _request(self._auth.access_token(), path, params)

    def label_id(self, name: str) -> str | None:
        for label in self._get("labels").get("labels", []):
            if label.get("type") == "user" and str(label.get("name", "")).casefold() == name.casefold():
                return str(label["id"])
        return None

    def message_ids(self, label_id: str) -> list[str]:
        """Messages under the label from the last 30 days, newest first."""
        found: list[str] = []
        page = ""
        for _ in range(MAX_PAGES):
            reply = self._get("messages", labelIds=label_id, q=RECENT, maxResults="100", **({"pageToken": page} if page else {}))
            found += [str(item["id"]) for item in reply.get("messages", [])]
            page = str(reply.get("nextPageToken") or "")
            if not page:
                break
        return found

    def message(self, message_id: str, label_id: str) -> Mail | None:
        """None when it is gone, no longer under the label, a draft, or the user's own reply."""
        try:
            data = self._get(f"messages/{message_id}", format="full")
        except GoogleUnavailable as error:
            if error.code == "google_not_found":
                return None
            raise
        labels = set(data.get("labelIds", []))
        if label_id not in labels or labels & {"DRAFT", "SPAM", "TRASH"} or ("SENT" in labels and "INBOX" not in labels):
            return None
        payload = data.get("payload") or {}
        headers = _headers(payload)
        try:
            received = datetime.fromtimestamp(int(data["internalDate"]) / 1000, UTC)
        except (KeyError, TypeError, ValueError, OverflowError, OSError):
            raise GoogleUnavailable("google_unexpected", "Gmail sent an unexpected reply.") from None
        return Mail(id=message_id, received=received, subject=_decoded(headers.get("subject", "")),
                    sender=parseaddr(_decoded(headers.get("from", "")))[1].casefold(),
                    header_id=headers.get("message-id", "").strip(), text=_text(payload))


def _headers(part: dict[str, Any]) -> dict[str, str]:
    """The first of each header, by lower-case name."""
    found: dict[str, str] = {}
    for header in part.get("headers", []):
        found.setdefault(str(header.get("name", "")).casefold(), str(header.get("value", "")))
    return found


def _decoded(value: str) -> str:
    if "=?" in value:
        try:
            value = str(make_header(decode_header(value)))
        except (HeaderParseError, LookupError, ValueError):
            pass
    return " ".join(value.split())


def _text(payload: dict[str, Any]) -> str:
    plain, pages = [], []
    waiting = [payload]
    while waiting:
        part = waiting.pop(0)
        waiting = [*part.get("parts", []), *waiting]
        kind = str(part.get("mimeType", "")).casefold()
        if part.get("filename") or kind not in ("text/plain", "text/html"):
            continue
        (plain if kind == "text/plain" else pages).append(_part_text(part))
    text = _own_words("\n".join(plain))
    page = _own_words("\n".join(_from_html(item) for item in pages))
    # Some senders put only "view in browser" in the plain part.
    return text if text and len(text) * 4 >= len(page) else page


def _part_text(part: dict[str, Any]) -> str:
    data = str((part.get("body") or {}).get("data") or "")
    try:
        raw = base64.b64decode(data + "=" * (-len(data) % 4), altchars=b"-_", validate=True)
    except (binascii.Error, ValueError):
        return ""
    kind = Message()
    kind["Content-Type"] = _headers(part).get("content-type", "")
    charset = kind.get_content_charset() or "utf-8"
    try:
        return raw.decode(charset, "replace")
    except LookupError:
        return raw.decode("utf-8", "replace")


def _own_words(text: str) -> str:
    """The email without the older messages it quotes. Forwarded text stays: it is the message."""
    lines = (" ".join(line.split()) for line in text.splitlines())
    return "\n".join(line for line in lines if line and not line.startswith(">") and not _ON_WROTE.match(line))


class _Page(HTMLParser):
    HIDDEN = {"style", "script", "title", "template"}
    LINES = {"p", "div", "br", "li", "tr", "table", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "hr", "blockquote", "section"}
    VOID = {"br", "hr", "img", "meta", "link", "input", "col", "area", "base", "wbr"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self._skip: list[str] = []  # the hidden element, then same-named ones inside it

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        given = dict(attrs)
        quoted = tag == "blockquote" and ("gmail_quote" in (given.get("class") or "") or given.get("type") == "cite")
        if self._skip:
            if tag == self._skip[0]:
                self._skip.append(tag)
        elif (tag in self.HIDDEN or quoted) and tag not in self.VOID:
            self._skip.append(tag)
        if tag in self.LINES:
            self.out.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if self._skip and tag == self._skip[0]:
            self._skip.pop()
        if tag in self.LINES:
            self.out.append("\n")

    def handle_data(self, data: str) -> None:
        if not self._skip:
            # Line breaks inside HTML text are only spaces.
            self.out.append(re.sub(r"\s+", " ", data))


def _from_html(text: str) -> str:
    page = _Page()
    page.feed(text)
    page.close()
    return "".join(page.out)
