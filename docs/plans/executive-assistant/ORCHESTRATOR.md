# BearPlans orchestrator runbook

Read this before dispatch. [Root rules](../../../AGENTS.md) and applicable lane guides govern access. [Master plan](../../../BearPlans_Build_Plan.md) sets product direction. [R0–R7](../../../BearPlans_Dated_Roadmap.md) supplies package IDs and dependencies. [Progress](../../PROGRESS.md) is the sole live assignment and handoff record. [Gates](../../GATES.md) controls starts. [Review contract](../../../BearPlans_Build_Review_Plan.md) controls exit.

## Standing instruction for every team

**Continue through integration, verification and repair until the entire authorized product scope is ready for the user to review.** A local pass, completed ticket, worker timeout, branch handoff or end of a wave is never the product stop condition. Do not ask the user to supervise routine transitions. Stay available for assigned repairs. Release idle sessions when useful and preserve their receipts so the coordinator can recall the owner. Never keep a worker polling or invent extra work.

At intake write the exact authorized scope and exclusions. For an authorized full roadmap build, R0–R6 are checkpoints and R7c is the final rehearsal. For one authorized increment, report only that increment as reviewable. Never silently shrink scope to make a check pass. This planning document launches no work, grants no account access and delegates no commits, merges or releases.

On a user stop, stop safely. On an actual safety, ownership, permission, dependency, capacity or budget limit, isolate the blocked item, pursue all independent authorized work and report **Blocked** when no safe progress remains. Record the smallest unblock action, preserved work and restart check. Never override a gate, bypass approval or claim completion to satisfy the continue rule.

## 1. Intake and claim

1. Read the required repository guidance, current handoff, reviews and gate rows. Inspect OS, worktrees, branches, HEAD, full staged and unstaged diffs and relevant untracked changes. Preserve all unrelated work. A pre-existing worktree is not a free worker.
2. Count and announce blocking User rows before **each new build**. Apply the root rule above three. Check each deferral's actual scope. No automatic extension of a prior override. Check live consent, permissions, approved tools, model selection, budget and host capacity separately.
3. Freeze the scope, base revision, candidate identity, integration owner, demo inputs, expected outputs, failing case and required checks before assignment. Agree on time, cost and retry limits. Reserve independent review and integration capacity. Hold new billable work if a hard limit cannot be enforced.
4. The sole main-folder writer serializes claims in the current work section of Progress. If the lead is elsewhere, send that writer the update. Never maintain a branch copy as a rival queue. Use one row per active ticket and move finished evidence to the existing review and Completed records.

| Ticket / attempt | State / updated | Owner / lane / tree | Base / contract / prerequisites | Exclusive paths / resources | Acceptance / budget | Candidate / evidence / blocker |
| --- | --- | --- | --- | --- | --- | --- |
| Template only | waiting | named owner | pinned inputs | exact files | check and limit | review link |

Move waiting → ready → active → review → integrated. Mark blocked with reason. Claim only after prerequisites pass and the main writer records the owner and attempt. Reject stale attempts. On interruption stop the old writer, inspect the actual diff, preserve it and increment the attempt before reassignment. If coordination state becomes unreliable, freeze claims and reconcile.

## 2. Route by dependency, then by lane

W1–W6 are six knowledge areas. The roadmap's first W owns the outcome. Supporting streams supply a narrow contract, fixture or follow-up ticket. **Use at most the repository's two concurrent agent lanes.** No six-way editing. Count running and starting agents, including coordination and review sessions. Serialize reviews or coordination when necessary. Never give two people the same checkout to edit.

| Physical owner | Sole write boundary during parallel work |
| --- | --- |
| Frontend · Claude, main folder on main | frontend/ including api.ts, browser tests, main-only shared records through one designated writer |
| Backend · Codex, ../Episteme_Bearplan-backend on its own slice branch | backend/, non-browser tests and shared fixtures, tools/, pyproject.toml and Python locks, backend slice review |
| Integration | One queue. User commits and merges unless explicitly delegated. Only main writer updates shared records and assigns gate IDs. |

One active slice per lane, separate environments, disposable data and free ports. One Figma writer total. Desktop, extension, root CLI or other unassigned paths require a resolved ownership plan before dispatch. Never infer write permission from a team card. Without a second worktree use the repository's single-agent path. No separate reviewer editing any lane.

