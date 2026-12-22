# Relying on chat in BearPlans: what the evidence says

Written 2026-12-22 from three notes files in this folder: [user-reliance.md](user-reliance.md), [safe-actions.md](safe-actions.md), [local-models.md](local-models.md).

## 1. The short answer

Make the chat good at follow-ups and honest about what it did not understand, before making it do more. People often refer back ("move it to Friday"), and a wrong action hurts trust more than a slow one. A small local model should pick from a fixed set of actions, while ordinary code handles dates, counting and checking. Keep Apply for now. No study we found covers students running their tasks mainly through chat, so treat this as informed judgment, not proof.

Web pages marked "read" were read through a summarising tool. Check any figure before you quote it.

## 2. What people ask for and how they say it

- **Reminders matter.** In a diary study of 12 people (Nielsen Norman Group), reminders were 26% of the things they wished an assistant could do. 17% of needs had several steps.
- **Mornings plan, evenings report.** In a 14-day study of 12 graduate students with a planning chat agent, mornings were mostly for planning and evenings for reporting and reflection. 5 of the 12 sent status updates without being asked. Replies averaged 8.7 words.
- **People refer back.** In a calendar dialogue dataset (SMCalFlow), 26–42% of turns referred to something earlier and 8–16% changed it. The data was crowd-collected, not from a real product. The percentages are the notes' own arithmetic.
- **Several requests in one message: the sources disagree.** One figure is 52% (Amazon internal data, secondary citation, snippet only). Another is 4.2% (different definition, snippet only). We do not know how common it is.
- **Times are vague.** People say "after dinner" or "around bedtime" (preprint). Tools also disagree on what "next Friday" means.

In **our own test** (2026-12-22, qwen3:8b, made-up data, about 70 single messages and 11 short conversations; small, hand-written, not a benchmark), "tonight", "tmr", "in 3 days", "this weekend" and "12/30" were not understood. This is being repaired.

## 3. What makes people stop trusting a chat

- **Wrong actions.** In a Google study of assistant failures, an incorrect action was the worst for the sense that the assistant has integrity. People usually did not quit. They stopped using it for that task for a while, or did the task by hand.
- **Failed retries.** Older adults using Alexa fixed only 25.5% of errors on the immediate retry. They usually just repeated themselves. These were not students.
- **Silent errors.** Google's design guide calls errors nobody notices the most dangerous. This is guidance, not a measurement.
- **Too many "Are you sure?" boxes.** Nielsen Norman Group advises that overused confirmations train people to click yes without reading. This is expert advice. We found no measured rate for assistants.
- **Slow replies.** The classic limit is that attention drifts after 10 seconds. A voice study found delays over 4 seconds hurt. We found no limit for text chat.

In **our own test**, nothing was ever saved without Apply. But "move it to friday" proposed the task "Citations", because the letters "it" appear in that word. "take draft intro off today" proposed marking it complete. "what's overdue" and "am I free Friday" answered a different question. All of these are being repaired.

## 4. What a small local model can and cannot be trusted with

A "local model" is an AI model that runs on your own computer.

**Reasonable to trust, with checks:** choosing what kind of request a message is, and copying words such as a task name from it. But we found **no measured accuracy** for this on qwen3:8b. You have to test it yourself.

