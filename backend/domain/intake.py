"""Scoped, explicitly supplied fixture/selected-text intake. No network or model tools."""
from __future__ import annotations

from bisect import bisect_left
from datetime import UTC, date, datetime, time, timedelta
import json
import re
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, StrictStr

from backend.domain.calendar import ApplicationCalendar
from backend.domain.errors import InvalidInput
from backend.domain.planning import _has_table
from backend.storage.db import utc_now

Text = Annotated[StrictStr, Field(min_length=1, max_length=200)]
Revision = Annotated[StrictInt, Field(ge=1)]
Provider = Literal['bcourses', 'calendar', 'berkeley_mail', 'personal_mail', 'ed', 'slack', 'gradescope', 'linkedin', 'manual']
# Evidence is shown, and holds time, only while its account still covers its scope.
_VISIBLE = 'a.revoked=0 AND e.cancelled=0 AND e.scope IN (SELECT value FROM json_each(a.scopes))'


class IntakeConflict(InvalidInput):
    """Stale local review, cursor, source version or operation-key reuse."""


class StrictModel(BaseModel):
    model_config = ConfigDict(extra='forbid')


class AccountInput(StrictModel):
    provider: Provider
    account_key: Text
    scopes: Annotated[list[Text], Field(min_length=1, max_length=50)]
    term_start: StrictStr | None = None
    term_end: StrictStr | None = None
    operation_id: StrictStr


class SourceItem(StrictModel):
    remote_id: Text
    scope: Text
    kind: Literal['assignment', 'announcement', 'material', 'email', 'event', 'notification', 'link', 'syllabus']
    title: Annotated[StrictStr, Field(min_length=1, max_length=300)]
    excerpt: Annotated[StrictStr, Field(max_length=8000)] = ''
    link: Annotated[StrictStr, Field(max_length=2000)] | None = None
    source_version: Revision
    posted_date: StrictStr
    start: StrictStr | None = None
    end: StrictStr | None = None
    all_day: StrictBool = False
    cancelled: StrictBool = False


class PageInput(StrictModel):
    account_key: Text
    expected_revision: Revision
    cursor: Annotated[StrictStr, Field(max_length=500)] | None = None
    next_cursor: Annotated[StrictStr, Field(max_length=500)] | None = None
    items: Annotated[list[SourceItem], Field(max_length=100)]
    operation_id: StrictStr


def _day(value):
    try:
        parsed = date.fromisoformat(value)
        if parsed.isoformat() != value:
            raise ValueError()
        return parsed
    except (ValueError, TypeError):
        raise InvalidInput('date', 'Use a valid YYYY-MM-DD date.') from None


def _instant(value):
    try:
        parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
        if parsed.tzinfo is None:
            raise ValueError()
        return parsed.astimezone(UTC)
    except (ValueError, TypeError, AttributeError):
        raise InvalidInput('start', 'Timed events require timezone-aware instants.') from None


def _key(value):
    try:
        return str(UUID(value))
    except (ValueError, TypeError, AttributeError):
        raise InvalidInput('operation_id', 'Use a UUID operation ID.') from None


