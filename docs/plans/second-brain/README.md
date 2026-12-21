# BearPlans as a second brain: research and design

Research and design documents from December 18-19, 2026 for turning BearPlans into a "second brain" for studying, focus and habits, with local Qwen3 models and a `bearplans` CLI as assistants. These are plans: the code they led to is listed under Status. Todos stay on the owner's separate Tasks page.

Start with the three main documents, in this order:

| Document | What it answers |
| --- | --- |
| [overview.md](overview.md) | Seven researched approaches (study layer, habits, rewards, planning calibration, weekly review, capture, local AI), scored against criteria set before the research, with a build order |
| [local-ai-cli-plan.md](local-ai-cli-plan.md) | How local Qwen3 8B/4B and the CLI become the assistant: Phases 0-6, tool registry, evals, limitations and opportunities, plus Phase C for bCourses, Gmail and Slack connections |
| [ai-system-design.md](ai-system-design.md) | How all the pieces work as one system: architecture, data flow, a day and a week with it, six workstreams with checkable milestones, review results, and 10 open decisions |

To use now: [sunday-review-script.md](sunday-review-script.md) is a 5-step weekly review that needs no build, for Sundays from December 27.

Supporting files:

- `design/`: the full system design. `00-brief.md` (brief and the 11 acceptance checks), `01-contracts.md` (one list of tool names, actors, data owners, jobs and agent tiers), `02-integration.md` (architecture, traced flows, build order, gaps and overlaps), `W1`-`W6` (one file per workstream), and `update-check-2026-12-19.md` (how the Dec 18 branch `review/dec18-atelier-rewards` maps to the design).
- `plans/`: the full working plans behind the plan document (`local-ai-cli-plan.md`, `connections-plan.md`).
- `research/`: `bearplans_summary.md` (the app as of Dec 15), `criteria.md` (scoring criteria), `findings/` (seven deep-research reports with sources) and `scores/` (independent evaluator verdicts).

Status: all six workstreams and the integration passed independent review. The design was updated on Dec 19 to match the Dec 18 branch (study tables `study_cards`/`study_reviews`/`study_operations`, next migration 0029). On Dec 21 the first slice of W4-M1 was built: a read-only daily streak (25 minutes of focus or one Study review, two free passes a week) at `GET /api/chain`, shown in Track's Streak details; see `docs/reviews/2026-12-21-daily-streak-chain.md`. Shared records (`docs/PROGRESS.md`, `docs/GATES.md`) are not changed here.
