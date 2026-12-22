# BearPlans — delivery roadmap

December 21, 2026 · [Master plan](BearPlans_Build_Plan.md) · [Dispatch rules](docs/plans/executive-assistant/ORCHESTRATOR.md) · [Actual status](docs/PROGRESS.md)

## Reading the roadmap

R0–R7 are proposed review increments. Each row is an ordered work package to split into small lane tickets. The first W number owns the outcome and the others supply inputs. A row depends on its listed predecessors and the common R0 baseline. Use pinned synthetic fixtures to develop producers and consumers independently once their written contract passes. A fixture cannot certify its provider. Do not start a new build from this document alone.

Prioritize the first usable path (R0 → R1 → R2 → R3 → R4). R4 ranking can be tested after R1 using fixture calendars. R5 and R6 need the relevant earlier contracts, not every live provider. R7 integrates all included capabilities. Reforecast after the first accepted journey using observed build, review and repair time. Historical effort estimates cover different scope. Reserve a full check, repair and clean demo for every increment. Track readiness and deferrals only in [Progress](docs/PROGRESS.md) and [Gates](docs/GATES.md).

## R0 · Reproduce a trustworthy baseline

| ID | Owner | Depends on | Deliverable and exit test |
| --- | --- | --- | --- |
| R0a | W1 | Authorized evaluation | Pin both worktrees, actual schema and clean disposable profile. Inventory tasks, capture, calendar, Feed, job helper, Study, CLI, Assistant and timer. Run full checks. Reproduce any failure before changing it. |
| R0b | W4 + W3 | R0a | Restart and restore a disposable backup containing a planned leaf, interrupted timer and reviewed card. Verify no extra time, duplicate rating or lost plan. Distinguish Track's 25-minute-or-review chain from the legacy 60-minute metric. |
| R0c | W6 + W2 | R0a | Document the boundary between existing connectors, synthetic source proof, CLI reads and live consent. With model and providers unavailable, manual capture and planning still work and Assistant reads cause no sync. |

**Review** from a fresh profile, then a restored profile. Attach actual OS, failures and outstanding owner, trial, hardware, model and provider evidence. Resolve reproducible baseline regressions before building on them.

## R1 · One place for everything

| ID | Owner | Depends on | Deliverable and exit test |
| --- | --- | --- | --- |
| R1a | W1 | R0a–c | Prove one offline capture → review → existing leaf → Today path. Retry a lost response, reload and show exactly one item. Failed saves retain text. |
| R1b | W1 | R1a | Add editable classification, split suggestions, links, references and parked ideas. Link a duplicate to an existing task. Cancelling a split leaves the original intact. No external Tasks-page step. |
| R1c | W4 + W1 | R1a | Save a next step and materials for a leaf. Resume after restart without auto-starting a timer. Reopen the same task without altering finalized time. |
| R1d | W5 + W1 | R1b, R1c | Offer a rule-based next action from eligible work, an alternative, a smaller step and a quiet single-action view. An empty day permits capture. A parked idea never outranks homework. |

**Review** by capturing “Finish Q3, ask about lab, save coding idea” offline. Plan Q3, leave the lab item visible and the idea parked. Resume after a failed save and restart.

## R2 · Initialize a semester

| ID | Owner | Depends on | Deliverable and exit test |
| --- | --- | --- | --- |
| R2a | W6 | R1a | Extend synthetic bCourses intake with followed course and term scopes, assignments, announcements, materials, update versions and links. Replay a repeated page. Reject a different account. |
| R2b | W3 + W2 | R2a fixture | Import a selected syllabus manually first. Propose classes, assessment weights, grading exceptions, readings, office hours and cutoffs with page evidence. Leave unreadable pages and contradictory dates for review. |
| R2c | W6 + W5 | R1a | Provide read-only Google busy intervals and freshness. Handle all-day events, overlap, cancellations and daylight-saving changes. A failed refresh retains last known context with a warning. |
| R2d | W1 + W3, W5 | R2a–c | Review a semester map, course goals, overlapping exams and assignment lead times. Accept one correction. Reimport produces no duplicate. Conflicting syllabus and announcement dates leave the saved deadline unchanged until resolved. |

**Review** a synthetic midterm, homework change and overlapping interview in one week. Show original evidence, unresolved uncertainty and one proposed earlier start. Grade calculations wait for verified rules.

### From source fixtures to live use · R2 and R3

