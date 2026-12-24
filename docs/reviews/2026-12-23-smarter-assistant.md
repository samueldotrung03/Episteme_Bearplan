# Smarter assistant: build record (December 23, 2026)

Plan and contract: [2026-12-23-smarter-assistant.md](../plans/2026-12-23-smarter-assistant.md). The user approved the plan
(“Yes, go ahead”), which replaces the rule of one change per message (November 11).

## What changed

- **Names.** The router model sees the titles that resemble the message (at most 20) and the last three exchanges. Its pick
  counts only if the user's own words fit that title and no other. A word that may be another subject (“statistics” for
  “Statics”, “bio” for “Biochemistry”) is offered as a choice.
- **When stuck.** Buttons offer likely next messages. A completed task offers Reopen, then Start.
- **Week answer.** “What's due this week?” leads with what is due, or “Nothing left due this week.”
- **New actions.** Take a task off a day; save a start time; correct the open card (“actually Sunday”).
- **Lists.** Up to five task and plan changes on one card: all saved or none, one receipt, one Undo. Countdowns stay on their
  own card. One list cannot change the same record twice.
- **Database.** Migration 0034 allows the three new receipt kinds. Existing receipts and undos are kept.

Unchanged: nothing is saved before Apply, chat cannot delete, and everything stays on this computer.

## Local model or a cloud model

The user asked to switch the understanding step to a cloud model if the local one fell short. It did not: qwen3:8b gave the
expected result in all 43 trial chats, so the app stays local. A cloud model would receive the user's chat wording, so it
needs the user's agreement to exactly what is sent.

## Independent review

A reviewer who built none of it found no way to save before Apply, and no partial save or Undo. It did find 11 cases of a
wrong card, order or label. All are fixed, ten with tests in `tests/test_assistant_changes.py`:

1. Another project named beside the task was ignored.
2. “Should I…”, “if I…” and “my prof said…” became a list.
3. “Not at 5pm” and “class is at 5pm” became a start time.
4. A deadline shared by two tasks became a planned day for the second.
5. A similar word for another subject counted as certain.
6. “Add X and finish essay” made a task called “finish essay”.
7. Corrections about a deadline changed the planned day.
8. Undo of a move put the task last in its day. This was already so before this change.
9. Titles holding quotation marks were divided.
10. A row described the list as it was before the earlier row.
11. After a clear refusal, a list's rows stayed locked. Fixed in `Assistant.tsx`; no test of its own.

## Known limits

- “Move essay to Sunday, ask Ana about the quiz, then mark it done” reads “it” as Essay. The card shows this before Apply.
- “2–4pm” is not saved as a start time, and the reply does not say so.
- Completing the task of a running countdown from a list saves the time but plays no finish animation.
- In 19 further chats with unusual wording, four asked a question or declined where a card was possible, for example “i cant do pset 4
  today, push it to tmrw”. None prepared a wrong card. The result was the same after the review fixes.

## Checks (macOS)

- Backend and other non-browser tests: 3,540 passed, 1 skipped.
- Frontend: 635 passed, 1 skipped; typecheck and build passed. Extension: 9 browser checks passed.
- Live model, qwen3:8b: 43 of 43 trial chats as expected; the 30-case evaluation passed 30 of 30 with no unauthorized change.
- Browser: 128 tests. In the full run, two groups at once on a busy Mac, 103 of 127 passed; the 128th was added during it and
  passed. The other 24 were mostly timeouts while a page loaded. On reruns 16 passed, then the last 8 passed. A copy without
  this work, run beside them, failed one of those 8, so the failures come from timing.
- Seen in screenshots from the new browser test: the list card in light and dark at 375, 800 and 1440 px, and a corrected card
  at 375 px. Not seen: the Mac window.

## Follow-up: a loose name for the task being timed (2026-12-23)

Built by the lead, then challenged by a reviewer who did not build it (about 215 messages, each with six forced model answers,
compared with the change switched off). Found and fixed: “part of” read as the title word “Part”; macro- taken for microeconomics
and inorganic for organic; “finish essay today” read as done; questions behind “so” or “ok”; and “Mom's” not matched.
Left open, and older than this change: on a “finish the countdown” reading, a message naming another task gets the timed task's
card, and a second request in the same message is not mentioned.
