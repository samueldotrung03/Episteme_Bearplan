# Morning email

December 23, 2026 · Claude · approved by the user

**Gate override.** Told that seven acceptance checks are still waiting, the user
answered “Yes, build it” (Dec 23) to building morning email now. This covers this
build only. Connecting the real mailboxes and updating the installed app each need
their own OK.

## What it does

- After 7 am, the first time BearPlans is open and the Mac is awake, it checks the
  personal Gmail and Berkeley mailboxes. “Check now” in Settings runs it at any time,
  and connecting a mailbox runs its first check.
- It reads only email under the label **BearPlans**, received in the last 30 days.
- The local Ollama model looks for things to do and their dates. No cloud model.
- Each finding is an open Inbox item with the email's subject, sender domain, date, a
  short quote and a Gmail link. Only the user's “Add task” writes a task.
- The same email in both mailboxes is shown once.

## Decisions

| Topic | Choice |
| --- | --- |
| Access | `gmail.readonly`, in its own sign-in, apart from Calendar and Tasks. One Desktop app file, one token per mailbox, owner-only in `secrets/` |
| Requests | GET only: profile, labels, messages under the label, one message. The code has no way to send, change, label or delete |
| Label check | A message Gmail returns without the label is refused. Drafts, and the user's own sent replies, are skipped |
| Stored | Message ID, two one-way hashes for duplicates, received date, subject, sender domain, quote (300 characters at most), due date, mailbox address. Never the body |
| Model output | JSON schema, no tools, email marked as untrusted. The quote must appear in the email or the finding is dropped. The model copies date words; code turns them into a date counted from the day the email arrived, or leaves it empty |
| Same email twice | Same Message-ID header, or the same sender, subject and text in the other mailbox within a day. A hand-forwarded copy counts as a new email |
| Failures | Offline, or no model: try again every 15 minutes that day. Sign-in ended: stop and ask for a new sign-in. An email the model cannot handle, or three timeouts: one Inbox item “Check this email: …”, so nothing is lost quietly |
| Keeping | Email details go after 120 days, or 30 days after the item is dismissed. The Inbox item stays |
| Disconnect | Cancels access with Google and deletes the token. A tick box also deletes the email details and the suggestions not yet used; suggestions the user reworded stay |

Google ends sign-ins after seven days while the project is in Testing, so a weekly
sign-in is expected. Migration 0033 adds three tables and changes none.