For each requested source, split the parent package into a fixture ticket, a read-adapter ticket and an operator check. First verify supported access, minimum scope, account separation, consent, retention and disconnect behavior. Then test pagination, saved cursors, rate limits, interrupted refresh, replay and expired credentials against a fake provider. Keep the provider disabled until separately authorized. With consent, compare a small known sample against the source, repeat refresh, verify revocation and redact evidence. Report coverage per account. Scheduled refresh must respect offline state, pause, backoff and last successful sync. Do not treat a sleeping Mac as a continuously running service.

Prioritize bCourses and Google Calendar, then Berkeley and personal mail independently, then Ed and Slack. Keep Gradescope submission and occasional LinkedIn discovery user-directed. If a provider blocks access, support manual intake and report that live scope as blocked. A manual fallback cannot close a promised live gate.

## R3 · One actionable inbox

| ID | Owner | Depends on | Deliverable and exit test |
| --- | --- | --- | --- |
| R3a | W6 | R2a | Prove one scoped mailbox fixture, then independent Berkeley and personal account identities, cursors, retention and revocation. Confirm each actual provider before selecting an adapter. Disconnect one without exposing or deleting the other's data. |
| R3b | W2 + W6 | R3a fixture | Extract response requests, events, deadlines, opportunities and informational items locally. Evaluate a labeled set including false urgency, quoted old dates and embedded instructions. Publish misses and false positives. Fall back to manual triage. |
| R3c | W1 + W6 | R3a–b, R2d | Group likely cross-source duplicates with both references. Offer link, correct, dismiss and defer. A forwarded assignment cannot create a second task silently. Expose last successful sync per account. |
| R3d | W6 | R3c | Verify feasibility individually for Ed instructor updates, selected Slack team commitments, Gradescope submission links and saved LinkedIn postings. Provide explicit link or selected notification import where access is absent. No scraping, submission or inferred completion. |

**Review** a recruiter request, changed assignment and redundant notification with one account offline. Show exactly which sources are stale. Separate optional adapter feasibility from any promised live integration.

## R4 · A realistic day that can change

| ID | Owner | Depends on | Deliverable and exit test |
| --- | --- | --- | --- |
| R4a | W5 + W4 | R1d, R2c | Compute usable time, work remaining, latest feasible starts and shortfalls. Test overlapping events and unknown estimates. Show why an upcoming exam needs work today. |
| R4b | W5 + W1 | R4a, R2d, R3c | Generate a daily draft with fixed, protected, locked and flexible intervals. Allow edits, snooze and replan. Preview moved items, unchanged deadlines and work that does not fit. |
| R4c | W5 | R4b | Specify and test an atomic internal plan operation, receipt, replay, conflict and safe reversal. A changed calendar, task or lock invalidates the preview. A failed write changes nothing. No bulk Assistant action. |
| R4d | W1 + W4, W5 | R4c | Add Semester Mode, voluntary project budgets, quiet mode and idea parking. On an overrun offer a shorter next step while protecting breaks. Let the user override. Track no application activity. |

**Review** with 90 minutes free and two hours of required work. Report a 30-minute gap. Lock a block after preview and reject stale Apply. Recompute, apply once and reproduce after restart. Automatic writes to flexible internal blocks require a later opt-in contract with audit, reversal, pause and cutoff rules. Draft generation remains useful without them.

## R5 · Study for performance

| ID | Owner | Depends on | Deliverable and exit test |
| --- | --- | --- | --- |
| R5a | W3 + W2 | R1c, R2b | Link lectures to selected slides, iPad PDF exports and pasted GPT explanations. Preserve page references. Unclear handwriting requires manual correction. Review a proposed recall question without changing the existing card queue automatically. |
| R5b | W3 + W4 | R5a | Add optional post-focus recall, independent problem attempts and a mistake bank. Reattempt a missed problem and retain both attempts. Review retries never double-count. No elapsed-time mastery score. |
| R5c | W3 + W5 | R5b, R4b | Plan readings, practice, office hours, mock exams and light review around verified exams. Rescheduling an exam updates the draft without erasing study history. Show grade scenarios only with sufficient verified weights and policies. |

**Review** a lecture → failed problem → independent retry → exam preparation journey. Missing grade rules yield an explicit unknown. Keep manual Study available without AI.

## R6 · Internships and research

