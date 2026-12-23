# Assistant: Track, Inbox and Study in chat

December 22, 2026. Built by Claude after the user's gate override “Yes, start” (seven of the user's acceptance checks open). [Design](../superpowers/specs/2026-12-22-chat-track-inbox-study-design.md), [plan](../superpowers/plans/2026-12-22-chat-track-inbox-study.md).

## Scenario

The user reported that the chat could not see the task on the Track page, and asked for more Inbox and Study features. Before this build, 11 of 13 plain Track questions got a wrong or useless answer from qwen3:8b.

## What changed

- **Track:** what is tracked, time left, the last countdown, and the task picked on Track but not started. The page sends the picked task's ID; the backend checks it.
- **Inbox:** list, save a note, make an item a task (title, project, due and planned day), bring it back on a day, dismiss, park, reopen. “It” and numbers mean the items just shown.
- **Study:** make a card, find cards by words (questions only), and a quiz of due cards inside the reply.

## How it works

- Code reads these requests before the model is contacted (`assistant_track`, `assistant_inbox`, `assistant_study`). Inbox and card text are not sent to the model. The router prompt is unchanged. No migration or dependency.
- Nothing is saved before Apply, except the user's own rating of a revealed card, which uses the Study page's request.
- Cards carry the Inbox item's revision; a changed item is refused. Inbox and Study keep their existing receipts, so a repeated Apply saves once.
- An Inbox change is dry-run and rolled back before its card is shown, so a bad day or used item is reported first.
- These changes have no Undo in chat. The card says where to change them.

Proposed defaults, not reviewed by the user one by one: “add X **in** Inbox” still means the project named Inbox; a task wins when a wording could mean a task or an Inbox item; one item per change; quizzes cannot be limited to a topic.

## Also repaired

The hints on the four rating buttons were unreadable in light mode (contrast 1.06 to 1), on the Study page too. They are now white.

## Checks

macOS 26.6.2, made-up data only. The parts of the suite were run in parallel; `tools/check.py` itself was not run.

- Backend: 3,314 passed, 1 skipped (needs Windows). One group first failed and hung because the runner started it as a shell background job, which ignores Ctrl-C; the same files in the same order then passed.
- Frontend: 608 passed, 1 skipped; typecheck and build passed.
- Browser: 123 passed and 2 failed with three groups at once. Both failures were in `test_drag_browser.py`, where a click on Week passed its 5-second limit. That file then passed alone, 3 of 3. **No single run had every browser test passing.**
- After that run, two small screen fixes were made (quiz buttons scroll into view; rating hints). The frontend suite and the drag, Assistant, Study, Track and Inbox browser tests were rerun on the final build and passed. The other browser tests were not rerun.
- qwen3:8b: the 13 Track questions were all right, with a countdown and without. `tools/m5_evaluation.py` passed 30 of 30. In that run the model had already finished when the timer was tested, so it is not evidence that the timer responds during generation.
- 201,000 random messages and very long ones: no crash; slowest 0.38 s at twice the allowed length. 1,132 older test messages: none taken from the task path by mistake.
- In the app: save a note, make it a task, make a card, find it, quiz and rate; Track picked, running and interrupted. Light at 1211 px, dark at 640 px.

## Not checked

No independent review. Not opened in the Mac window or on a phone. Installed afterwards from `89d0308`; the screens were not looked at in the Mac window. G-06 and G-20 stay open.
