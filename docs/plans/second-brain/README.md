# BearPlans as a second brain: research and design

## How the original milestones map to the new roadmap

This crosswalk maps design intent, never completion. Reuse verified behavior before adding code. The original research scores and cost estimates remain historical.

| Original milestones | Current destination and changes |
| --- | --- |
| W1 M1–M9 | R0 inventories permissions. R1 delivers internal capture, triage and Today. R2–R3 add evidence and R6 opportunities. Keep existing stateless Assistant proposals. A global shortcut, new receipt store or model guessing needs separate scope. |
| W2 M1–M8 | R0 checks offline fallback. R2–R3 use constrained parsing, local evaluation and scoped jobs only as needed. R5 adds reviewed study drafts and R7 fact-based explanations. Defer MCP, broader CLI and model replacement. |
| W3 M0–M7 | R0 verifies S1 against migration 0028. R2 brings course facts and exam dates forward. R5 extends manual review into recall, mistakes, selected sources and exam practice. Defer scheduler tuning and optional suspension. |
| W4 M0–M9 | R0 preserves distinct chain and legacy statistics. R1 adds resume context, R4 voluntary budgets, R7 corrected facts. Keep Hide rewards. Defer new coin rules, habit detection and additional gamification. |
| W5 M0–M7 | Keep the manual Sunday baseline. R1 gives one next action. R2 brings busy time forward. R4 adds calibration, capacity and safe replanning. R7 integrates facts and reflection. Retain prior prerequisites for optional shutdown automation. |
| W6 M0–M8 | R0 verifies boundaries. R2–R3 extend synthetic source work to scoped intake, two independent mailbox contexts, retention and consent. R6 uses linked sources. Replace the copy-list destination with W1 internal review. Defer outside agent privileges. |

## Earlier research index

Research and design documents from December 18-19, 2026 for turning BearPlans into a "second brain" for studying, focus and habits, with local Qwen3 models and a `bearplans` CLI as assistants. These are plans: the code they led to is listed under Status. The December 21 [master plan](../../../BearPlans_Build_Plan.md) supersedes the separate Tasks page. Todos belong in BearPlans. Use the [roadmap](../../../BearPlans_Dated_Roadmap.md) for delivery order and the [orchestrator runbook](../executive-assistant/ORCHESTRATOR.md) for assignments.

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
