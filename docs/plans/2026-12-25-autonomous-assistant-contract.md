# Autonomous Assistant: contract between the build parts

Owner: the lead. Builders read this file and do not edit it. If a shape must change, stop and tell the lead.
Design and reasons: [2026-12-25-autonomous-assistant.md](2026-12-25-autonomous-assistant.md).
Base commit for all parts: `120c45b`. Decisions: suggested titles allowed (goal C), goal cards up to 20 rows,
a task with no estimate counts as 30 minutes.

Shared rules for every part: nothing is written to tasks, plans or projects before Apply. No delete kind.
No new migration. No change to the router, its prompt, `INTENTS`, `Route` or `PROMPT_VERSION`. Normal lists keep
`MAX_LISTED = 5`. Receipt kind for a goal card stays `change_list`.

## P1 · `backend/domain/assistant_planner.py` (pure code, no model, no writes)

```python
DEFAULT_MINUTES = 30      # a task with no estimate
GOAL_ROWS = 20            # most rows on one goal card

@dataclass(frozen=True)
class PlacementFact:
    placement_id: str; task_id: str; day: date; start_time: str | None
    revision: int; week_open: bool

@dataclass(frozen=True)
class TaskFact:
    task_id: str; title: str; project_id: str; project_name: str; revision: int
    deadline: date | None                 # the task's own
    effective_deadline: date | None       # earliest of the task and its ancestors
    deadline_from: str | None             # ancestor title when the effective deadline is inherited
    estimate_minutes: int | None
    minutes: int                          # estimate_minutes or DEFAULT_MINUTES
    placements: tuple[PlacementFact, ...] # open placements, any day
    parked: bool                          # parked or snoozed in the Day plan: never scheduled

@dataclass(frozen=True)
class DayFact:
    day: date; free_minutes: int          # free time left after fixed blocks, calendar busy time, protected time and work already planned that day

@dataclass(frozen=True)
class Facts:
    today: date; days: tuple[DayFact, ...]            # today..end, in order
    tasks: tuple[TaskFact, ...]                        # open LEAF tasks only (optionally one project)
    missed: tuple[PlacementFact, ...]                  # day in [missed_from, today), task not done, leaf
    project_id: str | None; project_name: str | None
    existing_titles: tuple[str, ...]                   # every task title in that project, when project_id is given

def facts(db, today: date, *, end: date, free_minutes_on: Callable[[date], int],
          project_id: str | None = None, missed_from: date | None = None) -> Facts

@dataclass(frozen=True)
class Item:                                # one thing to place
    key: str                               # task_id, or "new:<n>" for a suggested task
    title: str; minutes: int; no_estimate: bool
    deadline: date | None                  # effective deadline
    deadline_from: str | None
    placement_id: str | None               # set = move this placement (open week only)
    suggested: bool = False                # title written by the model

@dataclass(frozen=True)
class Row:
    item: Item; day: date; late: bool      # late = day is after the deadline ("Already late")

@dataclass(frozen=True)
class Left:
    item: Item; reason: str                # "did_not_fit" | "fixed_time" | "longer_than_a_day" | "second_missed_day"

@dataclass(frozen=True)
class Draft:
    rows: tuple[Row, ...]; left: tuple[Left, ...]

def schedule(items: Sequence[Item], days: Sequence[DayFact], today: date, *, keep_order: bool = False) -> Draft
# Order: earliest deadline first (None last), then title; keep_order=True keeps the given order (goal C).
# A row's day is the first day >= today with room, on or before the deadline. An item already past its deadline,
# or with no room before it, goes on the first day with room at all and gets late=True. No room in any day: Left.
# At most GOAL_ROWS rows; the rest are Left("did_not_fit"). One row per key.

def check(draft: Draft, facts: Facts, today: date, *, kinds: frozenset[str], known_ids: frozenset[str]) -> list[str]
# Written without calling schedule(). Returns plain sentences, empty when the draft is sound. Rules:
# every day >= today; a row past its deadline has late=True; minutes added to a day <= that day's free_minutes;
# len(rows) <= GOAL_ROWS; one row per key; every non-"new:" key and every placement_id is in known_ids;
# suggested titles: 1-200 characters, unique ignoring case and spaces, none already in facts.existing_titles.

def items_for_week(facts: Facts) -> list[Item]      # goal A: not parked, no placement on or after today, effective deadline <= last day, or overdue
def items_for_missed(facts: Facts) -> tuple[list[Item], list[Left]]   # goal B: one Item per task; timed placements and extra missed days go to Left
```