**Do not trust it to:**
- **Notice that something is missing.** Small models often act instead of asking. The clearest test used an older model (Qwen2.5-7B): it acted instead of asking on 38.6% of cases that needed a follow-up (worked out from the paper's table).
- **Say "none of these fits".** Qwen3 rarely used a random wrong tool. When the details of a message happened to fit the wrong tool, it did so often (40% for the 4B size, 34% for 8B).
- **Handle long back-and-forth.** Qwen3-8B scored 41.75% on a multi-turn tool test (secondary source). That was still above the Qwen3 4B and Gemma 3 models listed.
- **Do date maths or counting.** Both were weak in tests, though on other models.

So: keep qwen3:8b unless your own test says otherwise. Let code work out dates, check names and remember the last task. Fix the model settings and confirm the required reply format is really enforced, because Ollama has had bugs where it was silently ignored.

Other disagreements in the notes: a shorter list of tools helped in one study, while a longer shortlist helped a 7B model in another. Forcing a fixed reply format hurt some tasks and helped others. Ollama's own pages give different default memory sizes for a conversation.

## 5. What this means for the planner

| Finding | Strength of evidence | What it suggests |
|---|---|---|
| People refer back and correct themselves | Medium: one large dataset, not a real product | Code should remember the last task and pending card |
| Wrong actions damage trust | Medium: one study, partly based on memory and imagined cases | Show old and new values. Ask when two tasks could match |
| Repeating the same failure does not help | Medium for older voice users; untested for students | Say which part failed, give an example or choices. After two misses, open the normal editor |
| Small models act when they should ask | Fairly strong direction; weak for qwen3:8b exactly | Code checks that required details are there |
| Date words are read differently | Strong that tools disagree | Print weekday and full date on every card. Ask about "next Friday" |
| Several changes at once are hard for small models | Medium: older models | Split the message, show each row, never drop one silently |
| Too many confirmations get ignored | Weak to medium: expert advice | Keep cards to one line. Consider Undo |
| Task titles and notes could carry hidden instructions | Strong as a known risk | Keep notes out of the model's instructions. Allow only fixed actions |

## 6. Recommended next features, in order

The order is our judgment, not something any study tested. First, finish the current repairs and save those test messages as a repeatable test.

1. **Remember the last task mentioned.** Why: referring back is common. "It" should work only when exactly one task fits; otherwise ask. A correction before Apply should replace the card. Main risk: changing the wrong task.
2. **Take a task off a day.** Why: our test read this as "complete". It is small and keeps both current rules. Main risk: mixing up remove from today, complete and delete. The card must say which.
3. **Set a start time.** Why: plans are about time, and people use vague phrases. Direct evidence for this feature is thin. Main risk: a guessed time. Show it, or ask.
4. **Several changes in one message, as one reviewed list.** *Proposal: this changes your "one change per message" rule. You decide.* Why: it saves typing, and Todoist ships a preview list for new tasks. Each row can be unticked, and unread parts are quoted. Main risk: a missed or wrong row slips through "Apply all".
5. **Deleting.** Why: it completes chat control. Keep a clear preview and Apply. Never act on a near-match name. Main risk: losing work. Decide first how to recover it.
6. **Fewer confirmations for easily undone changes.** *Proposal: this changes your "every change needs Apply" rule. You decide.* Why: heavy use may make Apply a reflex. Try it only as an opt-in, for timers or completion, after Undo works. Main risk: a wrong change nobody sees. We found no study comparing Undo with Apply-first.

To check real use, count on your own machine how often cards are applied, edited or dismissed, and how often you rephrase. Near-instant Apply on almost everything would suggest the cards are not being read.

## 7. What we could not find out

- How students use chat to run their tasks and time.
- How common typos, shorthand, or several requests per message are.
- How accurate qwen3:8b or Gemma 3 are at reading intent and details.
- Whether one batch card is safer than confirming one change at a time.
- Whether Undo is as safe as Apply-first.
- When it is safe to act on a near-match name.
- Whether checking copied words against the message, or one retry, helps a small model.
- How long the chat should remember "it".

## 8. Sources

"Read" means the page was opened, sometimes only in part. Titles are short descriptions, not always the official titles.

| Title | URL | Status |
|---|---|---|
| NN/g: what people want from assistants | https://www.nngroup.com/articles/intelligent-assistant-user-needs/ | Read |
| Daily-planning chat agent study | https://arxiv.org/html/2509.24073v4 | Read |
| SMCalFlow calendar dialogue | https://ar5iv.labs.arxiv.org/html/2009.11423 | Read |
| Multiple intents, Amazon data (52%) | https://aclanthology.org/2024.lrec-main.218.pdf | Snippet only |
| MIntRec2.0 (4.2%) | https://arxiv.org/pdf/2403.10943 | Snippet only |
| Vague times (preprint) | https://arxiv.org/html/2605.23085 | Read |
| Google study of assistant failures | https://ar5iv.labs.arxiv.org/html/2303.00164 | Read |
| Older adults' Alexa logs | https://arxiv.org/html/2403.02421 | Read |
| Google PAIR: errors and failing | https://pair.withgoogle.com/chapter/errors-failing/ | Read |
| NN/g: confirmation dialogs | https://www.nngroup.com/articles/confirmation-dialog/ | Read |
| NN/g: response time limits | https://www.nngroup.com/articles/response-times-3-important-limits/ | Read |
| Voice agent delay study | https://arxiv.org/html/2507.22352v1 | Read |
| Todoist: dates and times | https://www.todoist.com/help/articles/introduction-to-dates-and-time-q7VobO | Read |
| Todoist Ramble preview list | https://www.todoist.com/help/articles/dictate-to-add-tasks-with-ramble-P1Raq7vVF | Read |
| Multi-intent accuracy, 7B models | https://arxiv.org/html/2403.04481v3 | Read |
| When2Call: asking versus acting | https://arxiv.org/html/2504.18851v1 | Read |
| Irrelevant tool calls, Qwen3 | https://arxiv.org/html/2604.11322 | Read |
| BFCL multi-turn scores (aggregator) | https://benchmarklist.com/benchmarks/bfcl_v3_multiturn/ | Read, secondary source |
| Date reasoning tests | https://arxiv.org/html/2406.09170 | Read |
| Counting tests | https://arxiv.org/html/2409.07638 | Read |
| Tool-list length | https://arxiv.org/html/2603.11495v1 | Read |
| Longer tool shortlist | https://neurips.cc/virtual/2026/171201 | Read (abstract) |
| Fixed reply formats | https://arxiv.org/html/2408.02442 | Read |
| Ollama format ignored with thinking off | https://github.com/ollama/ollama/issues/14645 | Read |
| Ollama format ignored on MLX models | https://github.com/ollama/ollama/issues/17183 | Read |
| Ollama context length | https://docs.ollama.com/context-length.md | Read |
| Ollama FAQ | https://docs.ollama.com/faq.md | Read |
| OWASP: prompt injection | https://genai.owasp.org/llmrisk/llm01-prompt-injection/ | Read |
