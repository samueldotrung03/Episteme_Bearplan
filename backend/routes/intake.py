"""Explicit local selected-source intake; never starts a provider connection."""
from typing import Literal

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import StrictStr

from backend.domain import intake

router = APIRouter(prefix='/api/intake')


class AccountAction(intake.StrictModel):
    expected_revision: intake.Revision
    operation_id: StrictStr
    action: Literal['revoke', 'offline', 'expired', 'rate_limited', 'failed']


class Triage(intake.StrictModel):
    expected_revision: intake.Revision
    operation_id: StrictStr
    action: Literal['review', 'dismiss', 'defer', 'link']
    linked_id: StrictStr | None = None


def _call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except intake.IntakeConflict as exc:
        return JSONResponse(status_code=409, content={'error': {'code': 'intake_conflict', 'field': exc.field, 'message': exc.message}})


@router.get('/accounts')
def accounts(request: Request):
    return {'accounts': intake.accounts(request.app.state.db)}


@router.post('/accounts', status_code=201)
def create_account(body: intake.AccountInput, request: Request):
    return _call(intake.create_account, request.app.state.db, body)


@router.post('/accounts/{account_id}/pages')
def page(account_id: str, body: intake.PageInput, request: Request):
    return _call(intake.sync_page, request.app.state.db, account_id, body)


@router.post('/accounts/{account_id}/status')
def status(account_id: str, body: AccountAction, request: Request):
    return _call(intake.account_action, request.app.state.db, account_id, **body.model_dump())


@router.get('/evidence')
def evidence(request: Request, account_id: str | None = None):
    return {'evidence': intake.list_evidence(request.app.state.db, account_id)}


@router.get('/duplicates')
def duplicates(request: Request):
    return {'groups': intake.duplicate_groups(request.app.state.db)}


@router.get('/busy')
def busy(day: str, request: Request):
    with request.app.state.db.read() as conn:
        return {'day': day, 'windows': intake.busy_windows(conn, day), 'accounts': intake.accounts(request.app.state.db)}


@router.get('/evidence/{evidence_id}/interpretation')
def interpretation(evidence_id: str, request: Request):
    with request.app.state.db.read() as conn:
        item = intake.evidence(conn, evidence_id)
    if item is None:
        raise intake.InvalidInput('evidence', 'Evidence is unavailable.')
    return {'evidence_id': item['id'], 'revision': item['revision'], **intake.extract(item['excerpt'])}


@router.post('/evidence/{evidence_id}/triage')
def triage(evidence_id: str, body: Triage, request: Request):
    return _call(intake.triage, request.app.state.db, evidence_id, **body.model_dump())
