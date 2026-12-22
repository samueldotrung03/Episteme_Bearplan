# W1 Core spine and surfaces (BearPlans AI system design)

> **December 21 revision.** The [milestone crosswalk](../README.md) and [master plan](../../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review. Use the [W1 assignment card](../../executive-assistant/teams/W1.md).

Written 2026-12-18, revised after review round 1. Design only: no code changed. All names follow `01-contracts.md`.

**Glossary.** *Actor*: who makes a call (section 3.3). *Tool*: one named action with a fixed input shape. *Proposal*: a change saved only when you press Apply; *receipt*: the record of an applied change, used for Undo. *Revision*: a number that goes up on every edit, so a stale change can be refused. *Tier*: how much an outside agent may see (A default, B off; set by W6). *Envelope*: the shared outer form of every inbox item; *payload*: its full content, kept in the producer's table. *Provider*: code that makes Today cards, week facts or inbox items. *Same-origin*: the request comes from the BearPlans page itself. *snake_case*: lower-case names joined by `_`. *Fixture*: saved test data. *PKM*: personal knowledge management (notes and capture). Registry, gateway, dry run, dedupe key, schema, migration, gate row, trigger, read model, allowlist, p95, digest, E-7, FSRS and ABAB are explained in `01-contracts.md` section 8.

## 1. Summary

1. **One door.** Every actor reaches data only through the BearPlans service and its tool registry; one gateway check enforces each row's kind, actors and agent tier.
2. **The model never writes.** The local model, agents and jobs only read or propose (jobs and connectors may also post to the inbox). Only you Apply or Undo, by a click or a typed `y`.
3. **One Inbox.** *Captures* (thoughts you typed), *Found* items (connectors, jobs) and *Waiting proposals* share one screen. Status lives only in `inbox_items`; one Accept/Dismiss path. Todo-like items go to "Copy to Tasks page".
4. **One Today screen.** Each layer gives cards through `today_cards_<layer>`; W1 orders them by plain rules (at most 6, 4 in an exam window). Today replaces Feed as the landing screen.
5. **Effort:** 33-47 focused days (36-52 with optional W1-M9); the first useful slice (permissions to capture inbox) is 17-24.

## 2. Scope

| In scope (W1) | Out of scope (owner) |
|---|---|
| Architecture, data ownership map | Models, jobs runner, prompts, CLI code, MCP server, agent tokens, evals harness (W2) |
| Shared contracts: registry, propose/Apply/Undo, `tool_events`, job and week-facts hand-offs, inbox | Study sources, cards, FSRS, exams (W3) |
| Permissions per actor, tested for every actor-tool-tier pair (S17) | Habits, focus sessions, rewards, chain (W4) |
| Today surface, screen map, capture inbox, Get Clear review step | Capacity, shutdown, review stepper, `get_week_facts`, carryover (W5) |
| Tasks page boundary; focus targets, projects, proposals, settings | Sources, `source_suggestions` content, copy list, agent tier contents (W6) |

## 3. Design

### 3.1 Architecture of the whole system

```
 app (you)    CLI (you)    Claude Code (agent)    bCourses, Gmail, Slack, Google Cal
     \           |              /                          |
  BearPlans service 127.0.0.1:8765 (one process, the only writer)
   GATEWAY -> CHECK actor x tier x fields -> TOOL REGISTRY <- CONNECTORS (W6)
     read -> answer   propose -> PROPOSALS   job -> JOBS RUNNER (W2) -> Ollama
     INBOX (captures | found | waiting) -> you Apply -> RECEIPTS + UNDO
     DOMAIN MODULES own their SQL -> SQLite;  TOOL_EVENTS log every call
  Screens: Today, Inbox, Plan, Track, Study, Review.  Tasks page: you paste.
```

Daily loop: a Today card starts a Track session (W4) or a study review (W3). Weekly loop: providers feed `get_week_facts` (W5) for the Sunday review. This fits the repo: one service, writes through `backend/domain/`, AI tools that "do not write SQL independently", no model wait inside a write transaction [repo: `AGENTS.md`], and background work (timer monitor, Google sync) already started with the service [repo: `backend/app.py`].

### 3.2 Tool registry fields (every workstream uses these)

W1 fixes the fields of the CLI plan's `ToolSpec` [plan: local-ai-cli-plan.md Milestone 1.1]:
- `name`, `owner`: snake_case, verb first; no name starts with `propose_`.
- `kind`: `R` read, `Prov` provider read, `U` user write, `P` propose, `D` post, `X` never, `Apply`, `job` (contracts section 2).
- `actors`: a subset of `ui, cli, local_model, agent, job, connector`.
- `tier`: `A`, `B` or `-`, the lowest agent tier allowed.
- `undoable`, `private_text`: timer actions have no Undo [repo: `backend/domain/assistant_actions.py`]; agents never get private text.
- `untrusted_fields`, `limits`: outside text shown as data; unknown fields rejected; max 20 items [plan: local-ai-cli-plan.md 2.2].

A `P` tool clicked in `ui` acts at once with a receipt and Undo; `cli` applies on `y`; other actors only create a waiting proposal. S17 checks every row.

### 3.3 Actor identity and permissions

How each actor is identified, and what `tool_events.actor` records:
- `ui`: a same-origin request through the existing `LocalOnlyMiddleware`, which accepts only this laptop [repo: `backend/app.py`]; logged as `user`.
- `cli`: header `X-BearPlans-Token` with the CLI token from an owner-only secrets file [plan: local-ai-cli-plan.md Milestone 2.5]; `cli`.
- `agent`: its own agent token, which (not `BEARPLANS_ACTOR`) sets name and tier; `agent:<name>`.
- `local_model`, `job`, `connector`: calls inside the service from the assistant, the W2 runner, a W6 adapter; `local_model`, `job:<name>`, `connector:<source>` (`bcourses`, `gmail`, `slack`, `gcal`).

**Who builds what.** W2 writes the token code, W6 sets tier contents, W1 owns the registry columns and S17. A domain module calling another runs under the caller's actor; rules that W3 or W4 run alone are named jobs (e.g. `job:habit_detect`).

**Permission matrix** (Y allowed, P only as a waiting proposal, - denied; exact rows in section 6):

| Capability | ui | cli | local_model | agent | job | connector |
|---|---|---|---|---|---|---|
| Read tools | Y | Y | rows with `m` | Tier A rows only (Tier B off) | rows with `j` | - |
| Private text (captures, notes, reflections) | Y | Y | Y | never | own input only | - |
| Proposals | Y (click acts) | Y (`y` applies) | P | P; Tier A: `create_task` only | P (rows with `j`) | - |
| Apply / Undo | Y | Y | - | - | - | - |
| User writes (`U`) | Y | rows with `c` | - | - | rows with `j` (e.g. `sync_source`) | - |
| Post (`D`) | - | - | - | - | Y | `inbox_post` only |

`X` tools (grant coins, time corrections) are app screens only. Limits: 20 waiting proposals per actor; agent proposals expire after 24 hours, as Inbox kind `agent_proposal` [plan: local-ai-cli-plan.md Milestone 4.1]. The matrix is a safety rail, not a wall (risk 4).

### 3.4 Propose -> Apply -> Undo

Today proposals live only in the assistant's reply; receipts sit in `assistant_actions`, whose kinds are a fixed SQL list [repo: `backend/storage/migrations/0014_assistant_actions.sql`], rebuilt for each new kind (0015, 0025). W1 adds:
1. **`proposals`**: id, origin, tool, args_json, expected revisions, summary, preview_json, created_at, expires_at, status (`waiting`, `applied`, `rejected`, `expired`, `stale`), receipt id. It replaces Phase 4's `pending_proposals` for every actor [plan: local-ai-cli-plan.md Milestone 4.1].
2. **`apply_receipts`**: never edited; kind checked in code against the contracts list (each `P` tool name is a kind). Old receipts stay readable.

Flow, step by step:
1. An actor calls a `P` tool, e.g. `create_task`.
2. The service runs a dry run (as `propose_action` does today) and saves a `waiting` proposal.
3. It shows in the Inbox (Waiting tab).
4. You press Apply. `apply_proposal` re-checks revisions in the same write as the change and the receipt.
5. `undo_action` works only if nothing changed since [repo: `backend/domain/assistant_actions.py`].

### 3.5 tool_events (audit log)

- Who and when: id, at, actor, origin, surface.
- What: tool, phase, outcome, error code.
- Links: proposal, receipt and inbox item ids.
- Model runs: model, digest, prompt version, latency; registry version.

Phases: `read`, `propose`, `apply`, `reject`, `undo`, `expire`, `post`, `accept`, `dismiss`, `denied`, `validator_reject`, `job_start`, `job_end`. **No free text** [plan: local-ai-cli-plan.md Milestone 2.2]; a trigger keeps it append-only.

Every registry call (denied ones too) and old-route write is logged; plain UI reads are not. `actor` is who called, `origin` who first suggested: Gmail posts an exam date (actor `connector:gmail`), you apply it (actor `user`, origin `connector:gmail`). Jobs read events with `list_tool_events` (no text); W4's `habit_detect` uses it to spot a habit's anchor.

### 3.6 Jobs hand-off (W2 owns the runner)

- A job is a registry row with kind `job`. W2 keeps a JobSpec code object of the same name (fields in contracts section 4); a test checks the names match.
- A job reads only through registry tools, as `job:<name>`, calls the model outside any write transaction, then saves once through its owner's `D` tool or `inbox_post`. It never Applies, changes settings or calls `X` tools.
- Status names are W2's (contracts section 4). Only model jobs wait on battery. Results show as an Inbox count, never a blocking spinner.
- W1 owns one job, `capture_guess` (section 4).

### 3.7 Week facts hand-off (W5 assembles)

W1 uses W5's `Fact` shape (contracts section 5) and adds the `capture` section through the provider `week_facts_capture` (kind `Prov`), called by W5's `get_week_facts` and `prepare_week_facts` job (Sunday 17:30). Code computes values; the model may only phrase them. Absent data is `not_available`, never zero. Facts (v1): `capture.made`, `capture.sorted`, `capture.median_hours_to_sort`, `capture.open_at_review`, `capture.found_accepted`, `capture.found_dismissed`, `capture.proposals_undone`.

### 3.8 Inbox contract

**Captures** (`captures`, W1):
- id, text (max 500 chars), revision.
- entry: `today_box`, `hotkey`, `cli`, `shutdown`, `review`, `extension`.
- status: `new`, `sorted`, `kept`, `trashed`; captured_at, sorted_at.
- destination, destination ref, guess_json (from `capture_guess`, may be empty).

Captures are not the default "Inbox" project [repo: `backend/storage/migrations/0002_projects_and_subtasks.sql`].

**Found items and waiting proposals** (`inbox_items`, W1) hold the only status (`new`, `accepted`, `dismissed`, `changed`, `snoozed`, `expired`, set by W1 only) and a display copy. The payload, with no status, stays in `source_suggestions` (W6), `card_draft_batches` (W3) or `proposals` (W1).

| Envelope field | Rule |
|---|---|
| producer, producer_ref | e.g. `connector:bcourses`; id of the payload row |
| type | `suggestion`, `proposal`, `bundle` (e.g. "12 card drafts from chapter 5") |
| kind | Inbox kinds in contracts section 3 (e.g. W6 `exam_date`, W3 `card_drafts`, W4 `checkin_detected`, `agent_proposal`); picks the icon and the Accept handler |
| title (max 120), why (max 200, by code), evidence (max 300) | Plain text; title and evidence marked untrusted; no HTML, images or model links [plan: connections-plan.md 4.2 #6] |
| source_link, destinations | Allowlisted hosts only; destinations from the list below, one default |
| dedupe_key | Unique; the same item again makes no new row; an edited source sets `changed` [repo: `backend/domain/bcourses.py`] |
| proposal_id, expires_at | For type `proposal`; suggestions expire in 14 days, agent proposals in 24 hours |

Producers add rows only with `inbox_post`; W1's proposal store adds waiting proposals itself.

**One Accept/Dismiss path.** Only `inbox_accept` and `inbox_dismiss` (W1) change status. Accept calls the handler for the kind: W6's internal `route_suggestion` (not in the registry) for its suggestions; W3's draft review for a `card_drafts` bundle (each card kept with `accept_card_draft`); the proposal itself for `agent_proposal`.

**Fixed destinations** (each the owner's own tool):
- Focus target ("CogSci 1: chapter 5 reading"): `create_task` (W1).
- Study source, card question, exam date: `create_study_source`, `create_card`, `save_exam` (W3).
- Habit idea: `create_habit` (W4). Week note for the Sunday review: `add_review_note` (W5).
- Anything todo-like: `add_to_copy_list` (W6), the Copy to Tasks page.
- Keep as note, Trash, Dismiss: `keep_capture`, `trash_capture`, `inbox_dismiss` (W1).

Producer rules: at most 20 new items per producer a day; over 5 similar items become one bundle (the first bCourses download: one per course). In an exam window (`get_exam_window`, E-7 to exam day), only undated items from *other* courses snooze until after the exam.

**Get Clear (review step 1).** In W5's review stepper, step 1 is a W1 panel built on `get_inbox`: captures, found items, waiting proposals; about 3 minutes. Light mode shows only items due before the next exam.

### 3.9 Today surface

**Card contract.** Each layer has one provider, `today_cards_<layer>`: `today_cards_study` (W3), `today_cards_motivation` (W4), `today_cards_planning` (W5), `today_cards_connections` (W6), each returning a list of:

`TodayCard { card_id, provider, slot (morning | anytime | evening | review), kind, title (max 60), facts [max 3: label + code-computed value], primary_action {label, tool or screen}, secondary_action?, rank, valid_until, dismiss_key }`

**`get_today` rules (code only):**
1. Today's focus targets (existing Today board data) come first.
2. Slots: morning before 12:00, evening after 19:00. The `review` slot holds W5's review card from Sunday 18:00 until the review is done, at latest Wednesday.
3. At most 6 cards, 2 per provider. In an exam window: 4, W3 first.
4. Each provider's `rank` orders its own cards. An anchor match lifts a habit card only among W4's cards.
5. Dismissed cards hide until tomorrow; a provider slower than 150 ms is skipped with a "couldn't load" line.
6. Ollama off (`get_ai_status`): AI buttons hide; manual forms stay.
7. No red warning tone and no "you failed" wording (W4 sets tone rules).

**Screen map:**

| Screen | W1 | W3 | W4 | W5 | W6 / W2 |
|---|---|---|---|---|---|
| Today (landing) | focus targets, capture box, Inbox count | cards due, exam countdown | habit check-ins, start focus | capacity, shutdown, review card | calendar events / Ollama-off chip |
| Plan (Day, Week) | focus targets on days | review blocks | - | capacity, carryover | calendar events |
| Track | target picker | review session | rating, trees | - | - |
| Study (new) | - | owns | - | - | exam dates / draft jobs |
| Inbox (new) | captures, found, waiting | draft bundles | habit ideas | week notes | suggestions, Copy to Tasks tab |
| Review (from card, End Week) | Get Clear step | study step | motivation step | owns stepper | copy step |

Today's nav is Feed, Plan, Track, Projects, Stats, Assistant, Feed first [repo: `frontend/src/App.tsx`]; Feed groups overdue, due today and later this week [repo: `frontend/src/feedModel.ts`], a todo view. The Atelier Today dashboard sits inside Plan [repo: `docs/GATES.md` G-14]. Proposed nav: **Today, Plan, Track, Study, Inbox, Stats, Assistant**; Projects moves under Plan; Review opens from a card.

### 3.10 Tasks page boundary

- **Focus target** = the thing you focus on. Fields stay (title, notes, deadline, estimate, project) [repo: `backend/domain/tasks.py`]; completion stays for the timer, trees and stats [plan: local-ai-cli-plan.md section 4].
- **One new flag:** `tasks.standing`: no deadline, never "missed" (e.g. "Nemo side project").
- **Frozen:** no priorities, recurring items, reminders, someday/waiting status [earlier: findings/01-pkm.md Feature A; scores/01-pkm.md C5] or new todo views.
- **Todo-like test** (code rules, shared with W6): an errand verb ("email", "submit", "buy", "call") or a deadline, and not study or focus work. These go to the Copy to Tasks page (W6): plain lines, Copy all, "mark copied". BearPlans writes nothing outside itself [plan: connections-plan.md C.4].
- **Assistant:** `create_task` means "create a focus target"; no tool makes a todo.
- **End Week** (W5's `weeks.py`) calls W1 to clear placements; W1 accepts W5's `placement_minutes` side table.

### 3.11 Settings, areas and data ownership

- **Settings** (`app_settings`): key, value_json, owner, updated_at, revision; keys declared in code with type and default (e.g. `today.max_cards`; W2 owns `ai.*`). Today they are scattered: a Google pause column [repo: `backend/storage/migrations/0020_google_sync_pause.sql`], appearance in browser storage [repo: `frontend/src/appearance.ts`].
- **Areas** (later): `areas` (name, standard like "Health: sleep 7h"), `projects.area_id`, `projects.status` [earlier: findings/01-pkm.md Feature E].
- **W1 tables.** Existing: `tasks` (focus targets), `projects`, `planned_items`, `placement_times`, `placement_positions`, `task_capture_operations`, `assistant_actions`, `assistant_action_undos`, `migration_fingerprints`. New: `proposals`, `apply_receipts`, `tool_events`, `captures`, `inbox_items`, `app_settings`, `today_impressions`, `areas` (later); flag `tasks.standing`. Other owners: contracts section 3. Each workstream writes only its own tables, through its domain module [repo: `AGENTS.md`].

## 4. AI jobs

| Job | Model | Input | Structured output | Code checks | Eval and threshold |
|---|---|---|---|---|---|
| `capture_guess` (job) | **Rules first.** 8B only if rules handle under 80% of 60 samples [plan: local-ai-cli-plan.md Milestone 5.2]; 4B only after passing S16 3 of 3 runs on the pinned digest | Capture text, course codes, project names | `captures.guess_json`: `{destination: enum[focus_target, study_source, card, exam_date, habit, week_note, copy_to_tasks], course_code: str or null, title: str max 80, date_text: str or null}` | Course in the given list; date by `parse_day` [repo: `backend/domain/action_library.py`]; no URLs; only pre-selects a button | **S16** (60 captures): schema-valid 100%, destination right ≥ 85%, 0 invented course codes, todo-like to Copy to Tasks ≥ 95%, 3 of 3 runs |
| Permission check | **None** | Actor, tool, tier | allow/deny | Registry columns | **S17**: all pairs match 100%; 0 Apply paths outside `ui`/`cli` |
| Today ordering | **None** (3.9) | Provider cards | `TodayCard[]` | Caps, slots, exam window | **S18**: 20 fixture days give the expected list 100%; `get_today` p95 ≤ 300 ms |
| Inbox flow | **None** | Posted envelopes | `inbox_items` rows | Unique dedupe key, caps, bundles | **S19**: post, accept, dismiss, expire, snooze; a table diff shows only allowed tables change |

No W1 job needs a cloud model; W2 runs jobs.

## 5. User touchpoints

**A normal day (spring term Tuesday).**
- 8:30 Today: "3 focus targets, 2 h 40 planned", "18 cards due, about 9 min" (W3), a habit check-in (W4), "Inbox: 2 captures, 1 found".
- In lecture: hotkey, type "ask GSI about figure 5.3", Enter.
- In Terminal: `bearplans today`, `bearplans capture "idea for Nemo demo"`.
- A Today card starts focus; Track opens on that target.
- 21:00 shutdown card (W5), then 2 minutes in Inbox: "email prof about extension" goes to Copy to Tasks page (you paste it); "ask GSI" becomes a card question (W3); found "Midterm 2 is March 11" becomes an exam date (W3).

**A normal week (Sunday 6 PM review, from Dec 27).** At 17:30 W5's jobs prepare week facts and a draft; at 18:00 the "Weekly review" card appears on Today. Step 1, **Get Clear** (W1 panel): you clear captures, proposals and found items to zero. Later steps show `get_week_facts`, including `capture` (e.g. "9 captures, 8 sorted, median 20 h"). End Week runs as today. CLI: `bearplans inbox`, `bearplans proposals list`.

**Exam week.** When `get_exam_window` says an exam is within 7 days, Today shows at most 4 cards, study first. Undated found items from other courses snooze until after it; captures still work; Get Clear runs light (only items due before the exam).

## 6. Interfaces

**Offered by W1** (from contracts section 2; actors: u `ui`, c `cli`, m `local_model`, a `agent`, j `job`, n `connector`):

| Tool | Kind; actors; agent tier | Apply needed? |
|---|---|---|
| `get_service_health` | R; u c m a j; A | No |
| `list_tools` (filtered by tier) | R; u c a; A | No |
| `get_today` | R; u c m a; B | No |
| `list_tasks`, `get_task`, `search_tasks`, `get_day_plan`, `get_week_plan`, `get_time_summary` | R; u c m j; B | No |
| `create_task` (focus target) | P; u c m a j; A | Yes (a ui click acts) |
| `assign_task_date` | P; u c m a; B | Yes |
| `update_task`, `complete_task` | P; u c m; - | Yes |
| `capture`, `sort_capture`, `keep_capture`, `trash_capture`, `inbox_accept`, `inbox_dismiss`, `inbox_snooze`, `set_setting` | U; u c; - | No (the click is the action) |
| `list_captures` (private), `get_inbox` (titles untrusted) | R; u c m; - | No |
| `inbox_post(envelope)` | D; j n; - | No (inbox only) |
| `list_proposals`, `get_proposal` | R; u c, a own only; A | No |
| `history` | R; u c; - | No |
| `list_tool_events` (no text) | R; j; - | No |
| `get_setting` | R; u c m j; - | No |
| `apply_proposal`, `undo_action` | Apply; u c; - | These are Apply |
| `week_facts_capture` | Prov; u c j; - | No |

Also offered: the `TodayCard` and envelope schemas, the Get Clear panel and the job `capture_guess`.

**Needed by W1**

| From | Need |
|---|---|
| W2 | Jobs runner and JobSpecs; `list_ai_jobs`, `get_ai_job`, `get_ai_status`; CLI and agent tokens; CLI commands `capture`, `inbox`, `proposals`; evals harness for S16-S19 |
| W3 | `today_cards_study`, `get_exam_window`, `list_exams`; `create_study_source`, `create_card`, `save_exam`; `accept_card_draft` and `card_draft_batches` for bundles |
| W4 | `today_cards_motivation`, `create_habit`, tone rules; `exam_mode_suggest` posts through `inbox_post`; `habit_detect` creates a `checkin_habit` proposal (kind `checkin_detected`) |
| W5 | `today_cards_planning`, `add_review_note`, `get_week_facts` (u c m j a; B) calling `week_facts_capture`; stepper slot 1 for Get Clear; End Week calls W1 to clear placements |
| W6 | `today_cards_connections`, `add_to_copy_list`, `get_copy_list`; internal `route_suggestion`; `source_suggestions` holds payload only; tier contents |

## 7. Plan

Focused days (4-5 hours), already doubled; work in the CLI and connections plans is not counted again.

**W1-M1 — Registry fields and permission check (3-4 days)**
- [ ] Add the 3.2 fields to `ToolSpec`; fill every W1 row of section 6.
- [ ] Gateway checks actors, tier, field allowlist; logs `denied`; add `get_service_health`, `list_tools`.
- [ ] Write S17 (every actor-tool-tier pair, all six workstreams).
Done when: S17 passes 100%; the existing 30-case eval still scores 30/30 with 0 unauthorized changes.
Depends on: CLI plan Phase 1.1 (registry), Phase 2.2 (`tool_events`).

**W1-M2 — Actor identity in the audit log (2-3 days)**
- [ ] Add `origin` and `surface` columns to the `tool_events` migration before it ships.
- [ ] Map W2's tokens to actor, name and tier; ignore `BEARPLANS_ACTOR` for identity.
Done when: tests show agent token + `apply_proposal` -> refused (403) with a `denied` row; Tier A agent + `get_today` -> 403; CLI token + apply -> 200; all six actors log their exact `actor` value.
Depends on: W1-M1; W2 token code (CLI plan Milestones 2.5, 4.2); W6 tier lists.

**W1-M3 — Stored proposals and one receipt store (5-7 days)**
- [ ] Migration for `proposals` and `apply_receipts` with no-edit triggers; gate row in `docs/GATES.md`.
- [ ] Route all proposals through `proposals`; kind check; 24-hour expiry for agent proposals.
Done when: tests show old receipts readable after upgrade; stale or expired proposals refused; Undo works on new receipts; the 21st waiting proposal from one actor -> `too_many_pending`.
Depends on: W1-M1; replaces CLI plan Milestone 4.1.

**W1-M4 — Capture inbox v1 (7-10 days)**
- [ ] Migration for `captures` + gate row.
- [ ] Capture box on Today; `bearplans capture "..."` (`bearplans note` becomes an alias).
- [ ] Captures tab: sort to focus target, keep, trash, Copy to Tasks page (others as their tools ship); rules-only guess.
Done when: tests show Today and CLI captures in one list; sorting to a focus target makes one task with a receipt, and Undo removes it; trash purges after 30 days (fake test clock); no capture creates a coin (ledger diff).
Depends on: W1-M3; W6 `add_to_copy_list` for that one button.

**W1-M5 — Global capture hotkey (2-3 days)**
- [ ] Register a global shortcut in `desktop/main.cjs` (none today) opening a one-line window that calls `capture`.
Done when: a review file records a manual Mac check: from another app, hotkey -> type -> Enter -> capture in Inbox within 2 seconds.
Depends on: W1-M4.

**W1-M6 — Inbox envelope, Found and Waiting tabs (5-7 days)**
- [ ] Migration for `inbox_items` with `kind`; `inbox_post`, `inbox_accept`, `inbox_dismiss`, `inbox_snooze`; Accept handler table by kind.
- [ ] Found and Waiting tabs; plain-text rendering; bundles; the Get Clear panel.
Done when: S19 passes; a title with `<img>` and a Markdown link shows as plain text; the same dedupe key posted twice makes one row; `source_suggestions` has no status column (schema test).
Depends on: W1-M3; W6 Milestone C.1 using `source_suggestions`.

**W1-M7 — Today surface (5-8 days)**
- [ ] `TodayCard` and `get_today` with the 3.9 rules; `today_impressions` (date, kind, shown, acted).
- [ ] Today becomes landing; `#feed` redirects; Plan tab "Today" renamed "Day".
Done when: S18 passes (20 fixture days, p95 ≤ 300 ms); `#feed` lands on Today; frontend tests cover the 6-card cap, the exam cap of 4 and the review card from Sunday 18:00 to Wednesday.
Depends on: G-14 accepted (Atelier Today); `today_cards_*` providers from W3-W6 as they ship.

**W1-M8 — Week facts, settings, history, standing flag (4-5 days)**
- [ ] `week_facts_capture`; `list_tool_events`; `history`.
- [ ] One migration + gate row for `app_settings` and `tasks.standing`.
Done when: for 10 synthetic weeks every `capture.*` fact equals an independent test count (100%); `set_setting` from an agent token -> 403; a standing target never appears in a "missed" count.
Depends on: W5 `get_week_facts` assembler (contracts section 5).

**W1-M9 (optional) — Capture guess model and areas (3-5 days)**
- [ ] Measure the rules hit rate on 60 sample captures; add the 8B guess only if below 80%; run S16.
- [ ] Areas table and project status, only after the weekly review ships.
Done when: a review file records the rules hit rate, and if a model is added, S16 passes 3 of 3 runs.
Depends on: W2 jobs runner and evals harness.

**Total: 33-47 focused days** (W1-M1 to W1-M8), 36-52 with W1-M9; first slice W1-M1 to W1-M4, 17-24 days. The gate limit comes first: six user-owned gates are open, above the limit of three [repo: `docs/GATES.md`, `AGENTS.md`].

## 8. Measurement

| Metric | Formula | Source | Target | Reading |
|---|---|---|---|---|
| Inbox latency | median(sorted_at − captured_at) in hours | `captures` | < 48 h [earlier: findings/01-pkm.md metrics] | Rising = inbox not trusted |
| Inbox at review | count(status = `new`) when the Sunday review starts | `captures`, `inbox_items` | ≤ 3 | High 2 weeks running = lower producer caps |
| Found accepted | count(accepted) per producer per week | `inbox_items` | ≥ 3 a week after month 1, else pause it [plan: connections-plan.md stop rule] | Low = noisy source |
| Undo rate | undone within 24 h ÷ applied | `apply_receipts`, `tool_events` | ≤ 5% [plan: local-ai-cli-plan.md 7.4] | High = unclear proposals |
| Today usefulness | acted ÷ shown, per card kind | `today_impressions` | ≥ 25% [inferred] | Under 10% for 3 weeks = remove that card kind |
| Todo leak | Inbox-made focus targets with 0 sessions after 14 days ÷ all Inbox-made focus targets | `tasks`, W4 timer reads, `captures` | ≤ 20% [inferred] | High = focus targets used as todos |

## 9. Limitations, risks and opportunities

1. **Today overload**: five layers want cards. *Mitigation:* 6-card cap, 2 per provider, slots, the usefulness removal rule, exam cap 4.
2. **The Inbox becomes a pile** (saving more than you use) [earlier: findings/01-pkm.md risk 1]. *Mitigation:* no coins for capture; found items expire in 14 days; Get Clear every Sunday.
3. **Double entry** between the Tasks page and focus targets. *Mitigation:* Copy list for todos; todo-leak metric after a month; a link-out field later [plan: local-ai-cli-plan.md section 4 option B].
4. **Programs running as you** can read the CLI token or call old routes [plan: local-ai-cli-plan.md section 8 #13]. *Mitigation:* own agent token (W2) with tier (W6); Claude Code deny rules; check `history` on Sundays.
5. **Build time vs classes** (33-47 days on top of the layers). *Mitigation:* W1-M1 to W1-M4 first, the rest optional; clear the gate limit first.
6. **Contract drift**: a tool renamed in one file only. *Mitigation:* S17 over all registry rows; the JobSpec name test; `01-contracts.md` as the single source.
7. **Name clash** with the default "Inbox" project. *Mitigation:* you rename it (decision 5).

**Opportunities**
1. **Portfolio for AI engineering and consulting.** A permission matrix, stored proposals, an audit log and contract tests, written up with your S17 and Undo-rate numbers, are concrete evidence for summer 2027 internships [inferred].
2. **A Cognitive Science self-study.** Capture plus shutdown enables the PKM research's ABAB "mind load" experiment [earlier: findings/01-pkm.md Experiment 1].
3. **A pattern to share.** A local-first "safe agent door" could help other students build private study tools, fitting your community work [inferred].

## 10. Open decisions for Samuel

1. **Today as landing screen, Feed folded in, Plan's "Today" tab renamed "Day"?** *Recommendation:* yes; Feed is a todo view.
2. **One Inbox screen (Captures / Found / Waiting / Copy to Tasks)?** *Recommendation:* yes, one place to clear.
3. **Store every proposal (the app assistant's too) in a new receipt store, not `assistant_actions`?** *Recommendation:* yes; one path to test and audit.
4. **Study top-level, or a tab inside Plan (W3's idea)?** *Recommendation:* top-level; you study daily.
5. **Rename the default "Inbox" project?** *Recommendation:* yes, to "General", in Projects.
6. **Pause Google Tasks sync?** *Recommendation:* yes if you do not use Google Tasks, so there is no third todo list [plan: local-ai-cli-plan.md decision 3].
7. **Areas now or later?** *Recommendation:* later, after the weekly review ships.
8. **Capture hotkey.** *Recommendation:* Cmd+Shift+Space on Mac (PKM research), changeable as `capture.hotkey`.

## 11. Sources

Repo files read: `AGENTS.md`, `backend/app.py`, five `backend/domain/` modules, migrations 0002, 0014, 0015, 0020, 0025, `frontend/src/App.tsx`, `feedModel.ts`, `appearance.ts`, `docs/GATES.md`, `desktop/main.cjs`. Plans: local-ai-cli-plan.md, connections-plan.md. Earlier: findings/01-pkm.md, scores/01-pkm.md. Slots, caps, efforts and [inferred] targets are design choices. No web searches.

Could not verify: the rules-only hit rate for capture sorting (W1-M9 measures it); whether 150 ms per provider is enough on the real Mac.