- **Reserve shared files.** Name exact files, test fixtures, migration number, lockfiles and shared UI surfaces. Check the next migration on both bases. One owner serializes changes to any common module. If expanded scope overlaps, hand back the dependency and continue elsewhere.
- **Freeze interfaces.** Backend publishes method, route, version, request, response, error codes, replay and stale behavior plus synthetic examples in its uniquely named slice review. Frontend acknowledges the same version and consumes passing fixtures. Only the backend edits that review. Frontend records its evidence separately. Version changes invalidate affected fixtures and downstream checks.
- **Prove one path first.** Run the smallest success and failure journey serially. The lead reproduces both before expanding. Add a second lane only for independent work with stable inputs. Reduce parallel work if review, machine capacity or frequent conflict becomes the bottleneck.
- **Protect personal data.** Use synthetic profiles and non-existent secrets. No real inbox data, screenshots of personal records, transcripts, credentials, provider submissions, pushes or installations. Worktrees share machine access. Restrict host permissions where possible and disclose limitations.

## 3. Send only the assignment

Select **one** card. Send the ticket fields below, the specific roadmap row and acceptance example, applicable rules and the minimal versioned input. Keep mandatory repository reading. Omit unrelated workstreams, chats, raw personal data and other workers' drafts. Shared cross-team decisions go through the coordinator.

| Card | Request this output | Do not assign here |
| --- | --- | --- |
| [W1](teams/W1.md) | Task identity, Inbox decisions, opportunity lifecycle, Today | Provider polling or rank math |
| [W2](teams/W2.md) | Evidence-backed candidates and local fallback | Domain writes or external commands |
| [W3](teams/W3.md) | Course facts, study practice, preparation demand | Calendar allocation |
| [W4](teams/W4.md) | Confirmed focus, restart and resume context | Priority or passive tracking |
| [W5](teams/W5.md) | Feasibility, draft changes, placement safety | External calendar mutation |
| [W6](teams/W6.md) | Scoped evidence, refresh state and busy intervals | Destination writes |

### Copy into a worker assignment

```text
Ticket and attempt / authorized result / lane / worktree / base:
One roadmap row / one team card / required local guidance:
Prerequisite test result / contract version / synthetic fixture:
Exact writable paths and reserved resources / forbidden operations:
Observable success / failure / recovery / unchanged invariants:
Exact commands, expected outputs and manual checks:
Budget, deadline, retry limit, escalation recipient:
Return revision or exact diff, checks with actual results, skips, risks,
contract impact, evidence path and proposed gate without ID.
Repair within your lease until accepted. Report blockers promptly.
Never claim product readiness, take another ticket or edit a neighbor's files.
```

### Example sequence for R1a

After R0 and authorization, start with the existing offline capture path. Backend proves a lost-response retry creates one leaf. Record any required contract before frontend work. Frontend consumes the pinned example and tests a failed save with the draft retained. Integrate serially, reload and count one leaf in Today. If reload duplicates it, route the exact replay failure to backend. If the draft disappears, route the browser reproduction to frontend. Recheck both on the same candidate before releasing dependent work. In R2, the frontend can exercise a frozen syllabus fixture while backend verifies unrelated busy intervals only if files, dependencies and lane limits allow it.

## 4. Integrate, challenge and repeat

1. Require a receipt with ticket, attempt, base, revision or diff, changed paths, contract version, commands, expected and observed results, skips, limitations and evidence. Check it against the actual tree. Return out-of-scope or stale work for reconciliation without discarding edits.
2. Have an independent reader challenge the diff and negative cases. Where feasible, a separate behavior validator receives only criteria, clean runnable candidate and fixtures. Record any self-review, unavailable independence or missing runtime explicitly. Run these roles sequentially within lane limits.
3. Reproduce defects, assign a single responsible owner and rerun the failing case plus neighboring regressions. After two unsuccessful targeted attempts, change the hypothesis or isolate a smaller reproduction. Keep safe work moving within limits. Reopen every downstream check affected by changed contracts or bases.
4. Run full `python3 tools/check.py` on the branch before handoff. Queue one branch at a time. Obtain the authorized merge, rerun on main, then synchronize the other tree before further work. If a user merge is pending, mark integration blocked. Preserve receipts. Never use isolated branch checks as combined evidence.
5. Repeat until the [integrated review criteria](../../../BearPlans_Build_Review_Plan.md) pass. Give the user one review packet with the exact candidate, how to run the demonstration, expected observations, risks and remaining owner checks. Leave trial, release, account and hardware decisions to their respective gates.
