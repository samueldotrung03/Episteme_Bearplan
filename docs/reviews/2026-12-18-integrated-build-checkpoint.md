# Integrated build checkpoint: manual Study, local CLI, synthetic source proof

December 18, 2026. Status: **in progress**. Evidence baseline: review commit
`bf1efa1f6f404daf1840b1df0ffd514d58108c31`; exact tree
`0254290bb38bd57160b4165492321c44f32dbf38`. This identifies the prior
rewards-display and CLI test-readiness review, not a completed new build.

## Scope and ownership

| Workstream | Scoped deliverable | Integration contract |
| --- | --- | --- |
| S1 backend and storage | Local manually authored cards and review logs; versioned scheduling; next migration and pinned scheduler in dependency locks | Validate create/edit/archive and list/queue, reveal answer separately, one review per current revision, identical retry replay, rollback on fault. No AI, imports, provider/sync changes or rewards. Preserve former data; check fresh, upgraded and reopened disposable databases. |
| S1 frontend | Study destination desktop and phone More, accessible manual card form and due/reveal/rate journey | One typed wire contract; queue never exposes an answer before explicit reveal; render loading/empty/error and stale responses; prevent lost drafts and duplicate submissions. Check browser keyboard and narrow/wide layouts, archive, reload and rating persistence. |
| Phase 0/1 local CLI | Offline command listing and explicit-port, read-only status/tasks | Only fixed GET operations on 127.0.0.1, no proxies, redirects, cookies, auth or provider credentials. Reject invalid input and ambiguous response, bound response size and time, trim task projection. Test output/errors and compare the disposable database before/after; do not target the daily app. Loopback is not identity or actor authentication. No proposal, Apply, model calls or write gateway. |
| Phase C source proof | Pure fixture-only source/suggestion validation | Synthetic files only; no routes, database, account scopes, provider adapter, credentials or transport. Check grounded quotes and dates, identity and dedupe, ambiguous or oversized inputs, source URLs and inert body text. Nothing in this proof enables live ingestion or confirms a provider. |
| Integration | One reviewer-managed checkpoint, exact patch manifests, isolated full checks | Record base, lock package versions, approved patch hashes, allowed paths, final Git tree, commands, results and skips separately. Controlled fixture setup, no installed application replacement or live profile. |

## Order and acceptance

1. Verify each manifest and the review base. Examine public diff for private
   data, machine paths, provider grants and unintended files. Reject anything
   outside the assigned lane. Apply Study backend before Study UI, then
   CLI and fixtures independently; reconcile shared contracts on this tree,
   not by modifying tests to suppress failures.
2. Use a private temporary directory, blank HOME, owned ports and isolated
   clients with no real accounts. Pin dependencies from the project lock
   and verify the copied artifact's hash. Verify CLI status/tasks against
   only the owned disposable service and preserve secret-free stderr.
3. Run each new unit/service test family, the Study build and targeted browser
   cases, then canonical `python tools/check.py` when feasible.
   `python tools/check.py --fast` is non-browser evidence only. Count every
   skip; no native, actual macOS preference, profile or real provider result
   can be implied by these suites. Record first eligible platform and setup
   for any unfinished gate.
4. Keep prior timer, Week ordering, Assistant Apply/Undo and extension checks.
   Hold any unsafe, contested or unverified scope; stage the review branch
   only after root approval. Backups and restore checks use synthetic or
   disposable data. No force push, main merge, or daily installation.
5. At integrated owner evaluation, take the six deferred checks back up:
   G-14, G-16, G-18, G-04, G-05, G-06, including the seven-day trial.
   Keep G-12/G-19 and any newly opened Study acceptance checks visible.
   Move a gate to completed only with the required evidence; never convert
   this work authorization into an acceptance pass.

This checkpoint does not authorize automatic writes, changes to the reward
ledger, wider OAuth grants or live account activation. Future provider adapters
and CLI proposals require their own scoped review and authorization. No
runtime paths are changed by this checkpoint.