| ID | Owner | Depends on | Deliverable and exit test |
| --- | --- | --- | --- |
| R6a | W1 + W6 | R1b, R3c | Link an opportunity to its original source, stage, deadline and next action. Support save, decline and reopen. A saved posting alone never implies an application. Reuse existing job helper boundaries. |
| R6b | W1 + W5 | R6a, R4b | Track applications, interviews, preparation and follow-up. A rescheduled interview replans preparation once and surfaces an exam conflict. Do not answer a recruiter. |
| R6c | W1 + W3 | R6a, R5a | Link labs, faculty, papers, prerequisites, questions and outreach status. Distinguish confirmed requirements from model suggestions. An unverified deadline stays unresolved. |

**Review** one recruiter message and a lab announcement. Retain one record per opportunity on replay. Show how to reserve prep time without sacrificing a fixed class or sending anything.

## R7 · Review and adapt

| ID | Owner | Depends on | Deliverable and exit test |
| --- | --- | --- | --- |
| R7a | W5 + W4 | R4d | Compare two voluntary weekly baselines with corrected time and estimates. Explain missing observations. Preview one budget adjustment without rewriting a frozen week. |
| R7b | W2 + W1 | R5c, R6b–c, R7a | Explain a pattern using cited supporting records. Reject invented numbers and show deterministic facts without a model. Surface overdue opportunities and weak topics without exposing raw mailbox content. |
| R7c | W1 + all | R7b | Rehearse the whole authorized product from empty and upgraded profiles, then offline and after restart. Run the integrated review below. |

**Review** the changed week, choose one adjustment and preview carryover. Declining all suggestions preserves the plan. Treat new sources, autonomous policy changes and broader model permissions as separate decisions.

## Integrated review rehearsal

Use invented data and a fixed service clock. Capture Q3 and park a coding idea. Import a syllabus and conflicting announcement twice. Resolve the date, add a recruiter request, a lab lead and a locked class. Prove one assignment, visible provenance and a feasible next step. Save progress, record a missed question, retry it, overrun a block and replan. Demonstrate stale preview rejection, replay after a lost response, restart, offline fallback and weekly review. Confirm no changed external record, no invented focus credit and no duplicate commitment. Attach clause-level evidence to the [review contract](BearPlans_Build_Review_Plan.md). A narrower authorized increment runs its applicable clauses and names the remaining scope.

---

## Archived November schedule

The original one-day dates and “current” labels below are historical. Preserve the original checks and dependencies wherever applicable.

# BearPlans — One-Day Feature Roadmap

Last updated November 11, 2026 (rebaselined under refinement ticket RF-01).
Original schedule October 13, 2026; start October 14, 2026.
Dates use America/Los_Angeles. **All dates are targets, not proof of completion.**
Every date in the original October schedule has passed, including the October 31
personal alpha decision, which has not been made.

Current status (2026-11-11): the local core (foundation through statistics and
session corrections), backup/restore, the local assistant with Apply/Undo, the
Google Calendar/Tasks connection, the read-only bCourses (Canvas) connection and
the in-app Settings/Connections screen are implemented with reviews. What is
**not** done: the seven-day core-use trial has not been run or reported; combined
target-Mac M2/M3 acceptance still lacks Standby type 5 evidence; broader user
acceptance of the assistant and connections is open; Gmail, larger replans and the
personal alpha decision have not started. The active work is the task-entry slice
of the UX redesign. [Shared progress](docs/PROGRESS.md) is the authoritative
handoff; [COMPLETED.md](docs/COMPLETED.md) holds the evidence.

## Current plan

