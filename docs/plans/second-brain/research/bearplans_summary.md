# BearPlans today (from the public repo samueldotrung03/Episteme_Bearplan, read 2026-12-18)
Owner: Samuel, UC Berkeley Cognitive Science major / Data Science minor, solo developer. Goal: turn BearPlans into his "second brain": one app that tracks todos and plans, supports studying, and gamifies it all to keep motivation up. He wants it to run on local AI (Qwen3 4B and 8B via Ollama).

Stack: local-first laptop app. Python service (SQLite, 27 migrations, ~1,260 backend tests) + React/TypeScript interface ("liquid glass" design), Electron desktop wrapper, a browser extension. Data stays on the laptop; backups are local.

Screens (main nav): Feed, Plan (Today / Week), Track, Projects, Stats, Assistant, Settings.

Features built:
- Projects > tasks > one level of subtasks. Task fields: title, notes (max 2000 chars), date-only deadline, estimate in minutes, completion. Parent completion derives from children.
- Weekly planning: Monday-Sunday board, planned dates and planned times, drag to move, End Week freezes an immutable snapshot, reviewed carryover of unfinished work into next week.
- Track: countdown focus timer (1-180 min) on a task, very careful recovery (sleep pauses, crashes become "Needs review"), saved active intervals.
- Gamification: each countdown grows a tree (seedling/sapling/mature); a forest view; coins (1 per confirmed focus minute); tree shop (Birch 30, Oak 60, Cherry 120 coins, cosmetic); daily streak = 1 hour confirmed focus per day, last 7 days shown, no penalty.
- Stats: focus time by date, project and task; completion counts; estimate vs actual; saved-session corrections with audit trail.
- Local assistant (Ollama, qwen3:4b / qwen3:8b): read-only questions about plans and saved time, plus proposed changes (create/edit/plan/complete tasks, timer control, carry over last week) shown as a card that the user must Apply; Undo available. Dates parsed by code, not the model.
- Connections: bCourses (Canvas) read-only assignments become tasks only after review; Google Calendar events read into Plan, timed plans published to a BearPlans calendar; Google Tasks two-way sync.
- Job application helper: applicant profile, saved answers, extension drafts answers with the local model.

Not present today (gaps for a "second brain"): no knowledge notes or linked notes beyond short task notes; no capture inbox for loose thoughts; no study objects (flashcards, quizzes, spaced repetition, retrieval practice); no recurring tasks or habits; no goals/values layer above projects; no reflection or journaling, no structured weekly review beyond closing the week; no mood/energy/sleep signals; gamification rewards only focus minutes (not learning, completion quality or wellbeing); no semantic search over personal material; larger AI replans not started.