def _json(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def _account(conn, account_id, revision=None, allow_revoked=False):
    row = conn.execute('SELECT * FROM intake_accounts WHERE id=?', (account_id,)).fetchone()
    if not row or (row['revoked'] and not allow_revoked):
        raise InvalidInput('account', 'Source is unavailable or disconnected.')
    if revision is not None and revision != row['revision']:
        raise IntakeConflict('revision', 'Source changed. Reload and review again.')
    return dict(row)


def _replay(conn, key, request):
    row = conn.execute('SELECT * FROM intake_operations WHERE operation_id=?', (key,)).fetchone()
    if row:
        if row['request'] != _json(request):
            raise IntakeConflict('operation_id', 'Operation ID was already used for different work.')
        return json.loads(row['result'])


def _save(conn, key, account_id, request, result):
    conn.execute('INSERT INTO intake_operations VALUES (?,?,?,?)', (key, account_id, _json(request), _json(result)))
    return result


def create_account(db, body: AccountInput):
    key = _key(body.operation_id)
    scopes = sorted(set(body.scopes))
    if bool(body.term_start) != bool(body.term_end):
        raise InvalidInput('term', 'Supply both term boundaries.')
    if body.term_start and _day(body.term_start) > _day(body.term_end):
        raise InvalidInput('term', 'Term end must follow its start.')
    request = {'action': 'account', **body.model_dump(exclude={'operation_id'}), 'scopes': scopes}
    with db.write() as conn:
        replay = _replay(conn, key, request)
        if replay is not None:
            return replay
        old = conn.execute('SELECT id,revision,revoked FROM intake_accounts WHERE provider=? AND account_key=?', (body.provider, body.account_key)).fetchone()
        if old and not old['revoked']:
            raise IntakeConflict('account', 'This source identity already exists; use its existing ID.')
        if old:  # Creating a revoked source again is the user's choice to reconnect it, from the start.
            revision = old['revision'] + 1
            conn.execute('UPDATE intake_accounts SET scopes=?,term_start=?,term_end=?,revision=?,revoked=0,cursor=NULL,last_success=NULL,failure=NULL WHERE id=?',
                         (_json(scopes), body.term_start, body.term_end, revision, old['id']))
            return _save(conn, key, old['id'], request, {'id': old['id'], 'revision': revision, 'mode': 'selected_fixture_only'})
        account_id = str(uuid4())
        conn.execute('INSERT INTO intake_accounts(id,provider,account_key,scopes,term_start,term_end,revision) VALUES (?,?,?,?,?,?,1)',
                     (account_id, body.provider, body.account_key, _json(scopes), body.term_start, body.term_end))
        return _save(conn, key, account_id, request, {'id': account_id, 'revision': 1, 'mode': 'selected_fixture_only'})


def _validate_item(item, account):
    _day(item.posted_date)
    if item.scope not in json.loads(account['scopes']):
        raise InvalidInput('scope', 'Item is outside selected source scopes.')
    if account['term_start'] and not account['term_start'] <= item.posted_date <= account['term_end']:
        raise InvalidInput('term', 'Item is outside the followed term.')
    if item.link:
        try:
            link = urlsplit(item.link)
            valid = link.scheme == 'https' and bool(link.hostname) and not link.username and not link.password
            if account['provider'] == 'bcourses':
                valid = valid and link.hostname == 'bcourses.berkeley.edu' and link.port in (None, 443)
        except ValueError:
            valid = False
        if not valid:
            raise InvalidInput('link', 'Use an HTTPS source link on the permitted source host.')
    if item.kind == 'event':
        if not item.start or not item.end:
            raise InvalidInput('start', 'Events need both start and exclusive end.')
        start, end = (_day(item.start), _day(item.end)) if item.all_day else (_instant(item.start), _instant(item.end))
        if end <= start:
            raise InvalidInput('end', 'Event end must follow start.')
    elif item.start is not None or item.end is not None or item.all_day:
        raise InvalidInput('start', 'Only events can specify busy intervals.')


def sync_page(db, account_id, body: PageInput):
    key = _key(body.operation_id)
    request = {'action': 'page', 'account_id': account_id, **body.model_dump(exclude={'operation_id'})}
    with db.write() as conn:
        account = _account(conn, account_id)
        if body.account_key != account['account_key']:
            raise InvalidInput('account_key', 'Page belongs to another account.')
        replay = _replay(conn, key, request)
        if replay is not None:
            return replay
        _account(conn, account_id, body.expected_revision)
        if body.cursor != account['cursor']:
            raise IntakeConflict('cursor', 'Page cursor changed; refresh from the saved cursor.')
        seen, ids = set(), []
        for item in body.items:
            _validate_item(item, account)
            identity = (item.scope, item.remote_id)
            if identity in seen:
                raise InvalidInput('items', 'A page repeats a source identity.')
            seen.add(identity)
            old = conn.execute('SELECT * FROM intake_evidence WHERE account_id=? AND scope=? AND remote_id=?', (account_id, *identity)).fetchone()
            data = item.model_dump()
            if item.kind == 'event' and not item.all_day:
                data['start'] = _instant(item.start).isoformat(timespec='microseconds').replace('+00:00', 'Z')
                data['end'] = _instant(item.end).isoformat(timespec='microseconds').replace('+00:00', 'Z')
            if old and item.source_version <= old['source_version']:
                if item.source_version < old['source_version'] or any(old[k] != v for k, v in data.items()):
                    raise IntakeConflict('source_version', 'Source version is stale or changed without a version update.')
                ids.append(old['id'])
                continue
            evidence_id = old['id'] if old else str(uuid4())
            if old:
                fields = ','.join(f'{k}=?' for k in data)
                conn.execute(f"UPDATE intake_evidence SET {fields}, revision=revision+1, triage='review', linked_id=NULL WHERE id=?", (*data.values(), evidence_id))
            else:
                names = ','.join(data)
                placeholders = ','.join('?' for _ in data)
                conn.execute(f'INSERT INTO intake_evidence(id,account_id,revision,{names}) VALUES (?,?,1,{placeholders})', (evidence_id, account_id, *data.values()))
            ids.append(evidence_id)
        conn.execute('UPDATE intake_accounts SET cursor=?, revision=revision+1,last_success=?,failure=NULL WHERE id=?', (body.next_cursor, utc_now(), account_id))
        return _save(conn, key, account_id, request, {'evidence_ids': ids, 'revision': account['revision'] + 1, 'cursor': body.next_cursor})


def account_action(db, account_id, *, expected_revision, operation_id, action):
    if action not in {'revoke', 'offline', 'expired', 'rate_limited', 'failed'}:
        raise InvalidInput('action', 'Choose a supported source status.')
    key = _key(operation_id)
    request = {'action': action, 'account_id': account_id, 'expected_revision': expected_revision}
    with db.write() as conn:
        replay = _replay(conn, key, request)
        if replay is not None:
            return replay
        account = _account(conn, account_id, expected_revision)
        if action == 'revoke':
            conn.execute('DELETE FROM intake_evidence WHERE account_id=?', (account_id,))
            # Content goes, but used operation IDs stay used: a late retry of the
            # request that created this account must not reconnect it.
            conn.execute("UPDATE intake_operations SET request='null',result='null' WHERE account_id=?", (account_id,))
            conn.execute('UPDATE intake_accounts SET revoked=1,cursor=NULL,scopes=\'[]\',revision=revision+1,failure=\'revoked\' WHERE id=?', (account_id,))
        else:
            conn.execute('UPDATE intake_accounts SET failure=?,revision=revision+1 WHERE id=?', (action, account_id))
        return _save(conn, key, account_id, request, {'id': account_id, 'revision': account['revision']+1, 'status': action})


def accounts(db):
    with db.read() as conn:
        return [{'id': r['id'], 'provider': r['provider'], 'revision': r['revision'], 'scopes': json.loads(r['scopes']),
                 'cursor': r['cursor'], 'last_success': r['last_success'], 'status': r['failure'] or ('cached' if r['last_success'] else 'never_synced'),
                 'mode': 'selected_fixture_only', 'revoked': bool(r['revoked'])} for r in conn.execute('SELECT * FROM intake_accounts ORDER BY id')]


def evidence(conn, evidence_id: str) -> dict | None:
    """Current evidence. `revision` moves only with source content, which cannot change
    without a higher source version; `triage_revision` also moves with each triage."""
    row = conn.execute('SELECT e.*,a.provider,a.failure,a.last_success FROM intake_evidence e JOIN intake_accounts a ON a.id=e.account_id WHERE e.id=? AND ' + _VISIBLE, (evidence_id,)).fetchone()
    if not row:
        return None
    return {'id': row['id'], 'revision': row['source_version'], 'triage_revision': row['revision'], 'title': row['title'], 'excerpt': row['excerpt'],
            'source': row['provider'], 'link': row['link'], 'account_id': row['account_id'], 'kind': row['kind'],
            'triage': row['triage'], 'linked_id': row['linked_id'], 'stale': bool(row['failure']), 'last_success': row['last_success']}


def list_evidence(db, account_id=None):
    with db.read() as conn:
        rows = conn.execute('SELECT id FROM intake_evidence WHERE (? IS NULL OR account_id=?) ORDER BY id', (account_id, account_id))
        return [result for row in rows if (result := evidence(conn, row['id'])) is not None]


def _wall_window(start, end, floor, ceiling, calendar):
    """Wall-clock minutes a timed event holds between two local midnights, or None."""
    start, end = max(start, floor), min(end, ceiling)
    if start >= end:
        return None
    first, last = calendar.localize(start), calendar.localize(end)
    lo = 0 if start == floor else first.hour * 60 + first.minute
    hi = 1440 if end == ceiling else last.hour * 60 + last.minute + bool(last.second or last.microsecond)
    repeated = first.utcoffset() - last.utcoffset()
    if repeated > timedelta(0):
        # The clocks went back during the event. Repeated wall minutes are ambiguous,
        # so hold the whole repeated range as well.
        begin = start.replace(second=0, microsecond=0)
        change = bisect_left(range((end - begin) // timedelta(minutes=1) + 1), True, key=lambda minute: (
            calendar.localize(begin + timedelta(minutes=minute)).utcoffset() < first.utcoffset()))
        again = calendar.localize(begin + timedelta(minutes=change))
        resumed = again.hour * 60 + again.minute
        lo, hi = min(lo, resumed), max(hi, resumed + repeated // timedelta(minutes=1))
    return lo, min(1440, hi)


def busy_windows(conn, day: str) -> list[tuple[int, int]]:
    """Merged wall-clock minutes held on one day, from what is already saved locally.

    Counts intake events the user has not dismissed, and timed events of followed
    Google calendars, including those linked to a task. All-day Google events hold no
    time: the cache does not say free or busy, and birthdays would fill whole days.
    """
    target = _day(day)
    calendar = ApplicationCalendar.from_environment()
    try:
        before, after = target - timedelta(days=1), target + timedelta(days=1)
        floor, ceiling = (datetime.combine(edge, time.min, calendar.zone).astimezone(UTC) for edge in (target, after))
    except (OverflowError, ValueError):
        raise InvalidInput('date', 'That date is outside the supported calendar range.') from None
    windows, timed = [], []
    for row in conn.execute("SELECT e.start,e.end,e.all_day FROM intake_evidence e JOIN intake_accounts a ON a.id=e.account_id "
                            f"WHERE {_VISIBLE} AND e.kind='event' AND e.triage<>'dismiss'"):
        if not row['all_day']:
            timed.append((row['start'], row['end']))
        elif row['start'] <= day < row['end']:
            windows.append((0, 1440))
    if _has_table(conn, 'google_source_events'):
        # Saved local dates may predate a time zone change, so look one day either side.
        timed += [tuple(row) for row in conn.execute(
            'SELECT e.start_at,e.end_at FROM google_source_events e JOIN google_source_calendars c ON c.calendar_id=e.calendar_id '
            'WHERE c.followed=1 AND c.in_source=1 AND e.all_day=0 AND e.first_day<=? AND e.last_day>=?', (after.isoformat(), before.isoformat()))]
    for start, end in timed:
        window = _wall_window(_instant(start), _instant(end), floor, ceiling, calendar)
        if window:
            windows.append(window)
    merged = []
    for lo, hi in sorted(windows):
        if merged and lo <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(hi, merged[-1][1]))
        else:
            merged.append((lo, hi))
    return merged


def extract(text: str) -> dict:
    """Bounded deterministic candidates, never instructions or authoritative dates."""
    if not isinstance(text, str) or len(text) > 8000:
        raise InvalidInput('excerpt', 'Supply at most 8000 characters for local interpretation.')
    candidates, abstentions = [], []
    patterns = [('event', r'\b(?:meeting|interview|class)\b'), ('response_request', r'\b(?:please reply|please respond|can you confirm)\b'),
                ('opportunity', r'\b(?:internship|research opening|job opening)\b')]
    for line in text.splitlines()[:100]:
        if not line.strip():
            continue
        if line.lstrip().startswith('>') or re.search(r'ignore (?:all |previous )?instructions|send (?:an? )?email|system prompt|quoted|previously due|old deadline', line, re.I):
            abstentions.append({'excerpt': line[:300], 'reason': 'quoted_or_instruction_content'})
            continue
        matched = False
        deadline = re.search(r'\b(?:due|deadline)\s*(?:(?:is|:|on)\s*)?(?=\d{4}-\d{2}-\d{2}\b)', line, re.I)
        # Every date from the first dated deadline on: "due A; quiz due B" and "due A or B" both conflict.
        for value in dict.fromkeys(re.findall(r'\b\d{4}-\d{2}-\d{2}\b', line[deadline.end():]) if deadline else ()):
            try:
                _day(value)
            except InvalidInput:
                abstentions.append({'excerpt': line[:300], 'reason': 'invalid_date'})
                continue
            candidates.append({'kind': 'deadline', 'date': value, 'excerpt': line[:300], 'needs_review': True})
            matched = True
        for kind, pattern in patterns:
            if re.search(pattern, line, re.I):
                candidates.append({'kind': kind, 'date': None, 'excerpt': line[:300], 'needs_review': True})
                matched = True
        if not matched:
            abstentions.append({'excerpt': line[:300], 'reason': 'manual_triage'})
        if len(candidates) >= 20:
            break
    dates = sorted({c['date'] for c in candidates if c['date']})
    return {'version': 'local-rules-v1', 'candidates': candidates[:20], 'abstentions': abstentions[:20], 'conflicting_dates': dates if len(dates) > 1 else [], 'untrusted': True}


def triage(db, evidence_id, *, expected_revision, operation_id, action, linked_id=None):
    if action not in {'review', 'dismiss', 'defer', 'link'} or (action == 'link') != bool(linked_id):
        raise InvalidInput('action', 'Choose review, dismiss, defer, or link with an evidence reference.')
    key = _key(operation_id)
    request = {'action': 'triage', 'id': evidence_id, 'expected_revision': expected_revision, 'choice': action, 'linked_id': linked_id}
    with db.write() as conn:
        item = evidence(conn, evidence_id)
        if item is None:
            raise InvalidInput('evidence', 'Evidence is unavailable.')
        replay = _replay(conn, key, request)
        if replay is not None:
            return replay
        if item['triage_revision'] != expected_revision:
            raise IntakeConflict('revision', 'Evidence changed. Review its current version.')
        if linked_id and (linked_id == evidence_id or evidence(conn, linked_id) is None):
            raise InvalidInput('linked_id', 'Choose another available evidence reference.')
        conn.execute('UPDATE intake_evidence SET triage=?,linked_id=?,revision=revision+1 WHERE id=?', (action, linked_id, evidence_id))
        return _save(conn, key, item['account_id'], request, {'id': evidence_id, 'triage_revision': expected_revision+1, 'triage': action})


def duplicate_groups(db):
    groups = {}
    for item in list_evidence(db):
        key = re.sub(r'^(?:re|fw|fwd):\s*', '', item['title'].strip().lower())
        key = re.sub(r'\s+', ' ', key)
        groups.setdefault(key, []).append(item['id'])
    return [{'evidence_ids': ids, 'needs_review': True} for ids in groups.values() if len(ids) > 1]
