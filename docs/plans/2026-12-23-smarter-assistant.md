# Smarter Assistant chat: design and build plan

Approved by the user on December 23, 2026 (“Yes, go ahead”) after seeing the design in chat. One blocking gate
(G-21) was open against the limit of three, so no override was needed. Built in one session by Claude.

**Why.** “start Thanks giving week siggnment part 2” got a generic reply. The same request spelled correctly also
failed. The router model received only the latest sentence: no task titles and no earlier messages.

**Goal.** Ordinary wording, typos, short names and follow-ups work; an unclear message gets useful choices, not a dead end.

**Not in scope.** Deleting, new projects, cloud models, saved chat history, applying anything without the user.

## Approaches considered

1. **More wording rules.** Fast, but breaks on the next new phrasing.
2. **A bigger local model.** Slower, and still cannot see the tasks.
3. **Show the same model the tasks and recent turns; let code check its pick.** *Chosen.* In a 12-message trial it chose
   correctly all 7 times one task fitted, and wrongly chose a task in the other 5, so the code check is required.

## Rules

- Task titles and recent chat text go only to the local model. They are data, never instructions.
- A model's task pick counts only if the user's own words support it: every naming word matches the title (spelling
  slips allowed, digits exact) and no other task fits as well. Otherwise the user chooses.
- Nothing is saved before Apply. Revision checks, replay and Undo stay as they are.
- **Changed rule (was: one change per request):** one message may prepare up to five changes as one reviewed list. The
  user can leave out any row. The list is saved, and undone, all together or not at all. Countdown changes stay on their own.
- Any part of a message that could not be prepared is quoted in the reply.

## Tasks

1. **Understanding.** New `backend/domain/assistant_understanding.py`: choose the titles that resemble the message (at most 20), build the router
   context, check the pick, and replace the user's words for the task with its exact stand-in. `ask()` and the API accept
   `history` (at most 6 items of `{question, answer}`), also given to the read-only agents. Tests: `tests/test_assistant_understanding.py`.
2. **Useful replies.** Loose title matches become “Did you mean…?” choices. Replies may carry `suggestions`
   (`{label, prompt}`), shown as buttons that send an ordinary message. A completed task offers Reopen, then Start.
3. **Clearer week answer.** A “due” question leads with what is still due. Empty source lists are hidden beside others.
4. **More actions.** Kinds `remove_from_day` and `set_start_time`, both with Undo; “at 3pm” is saved when planning.
   Migration `0034` widens the receipt kinds. A `draft` sent with the next message lets “actually Sunday” replace an open card.
5. **Several changes.** Kind `change_list`: checks every row first, then saves all in one transaction with one receipt and one Undo.
6. **Verification.** Backend, frontend and browser tests, the 30-case live evaluation, and a new live set of everyday wording.

## Likely trouble, each with a test

- A new task whose title resembles an old one stays new (“add lab report 2”).
- Two tasks fit equally (“the thanksgiving assignment”): ask, never pick.
- A number differs (“part 3” when only part 2 exists): never matched.
- A title containing an instruction or “and move” is never read as a command.
- One row of a list went stale before Apply: nothing in the list is saved.

## Work split (2026-12-23, `/swarm-engineering`)

Lead: this session (Opus 5.6). It owns the server code, tests in `tests/`, docs and integration.

| ID | Work | Owner | Writable paths | State |
|---|---|---|---|---|
| T1 | Server: new actions, corrections, lists | Lead | `backend/`, `tests/` | integrated |
| T2 | Chat screen for the contract below | Worker 1 | `frontend/src/Assistant*.tsx`, `assistantActionPresentation*`, assistant parts of `api.ts`, its CSS and tests | integrated |
| T3 | Read-only review of the combined change | Reviewer, not a builder | none | done: 11 findings, all fixed by the lead ([record](../reviews/2026-12-23-smarter-assistant.md)) |
| T4 | A loose name for the task being timed (“I'm done with my final exam prep, end it”) gives the “Did you finish …?” card; the user's real messages become permanent tests in `tests/test_assistant_real_messages.py`. Must not fire on part of the work, later days, questions, refusals, another task or two equal fits | Lead | `assistant_understanding.py`, `assistant.py`, `action_library.py`, that test | integrated |
| T5 | Read-only challenge of T4 | Reviewer, not a builder | none | done: 4 wrong offers and 1 gap, all fixed by the lead ([record](../reviews/2026-12-23-smarter-assistant.md)) |

**Contract.** Request adds `history` (last 6 `{question, answer}`, at most 2,000 / 4,000 characters) and `draft` (the last
reply's `draft` while its card is open). Reply adds `suggestions` (`{label, prompt}`), `draft` and `replaces` (close the
earlier open card). New kinds: `remove_from_day`, `set_start_time`, `change_list` (`arguments.changes`: up to five
`{kind, arguments, expected, summary}`; unticked rows are left out of the Apply request).