**Now.** Task entry in the UX redesign: save a new task and its optional planned
day together, with safe retry of uncertain saves. Exit condition: real browser
verification (separate windows, storage/lock failures, keyboard/accessibility,
dark theme) and user acceptance, per [shared progress](docs/PROGRESS.md#active-work-task-entry-in-the-ux-redesign)
and the [UX handoff](frontend/BEARPLANS_UX_HANDOFF.md).

**Next** (in this order; target dates set by the user on 2026-11-11; targets, not proof):

| # | Step | Target date |
| --- | --- | --- |
| 1 | Close the task-entry slice (exit condition above) | Sat Nov 14, 2026 |
| 2 | Record a new core-trial candidate from the current build (refinement ticket RF-04) | Mon Nov 16, 2026 |
| 3 | Seven-day core-use trial with the [trial guide](docs/CORE_TRIAL_CHECKLIST.md) | Tue Nov 17 – Mon Nov 23, 2026 |
| 4 | Personal alpha decision: include only features whose gates passed | Tue Nov 24, 2026 |

**Later** (waits for the trial result): remaining UX screens (Plan, Week, history
and secondary screens), broader assistant acceptance and the applied-action
history view, Canvas follow-ups and Gmail, larger replans.

## Milestone status

"Built" is implementation only; an open gate means the milestone is not accepted.

| Milestone | Built | Implementation evidence | Open gate | Gate owner |
| --- | --- | --- | --- | --- |
| M0 local foundation | yes | [M0 review](docs/reviews/2026-10-14-local-foundation.md) | none (Mac/operator gate passed) | — |
| M1 projects, tasks, weekly planning, history | yes | [Takeover review](docs/reviews/2026-10-13-m1-takeover.md), [weeks/history](docs/reviews/2026-10-15-weeks-history.md) | Broader M1 operator certification not newly attested | User |
| M2 countdown and recovery | yes | [Countdown](docs/reviews/2026-10-16-countdown.md), [recovery](docs/reviews/2026-10-18-m2-recovery.md) | Combined target-Mac acceptance: Standby type 5 unverified ([assessment](docs/reviews/2026-11-01-standby5-capability.md)) | User |
| M3 forest, coins, streaks, statistics, corrections | yes | [Forest](docs/reviews/2026-10-20-m3-growing-forest.md), [coins](docs/reviews/2026-10-20-coins-shop.md), [streaks](docs/reviews/2026-10-21-daily-streaks.md), [statistics](docs/reviews/2026-10-23-statistics.md), [corrections](docs/reviews/2026-10-23-session-corrections.md) | Same combined M2/M3 hardware gate ([summary](docs/reviews/2026-10-31-mac-acceptance-summary.md)) | User |
| M4 backup and restore | yes | [Backup review](docs/reviews/2026-10-31-backup-restore.md) | none (offline restore operator Pass) | — |
| M4 seven-day core trial | partly | [Candidate manifest](docs/reviews/2026-11-01-core-trial-candidate.json) (Nov 1, now stale) | New candidate (RF-04), then the trial itself, not started | Agent (candidate), User (trial) |
| M5 read-only assistant | yes | [Read-only review](docs/reviews/2026-11-01-local-assistant-readonly.md) | Superseded by actions below | — |
| M5 assistant actions, Apply/Undo | yes | [Actions review](docs/reviews/2026-11-01-assistant-actions.md), [30-case evaluation](docs/reviews/2026-11-01-m5-evaluation.md) Pass | Broader user acceptance; applied-action history view; defaults 2–6 undecided | User |
| M5 larger replans | no | — | Not started; needs its own scope | User |
| M6 Google Calendar and Tasks | yes | [Google sync review](docs/reviews/2026-11-02-google-sync.md) | User hands-on and real-provider check | User |
| Canvas (bCourses) connection | yes (read-only) | [bCourses review](docs/reviews/2026-11-01-bcourses-connection.md) | User hands-on review | User |
| Settings and connection setup in the app | yes | [Implementation handoff](frontend/plans/settings-connections/IMPLEMENTATION_HANDOFF.md), [operator walkthrough](docs/reviews/2026-11-10-settings-operator-walkthrough.md) | Real same-account reauthorization, real provider, offline operator test | User |
| Gmail connection | no | — | Not started | User |
| UX redesign: task entry | partly | [API review](docs/reviews/2026-11-11-task-capture-api.md), [recovery review](docs/reviews/2026-11-11-task-capture-recovery-followup.md) | Real browser checks (Agent), then acceptance (User) | Agent, User |
| Personal alpha decision | no | — | Waits for the seven-day trial | User |

## 1. Revised delivery approach

This replaces the previous 10-hours-per-week calendar with daily feature builds. Assume one developer with 4–6 focused hours per day, including a short review, for October 14–31. Eighteen days provide 72–108 hours. If only 1–2 hours/day are available, the dates must move or feature scope must shrink.

Each feature gets one day for a small, usable version. A one-day timebox is a scope limit, not proof of completion. Deeper recovery testing, real usage and integration approval are separate gates. Failed required checks remain failures; reduce optional polish first and move unfinished essentials rather than mislabeling them as done.

The local laptop architecture, product rules and review standards remain. This roadmap targets a personal alpha; it does not promise a production-grade public application in eighteen days.

## 2. Original October targets (historical)

These dates have all passed; see [Current plan](#current-plan).

- October 17: usable weekly planner and previous-week history.
- October 19: countdown plus reviewed interruption handling.
- October 24: local core trial candidate with forest, coins, streaks, stats and backups.
- October 26: local assistant candidate with read and small action tools.
- October 27–29: connection prototypes if authorization is available.
- October 25–31: seven-day core-use trial, overlapping later feature work.
- October 31: personal alpha decision; only features passing their gates are included.

## 3. Original October schedule (historical)

Kept as a record of the October plan. Dates are the original targets; status marks
were corrected on November 11, 2026 only where evidence contradicted them.

Status marks: ✅ implemented scope; ◐ partially implemented; ☐ not started.
An implementation checkmark does not certify pending hardware/operator or release
gates. Dates remain targets; combined target-Mac M2/M3 acceptance must be resolved
before freezing a core trial candidate. Later target dates are provisional.

| Date (2026) | Main feature | One-day scope | End-of-day demonstration/review |
| --- | --- | --- | --- |
| Oct 14 | ✅ Local foundation | Frontend/backend skeleton, SQLite migration, launcher, local-only access. Prepare model setup/download if needed. | Launch locally, save a record, restart and retrieve it. Record a quick Mac sleep-handling experiment. |
| Oct 15 | ✅ Projects and tasks | Create/edit projects, tasks and subtasks; notes, deadline, estimate and completion. | Create a real course task and subtask; edits persist; completion does not double-count parent and child. |
| Oct 16 | ✅ Weekly planning | Projects beside the weekly board, Today, selected day, assignment and moving work. | Assign a task to a day, move it and preserve its deadline/identity. |
| Oct 17 | ✅ Weeks and history | Previous-week navigation, close-week snapshot, carry unfinished work forward. | Close a sample week, revisit its counts and move work without duplication. |
| Oct 18 | ✅ Countdown | Dedicated Track screen; start from a task or direct navigation; 1–180 minutes; pause/resume/finish; compact timer. | Both entry points work, an unscheduled task can be tracked, and only one active/paused session exists across tabs. |
| Oct 19 | ✅ Session recovery | Timestamp/interval persistence, expiry, refresh/restart recovery, sleep pause or Needs review fallback, retry-safe finish. | Reopen an interrupted session; uncertain gaps are not silently credited; repeated finish saves once. |
| Oct 20 | ✅ Growing forest | One free species, three growth stages and a session-linked tree collection. | A completed countdown plants one tree; early finish keeps time with an unfinished tree. |
| Oct 21 | ✅ Coins and shop | Coin ledger, three purchasable species, balance/ownership and reward adjustments. | Earn once, buy a species, reject insufficient funds and review correction behavior. |
| Oct 22 | ✅ Daily streak | Accumulate 60 active minutes; progress indicator; configured timezone and midnight allocation. | Two 30-minute sessions qualify; 59 minutes does not; paused time is excluded. |
| Oct 23 | ✅ Statistics | Completion and tracked-time totals by day/project/task; estimates versus actual time; session correction. | Known fixture totals match reports; correcting a session updates rewards and streaks consistently. |
| Oct 24 | ✅ Backup and core launch | Database backup/restore, data separate from code, migration safeguards, offline startup and basic local request protection. | Restore to a clean location; run without internet or model; review core regressions. Freeze a core trial candidate. |
| Oct 25 | ✅ Local assistant chat | Ollama connection, contextual panel, typed read tools for task/day/week lookup and exact summaries; bounded calls and model errors. | Ask about today's work and time totals; results match Python; unavailable model leaves the core operational. |
| Oct 26 | ✅ Assistant actions (built Nov 1; [review](docs/reviews/2026-11-01-assistant-actions.md)) | A small tool set: create/update/assign tasks and start/pause/finish timers; revision/replay validation. Larger replans use a reviewed structured proposal. | Explicit requests work; ambiguous targets ask for clarification; edits have Undo; stale proposals cannot overwrite new work. |
| Oct 27 | ✅ Google Calendar connection (built Nov 2–3) | Read selected calendars, local event cache, source IDs, manual and background sync, visible status. Scope changed by the user: also Google Tasks sync and BearPlans calendar events with 30-minute reminders; credentials in `.secrets/`, not Keychain. | Sync twice without duplicates; show stale/offline state; test cancellation and revoked-access behavior. Passed in tests and the real-Chrome check; user hands-on check pending. [Review](docs/reviews/2026-11-02-google-sync.md). |
| Nov 3–11 | ✅ Connection setup in the app (delivered as Settings; [handoff](frontend/plans/settings-connections/IMPLEMENTATION_HANDOFF.md)) | Connections screen to paste/replace/remove the bCourses token and choose/replace the Google sign-in file; credentials move to the app data folder; write-only, checked before saving. | Replace an expired token and the Google file with VS Code closed; both connections work again; no credential appears in the page, API, logs, backups or Git. [Plan](BearPlans_Build_Plan.md#connection-setup-inside-the-app-requested-2026-11-03-plan-only--not-started). |
| Oct 28 | ✅ Canvas connection (read-only bCourses, built Nov 1; [review](docs/reviews/2026-11-01-bcourses-connection.md)) | Selected-course assignment import, source links, due dates, review inbox and duplicate prevention. | Repeat an import; preserve user edits on a changed deadline; missing dates remain explicit. Conditional on permitted API access. |
| Oct 29 | ☐ Gmail connection | Selected labels/filters, local extraction into suggested tasks, source links and manual review. | Uncertain dates are reviewed, duplicate messages do not duplicate tasks, and source text cannot authorize actions. Conditional on permitted access. |
| Oct 30 | ◐ Regression and AI evaluation (30-case AI evaluation Pass Nov 1; [evaluation](docs/reviews/2026-11-01-m5-evaluation.md)) | Run core and integration fixtures, 30 AI scenarios, slow-model responsiveness checks and high-priority fixes. | Exact stats match; no unauthorized mutations in the fixed set; evaluate the proposed 90% AI success gate. Record failures openly. |
| Oct 31 | ☐ Personal alpha release | Review seven-day trial, verify backup restore, fix remaining release blockers and tag the passing build. | Demonstrate a real plan-to-countdown-to-reward workflow and list included, provisional and deferred features. |

Connection rows allocate a one-day prototype slot. Provider setup/approval is not under the developer's control. Full incremental sync, recurrence coverage and resilience must pass their required cases before the connection is described as reliable. A prototype failing that gate stays disabled or explicitly provisional; the local core can still ship.

## 4. Scope to keep a feature within a day

- Use simple assignment buttons before elaborate drag-and-drop.
- Start with basic forms and one consistent laptop layout.
- Use three discrete tree growth stages and four total species.
- Keep shop prices and coin rate configurable.
- Query exact plans/stats directly in Python. Use text search initially; embeddings are deferred unless retrieval evaluation demonstrates a need.
- Expose a small set of typed AI tools, with request IDs and record revision checks. No arbitrary Python/SQL/shell tool.
- Use manual and on-launch connection sync first. Add scheduled background synchronization only after reliable import/update behavior works.
- Keep a simple model selector. Extensive provider options, cloud models and hardware tuning are outside this build.
- Keep one application/service and one local database. No hosting, mobile, public accounts or cross-device sync.

Some one-day scopes are ambitious, especially timer recovery, assistant actions and provider connections. Their gates must stay intact. The day delivers the smallest passing version; additional polish enters a later backlog.

## 5. A daily working pattern

Allocate approximately 15 minutes to the acceptance scenario, 2.5–4 hours to implementation, 45–60 minutes to relevant tests/demo, and 15 minutes to the review record. Use the remaining time for fixes.

Daily record:
- Date, feature and build/commit ID.
- Expected behavior and any rule changes.
- Checks performed, actual results and evidence.
- Issues, severity and next action.
- Decision: Pass / Pass with follow-ups / Fail.
- Next feature only when its prerequisites pass.

Visual-only changes require visual review. Timer, reward, storage and AI-action changes require meaningful behavioral and retry tests. Fake clocks cover duration boundaries; actual Mac sleep/wake needs a hardware demonstration. Private-data exposure, data loss, wrong time credit, duplicate rewards, failed restore and unauthorized AI actions block release.

## 6. Seven-day trial and dependency handling

Written for the October schedule; the rules still apply, but the current order and
dates are in [Current plan](#current-plan).

Use the frozen core candidate on October 25–31 while assistant and integration work occurs on separate development changes. Keep personal data backed up; use copies/fixtures for failure tests. Each day, note real tasks tracked, friction, unexpected time, missing data and reward consistency. Merge core fixes into the candidate only after their affected checks pass.

Trustworthy intervals precede rewards/streaks; working application functions precede AI tools. If a day fails, use October 30's fix slot where feasible, reduce optional scope, and revise dependent dates. Never advance a broken timer just to keep the calendar.

On October 31, release the local core only if its seven-day trial and required checks pass. Include assistant/connections only if their own gates pass. State any untested live provider cases; fixture success alone does not certify real account behavior.

The earlier build and review documents remain technical references. This one-day calendar supersedes their weekly scheduling assumptions, not the safety, persistence, recovery or acceptance requirements.

