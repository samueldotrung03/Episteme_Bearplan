"""Connecting ChatGPT and Claude: the connector's token and its installed copy.

The token is 32 random bytes in its own owner-only file. It opens only CONNECTOR_PATHS and
is never returned, logged or shown; the connector reads the file itself.
"""
from __future__ import annotations

import hmac
import os
from pathlib import Path
import secrets
import sys

from pydantic import BaseModel

from backend.platform.secrets import read_status, remove_private_file, secrets_dir, update_status, write_private_file
from backend.storage.db import utc_now

TOKEN_FILENAME = "ai_connector_token"
TOKEN_HEADER = "X-BearPlans-Connector"
TOKEN_BYTES = 32
STATUS_KEY = "ai_connector"
CONNECTOR_PATHS = frozenset({"/api/ai/connector/projects", "/api/ai/connector/proposals"})
SCRIPT_SOURCE = Path(__file__).resolve().parents[1] / "connector" / "bearplans_connector.py"


class ConnectorView(BaseModel):
    connected: bool
    connected_at: str | None = None
    command: str | None = None
    args: list[str] = []


def _token_file() -> Path:
    return secrets_dir() / TOKEN_FILENAME


def _stored_token() -> str | None:
    try:
        token = _token_file().read_text(encoding="utf-8").strip()
    except (OSError, UnicodeError):
        return None
    return token if len(token) >= TOKEN_BYTES else None


def token_matches(presented: str) -> bool:
    """Constant-time check. A missing token never matches."""
    stored = _stored_token()
    return stored is not None and hmac.compare_digest(presented.encode("utf-8", errors="ignore"), stored.encode("utf-8"))


def install_script(data_dir: Path) -> Path:
    """Copy the connector to a place that app updates do not move."""
    folder = data_dir / "connector"
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = folder / SCRIPT_SOURCE.name
    temporary = target.with_name(target.name + ".tmp")
    try:
        temporary.write_bytes(SCRIPT_SOURCE.read_bytes())
        os.replace(temporary, target)
    finally:
        temporary.unlink(missing_ok=True)
    return target


def connect(data_dir: Path) -> ConnectorView:
    """Install the connector and issue a new token; any earlier token stops working."""
    install_script(data_dir)
    write_private_file(_token_file(), secrets.token_urlsafe(TOKEN_BYTES).encode("utf-8"))
    update_status(STATUS_KEY, {"connected_at": utc_now()})
    return connector_view(data_dir)


def disconnect() -> None:
    """Stop access at once. The copied file stays, but can do nothing without a token."""
    remove_private_file(_token_file())
    update_status(STATUS_KEY, None)


def refresh_script(data_dir: Path) -> None:
    """At startup, keep the installed copy current while connected."""
    if _stored_token() is not None:
        install_script(data_dir)


def connector_view(data_dir: Path) -> ConnectorView:
    if _stored_token() is None:
        return ConnectorView(connected=False)
    connected_at = read_status().get(STATUS_KEY, {}).get("connected_at")
    args = [str(data_dir / "connector" / SCRIPT_SOURCE.name), "--data-dir", str(data_dir)]
    if _token_file().resolve() != (data_dir / "secrets" / TOKEN_FILENAME).resolve():
        args += ["--token-file", str(_token_file())]
    return ConnectorView(
        connected=True, connected_at=connected_at if isinstance(connected_at, str) else None,
        # The base Python: a release folder's .venv is replaced by app updates.
        command=getattr(sys, "_base_executable", None) or sys.executable, args=args,
    )
