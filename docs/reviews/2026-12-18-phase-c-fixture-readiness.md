# Phase C source proof: synthetic readiness only

**Boundary.** Tests and an unregistered, pure proof function for a future
bCourses announcement connector. No HTTP client, credentials, scopes, account
activation, DB, migration, route, renderer, subprocess, model call, tool registry,
or installed app changes. The fixture course, account, IDs, and prose are invented.
This does not ship C.1 or pass the live bCourses gate.

## What the contract checks

1. A trusted caller provides an opaque account key, exact followed course IDs,
   and optionally an explicit course term. The untrusted envelope must match
   this scope, a positive course/message ID, and one canonical bCourses page
   link constructed from those IDs. It carries an offset-aware timestamp
   and at most 32 KiB of transient source HTML. No other provider is accepted.
2. Normalize to plain text in memory. Reject over 8,192 visible characters
   or excessive nesting. No network, styles or JavaScript are run, and common
   hidden markup and scripts are discarded. Never treat this extraction as a
   browser-grade sanitizer; the future renderer must output text, not raw HTML.
3. The JSON candidate batch has exactly one `items` field and at most five
   entries. Entries must use only the expected fields, untrusted candidate
   text and numeric course hint, and fit fixed bounds. We match the quote to a
   whole visible line and derive the title, kind, date and canonical link
   independently. Only three narrow line forms are supported: exam,
   assignment deadline, and chapter reading. Unsupported wording can be missed.
4. Date-only ISO and full English calendar dates are supported. A yearless date
   requires exactly one matching date inside an explicit term; relative, range,
   invalid or conflicting dates remain unclear. We do not infer time or
   timezone from prose. An extracted date is a claim for review, not truth.
5. The returned record contains only allowlisted metadata, a content digest and
   bounded derived fields. If the evidence line is the entire normalized body,
   keep only the literal date excerpt. Repeated candidates for the same named
   item in a source yield one suggestion. A source edit changes the digest.
   Neither the source nor its quote can create/modify any task; matched text
   could still be misleading. This is a proof of consistency, not authority.

## Validation, limits, and next integration

Dependency-free readiness command: `python -m unittest discover -s tests -p test_source_proof.py -v`.
The normal repository `pytest` command can also collect these tests. These are
synthetic contract examples, not the project's S9–S15 benchmark or a substitute
for e2e checks. No C.0 real-account count was collected.

C.1 must wait for the CLI 2 shared tool audit/proposal/apply boundary. Add a fake
provider client and bounded checkpoint logic before a live adapter, then compare
all DB tables and confirm only review metadata changes. Measure both source-level
revision and item-level identity; use an explicit accepted-item preservation
test (not covered here). Verify that errors, logs, backups and retries contain
no raw body, credentials, or links from content. The production review screen
must not auto-save or silently accept a date. The real S9–S15 corpus and Ollama
no-tool check are separate from proof fixtures. Do not activate Gmail or Slack
without the user's separately chosen scope, account and authorization.

The [official Canvas Announcements API](
https://developerdocs.instructure.com/services/canvas/resources/announcements)
describes `GET /api/v1/announcements`, the required course `context_codes[]`,
and response `context_code`. This patch calls none of these endpoints.
[Official Gmail API scope guidance](
https://developers.google.com/workspace/gmail/api/auth/scopes) lists
`gmail.readonly` as restricted. Selecting a label would constrain application
fetches, not the granted OAuth scope. No Gmail code or scope was added.
