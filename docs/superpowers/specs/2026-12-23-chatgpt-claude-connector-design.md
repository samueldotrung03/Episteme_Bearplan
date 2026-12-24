# Add projects and tasks from ChatGPT and Claude

December 23, 2026 · Claude · approved by the user ("Approve design")

## Why

The user plans work in ChatGPT and Claude and wants the result in BearPlans without
retyping it. On December 23 they chose to do this on their Mac, not from a phone or the
web. The rest of this design is Claude's proposal.

## What it does

1. In ChatGPT or Claude on the Mac, the user says "Add a project called Biology Final with
   these four tasks, due Friday".
2. The AI app sends BearPlans one list. BearPlans answers that it is waiting for review.
3. The list appears at the top of the Inbox. Nothing is saved as a project or task yet.
4. The user unticks anything unwanted and presses **Add**, or presses **Dismiss**.
5. **Undo** takes back the whole list while its tasks are unused.

```
Inbox
  From Claude · 2:14 PM
  New project: Biology Final
  [x] Review chapters 1-4      due Fri Dec 25 · 60 min
  [x] Practice exam            due Fri Dec 25
  [x] Make formula sheet       due Fri Dec 25
  [ ] Email study group        due Fri Dec 25
                                   Dismiss   [ Add 3 tasks ]
```

## Scope

**Included:** one new or existing project per list, and up to 50 tasks, each with a title and
optional notes, due date, time estimate and planned day.

**Not included:** subtasks; editing, completing or deleting; timers; reading tasks, notes,
email, calendar, Study or profile; phone and web use; any hosting.

**This would be a failure if** an AI app could save work without the user's press, a retry made
duplicates, or connecting it exposed more than project names.

## Approaches considered

| Approach | Trade-off | Result |
| --- | --- | --- |
| Small local connector that talks to the running app | BearPlans must be open | **Proposed** |
| Connector that opens the database itself | Works with BearPlans closed, but breaks the one-service rule and bypasses its checks | Rejected |
| Cloud connector | Works from a phone, but needs hosting, sign-in and syncing | Rejected: the user chose the Mac |

## Decisions

| Topic | Choice |
| --- | --- |
| Tools | Two. `list_projects` returns project names and today's date. `propose_tasks` sends one list. Neither can approve a list |
| Connector | One small Python file with no added packages, started by the AI app over stdio (MCP's local method). It finds the running BearPlans through the data folder's instance file and calls the local service |
| Location | Copied to the data folder when the user connects, and refreshed at startup while connected, so app updates do not break the path saved in ChatGPT or Claude |
| Access | Its own token, in its own owner-only file in `secrets/`. It is never shown or pasted into an AI app. It opens only the two connector routes |
| Approval | Only the BearPlans page can Add, Dismiss or Undo. The connector token is refused there |
| Existing project | Matched by exact name, ignoring case. The card says "New project" or "Add to". Two projects with the same name: the user picks on the card. No name: the default project |
| Checks | The existing task and project rules run when the list arrives and again on Add. One bad task refuses the whole list and names the problem, so the AI can correct it |
| Saving | Add saves the project and ticked tasks in one transaction, all or nothing, with a receipt for safe replay |
| Retries | The same list sent again while waiting returns the waiting one. Sent within 10 minutes of Add, it says the list was already reviewed and nothing was sent again |
| Limits | 20 waiting lists. They stay until the user decides |
| Undo | Refused if any added task or the project has been changed or used since. A project it created is removed only when empty and not linked to bCourses. Undo stays in the Inbox for one hour, also after a reload |
| Untrusted text | Everything received is shown as plain text and never followed as instructions. The app name on the card is what the AI app calls itself, not proof |
| Google Tasks | A waiting list never syncs. After Add, projects and tasks follow the user's existing Google sync. After Undo, the next sync removes the tasks from Google, but an empty Google list with the project's name stays, because BearPlans has no way to delete lists |
| BearPlans closed | The tool answers "Open BearPlans, then try again". Nothing is queued |

## Settings

Settings › Connections gets **ChatGPT and Claude**, with a Connect button. Once connected it
shows short setup steps and copyable text for each app, and **Disconnect**, which deletes the
token and stops access at once. The BearPlans app does not edit the other apps' settings files.

**Changed while building (Claude, December 23; the user has not reviewed this):** each app
gets one command to paste into Terminal, because the user could not find Claude's Developer menu.

- **Claude:** the command adds one entry to Claude's settings file, keeps everything else and
  saves a copy of the original beside it. Then restart Claude.
- **ChatGPT:** `codex mcp add bearplans -- …`, then restart. Without the `codex` command, use
  Settings › MCP servers and add what follows the two dashes.

## Privacy and safety limits

- OpenAI or Anthropic receives what the user types there, the project names, and the
  connector's replies. Project names can be personal.
- The token limits what the connector can do. It does not protect against other programs
  already running under the user's Mac account, which can reach the local service today.
- An AI app that can also run commands on the Mac, such as Claude Code or Codex, is not
  confined by this connector.

## Rule changes approved with this design

- `AGENTS.md` lists cloud models as out of scope. Addition: "ChatGPT and Claude may
  read project names and propose lists of tasks through the local connector. Only the user's
  Add saves them." BearPlans itself still uses no cloud model, and hosting stays out.
- `docs/plans/second-brain/ai-system-design.md` puts MCP after a month of using the
  command-line version. This design moves it earlier.

User checks blocking the trial or the alpha on December 23: one (G-21). The limit is three, so
a build may start. This work changes saved data and adds its own check.

## Build order

1. **Try the connection first.** A throwaway connector on a disposable data folder that only
   lists made-up project names. The user adds it to both apps. This settles the main unknown:
   OpenAI documents local servers for the ChatGPT desktop app, but does not say whether
   ordinary chats can use them or only Codex-style work. If they cannot, tell the user before
   going on.
2. **Saving.** A new migration (next free number, now 0035) for waiting lists and receipts, a
   new domain module, the connector routes and the page's Add, Dismiss and Undo routes.
3. **The real connector,** replacing the throwaway.
4. **Inbox card and Settings row,** using the existing design and components.
5. **Independent review,** then the full check and a hands-on try on disposable data.

Installing the update in the user's real app is a separate step that needs their OK.

## Done when

- From both apps, one request makes one waiting list, and no project or task exists until Add.
- Add, then Undo, leaves the projects and tasks as they were.
- Tests cover: a wrong or missing token, the token used on Add, a repeated list, a past due
  date, a project renamed while waiting, a failure halfway through Add, Undo after a task was
  used, disconnecting, and BearPlans closed.

## Left to the builder

Table and route names, exact wording, and component structure.

## Sources

- [OpenAI: local MCP servers](https://learn.chatgpt.com/docs/extend/mcp)
- [MCP: local servers in Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers)
