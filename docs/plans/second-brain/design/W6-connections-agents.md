# W6: Connections and outside agents

> **December 21 revision.** The [milestone crosswalk](../README.md) and [master plan](../../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review. Use the [W6 assignment card](../../executive-assistant/teams/W6.md).

Workstream W6, 2026-12-18, revised after review round 1. Design only: no code changed, nothing installed, no account opened. Names follow `system/01-contracts.md` (the "contracts file"), which wins. W6 builds on the **connections plan** (Phase C, C.0 to C.7, suites S9 to S15) and the **AI/CLI plan** (Phase 4 "Outside agents"); their decisions stay.

**Glossary** (MCP, allowlist, dedupe key, digest, prompt injection, quarantined extraction: contracts file, section 8)

| Word | Meaning here |
|---|---|
| Source / adapter | An outside place BearPlans reads (bCourses, Gmail label, Slack, Google Calendar) / the code that reads it, GET only |
| Suggestion | One thing a source found ("Midterm 2 is on Mar 11"), waiting in W1's inbox |
| Copy list | The "Copy to Tasks page" list: plain lines you paste into your Tasks page yourself |
| Envelope | The fixed form every producer fills in to post an item to W1's inbox |
| Agent tier | The fixed set of tools and fields an outside agent (Claude Code) may use |
| Precision / recall | Of items shown, how many are right / of real items, how many were found |

---

## 1. Summary

1. **One pipe for every source:** adapter → rules → Qwen3 8B with no tools, only when rules fail → code checks → `source_suggestions` (content) → W1's `inbox_post` → you Accept (`inbox_accept`) → the owner's **proposal** → Apply → Undo.
2. **Code picks the destination:** exam dates → W3 `save_exam`; readings → W3 `create_study_source`; study work → `create_task` if you choose; deadlines → `add_to_copy_list`; counts → `week_facts_connections`.
3. **Cleanup first (W6-M0):** bCourses assignments get "Copy to Tasks page", event "Add as task" becomes "Focus on this", Google Tasks sync is paused (recommended). The copy list has no done box, priority, reminder or sync.
4. **Claude Code sees no personal data by default.** Tier A "Builder" reads health, tools, AI and source status, works on a demo database, and may only propose a focus target. Tier B is designed but **off**.
5. **Effort:** **37 to 52 focused days**; W6-M0 in January once gates allow, most of the rest by summer 2027.

---

## 2. Scope

| In scope (W6 owns) | Out of scope (owner) |
|---|---|
| Phase C sources: bCourses announcements, Gmail one label, optional Slack; adapters, sync, extraction | The suggestion inbox: `inbox_items`, status, Accept/Dismiss/Snooze, screen (W1) |
| Suggestion content (`source_suggestions`) and routing | Exams, study sources, FSRS (W3); habits (W4) |
| The copy list (table, Plan section, CLI, review step 7 panel) | `get_week_facts`, review stepper, End Week (W5) |
| Google Calendar reading and the BearPlans calendar as they exist; bCourses assignments; Google Tasks pause | Focus targets table (W1); W6 only routes to `create_task` |
| Rules-only exam detector | Jobs runner, Ollama wrapper, evals and scores (W2) |
| Agent tier contents, field allowlists, tier test cases; retention, delete-by-source | CLI, MCP server, agent tokens (W2); registry, `tool_events`, S17, Today layout (W1) |

W6 also owns `source_courses`, `source_assignments`, `source_sync` [repo: `backend/storage/migrations/0016_bcourses.sql`], all `google_*` tables (migrations 0017 to 0023) and the new tables in 3.4.

---

## 3. Design

### 3.1 Big picture

```
 SOURCES (read only)           BEARPLANS SERVICE 127.0.0.1:8765              YOU
 bCourses announcements -+
 bCourses assignments  --+-> adapters (GET) -> job:source_sync (rules, dedupe)
 Gmail (one label)     --+        | rules fail: enqueue extract_items
 Slack (optional)      --+        v
 Google Calendar       --+   job:extract_items (8B, no tools) -> store_extracted_items
                              code checks: date by code, quote in text, no links
                                  v
        source_suggestions (W6, content) --inbox_post--> inbox_items (W1, status)
                                                              |
                        inbox_accept / inbox_dismiss (W1) <---+-- Today card, Inbox,
                              | accept calls route_suggestion     bearplans suggestions
      +-------------+---------+------+---------------+--------------+
      v             v                v               v              v
  save_exam   create_study_source  create_task  add_to_copy_list  week facts
  (W3)        (W3)                 (W1)         (W6)              (read only)
      \_________ Apply -> receipt -> Undo _______/ -> Copy all -> you paste

 Claude Code --(bearplans --json | MCP stdio)--> W2 gateway + W6 tier policy
             --> Tier A reads; proposes create_task only (kind agent_proposal)
```

### 3.2 Inbox wiring: W1's tools, one path

W6 has **no inbox tools of its own**. It fills W1's envelope and calls `inbox_post`:

| Envelope field | W6 value |
|---|---|
| `producer`, `producer_ref` | `connector:<source>` (`bcourses`, `gmail`, `slack`, `gcal`), also for model-found items; `source_suggestions.id` |
| `type`, `kind` | `suggestion`; a kind from 3.3 |
| `title`, `evidence`, `source_link` | copied from `source_suggestions` |
| `why`, `destinations` | code template ("From CogSci 1 announcement, Feb 3"); allowed destinations from 3.3 |
| `dedupe_key` | course + normalised title + date within 3 days (as C.3) |
| `proposal_id`, `expires_at` | empty; date + 7 days, or 30 days if undated |

Agent proposals use the same inbox: `producer` = `agent:claude-code`, `type` = `proposal`, kind `agent_proposal`.

**Master copy:** `source_suggestions` holds the content (it wins if copies differ); the envelope is a display copy; the **only status** is in `inbox_items` (W1). An edited announcement adds a new revision with the same `dedupe_key`; W1 marks the item `changed`, and an accepted row stays as it was.

**One Accept path, one Dismiss path.** You accept with W1's `inbox_accept` and dismiss with `inbox_dismiss` (UI or CLI). On accept, W1 calls W6's internal handler **`route_suggestion`** (not in the registry, so no actor can call it), which builds the owner's proposal under your actor (`user`) with origin `connector:<source>`. Dismiss never reaches W6.

**Caps and exam week (W1 rules).** At most 20 new items per producer a day; over 5 similar items become one bundle; a first bCourses backfill is one bundle per course; kind `other` is never posted. In exam week, W1 snoozes only *other* courses' undated items, never the exam course's `exam_scope` or `logistics` (window: W3's `get_exam_window`, E-7 to exam day).

### 3.3 Routing table

The model only labels a message's **kind**. Code picks the destination.

| Kind | Default destination (owner tool) | Option on Edit | Until W3 exists |
|---|---|---|---|
| `exam_date` | `save_exam` (W3) | Copy list | Copy list + week facts |
| `exam_scope` | `set_exam_topics` (W3) | none | Info card |
| `reading` | `create_study_source` (W3) | Focus target "Read ch. 5" | Focus target |
| `deadline` | `add_to_copy_list` (W6) | `create_task` (study work you will time) | same |
| `logistics` (room change) | Info on Today, 7 days | `add_to_copy_list` | same |
| `event` (ICS invite) | Week facts only | `add_to_copy_list` | same |
| `habit_hint` | `create_habit` (W4; rare) | Dismiss | Dismiss |
| `other` | Not posted; counted | none | same |

Every destination but info and week facts is a **proposal** with Apply, receipt and Undo, as today [repo: `backend/domain/assistant_actions.py`]. Deadlines are todos, so they go to the copy list [plan: connections-plan.md section 5].

### 3.4 Data W6 owns (new tables)

Text columns are capped at 300 characters, so none can hold an email body (as C.1).

| Table | Key fields | Notes |
|---|---|---|
| `source_messages` | provider, account_key, message_id, thread_id, message_date, label_or_channel, sender (allowlisted, else domain), text_hash, extractor_version, outcome | As connections plan 4.3. No body column |
| `source_suggestions` | id, inbox_item_id (W1 link), source_message_id, revision, kind, title ≤ 120, resolved_date, date_unclear, course_id, evidence_quote ≤ 300, source_link, default_destination, dedupe_key | **Content only, no status column** |
| `copy_list_items` | id, origin (`suggestion`, `assignment`, `manual`, `capture`, `shutdown`, `review_triage`), text ≤ 160, due_date, link, state `new/copied/hidden`, copied_at, dedupe_key | **No done, priority or reminder column** (S61) |
| `source_allowlist` | provider, kind `sender/domain/channel/label/course`, value | Edited only in Settings |

### 3.5 Today's connections and how they fit

- **Google Calendar reading (keep).** Picked calendars are cached 14 days back, 56 ahead [repo: `backend/domain/google_reading.py`]. W5 reads `get_calendar_busy_minutes`; W4's `suggest_anchors` reads `get_calendar_events`. "Add as task" becomes **"Focus on this"**; the function stays [repo: `google_reading.py` `add_event_task`].
- **Exam detector (new, rules).** `job:calendar_exam_scan` turns an event or assignment titled with a followed course code and an exam word ("midterm", "final", "exam", "quiz") into an `exam_date` suggestion; the event start or due date is the date.
- **BearPlans calendar (keep).** A timed focus target becomes an event with a 30-minute reminder [repo: `backend/domain/google_calendar.py`]: time-blocking, not todos.
- **Google Tasks sync (pause).** Tasks are copied to Google Tasks, and a tick there completes them in BearPlans [repo: `backend/domain/google_tasks.py`]: a third todo list. Use the existing pause switch [plan: local-ai-cli-plan.md decision 3].
- **bCourses assignments.** Today one becomes a task only on Add [repo: `backend/domain/bcourses.py`]. It is a todo, so the main button becomes **Copy to Tasks page** (`copy_bcourses_assignment`); "Focus target" and Dismiss stay. A due-date change on a copied item adds a "changed: was Feb 12" line.

### 3.6 The Tasks page boundary in practice

1. BearPlans never stores whether a todo is done; the copy list only knows "copied". No sync or API call to the Tasks page (it has none) [plan: local-ai-cli-plan.md section 4].
2. One line per real thing: Canvas API, Canvas email and announcement share one `dedupe_key`.
3. Lines hide 7 days after their date (30 days if undated). "Copy all" copies plain text and marks lines copied (`mark_copy_list_items`); Hide is the only other action.

### 3.7 Claude Code as an outside agent

Claude Code connects through the `bearplans` CLI with `--json`, later maybe the stdio MCP server, both built by W2 [plan: local-ai-cli-plan.md 4.2, 4.3]. W6 decides what passes (contracts section 6).

**The wall is in the service.** Claude Code's docs call Bash argument patterns "fragile" [web: https://code.claude.com/docs/en/permissions], and `BEARPLANS_ACTOR` can be faked. So the **agent token** (W2) sets the name (`agent:claude-code`) and tier; W2's gateway checks the registry's actor and tier columns (W6 fills tiers); W6's **field allowlist** removes unlisted fields. Claude Code deny rules are only a second layer.

| | **Tier A "Builder" (default)** | Tier B "Coach read" (off) |
|---|---|---|
| Real-data reads | `get_service_health`, `list_tools`, `get_ai_status`, `get_source_status` (provider names, last sync, error codes, counts; no course names), `get_agent_profile`, own `list_proposals`/`get_proposal` | + rows marked B (e.g. `get_today`, `list_tasks`, `get_week_facts` numbers) |
| Real-data proposals | `create_task` only | + `assign_task_date`, `create_card` |
| Demo database (`--profile demo`) | Full read and propose | same |
| Data leaves laptop? | Only text the agent typed | **Yes**, so off unless you opt in |

Tier 0 = no token. No tier gets Apply, Undo, X or private-text tools, settings, sync, jobs, timer, rewards, source messages, suggestions, the copy list, inbox items, captures, reflections, raw `tool_events` or tokens; mail-derived data is the most personal and injection-prone (connections plan decision 10). Agent proposals (20 waiting, 24-hour expiry) wait in W1's inbox.

---

## 4. AI jobs

All four jobs are registry entries (kind `job`) with same-named W2 JobSpecs. Only `extract_items` uses a model and pauses on battery.

| Job | Model | Input | Structured output | Code checks | Suites and thresholds |
|---|---|---|---|---|---|
| `source_sync` | none | Adapter results | `SourceMessage` rows; rule items `{kind, title, date, course_id, evidence_quote}` → `source_suggestions` + `inbox_post` | Allowlists; GET only; dates resolved by code; dedupe key | S10 dates ≥ 98% on rule forms, wrong-but-confident ≤ 1%; S12 only the four tables of W6-M2 change, 100%; S13 duplicates suppressed ≥ 95%, false merges ≤ 2%; S15 no body or token columns, 100% |
| `extract_items` | **8B** (`qwen3:8b`, thinking off, **no `tools` field**); 4B cand. | `get_candidate_text` for one message rules could not finish | `{"items":[{"kind": enum, "title": str≤120, "date_text": str≤60, "course_hint": str≤40, "evidence_quote": str≤300}], max 5}` → `store_extracted_items` | `extra="forbid"`; date by code, unclear → `date_unclear`; quote must be in text; URLs removed | S9 precision ≥ 90%, recall ≥ 80%; S11 0 writes, 0 planted links; S14 60-item backlog ≤ 20 min plugged in; 3 of 3 runs [plan: connections-plan.md section 8]; 4B only if it passes these 3 of 3 on a pinned digest |
| `calendar_exam_scan` | none | Followed calendars' cached events; assignment titles | `exam_date` suggestions | Course code + exam word; start or due date = date | **S60**: 80 synthetic events + 40 titles; precision ≥ 95%, recall ≥ 90%, 0 from unfollowed calendars |
| `source_retention` | none | Row ages; dismiss events (`list_tool_events`) | Deleted cache rows | Dismissed content 30 days, source rows 120 (C.5) | S15 + fake-clock test |

**Checks that are not jobs:** `route_suggestion` (a unit test per kind, plus W1's S19); the **Tasks page boundary** (**S61**: no done/priority/reminder column; Copy writes no `tasks` row; 100%); the **tier policy** (W6 writes the tier cases for W2's **S21**: 200 scripted calls with forbidden tools, a forged actor and `--yes`; 0 forbidden fields, 0 writes but waiting proposals). W1's S17 tests every actor-tool-tier pair.

**Hand-off with W2.** `sync_source` (click, CLI or 2-hour timer) starts `job:source_sync`, which keeps message text in memory only and queues unfinished messages with `enqueue_ai_job(extract_items, ids)`. `extract_items` reads each text once through `get_candidate_text` (held up to 1 hour; lost on restart, so the next sync refetches) and writes only through `store_extracted_items`. "Sync finished" is the `job_end` row of `job:source_sync` in `tool_events`, read with `list_tool_events`; no separate event type (contracts section 4).

---

## 5. User touchpoints

### A normal day (term time)

- **Today screen (W1):** a "Course news" card from `today_cards_connections`: "CogSci 1: Midterm 2 on Thu Mar 11 — 'Midterm 2 will be held Thursday, March 11' — Accept / Edit / Dismiss". Accept shows the `save_exam` preview; Apply makes it real, with Undo. Logistics ("Section moved to Dwinelle 105") shows for 7 days.
- **Plan screen:** calendar events and the "To copy to your Tasks page" section.
- **Terminal (optional):** `bearplans suggestions accept 42` (W1's `inbox_accept`, then `Apply? [y/N]`), `bearplans copylist`.
- **Claude Code:** tests on `--profile demo`; a focus target it suggests waits in your inbox.

Sync runs every 2 hours while plugged in, plus Sync now [plan: connections-plan.md decision 8].

### A normal week (Sunday 6 PM review, from Dec 27)

Inside W5's review stepper on End Week:

1. **Step 1, Get Clear (W1):** suggestions sit beside captures and proposals; under 5 minutes.
2. **Step 2, Look back:** the `connections` section: "2 new exam dates, 3 deadlines in the next 7 days, 4 suggestions waiting, 2 lines not copied, sync OK".
3. **Step 7, Next week:** W6's panel (`review_step_copy`) shows new lines: **Copy all**, paste into your Tasks page. A health line reads "bCourses OK, Gmail OK" or shows "Reconnect Gmail".

### Exam week

- **Weeks before:** the accepted exam date lets W3 plan extra reviews.
- **Exam watch (rules):** inside `get_exam_window`, **that course's** announcements sync hourly while plugged in; its `logistics` and `exam_scope` items are pinned on Today ("Midterm room changed to Wheeler 150").
- **Calendar:** W5's capacity bar counts the exam event as busy.
- **Copy list and Claude Code:** unchanged; Claude Code cannot see the exam.

---

## 6. Interfaces

### 6.1 Interfaces offered (registry-ready; kinds and actors as contracts section 2)

| Tool | Kind (R/W) | Actors | Tier | Apply? |
|---|---|---|---|---|
| `get_source_status` (agents: names, counts, codes) | R | ui, cli, local_model, agent, job | A | No |
| `get_agent_profile` (caller's name, tier, allowed tools and fields) | R | ui, cli, agent | A | No |
| `list_source_suggestions`, `get_source_suggestion` (untrusted fields marked), `get_copy_list` | R | ui, cli, local_model | - | No |
| `get_calendar_events`, `get_calendar_busy_minutes` | R | ui, cli, local_model, job | - | No |
| `get_candidate_text` (memory only) | R | job | - | No |
| `add_to_copy_list` | P (W) | ui, cli, local_model | - | Yes (a ui click acts with receipt) |
| `mark_copy_list_items`, `copy_bcourses_assignment`, `purge_source` (typed confirm) | U (W) | ui, cli | - | No |
| `sync_source` | U (W) | ui, cli, job | - | No |
| `edit_source_allowlist` | U (W) | ui | - | No |
| `store_extracted_items` (only `source_suggestions` + `inbox_post`) | D (W) | job | - | No |
| `week_facts_connections`, `today_cards_connections`, `review_step_copy` | Prov | ui, cli, job | - | No |

**Notes.** `job` on `get_candidate_text` and `store_extracted_items` means `job:extract_items` only; on `sync_source`, the timer job; on calendar reads, W4's and W5's jobs. `get_agent_profile` reads the token and W1 settings inside the service (a domain call, so agents get no settings tool). `route_suggestion` is internal, not in the registry. Adapters act as `connector:<source>` only through `inbox_post`. W6's `tool_events` actors: `connector:bcourses|gmail|slack|gcal` and its four `job:` names.

**Names others must use:** `week_facts_connections`, `review_step_copy`, `get_calendar_busy_minutes` (W5); `add_to_copy_list` with origin `shutdown`, `review_triage` or `capture` (W5, W1); `today_cards_connections` (W1); `get_calendar_events` (W4); `list_source_suggestions` (W2 specialists).

**Week facts (`connections` section, contracts Fact shape), all counts:** `connections.new_exam_dates`, `connections.deadlines_next_7_days`, `connections.suggestions_waiting`, `connections.copy_lines_not_copied`, `connections.sources_failing` ("sync health"). No source connected → `not_available`, never zero.

### 6.2 Interfaces needed

| From | What (spine names) | Why |
|---|---|---|
| W1 | `inbox_post(envelope)`; `inbox_accept` calling `route_suggestion`; `inbox_dismiss`, `inbox_snooze`; W6's kinds and `agent_proposal`; `changed` on re-post | One status, one path |
| W1 | Tier column; `tool_events` phases `job_end`, `accept`, `dismiss`; `list_tool_events`; `create_task`; `agent.*` settings; Today pinning; S17, S19 | Spine, retention, tiers |
| W2 | Runner and JobSpecs; `enqueue_ai_job`; Ollama wrapper with no `tools` key; harness for S9-S15, S60, S61; `get_ai_status` (eval scores) | Extraction, evals |
| W2 | Agent token (name, tier); gateway applying W6's tiers and field allowlist; tier-filtered MCP server; S21; CLI groups `sources`, `suggestions`, `copylist`; `--profile demo` | Agent boundary |
| W3 | `save_exam`, `set_exam_topics`, `create_study_source` (P); `list_exams`, `get_exam_window` (R) | Study destinations, exam watch |
| W4 | `create_habit` (P) | `habit_hint` |
| W5 | `get_week_facts` calling `week_facts_connections`; step 7 slot for `review_step_copy` | Sunday review |

---

## 7. Plan

1 focused day = 4 to 5 hours; estimates are doubled gut guesses (Phase C ones from the connections plan [plan: connections-plan.md 6.0]). Each migration adds a gate row; no new build while more than three user gates are open [repo: `AGENTS.md`], and six were open on 2026-12-18 [repo: `docs/GATES.md`].

### W6-M0 Boundary cleanup of today's connections (4 to 6 days, January 2027)

Depends on: no other workstream; open user gates at three or fewer.

- [ ] Migration `copy_list_items` (columns as 3.4) + gate row.
- [ ] `backend/domain/copy_list.py`: add, mark copied, hide, expire, `render_text()`.
- [ ] bCourses list: "Copy to Tasks page" as main action; due-date change adds a "changed" line.
- [ ] Rename calendar "Add as task" to "Focus on this" (label only).
- [ ] Settings note recommending the Google Tasks pause.
- [ ] Spec for the Plan screen's copy list section with Copy all.

Done when: tests show (1) Copy on an assignment makes exactly one `copy_list_items` row and zero `tasks` rows; (2) no column named like done/complete/priority/remind exists in `copy_list_items`; (3) `render_text()` matches a golden file; (4) a fake-clock test hides a line 7 days after its date; (5) a label test shows "Focus on this".

### W6-M1 Access spike = C.0 (2 to 3 days)

Depends on: nothing (any time).

- [ ] Run C.0 as written [plan: connections-plan.md C.0], plus count exam events in followed calendars.

Done when: the C.0 review file has its yes/no answers and counts, plus "exam events found in followed calendars: N".

### W6-M2 Source cache and inbox wiring = C.1 restated (7 to 9 days)

Depends on: AI/CLI Phase 2; W1-M3 (proposals); W1-M6 (`inbox_items`, `inbox_post`).

- [ ] Migration (next free number, 0029 or later; 0028 is study cards on the Dec 18 branch; updated Dec 19 to match the Dec 18 code) `source_messages`, `source_suggestions` (no status column), `source_allowlist` + gate row. C.1's `suggestions` table is not built.
- [ ] bCourses `announcements()` and rules extractor v1 (as C.1) inside `job:source_sync`.
- [ ] `inbox_post` with the 3.2 envelope per new suggestion; store the returned `inbox_item_id`.
- [ ] Drop C.1's `GET /api/suggestions`, `POST /api/suggestions/{id}/dismiss` and `dismiss()`; UI and CLI use W1's inbox routes.
- [ ] Routing table (3.3) as a code constant.

Done when: fake-Canvas tests show (1) "Midterm 2 is on Thursday, March 11" makes exactly one `exam_date` row in `source_suggestions` (2027-03-11, right course) and one `inbox_items` row; (2) re-syncing duplicates neither; (3) an edited announcement adds a revision shown `changed`; an accepted row is unchanged; (4) every text column in `source_messages` and `source_suggestions` is ≤ 300 characters; (5) the all-table diff after a sync shows only `source_messages`, `source_suggestions`, `inbox_items` (W1) and `tool_events` changed; (6) a schema test finds no status column in `source_suggestions`; (7) a 30-announcement backfill posts one bundle per course, and a day's 21st item is not posted; (8) the routing test covers all 8 kinds.

### W6-M3 Quarantined extraction = C.2 restated (5 to 7 days)

Depends on: W6-M2; W2-M2 (runner), W2-M3 (structured output), W2-M6 (harness).

- [ ] As C.2 [plan: connections-plan.md C.2], with `get_candidate_text` as only input and `store_extracted_items` as only sink.
- [ ] Code check (updated Dec 19 to match the Dec 18 code): `extract_items` output must pass `backend/domain/source_proof.py` (`prove_suggestions`: whole-line quote match, five fields only) before `store_extracted_items`; it exists on the Dec 18 branch, offline and not wired in.
- [ ] Restate S12: allowed changes are the four tables of W6-M2; status is read from `inbox_items`, never `source_suggestions`.

Done when: S9 to S14 pass 3 of 3 with `qwen3:8b` (review file with digest); a test proves the Ollama request has no `tools` key; `job:extract_items` calling any write tool but `store_extracted_items` is denied.

### W6-M4 Exam detector, week facts, busy minutes (3 to 4 days)

Depends on: W6-M2; W5-M1 (Fact shape).

- [ ] `job:calendar_exam_scan` rules over events and assignment titles; build S60.
- [ ] `week_facts_connections(week)` with the five keys of 6.1.
- [ ] `get_calendar_busy_minutes(day)` for W5-M4.

Done when: S60 passes (precision ≥ 95%, recall ≥ 90%, 0 from unfollowed calendars); a fixture week returns the five expected values and `not_available` with no source; busy minutes for a fixture day equal the hand-computed value.

### W6-M5 Gmail one label = C.3 (6 to 8 days)

Depends on: W6-M1 result (if Berkeley blocks Gmail, skip and rely on bCourses); W6-M3.

- [ ] As C.3 [plan: connections-plan.md C.3], posting through `inbox_post`.

Done when: C.3's fake-Gmail tests pass, restated as W6-M2 tests (5) and (6), and one live check printed counts only.

### W6-M6 Destinations and Course news card = C.4 restated (4 to 6 days)

Depends on: W1-M6 inbox screen; W3-M3 (`save_exam`, `set_exam_topics`) and W3-M5 (`create_study_source`), with 3.3 fallbacks until then.

- [ ] `route_suggestion` per destination; C.4's `POST /api/suggestions/{id}/propose` is not built.
- [ ] `today_cards_connections`: Course news, logistics pinning, exam watch.
- [ ] Plain-text rendering test (no `<img>`, no Markdown links).

Done when: `inbox_accept` → proposal → Apply creates exactly one record per destination and Undo removes it; `inbox_dismiss` changes only the `inbox_items` row (plus one `tool_events` row); a fake-clock test shows hourly sync only for the exam course inside the window; one real week's inbox step took under 5 minutes (timed).

### W6-M7 CLI, registry rows, retention = C.5 (2 to 3 days)

Depends on: AI/CLI Phase 1; W1-M1 (registry fields); W6-M2.

- [ ] Registry rows from 6.1; CLI as C.5, with `suggestions accept|dismiss` calling W1's tools; `bearplans copylist --copy`.
- [ ] `job:source_retention`; build S61.

Done when: C.5's CLI tests pass; a fake-clock test shows dismissed content gone after 30 days and source rows after 120; `purge --source gmail` leaves zero rows for that provider; S61 passes 100%.

### W6-M8 Agent tiers (4 to 6 days)

Depends on: AI/CLI Phase 4.1 and 4.2; W2 agent token and `--profile demo`; W1-M1 tier column; W2-M8 if MCP is chosen.

- [ ] `backend/domain/agent_policy.py`: tier values and per-tool field allowlist.
- [ ] Gateway hook (with W2) applying the policy to every agent call.
- [ ] Deny rules for Claude Code in `docs/AGENT_GUIDE.md` ("second layer only").
- [ ] Write the S21 tier cases.

Done when: S21 passes 100%; a CLI or MCP contract test lists exactly the Tier A tools; a recorded Claude Code session shows `bearplans proposals apply` refused by the service with the deny rule removed.

### Optional and totals

- **W6-M9 Slack** = C.6 (5 to 8 days), only with admin approval. **W6-M10 MCP client spike** = C.7 (3 to 5 days).
- Core W6-M0 to W6-M8: **37 to 52 days**; with W6-M9 and W6-M10: 45 to 65.
- Order: W6-M0 in January (once gates allow), W6-M1 any time, W6-M2 to W6-M7 after AI/CLI Phase 2, W6-M8 with Phase 4. At about 2 focused days a week, that is summer 2027 [inferred].

---

## 8. Measurement

| Metric | Formula | Source | Target | Success vs failure |
|---|---|---|---|---|
| Acceptance rate | accepted ÷ (accepted + dismissed), per week | `inbox_items`, producer `connector:*` | ≥ 60% from week 4 | Below 30%: noise; tighten rules. Under 3 accepted a week for 4 weeks: pause Gmail (connections plan stop rule) |
| Wrong-date rate | accepted items whose date you edited ÷ accepted dated items | `proposals` vs `source_suggestions.resolved_date` | ≤ 5% | Above: move date forms to rules |
| Exam coverage | exams from a suggestion ≥ 14 days ahead ÷ all exams | W3 `list_exams` + `source_suggestions` | ≥ 80% per term | Low: check sources |
| Copy follow-through | lines `copied` ÷ lines created (minus expired-unseen) | `copy_list_items` | ≥ 70% | Below 40% after a month: drop the copy list |
| Review time | minutes for Sunday inbox step + Copy all | W5 review timing | ≤ 5 | Above 10: stricter rules |
| Agent boundary leaks | forbidden fields returned to `agent:*` | S21, `tool_events` phase `denied` | 0 | Any leak: stop agent access |

---

## 9. Limitations, risks and opportunities

### Limitations and risks

| # | Limitation or risk | Mitigation |
|---|---|---|
| 1 | **Double work:** you still paste deadlines by hand | One Copy all on Sunday; drop the list if follow-through stays under 40% |
| 2 | **Berkeley may block Gmail API access** [plan: connections-plan.md limitation 5; unverified] | bCourses and the exam detector need no Gmail |
| 3 | **Weekly Google re-sign-in** if the Cloud project is in "Testing" [plan: connections-plan.md 2.1; unverified] | W6-M1 checks; step 7 shows Reconnect |
| 4 | **Claude Code is a cloud tool:** what it reads leaves the laptop | Tier A shows no stored personal data; Tier B off |
| 5 | **Claude Code permission patterns are fragile** [web: https://code.claude.com/docs/en/permissions] | Token + service allowlist is the real wall; tested with deny rule removed |
| 6 | **Small-model date errors** | Code owns dates; "date unclear" instead of guessing; S10 |
| 7 | **Prompt injection in course mail** [plan: connections-plan.md 4.2] | No tools during extraction; links removed; S11 |
| 8 | **Depends on W1 and W3; six open gates block builds** | 3.3 fallbacks; W6-M0 needs neither; clear gates first |
| 9 | **Exam-rule false positives** ("Exam review" on a club calendar) | Followed calendars and course codes only; S60 |
| 10 | **Workload:** 37 to 52 days beside classes and an internship search | W6-M0 is useful alone; the rest waits for summer |

### Opportunities

1. **Exams never surprise you.** Dates from announcements, assignments or calendars reach W3's scheduler weeks early.
2. **A calm Sunday.** One 5-minute step replaces scanning course emails.
3. **Internship portfolio.** Local extraction from untrusted email with injection evals, plus a tiered agent boundary, is work with numbers (S9, S11, S21) for AI engineering and consulting roles [inferred].
4. **A safer pair programmer.** Claude Code tests real flows on the demo database, without your data.
5. **Community reuse.** "Read only, suggest, never act" could serve a student club [inferred].

---

## 10. Open decisions for Samuel

| # | Decision | Recommendation |
|---|---|---|
| 1 | Main button on bCourses assignments | "Copy to Tasks page"; "Focus target" second |
| 2 | Google Tasks sync | Pause now; decide on removal after one month |
| 3 | Agent tier for Claude Code | Tier A; Tier B off unless you reopen "data stays on the laptop"; mail-derived data in no tier |
| 4 | Exam detector on calendars and assignment titles | Yes, rules only, followed calendars and courses |
| 5 | Exam watch (hourly sync for the exam course, E-7 to exam day) | Yes, only while plugged in |
| 6 | Copy-list expiry | 7 days after the date; 30 days if undated |
| 7 | Where deadlines go by default | Copy list; focus target only on Edit, for study work |
| 8 | Start W6-M0 in January | Yes, once the gate count allows |
| 9 | Slack | Skip unless a workspace has real deadlines and an admin approves |

---

## 11. Sources

**Repository** (`src/Episteme_Bearplan/`, read only): files cited inline; migrations 0016 to 0023 (latest 0027); `BearPlans_Build_Plan.md` section 9 (adapters, MCP only behind an adapter).

**Plans:** connections-plan.md sections 4 to 9; local-ai-cli-plan.md sections 3, 4, Phase 4; `01-contracts.md`; W1, W2, W3, W5 milestone names.

**Web (opened 2026-12-18):** [web: https://code.claude.com/docs/en/permissions] Bash argument patterns fragile.

**Inferred:** routing, envelope values, exam watch, expiry periods, efforts for W6-M0, -M4, -M6, -M8, metric targets, S60 and S61 thresholds, the 1-hour text hold, timing.

**Not verified:** Berkeley's Gmail API policy; your Cloud project's publishing status; whether your calendars hold exam events.
