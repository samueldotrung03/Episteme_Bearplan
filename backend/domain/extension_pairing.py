"""Pairing token for the local Chrome extension.

The token is 32 random bytes, stored only in the owner-only secrets file.
It is never written to the database and is returned only by the rotate call.
"""

from __future__ import annotations

import hmac
import secrets

from backend.platform.secrets import read_secret, read_status, remove_secret, update_status, write_secret
from backend.storage.db import utc_now

TOKEN_KEY = "extension_pairing_token"
STATUS_KEY = "extension_pairing"
TOKEN_BYTES = 32
EXTENSION_PATHS = frozenset({
    "/api/extension/status",
    "/api/extension/profile",
    "/api/extension/fill-plan",
    "/api/extension/draft",
    "/api/extension/answers",
})
PAIRING_PATH = "/api/extension/pairing"
MAX_REQUEST_BYTES = 1_048_576


def issue_token() -> dict[str, str]:
    """Create or rotate the pairing token. The full token is in this result only."""
    token = secrets.token_urlsafe(TOKEN_BYTES)
    paired_at = utc_now()
    write_secret(TOKEN_KEY, token)
    update_status(STATUS_KEY, {"paired_at": paired_at})
    return {"token": token, "token_hint": token[-4:], "paired_at": paired_at}


def clear_token() -> None:
    """Unpair. The previous token stops matching on the next request."""
    remove_secret(TOKEN_KEY)
    update_status(STATUS_KEY, None)


def pairing_view() -> dict[str, object]:
    """Whether a token exists, its last four characters, and when it was issued."""
    token = _stored_token()
    if token is None:
        return {"paired": False, "token_hint": None, "paired_at": None}
    paired_at = read_status().get(STATUS_KEY, {}).get("paired_at")
    return {
        "paired": True,
        "token_hint": token[-4:],
        "paired_at": paired_at if isinstance(paired_at, str) else None,
    }


def token_matches(presented: str) -> bool:
    """Constant-time check. A missing token never matches."""
    stored = _stored_token()
    presented_bytes = presented.encode("utf-8", errors="ignore")
    if stored is None:
        hmac.compare_digest(presented_bytes or b" ", presented_bytes or b" ")
        return False
    stored_bytes = stored.encode("utf-8")
    if len(presented_bytes) != len(stored_bytes):
        hmac.compare_digest(presented_bytes or b" ", presented_bytes or b" ")
        return False
    return hmac.compare_digest(presented_bytes, stored_bytes)


def _stored_token() -> str | None:
    token = read_secret(TOKEN_KEY)
    if not token or len(token) < TOKEN_BYTES:
        return None
    return token