`free_minutes_on` is given by the caller. P1 also adds ONE public method to `DayPlanService` in
`backend/domain/dayplan.py`, without changing any existing line:
`def free_minutes(self, day: str) -> int`: the minutes left on `day` between the Day plan's default start and end after
fixed blocks, calendar busy time, protected time and skipped minutes, the same ingredients `_draft`'s `free_on` uses
for a day other than the planned one. `facts` then subtracts the minutes of open, untimed work already planned on that day.

## P2 · goal cards

New `backend/domain/assistant_cards.py`:

```python
CARD_MINUTES = 30                          # a card older than this is refused

class CardStore:                           # in memory, guarded by a lock
    def put(self, rows: list[dict], *, kinds: frozenset[str], today: date, notes: dict) -> str   # returns card_id (uuid4 text)
    def get(self, card_id: str) -> Card | None
    def discard(self, card_id: str) -> None

# Card: id, rows, kinds, today, notes, created (monotonic), operation_id (None until applied)
# A row is what propose_action returned for it: {"kind", "arguments", "expected", "summary"} plus
# "meta": {"day": "YYYY-MM-DD", "suggested": bool, "no_estimate": bool, "late": bool, "moved_from": "YYYY-MM-DD" | None}
```

`backend/domain/assistant_actions.py`:

- `_listed(changes, *, limit=MAX_LISTED, kinds=TASK_KINDS)`; `propose_list(db, proposals, *, limit=MAX_LISTED, kinds=TASK_KINDS)`.
  Defaults keep today's behaviour exactly.
- `apply_card(db, timer, store, card_id, rows, operation_id, *, today, recheck=None) -> dict`:
  unknown, expired or cancelled card → `InvalidInput("card", "This plan is no longer open. Ask again; nothing was changed.")`;
  `rows` must be a non-empty list of distinct indexes of the card; card made on an earlier day than `today`, or any kept row
  with a planned day before `today` → refused with "ask again"; `recheck(card, kept_rows)` (optional callable returning a list
  of sentences) non-empty → refused with the first sentence; a card already applied: the same `operation_id` returns the stored
  receipt (retry after a lost reply), another `operation_id` is refused; otherwise the kept rows are saved as one
  `change_list` (limit `GOAL_ROWS` = 20, kinds = the card's kinds) through the existing list code, in one transaction with one
  Undo receipt, and the card is marked applied. Returns the same receipt shape as `apply_action`.

`backend/routes/assistant.py`:

- `POST /api/assistant/cards/{card_id}/apply` body `{"rows": [int, ...], "operation_id": str}` → `apply_card(...)`
  with `store = request.app.state.assistant_cards`.
- `ChatRequest.goal: dict | None = None` (accepted and, for now, not passed on; P3 passes it to `ask`).

`backend/app.py`: one line, `app.state.assistant_cards = CardStore()`.

Undo uses the existing `POST /api/assistant/actions/{operation_id}/undo`.

## P3 · goal runs (after P1 and P2 are combined)

Chat reply for a goal card (other reply keys as today):

```json
{"goal": {"run": "<id>", "kind": "plan_week" | "catch_up" | "break_down"},
 "card": {"id": "<card_id>", "kind": "goal_card", "title": "Plan for Dec 25 – Dec 31",
          "rows": [{"index": 0, "summary": "...", "day": "2026-12-26", "suggested": false, "no_estimate": true,
                    "late": false, "moved_from": null, "project_name": "..."}],
          "notes": {"late": ["..."], "did_not_fit": ["..."], "left": ["..."], "google": true, "undo": "..." },
          "undoable": true},
 "answer": "Ready to review: 7 changes. Nothing has changed yet."}
```

Chat reply for a goal question: `{"goal": {"run": "<id>", "kind": "...", "asks": "project" | "days"}, "answer": "...",
"choices": [{"label": "...", "goal_answer": "..."}]}`. The page sends back `goal: {"run": "<id>", "answer": "..."}`,
or `goal: {"card": "<card_id>"}` while a card is open.

## P4 · the page

`frontend/src/api.ts` types for the shapes above; `AssistantPlanCard.tsx` renders `card`; Apply posts to
`/api/assistant/cards/{id}/apply` with the ticked `index` values and a new UUID; Undo is unchanged.
