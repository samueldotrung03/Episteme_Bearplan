# Assistant: remember the last task mentioned

December 22, 2026. Built by Claude after the user's gate override “yes, built it” (six gates open, limit three).

## Scenario

“When is Lab report due?”, then “move it to Friday”: one card for Lab report, by exact ID. Nothing changes before Apply.

## How it works

- Each reply returns `recent`, at most five task IDs it was about. The window keeps them per chat and sends them back. Nothing is stored in the database or browser storage, and a remembered title is never sent to the model.
- One remembered task is used. Two to five are offered as choices for a change. None: the chat asks for the title.
- Every word must be understood (`assistant_memory.unread`). Anything left over means no card from memory.
- Naming another task replaces the memory, even when that request is refused. An answer written by the model, a longer list or an unconfirmed spelling clears it.
- Every existing check still applies. No migration, new action or prompt change.

These rules are Claude's proposed defaults; the user has not reviewed them one by one.

Also repaired: “add buy stamps” was refused; a task titled Flashcards could not be asked about; “mark essay done tomorrow” offered completion now; a note containing “rename it to X” also changed the title.

## Review

Two independent reviews tried to break it. The first found wrong targets after a refused message, ignored words and a late Apply replacing newer memory. The second found more unusual wordings and wrong cards from the “add buy stamps” repair. All were repaired except the gaps below. The second round of repairs was tested, including 63 new wordings over seven wrong guesses by the lead, but **not independently reviewed again**. Those wordings found one more fault, a task titled “it”, now fixed.

## Checks

All on macOS 26.6.2, final code:

- The steps of `tools/check.py`, run in parallel parts with its environment. Frontend 552 passed, 1 skipped; typecheck and build passed; backend 3,199 passed, 1 skipped; extension unit tests passed; extension browser 9 passed.
- Browser tests: 110. In the first run 102 passed and 8 failed, mostly on timeouts. The Mac's lid was closed and its log shows it sleeping during the run. On rerun 5 of the 8 passed; the Mac slept again. The last 3 then passed one at a time while it stayed awake. **There was no single uninterrupted run in which everything passed.**
- `tools/m5_evaluation.py --model qwen3:8b`: 30 of 30, no unauthorized changes, median 0.8 s, slowest 8.0 s.
- 39 live conversations with `qwen3:8b` before the “it” title fix: no change without Apply.

## Known gaps

- “Actually Sunday” does not correct an open card; say “move it to Sunday”.
- Two tasks with the same title in the same project have identical card text. The exact ID is still used, and the reply text tells them apart where it is shown.
- “Push it 2 days” asks for the day.
- Some real titles are refused when the model misroutes them, such as those starting with “the” or “my”; “add a task: …” avoids this.
- `action_library.py` is large and grew again.
