# Chat sees Track, Inbox and Study — design

Approved by the user in chat on December 22, 2026 ("Yes, start"), after being told
seven of their own acceptance checks were still waiting. The approval covers pieces
1 and 2 below. Morning email is a separate, unapproved piece.

## Why

The user relies on chat for daily work. Measured on December 22 with qwen3:8b and
made-up data, 11 of 13 questions about the Track page got a wrong or useless answer;
one named the wrong task. Chat could only count due Study cards and refused Inbox work.

## What the user gets

1. **Track.** "What task am I tracking?" names the task, whether it is running, paused,
   waiting for review or only picked on the page, and the time left. "What did I last
   track?" names the last saved countdown.
2. **Inbox.** See what is in it, save a note, make an item a task (optionally due or
   planned on a day), bring it back on a day, dismiss, park or reopen it.
3. **Study.** Make a card, find cards by their question, and "quiz me", where the user
   reveals the answer and rates it in the chat.

## Rules

- Code recognises these messages from their own words; no model reads Inbox text or
  cards, and none of it is sent to one. Anything not recognised continues as before.
- Every Inbox change and new card is a card that waits for Apply. The one exception,
  stated to the user, is their own rating of a revealed card.
- Apply re-checks the reviewed revision and is replay-safe through the Inbox and Study
  receipts that already exist. No new tables and no migration.
- These changes have no Undo button. An Inbox decision is reversed with "reopen"; a card
  is archived in Study. The action card says so.
- The page sends which task is picked on Track, which item or card list the last reply
  showed, and nothing else. IDs from the page are looked up again and never trusted.
- "It" means an Inbox item only right after a reply about that one item. After a list,
  the user says "1" or "the second one".
- A task named in the message wins over an Inbox item when the wording fits both.
- Card answers never appear in search results, so finding a card does not spoil it.

## Approaches

- **Recognise by code, reuse each page's own service (chosen).** Exact, instant, testable;
  unusual wording falls through to the old reply.
- **Teach the router model new intents.** Accepts looser wording, but the 8B model
  already misroutes, every prompt change needs the 30-case evaluation again, and private
  card and Inbox text would reach it.
- **Store these in the chat's own receipt table.** Would add Undo, but needs a database
  migration and a second copy of receipts the pages already keep.

## Not included

Email, deleting, splitting or editing Inbox items, editing or archiving cards, quizzes by
topic, AI-written cards, and more than one change per message.
