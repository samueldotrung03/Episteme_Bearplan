# ChatGPT and Claude connector: build record

December 23, 2026 · Claude · [design](../superpowers/specs/2026-12-23-chatgpt-claude-connector-design.md) · [plan](../plans/2026-12-23-chatgpt-claude-connector.md)

Built and tested on made-up data only. Committed on the branch `chatgpt-claude-connector` and installed on December 24, then
[used from the real ChatGPT and Claude apps](#real-app-test-december-24) the same day.
The user's check is [G-22](../GATES.md#gates-that-block-the-alpha).

## What was built

- **Connector** (`backend/connector/bearplans_connector.py`): two tools, read project names and send
  a list. Its token opens only those two routes.
- **Inbox card**: tasks start ticked. Add saves the project and ticked tasks together. Undo stays for
  an hour while nothing was used. New lists appear within 15 seconds.
- **Settings › Connections › ChatGPT and Claude**: Connect, one command for each app, Disconnect.
- Migration `0035_ai_proposals.sql` (two new tables).

## Independent review

One read-only reviewer who did not build it. No way was found to save or change anything with the
connector's token, or without Add. Twelve findings:

| Finding | Result |
| --- | --- |
| Undo removed a time planned for the day | Fixed: Undo is refused |
| Undo during a Google sync stopped later syncs | Fixed: the sync skips removed work, and Undo waits while Google is saving one of the tasks |
| Undo vanished after another press or a reload | Fixed: each list keeps its own Undo |
| The Claude command replaced a linked settings file | Fixed: the link is kept |
| A second run overwrote the original settings copy | Fixed |
| After a partial Add, the app was told everything was added | Fixed: the reply says the user chose |
| Half an emoji caused a server error; odd Claude settings or deep nesting stopped the connector | Fixed (three findings) |
| After a crash, the token could go to a program on the old port | Fixed: the connector first checks that process is still running. A reused process number could still fool it |
| New lists waited for a window switch | Fixed: checked every 15 seconds |
| The ChatGPT command needs `codex` | Explained in Settings |

Every fix except the last has a test. The Undo, Google, connector and text tests were seen failing first.

## Check agents, December 24

| Check | Result |
| --- | --- |
| Security | No high or medium problem. Fixed: another user's process passed the still-running check. Left, low: a reused process number of the user's own, and two setup commands run at the same moment (one says nothing was changed) |
| Code review | Three low findings, fixed: Undo offered where it is refused, an unhelpful message when Google has not confirmed a task, a doubled Undo line |
| Coding rules | Fixed: the Assistant did not mention waiting lists, Undo offered after a countdown, an outdated line here |
| Screen rules | Nine findings, fixed and rechecked by the same agent: lost keyboard focus, faint focus rings, uneven gaps, messages that stayed, extra text |

Each agent rechecked its own fixes and found nothing left open beyond the two low points above. Final test numbers are in
[COMPLETED.md](../COMPLETED.md).

## Not checked

Motion, choosing between two same-named projects by keyboard, real Google, screen readers, and a normal Claude chat (only the Code tab was used).

## Real app test, December 24

With the user, in the installed app (release `e939bda`) and its real data.

| Step | Result |
| --- | --- |
| Connect; both setup commands | Passed; no other setting in either app changed |
| A three-task list from Claude's Code tab, and one from ChatGPT | Passed; nothing was saved before Add |
| The same list sent again | Passed; no duplicate |
| Untick one, Add, Undo (Claude's list) | Passed; 2 tasks saved, then back to 4 projects and 19 tasks |
| Dismiss | Passed |
| Disconnect, then a new list from each app | Passed; both refused |
| The card names the app | Failed for Claude's Code tab: "An AI app" |

ChatGPT's list said "Codex", the name that app gives itself. BearPlans' Google sync counts never changed; Google itself was not looked at.

**Label fix (committed on the branch, not installed):** the Code tab calls itself `local-agent-mode-` plus the connector's name, read from
the Claude app's own code. `local-agent-mode-bearplans` now shows as "Claude", with a test that failed first. The label has not been
seen from the real Claude app yet.
