# Chat sees Track, Inbox and Study — implementation plan

> **For agentic workers:** execute natively with superpowers:executing-plans. The user
> commits; stage files only.

**Goal:** Answer Track questions correctly and let chat work with Inbox and Study.

**Architecture:** One recogniser module per page runs before the router and returns a
`Found` value or None. Proposals for the new kinds go through `apply_action`, which hands
them to `assistant_pages.apply_page_action`; that calls `inbox.create_item`,
`inbox.decide_item` or `StudyService.create` with the operation ID, so replay is theirs.

**Tech Stack:** Python/FastAPI/SQLite, React/TypeScript, pytest, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-22-chat-track-inbox-study-design.md`

## Global constraints

- No migration, no new dependency, no model call for these messages.
- The model never writes; every change except a rating waits for Apply.
- User wording in replies; no internal names. No shortcut hints.

## Review focus

- A task whose title contains "inbox", "card" or "track": existing task commands win.
- "What am I working on Friday / today?" stays a plan or time question.
- An item changed or decided between the card and Apply: refused, nothing changed.
- "Make it a task" after a list of several, or with no earlier item: asks, never guesses.
- A lost response when rating or applying: the retry reuses the same ID.

### Task 1: Track answers
Files: create `backend/domain/assistant_track.py`, `tests/test_assistant_track.py`; modify
`assistant.py`, `routes/assistant.py`, `App.tsx`, `Countdown.tsx`, `Assistant.tsx`, `api.ts`.
Produces `track_answer(db, timer, message, selected) -> Direct | None`; request field
`tracking: str | None`.
- [x] Tests: 13 measured wordings in running, paused, review, picked and empty states; look-alikes return None.
- [x] Implement, call before the router, send the picked task from the page.

### Task 2: Inbox in chat
Files: create `backend/domain/assistant_inbox.py`, `backend/domain/assistant_pages.py`,
`tests/test_assistant_inbox.py`; modify `inbox.py` (`preview_decision`), `assistant_actions.py`,
`assistant.py`, `routes/assistant.py`.
Produces `Focus(area, ids)`, `Found(answer, kind, proposal, focus, tasks, sources, quiz)`,
`inbox_reply(db, message, focus, tasks, today) -> Found | None`; kinds `inbox_save`,
`inbox_task`, `inbox_defer`, `inbox_dismiss`, `inbox_park`, `inbox_reopen`; reply and request field `focus`.
- [x] Tests: list, each change, references, look-alikes, stale item, replay, nothing saved before Apply.
- [x] Implement.

### Task 3: Study in chat
Files: create `backend/domain/assistant_study.py`, `frontend/src/AssistantQuiz.tsx`, tests for both;
modify `assistant.py`, `Assistant.tsx`, `assistantActionPresentation.ts`.
Produces `study_reply(db, message) -> Found | None`; kind `study_create`; reply field `quiz: true`.
- [x] Tests: create formats, find without answers, quiz start, nothing due; reveal, rate, next, retry.
- [x] Implement.

### Task 4: Verify and record
- [x] Full backend, frontend, typecheck, build and affected browser tests; real qwen3:8b wordings and the 30-case evaluation.
- [x] Try all three in the app on made-up data; update PROGRESS, COMPLETED, GATES and LOCAL_ASSISTANT.
