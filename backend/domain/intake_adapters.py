"""Bounded read-only fixture adapters. Live accounts remain explicitly unsupported."""
from copy import deepcopy
from dataclasses import dataclass

from backend.domain.errors import InvalidInput
from backend.domain.intake import PageInput, sync_page


@dataclass(frozen=True)
class FixtureReadAdapter:
    provider: str
    account_key: str
    pages: dict

    def read_page(self, cursor):
        if cursor not in self.pages:
            raise InvalidInput('cursor', 'Fixture page is unavailable; keep the last successful cache.')
        return deepcopy(self.pages[cursor])


def refresh_fixture(db, account_id, adapter: FixtureReadAdapter, *, expected_revision, operation_id):
    # Read adapter work occurs before the serialized write. No adapter carries
    # credentials and no generic HTTP callback is exposed by the route.
    with db.read() as conn:
        from backend.domain.intake import _account
        account = _account(conn, account_id, expected_revision)
    if adapter.provider != account['provider'] or adapter.account_key != account['account_key']:
        raise InvalidInput('account', 'Adapter identity does not match this source.')
    page = adapter.read_page(account['cursor'])
    return sync_page(db, account_id, PageInput(account_key=adapter.account_key,
                     expected_revision=expected_revision, cursor=account['cursor'],
                     next_cursor=page['next_cursor'], items=page['items'], operation_id=operation_id))


def capabilities():
    return [{'provider': name, 'live_enabled': False, 'mode': 'selected_fixture_only',
             'manual_alternative': 'Import selected text or an HTTPS source link; review before creating local work.'}
            for name in ('bcourses', 'calendar', 'berkeley_mail', 'personal_mail', 'ed', 'slack', 'gradescope', 'linkedin')]
