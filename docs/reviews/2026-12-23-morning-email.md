# Morning email: build record

December 23, 2026 · Claude · [plan and decisions](../plans/2026-12-23-morning-email.md)

Built and tested on made-up email only. **No real mailbox is connected, and no one else has
reviewed this.** Installed afterwards from `9f1bc5d`; the new screens were not looked
at in the Mac window. The user's check is
[G-21](../GATES.md#gates-that-block-the-alpha).

## What was built

- Settings › Connections › **Morning email**: add the sign-in file, connect or
  disconnect each mailbox, “Check now”, last check and errors, “Sign in again”.
- **Inbox**: a suggestion shows its quote, subject, sender domain, dates and a Gmail
  link. “Make a task” fills in the due date unless it has passed. One line says when
  email was last checked or that a sign-in has ended.
- Backend: `domain/mail.py` (morning check), `domain/mail_tasks.py` (reading one
  email), `platform/gmail.py` (read-only Gmail), `routes/mail.py`, migration
  `0033_mail.sql` (three new tables). `GoogleAuth` was made reusable; Calendar
  sign-in behaves as before.

## How well the local model reads

`tools/mail_evaluation.py`, 22 made-up emails, qwen3:8b on this Mac: **21 as
expected**. 14 were used while writing the prompt; the other 8 were written
afterwards and all passed. The first run got 11 of 14, with two wrong due dates, so
code now reads the full date beside a weekday, ignores a day that belongs to another
part of the sentence, and drops text addressed to a program.

The miss: “read chapter 4 … and post one question on the forum by Sunday” gave only
the reading task, without a date. Two things in one sentence can lose one. Real email
is more varied than this set.

## Checks

- The steps of `tools/check.py`, run in parallel parts on macOS: typecheck and build
  passed; frontend 616 passed, 1 skipped; backend without browser 3,414 passed, 1
  skipped; browser 127 passed; extension unit tests and its 9 browser checks passed.
  `tools/check.py` itself was not run as one command.

- Browser journey at 390 px dark and 1280 px light with a pretend Gmail: add the
  file, connect both, see one copy of an email sent to both, add the task with its
  date, disconnect and delete. Screenshots: [evidence](evidence/2026-12-23-morning-email/).
- Pretend Gmail with the real local model: three suggestions from three different
  emails in 5 seconds, still three after a restart and a second check. One was not
  needed (“Attend section”, from a room change).
- A schema 32 database upgraded to 33 with its task kept and a pre-upgrade backup.

## After the first real check (Dec 23)

- The first check of both real mailboxes read one labelled email in each. Quotes were
  exact, the Gmail link opened the right email, an email with nothing to do gave
  nothing, and later checks added no duplicates.
- It also suggested an exam that was over before the email arrived. Such work is now
  left out, unless the email still asks for it (“late”, “overdue”, “missing”…) or the
  date is unclear. Evaluation with two more emails: 23 of 24, same miss as before.
  Backend 3,424 passed, 1 skipped; the two morning email browser tests passed. Other
  browser and frontend tests were not rerun, since no frontend code changed.
- The old client secret and the downloaded sign-in files are deleted.

## Not checked

- Real mail beyond those two emails.
- The Mac app window: sign-in and Gmail links there, and 640 to 1200 px widths.
- A real weekly sign-in ending. Only the pretend one was tested.

## Known limits

- Google ends each sign-in after about seven days while the project is in Testing.
- A copy forwarded by hand counts as a new email. Email older than 30 days when
  labelled is missed.
- Disconnecting ends all access that Google account gave this Google project.

## Before connecting real mailboxes (done Dec 23)

1. **Replace the client secret** in Google Cloud. The present one was shown in a chat
   record on Dec 23. Creating a new one, loading its file and deleting the old one is
   the user's step or needs the user's OK.
2. Put the label **BearPlans** on a course email in both mailboxes.
