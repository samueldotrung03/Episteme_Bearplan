# Local assistant development preview

The first M5 ticket added read-only questions about day/week plans, task search,
task details and exact saved-time totals. The second adds **proposed changes**:
create/edit/plan/complete a task and start/pause/resume/finish a countdown. A router
model classifies each request; BearPlans then checks that every needed detail
was actually stated and matches exactly one record. If something is missing or
several tasks match, it asks a question or shows choice buttons and keeps the
request waiting (**Start over** clears it). Only then does a proposal card
appear, showing every field it will set; nothing is saved until you choose **Apply**.
To create work directly in a project, say “Create a task called Review Notes
under this planner check project.” To create a subtask, name the task explicitly,
for example “Add a subtask called Read under task Essay.” Review the destination
on the proposal before Apply. To complete work, say “Mark complete Review Notes
in planner check”; a completion proposal must say it marks the task complete.
If it offers an unrelated field edit, leave it unapplied and report the result.
A project named with an existing task only locates it: if the task is not in
that project, or the project does not exist, the Assistant says where the task
is and offers a choice instead of a proposal. “Resume” (optionally with the
task's name) resumes the paused countdown; naming another task is refused.
A new task can be planned and given a deadline in the same request, as in the
task form: “Add Test#2 under Testing on Wednesday, Nov 18th 2026, due Nov 20th
2026” is one card, one Apply and one Undo (Undo removes the task and its plan
only while both are unchanged). A deadline may be today or later; an earlier
one is refused here, in the task form and through the API. Deadlines already
saved (or imported from Google Tasks or bCourses) stay as they are when other
fields change.

“Move Lab report to Friday” moves its one planned day and the card shows both
dates; “Plan Lab report on Friday” adds a day and says which days stay. “By
Friday” sets a deadline. Close spellings are offered as choices, never used
directly. “It” or “that task” means the last task this chat mentioned: ask “when
is Lab report due?”, then say “move it to Friday”. The reply names the task it
used. After an answer about several tasks, or when part of the message is
unclear, it asks instead. Each chat remembers separately, a new chat or
**Start over** forgets, and only task IDs are kept, in the open window.
You can also add to or clear notes, clear a deadline, and write durations as
“45m”, “1h 30m” or “half an hour”. Say “never mind” to cancel a question and
“help” for examples. Chat does not delete; the reply names where to do it.

**Names and typing.** You can shorten or misspell a task: “start thanksgiving part 2”,
“done with pset 4”. If exactly one task fits all the words that name it, the card uses it.
Otherwise the reply asks “Did you mean one of these?”. When a request is not understood, or a
task is already complete, buttons offer the likely next message. To do this the local model may
see the titles that resemble your message and the last three questions and replies. They stay on
this computer, are used for that reply only and are never saved.

**Days and times.** “Take Lab report off Friday” removes that planned day and keeps the task;
Undo puts it back in its place with its start time. “Move Lab report to Friday at 3pm” or “start
Lab report at 3pm” saves a start time. “At 5” is read as 5:00 PM and the reply says so. “By 5pm”
is not a start time.

**Correcting a card.** While a card is open, “actually Sunday”, “make it 3pm” or “45 minutes”
replaces it, and “never mind” closes it.

**Projects.** “Finish the Essay project” prepares one card that marks its open tasks done and moves the
project to Projects › History; “undo finishing Essay” or “reopen the Essay project” brings it back.
“Create a project called Thesis” adds an empty one. “Finish Essay and start a project called Thesis”
prepares the first and offers the second as a button. After a reply about one project, “finish it”,
“reopen it” and “is it done?” mean that project, and “no, I meant Biology” or “no, call it Art” replaces
an open card. A project is finished now, never planned for a day. The default project cannot be finished;
“what is the default project?” says which one it is and points to Change default in Projects, which chat does not press.
Renaming and deleting stay in Projects. BearPlans code reads these requests, not the model.

**Track.** “What am I tracking?” or “what is on the Track page?” names the
countdown, its time left, or the task picked for the next one. The answer comes
from saved records, without the model.

**Inbox.** “What's in my inbox?” lists open items with numbers. Then “make 1 a
task due Friday”, “bring 2 back Monday”, “dismiss it”, “park it” or “reopen it”
prepares one card. “Save call the library to my inbox” saves a note.
“Add milk **in Inbox**” still means a task in the project named Inbox.

**Study.** “Make a card: QUESTION / ANSWER” prepares a card showing both sides.
“Find my cards about osmosis” shows questions and due days, never answers.
“Quiz me” shows due cards one at a time: reveal, then rate. A rating is your own
decision and saves at once, exactly as in Study; everything else waits for Apply.

Inbox and Study changes have no Undo in chat. Reopen an item, or edit or archive
the card in Study. BearPlans code reads these requests; Inbox text and card text
are never sent to the model by them.

**Several changes.** “Finish course evaluation and move lab report to Friday” becomes one list of
up to five changes. Untick any you don't want, then Apply. They are saved together or not at all,
and one Undo reverses them all. Countdowns stay on their own card, and one list cannot change the
same task record twice. Any part that could not be prepared is quoted in the reply.

Day words such as “Tuesday”, “next Friday” or
“November 12” are converted by BearPlans, not the model; check the weekday on
the card. A weekday before a date (“Wednesday, Nov 18th 2026”) must agree with
it, otherwise the Assistant asks. Numeric dates like 11/12 are ambiguous and will be asked.
“Tonight”, “tmr”, “in 3 days”, “the 15th” and “end of month” also work; “this
weekend” asks which day.
“This week”, “next week” and “last week” mean Monday–Sunday. “Check the todos
for next week” answers, across all projects unless you name one, with two
labelled lists: what is planned that week and the incomplete tasks due that week.
“What's due this week?” starts with what is still due, or “Nothing left due this week.”
Lists of incomplete tasks are ordered by deadline, then title.
Completing a task also finishes its matching active timer and saves confirmed
time. Needs review must be resolved in Track first. Undo reopens the task while
keeping the finalized session saved.
Task and plan changes show **Undo** while the record is unchanged since; timer
changes are controlled in Track afterward. “Move last week's unfinished to next
week” shows one card listing each task on the same weekday next week (due dates
unchanged); the week must be closed first, and Undo removes every carried plan. Larger replans and the full 30-case
write-acceptance gate remain later tickets. Apart from
the last task and the recent messages described above, each question is independent; selected project/week IDs provide context. Conversation text is not
written to the database or browser storage.

## Goal plans

Three whole-message goals return one plan card instead of a single proposal:

- **“Plan my week around my deadlines.”** Open tasks that are overdue or due in the next seven days get a day. Work
  is shared between the days before each deadline; a task with no estimate counts as 30 minutes. No model call.
- **“I missed two days. Fix my plan.”** Unfinished work planned on the missed days moves to a day with room. If the
  days are not stated, it asks once with buttons. Timed or locked work is left where it is. No model call.
- **“Break this project into tasks and schedule them.”** The local model suggests 3 to 10 task titles with estimates
  for one named or selected project; code checks them and places them in order. These rows are marked **Suggested**.

A card holds up to 20 rows. Untick any row, then press **Apply**; nothing is saved before that, and **Undo** puts
every row back. Apply only plans days and creates tasks; it never deletes. The card is kept in memory for 30 minutes
and is checked again against the saved records on Apply. If one suggested title already exists by then, the card
stays open and names the row to untick; any other change closes the card, and you ask again. Notes under the rows
name what was placed after its deadline, what did not fit, what is parked or snoozed, and projects over their weekly
budget. `python tools/goal_evaluation.py --model qwen3:8b --goal A|B|C` measures the three goals on a fixed day.

## Keep the trial copy separate

Use `/Users/hiberkeley/Desktop/BearPlans-core-trial-2026-11-01` for the seven-day
core trial. It preserves the tested source, built interface and its own Python
environment, verified against all 141 candidate hashes. It contains no personal
data and is a local code snapshot, not another Git repository or an installation
portable to a different Mac. See the [updated trial guide](CORE_TRIAL_CHECKLIST.md).

The original Projects repository is the development copy with Assistant. Use
separate preview data below; do not point it at the normal trial database. The
existing instance guard rejects mixed builds sharing one active data folder.

## Open the preview

Open Terminal (Command+Space → Terminal → Return). In a new tab, run:

```sh
cd "/Users/hiberkeley/Desktop/Projects/Episteme_Bearplan"
```

Create a preview folder once:

```sh
mkdir "$HOME/Desktop/BearPlans-assistant-preview"
```

If it already exists, keep it; it may contain earlier preview work. Launch using
that folder, with a different port from the trial:

```sh
BEARPLANS_DATA_DIR="$HOME/Desktop/BearPlans-assistant-preview" BEARPLANS_TIMEZONE=America/Los_Angeles python3 launch.py --port 8878
```

Check `data: /Users/hiberkeley/Desktop/BearPlans-assistant-preview` and
`open: http://127.0.0.1:8878/`. Keep this Terminal tab open. Create a sample task
in Plan if you want to ask about it, then click **Assistant** in the top navigation.

Ollama must be open on this Mac. The authorized setup downloaded **qwen3:4b** and
**qwen3:8b** for comparison on November 1. Click **Refresh models**, select a local
tools-capable model, enter a question, then **Ask**. Installed Gemma 3 models do
not advertise tools and are rejected for this assistant. Example questions:

- What is planned for today?
- Show this week's plan.
- Find tasks titled Reading and distinguish their projects.
- Check the incomplete subtasks. (Lists across all projects unless you name one.)
- How much saved active time do I have in total?
- Plan Essay for Tuesday. · Start Math 55 for 45 minutes. · Reopen Reading in History.

Each answer shows **Saved records used**, calculated by BearPlans domain functions.
Those source cards retain exact saved totals and service-local dates independently
of the model's prose. Frozen plans use their closed snapshot; task detail/search
use current task records. Search/plan limits are explicitly labeled. Check the
source cards when model wording is unclear. A reply with no sources explicitly
says that no saved records were read.

**Cancel question** aborts the browser request; the service cancels inference and
releases its assistant slot. Switching screens also cancels a pending question.
Plan, Track and Stats remain usable during generation. If Ollama is absent, a
model lacks tools, an answer is incomplete or inference times out, the input is
kept with a useful error. Refresh/retry explicitly. There is one assistant request
slot, five model rounds, ten lookups, a 120-second request deadline, bounded context
and response sizes; the HTTP transport is pinned to `127.0.0.1:11434`, without
environment proxies or redirects. It never pulls models automatically.

The assistant has no SQL execution, shell, filesystem or external provider
access, and its change tools never write by themselves. Each proposal names exact
task IDs and the revisions it was based on; if the task or countdown changed
before you apply it, BearPlans refuses with a message and changes nothing.
Applying twice (for example after a lost response) never repeats the change.
It cannot delete tasks, close weeks, buy trees, mint rewards or apply corrections.
If several tasks share a name, it asks which one you mean. Notes and task
titles are treated as untrusted records. The model only receives bounded records
returned by requested lookups; local questions still contain private content, so
choose locally stored weights. Remote/cloud model configurations are rejected.

To stop the preview, return to its Terminal tab, press Control+C once, and wait
for `BearPlans stopped.`. The trial copy and normal database remain separate.

## Protocol references

The adapter uses Ollama's documented [local chat/tool messages](https://docs.ollama.com/api/chat)
and [tool calling protocol](https://docs.ollama.com/capabilities/tool-calling).
Qwen documents the [/no_think soft control](https://qwenlm.github.io/blog/qwen3/).
The adapter explicitly disables thinking for thinking-capable models (Ollama
`think: false`; omitting it lets qwen3 think), discards any reasoning field and
rejects token-limited partial answers rather than displaying them as completed
replies. Models stay loaded for 15 minutes between questions.
Model quality and latency results belong in the implementation review; this
preview alone does not certify all of M5 or a production release.

Questions are now routed: common, fully specified lookups (today's or this
week's plan, all-time saved time, tasks/subtasks by status, tasks titled X,
upcoming deadlines) are answered directly by BearPlans in under a second, with
no model; anything else goes to a plan, tasks or time specialist (about 4–9
seconds). The footer shows the path, for example `router → direct` or
`router → time_specialist`.

The fixed 30-case evaluation passed on November 1 (30/30 twice, no
unauthorized changes; see the [evaluation review](reviews/2026-11-01-m5-evaluation.md)).
Rerun it after changing the model, prompts or tools:

```sh
BEARPLANS_TIMEZONE=America/Los_Angeles .venv/bin/python tools/m5_evaluation.py --model qwen3:8b
```

It uses a temporary synthetic database, never your data.

After the November 1 speed fixes (thinking off, project names in lookups,
actionable lookup errors), qwen3:8b answered six synthetic questions twice each
in **6.3–10.7 seconds**, 12/12 with correct lookups; change requests take about
1 second. See the [actions review](reviews/2026-11-01-assistant-actions.md).

Earlier comparison (with thinking on) recommended **Qwen3 8B** for the preview: nine of ten final
retrieval cases completed with exact sources; one completion-count question hit
the output limit and returned an error. Use Stats directly if that happens.
Successful final comparison responses took 25.483 seconds at the median and
35.259 seconds at the slowest; these are small-sample observations. The 4B model
completed fewer cases. See the [implementation review](reviews/2026-11-01-local-assistant-readonly.md)
for retained failures and the remaining M5 gates.
