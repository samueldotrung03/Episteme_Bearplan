# Manual Study S1 review

**Implementation verified on disposable Linux data; owner acceptance has not
passed.** This review covers only the manual Study S1 slice scoped in the
December 18, 2026 decision recorded in [PROGRESS](../PROGRESS.md), based on
review commit `8732b70cdd3fb0d30623d4441fbaa1cf34380038`. Tested code tree:
`c0c6efd2bc0caf7fb3a5f867b453d9d87f970b36` (before this documentation-only
record).

## Scope

- Manually create, edit, archive or restore cards, enter a due queue, reveal
  the answer and choose one of four ratings. Access is local and same-origin
  for browser requests, including rejecting same-site cross-port reads.
- FSRS is pinned at 6.3.4. Migration 0028 adds local study tables; review state
  and immutable receipt are committed together. Duplicate requests replay
  without advancing twice. Request data and answers never go to the Assistant,
  model, CLI or a provider in this slice. Fake connected Google tests verify
  that Study mutations do not start a sync or construct a provider client.
- Archives are reversible, not erasure. Local retry receipts preserve the
  prior card text after edits or soft archive to replay the same response.
  Recovery is local and bounded; no external transfer or account connection.
- Old builds are not a down-migration. To return to a pre-Study build, use a
  verified **pre-upgrade database backup** in a separate destination. Confirm
  the backup before upgrading; do not point an old app at the updated file.

## Verification

- `npm --prefix frontend run build`: typecheck and production build passed.
- `npm --prefix frontend test`: 452 passed and one existing skip.
- `python -m pytest -q -x -p no:cacheprovider tests/test_study.py tests/test_migrations.py tests/test_migration_fingerprints.py tests/test_job_profile.py tests/test_study_browser.py`:
  56 passed in 41.26 seconds with no skips, including three real Chromium journeys with fresh profiles
  and test-owned loopback services. Checked mobile More, desktop keyboard
  traversal through Study, create/reveal/review, lost-response retry, and
  persistence after reload and restart. Fixture checks cover fresh and prior
  schemas, migration rollback, concurrency/replay, and zero provider nudge.

No native package, installed app, production database, live provider, or
real account was used. These are scoped checks, not the full canonical
browser/release suite, macOS/VoiceOver verification, or a release. [G-20](../GATES.md#study-s1-owner-acceptance)
and the six earlier deferred checks still need evaluation.
