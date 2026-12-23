"""Gmail access test: may BearPlans read one label in this mailbox?

Opens Google's sign-in page in your browser and asks for read-only Gmail access. After
you approve, it lists your own labels, you choose one, and it counts that label's
messages. It never asks Google for a subject, sender or message text.

Nothing is saved: the sign-in stays in memory and is cancelled with Google at the end.

Run it once for each mailbox, with that mailbox's own Desktop app file:
    .venv/bin/python tools/gmail_spike.py personal ~/Downloads/client_secret_….json
    .venv/bin/python tools/gmail_spike.py berkeley ~/Downloads/client_secret_….json
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import http.server
import json
import re
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from collections.abc import Callable
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from backend.platform import google  # noqa: E402

SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me/"
DOMAINS = {"personal": "gmail.com", "berkeley": "berkeley.edu"}
# The only requests this test can make. None returns a subject, sender or message text.
_ALLOWED = re.compile(r"profile|labels|labels/[A-Za-z0-9_-]+|messages")
_ERROR_WORD = re.compile(r"[A-Za-z_]{1,60}")
WAIT_SECONDS = 300


class SpikeError(RuntimeError):
    """A failure whose message is safe to show."""


def load_client(path: Path) -> dict[str, str]:
    try:
        data = json.loads(path.expanduser().read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise SpikeError(f"There is no file at {path}.") from None
    except (OSError, ValueError):
        raise SpikeError("That file could not be read as a Google Desktop app file.") from None
    try:
        return google._desktop_client(data if isinstance(data, dict) else {})
    except ValueError as error:
        raise SpikeError(str(error)) from None


def get(access: str, path: str, **params: str) -> dict[str, Any]:
    if not _ALLOWED.fullmatch(path):
        raise SpikeError("This test tried a request it is not allowed to make.")
    if path == "messages":
        params["fields"] = "messages/id,nextPageToken"  # IDs only, to count them.
    url = GMAIL + path + (f"?{urllib.parse.urlencode(params)}" if params else "")
    request = urllib.request.Request(url, headers={"Authorization": f"Bearer {access}"}, method="GET")
    try:
        with google._OPENER.open(request, timeout=google.TIMEOUT_SECONDS) as response:
            data = json.load(response)
    except urllib.error.HTTPError as error:
        raise SpikeError(_refusal(error)) from None
    except (OSError, ValueError):
        raise SpikeError("Cannot reach Gmail. Check your internet connection, then try again.") from None
    if not isinstance(data, dict):
        raise SpikeError("Gmail sent an unexpected reply.")
    return data


def _refusal(error: urllib.error.HTTPError) -> str:
    try:
        reason = str(json.load(error)["error"]["errors"][0]["reason"])
    except (ValueError, KeyError, IndexError, TypeError, OSError):
        reason = ""
    if reason == "accessNotConfigured":
        return "The Gmail API is not turned on in this Google Cloud project. Turn it on, wait a few minutes, then try again."
    shown = f" {reason}" if _ERROR_WORD.fullmatch(reason) else ""
    return f"Gmail refused the request (HTTP {error.code}{shown})."


def sign_in(client: dict[str, str], open_browser: Callable[[str], Any] = webbrowser.open, wait: float = WAIT_SECONDS) -> dict[str, Any]:
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    state = secrets.token_urlsafe(24)
    received: dict[str, list[str]] = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        timeout = 2

        def do_GET(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlsplit(self.path)
            query = urllib.parse.parse_qs(parsed.query)
            if parsed.path != "/" or query.get("state") != [state] or not ("code" in query or "error" in query):
                self.send_error(400, "This did not match the sign-in.")
                return
            received.update(query)
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(b"<p>Return to Terminal to see the result. You can close this tab.</p>")

        def log_message(self, *args: Any) -> None:
            pass  # The address contains the sign-in code.

    with http.server.HTTPServer(("127.0.0.1", 0), Handler) as server:
        server.timeout = 0.2
        redirect = f"http://127.0.0.1:{server.server_port}"
        url = client["auth_uri"] + "?" + urllib.parse.urlencode({
            "client_id": client["client_id"], "redirect_uri": redirect, "response_type": "code", "scope": SCOPE,
            "state": state, "code_challenge": challenge, "code_challenge_method": "S256", "prompt": "select_account consent"})
        print(f"Opening Google sign-in in your browser. If it doesn't open, paste this link there:\n\n{url}\n")
        open_browser(url)
        end = time.monotonic() + wait
        while not received:
            if time.monotonic() > end:
                raise SpikeError("Sign-in did not finish in time. If Google showed an error page, note its error name: that is the result.")
            server.handle_request()
    if "error" in received:
        name = received["error"][0]
        raise SpikeError(f"Google did not allow the sign-in ({name if _ERROR_WORD.fullmatch(name) else 'unknown error'}).")
    try:
        tokens = google._post_form(client["token_uri"], {
            "code": received["code"][0], "client_id": client["client_id"], "client_secret": client["client_secret"],
            "redirect_uri": redirect, "grant_type": "authorization_code", "code_verifier": verifier})
    except google.GoogleUnavailable:
        raise SpikeError("Google accepted the sign-in but refused to finish it. Check that the file belongs to this project.") from None
    if not isinstance(tokens, dict) or not isinstance(tokens.get("access_token"), str):
        raise SpikeError("Google did not return a usable sign-in.")
    return tokens


def check(tokens: dict[str, Any], mailbox: str, ask: Callable[[str], str] = input) -> None:
    access = tokens["access_token"]
    if SCOPE not in str(tokens.get("scope", "")).split():
        raise SpikeError("Signed in, but Gmail reading was not allowed. Run it again and tick the Gmail box.")
    domain = str(get(access, "profile").get("emailAddress", "")).rpartition("@")[2].casefold()
    if domain != DOMAINS[mailbox]:
        raise SpikeError(f"That was not the {mailbox} mailbox: its address does not end in {DOMAINS[mailbox]}. Run it again and pick the other account.")
    print(f"Signed in to a {domain} mailbox. Reading is allowed.\n")
    labels = sorted((label for label in get(access, "labels").get("labels", []) if label.get("type") == "user"),
                    key=lambda label: str(label.get("name", "")).casefold())
    if not labels:
        raise SpikeError("Reading works, but this mailbox has no labels of your own. Create one called BearPlans, then run this again.")
    for number, label in enumerate(labels, 1):
        print(f"  {number}. {label.get('name')}")
    answer = ask("\nNumber of the label to count (Enter to skip): ").strip()
    if not answer:
        print("No label was counted.")
        return
    if not answer.isascii() or not answer.isdigit() or not 1 <= int(answer) <= len(labels):
        raise SpikeError("That is not a number in the list. Reading works; no label was counted.")
    label_id = str(labels[int(answer) - 1]["id"])
    total = get(access, f"labels/{label_id}").get("messagesTotal", 0)
    week, more = _recent(access, label_id)
    print(f"\nMessages under this label: {total}\nFrom the last 7 days: {week}{' or more' if more else ''}")


def _recent(access: str, label_id: str) -> tuple[int, bool]:
    count, page = 0, ""
    for _ in range(4):
        found = get(access, "messages", labelIds=label_id, q="newer_than:7d", maxResults="500", **({"pageToken": page} if page else {}))
        count += len(found.get("messages", []))
        page = str(found.get("nextPageToken") or "")
        if not page:
            return count, False
    return count, True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Test read-only Gmail access. Shows label names and counts only; saves nothing.")
    parser.add_argument("mailbox", choices=sorted(DOMAINS))
    parser.add_argument("client_file", type=Path, help="the Desktop app file downloaded from Google Cloud")
    options = parser.parse_args(argv)
    tokens: dict[str, Any] = {}
    try:
        tokens = sign_in(load_client(options.client_file))
        check(tokens, options.mailbox)
        print(f"\nRESULT: {options.mailbox} works.")
        return 0
    except SpikeError as error:
        print(f"\nRESULT: {options.mailbox} did not pass. {error}")
        return 1
    except KeyboardInterrupt:
        print("\nStopped.")
        return 1
    finally:
        token = tokens.get("refresh_token") or tokens.get("access_token")
        if token:
            print("The test's access was cancelled with Google." if google.revoke_token(token) else
                  "Google did not confirm cancelling the test's access. Remove it at https://myaccount.google.com/connections.")


if __name__ == "__main__":
    raise SystemExit(main())
