"""Morning email settings: the sign-in file, each mailbox's sign-in, and Check now.

Responses never contain a token or any part of the sign-in file.
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictStr

from backend.domain.errors import InvalidInput
from backend.domain.mail import Mailbox, MailService, MailState
from backend.platform.google import parse_client_file

router = APIRouter(prefix="/api/mail")


class ClientFile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    client_file: StrictStr = Field(max_length=32 * 1024)


class Attempt(BaseModel):
    model_config = ConfigDict(extra="forbid")
    attempt_id: StrictStr = Field(max_length=200)


class Disconnect(BaseModel):
    model_config = ConfigDict(extra="forbid")
    delete_suggestions: StrictBool


class SignInLink(BaseModel):
    url: str
    attempt_id: str


class Disconnected(MailState):
    revoked: bool | None  # Whether Google confirmed cancelling the access.


def _mail(request: Request) -> MailService:
    return request.app.state.mail


@router.get("/state")
def mail_state(request: Request) -> MailState:
    return _mail(request).state()


@router.put("/client")
def save_client(body: ClientFile, request: Request) -> MailState:
    try:
        stored = parse_client_file(body.client_file)
    except ValueError as error:
        raise InvalidInput("client_file", f"{error} The previous sign-in file was kept.") from None
    try:
        _mail(request).replace_client(stored)
    except OSError:
        raise HTTPException(503, "The sign-in file could not be saved completely. Check disk space and folder "
                                 "permissions, then save the same file again.") from None
    return _mail(request).state()


@router.post("/check")
def check_now(request: Request) -> MailState:
    _mail(request).request_check([box.mailbox for box in _mail(request).state().mailboxes if box.connected])
    return _mail(request).state()


@router.post("/{mailbox}/connect")
def connect(mailbox: Mailbox, request: Request) -> SignInLink:
    url, attempt_id = _mail(request).connect(mailbox)
    return SignInLink(url=url, attempt_id=attempt_id)


@router.post("/{mailbox}/cancel")
def cancel(mailbox: Mailbox, body: Attempt, request: Request) -> MailState:
    _mail(request).cancel(mailbox, body.attempt_id)
    return _mail(request).state()


@router.post("/{mailbox}/disconnect")
def disconnect(mailbox: Mailbox, body: Disconnect, request: Request) -> Disconnected:
    try:
        revoked = _mail(request).disconnect(mailbox, delete=body.delete_suggestions)
    except OSError:
        raise HTTPException(503, "The sign-in could not be removed. Check folder permissions, then try again.") from None
    return Disconnected(**_mail(request).state().model_dump(), revoked=revoked)
