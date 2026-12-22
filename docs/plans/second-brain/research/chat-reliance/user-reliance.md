# How people rely on chat and voice assistants for tasks, plans and time

Researched 2026-12-22.

**Tags.** **[read]** = the page was opened with WebFetch, which returns a small model's extraction of it, not the raw text; check exact figures and quotes before reusing them outside these notes. Only part of long pages was read. **[snippet]** = search-result summary only; treat as unverified.

**Overall gap.** No study found covers university students running tasks and time mainly through chat. Most evidence comes from voice assistants, older adults, information workers, or small samples.

## 1. What people ask for

- **Wishes (NN/g diary study, 12 participants, 428 unique needs):** reminders 26%, local information 21%; 58% one-step, 17% multistep, 17% research, 9% multitask. Only 7% of needs were actually taken to Siri, Google Assistant or Alexa; existing assistants could have fully met 41%. Reasons offered: low expectations, past trouble, having to know the right wording, easier alternatives. [read] https://www.nngroup.com/articles/intelligent-assistant-user-needs/
- **Cortana reminders (six months of logs):** time-based reminders were the most common type; tasks cluster into a taxonomy with distinct timing patterns; creation time strongly predicts when the reminder is due, and the reminder text improves the prediction. [read, abstract] https://www.microsoft.com/en-us/research/publication/analyzing-predicting-task-reminders/ . Users mostly set reminders for short-term chores, going somewhere, communicating. [read, thesis summary] https://ar5iv.labs.arxiv.org/html/2102.10962 . No category percentages obtained.
- **Older adults' Alexa logs:** 251 reminder interactions, 48.6% successful; 174 timer interactions, 90.2% successful. 78% of reminder errors happened while trying to stop a ringing reminder ("Thank you", "I got it" not understood). Not students. [read] https://arxiv.org/html/2403.02421
- **Proactive daily-planning chat agent (12 graduate students, 14 days):** mornings were planning (40% of morning turns), evenings reporting (30%) and reflection (22%). Explicit requests were only 1.9% of turns; 5 of 12 sent unprompted status updates. [read] https://arxiv.org/html/2509.24073v4
- **Smart speakers generally:** music, information and home control lead; timers, alarms and reminders are common secondary uses. [snippet] https://www.ofcom.org.uk/__data/assets/pdf_file/0022/249142/Smart-speakers-research.pdf ; log study of 193,665 Alexa and 65,499 Google commands [snippet; category shares not obtained] https://dl.acm.org/doi/10.1145/3311956
- **Students and AI for planning:** vendor survey (1,648 US students) reports about 30% using AI for each of several tasks including planning and time management. Weak evidence. [snippet] https://www.hostinger.com/blog/?p=7999

## 2. How they phrase it

- **References and revisions (SMCalFlow, calendar-centred dialogue; crowd-collected, not a product log):** dev split 26% of turns refer to earlier context and 8% revise; test split 42% and 16% (my arithmetic from reported counts: 3,554 and 1,052 of 13,499; 8,965 and 3,315 of 21,224). [read] https://ar5iv.labs.arxiv.org/html/2009.11423
- **Follow-ups elsewhere:** MuDoCo (authored multi-domain task dialogue): 64% of non-first turns contain coreference, 44% need rewriting. [snippet] https://arxiv.org/pdf/2105.09914
- **Multiple requests in one message: conflicting.** 52% in an Amazon internal dataset (secondary citations; the original abstract opened gives no share) [snippet] https://aclanthology.org/2024.lrec-main.218.pdf ; 4.2% in MIntRec2.0 by a different definition [snippet] https://arxiv.org/pdf/2403.10943 . Abstract confirming only that it happens in "many" scenarios [read] https://aclanthology.org/N19-1055/
- **Length:** replies to the planning agent averaged 8.7 words, often fragments like "sounds good". [read] https://arxiv.org/html/2509.24073v4
- **Vague and relative times:** people say "after dinner", "around bedtime", "before leaving the house"; for "after dinner" most chose 6:00–8:15 pm. Explicit delays ("7 minutes from now") were sometimes dropped by the model. [read, preprint] https://arxiv.org/html/2605.23085 . Virtual-assistant queries contain more vague times than news text. [snippet] https://aclweb.org/anthology/2021.iwcs-1.14.pdf
- **Why people rephrase:** in 928 rephrase pairs from one commercial assistant, speech recognition error was the largest labelled cause (31.7%), then language understanding (17.3%); 38.7% showed no error. No overall rephrase rate. Voice only. [read] https://ar5iv.labs.arxiv.org/html/1707.03968
- **Not found:** prevalence of typos, shorthand ("tmr", "hw"), "tonight"/"tomorrow", or pronouns in calendar follow-ups. A typology of chatbot-input errors exists without a rate [snippet] https://aclanthology.org/2024.lrec-main.158

## 3. What makes people give up or stop trusting

**Expectation gap and discoverability**
- Interviews with 14 users: expectations were "dramatically out of step" with how agents worked, especially about capability and goals. [read, abstract] https://www.microsoft.com/en-us/research/?p=285179

**Failures (Google study: 199 crowdsourced failures, 12 interviews, 268-person survey)** [read] https://ar5iv.labs.arxiv.org/html/2303.00164
- Response failures hurt trust most; an incorrect action was the worst for perceived integrity.
- Users usually did not quit outright: they stopped using it for the failed task for a while, or did it manually. Recurring failures made abandonment more likely.
- Forgiveness was easier when they understood the cause or had a workaround; trust came back through low-stakes successes.
- Ratings rely on recall and hypothetical scenarios.

**Repair often fails**
- Older adults: 25.5% of 632 errors fixed on the immediate retry; intent errors 27%, capability limits 10.8%; repetition was the usual strategy; error rates did not clearly improve over four weeks. [read] https://arxiv.org/html/2403.02421

**Proactive agents get ignored**
- 24% of turns ignored; 32% of conversations ended with the agent's message unanswered. Problems included pushing its own agenda, replying too fast to seem to listen, and hallucinating. Change over the 14 days was not in the part read. [read] https://arxiv.org/html/2509.24073v4

**Silent errors**
- Google PAIR defines them as failures neither user nor system registers, calls background errors the most dangerous, and notes users rarely report them. Guidance, not measurement. [read] https://pair.withgoogle.com/chapter/errors-failing/
- No measured study of silent task or calendar errors on retention was found.
- Related: users of an AI commitment-reminder email (45 surveyed, Microsoft workers) complained of inaccurate or outdated items (27%) and items already done or tracked elsewhere (20%); 36% valued being reminded of forgotten things. [read] https://arxiv.org/html/2403.01365

**Latency**
- Classic limits: 0.1 s feels instant, 1 s keeps the train of thought, beyond 10 s attention drifts; show progress and offer interrupt. [read] https://www.nngroup.com/articles/response-times-3-important-limits/
- Spoken VR agent, 54 university participants: latency above 4 s degraded experience; natural fillers improved perceived speed, a loading icon did not significantly. Voice, not text. [read] https://arxiv.org/html/2507.22352v1
- No text-chat abandonment threshold found.

**Confirmation fatigue**
- NN/g: confirmations work only when rare and specific; overuse trains automatic "Yes"; prefer undo; match friction to risk. Expert guidance. [read] https://www.nngroup.com/articles/confirmation-dialog/
- Developers report giving up on reviewing permission details under time pressure and fatigue. [snippet] https://arxiv.org/pdf/2610.06047
- No measured rubber-stamping rate for assistants acting on personal data was found.

## 4. Over-reliance, and undo versus confirmation

**Over-reliance**
- Cognitive forcing (making people think before accepting) cut over-reliance versus simple explanations (199 participants), but the most effective designs were rated worst and helped high need-for-cognition people more. Decision tasks, not planning. [read] https://arxiv.org/abs/2102.09692
- Reminder research (review): people set more reminders than optimal; in one paradigm forgetting was about 5% with reminders versus 45% without; no clear evidence offloading damages unaided memory, though that evidence is short-term. [read] https://pmc.ncbi.nlm.nih.gov/articles/PMC9971128
- Student genAI studies link routine trust with lower engagement; correlational and about coursework, not planning. [snippet] https://arxiv.org/pdf/2601.22430

**Confirmation and undo**
- Multi-step agent, 48 participants: 81% preferred checkpoints during the task over one at the end; completion 13.5% faster, mainly by catching early errors (about 29% saved) versus almost none for mid or late errors. Users wanted more checks for important tasks. Not an undo comparison. [read] https://arxiv.org/html/2510.05307v2
- 20 CS students with a general agent: approval wanted most for sending email (4.65 of 5) versus 2.4–2.85 elsewhere; 18 of 20 wanted a preview; 8 of 20 were surprised by an unannounced file write. Small, one site, confounded. [read] https://arxiv.org/html/2607.18257
- Amershi et al. guidelines include: make clear what the system can do and how well (G1, G2), efficient correction (G9), scope when in doubt (G10), remember recent interactions (G12). [read] https://www.microsoft.com/en-us/haxtoolkit/library/
- **Not found:** a controlled comparison of undo against confirm-before-apply for assistant actions on personal data.

## Implications for a chat planner

The planner: chat creates, edits, plans and completes tasks, runs timers, answers questions; every change is a card the user must Apply.

| Evidence | My inference (untested) |
|---|---|
| 26–42% of SMCalFlow turns refer back; 8–16% revise | "Move it to Friday" and "no, 4 not 5" are core cases. Keep a salient-item memory, including unapplied cards; a correction should replace the pending card, not add a second one. Ask when two referents fit. |
| Multi-intent share unknown (4%–52%) | Handle several requests anyway; show one card per change plus "Apply all". Never silently drop a part; say which part was not understood. |
| Vague times are common and interpreted inconsistently | Resolve "tonight", "next week", "in two weeks" to an absolute date and time printed on the card, editable there. Test around midnight. |
| Typo and shorthand prevalence unmeasured | Include "tmr", "hw", fragments and misspellings in the test set; measure on real use rather than assuming. |
| Retry usually fails when it is just repetition | On failure say what was not understood, offer choices or an example, and link to the manual screen. Do not repeat the same "I didn't get that". |
| Wrong actions damage trust most; users retreat per task | A wrong date on a card is the main risk: show old → new, highlight guessed fields, and report after Apply what actually changed. Verify the write and show failures loudly. |
| Silent failures are the most dangerous | Timers and reminders need visible state; surface stale cards, conflicts, and timers that ended while the app was closed. Stopping a timer should accept casual wording. |
| Overused confirmations get rubber-stamped | With Apply on every change and heavy chat use, fatigue is a real risk. Keep cards one-line scannable, allow batch Apply, make Apply keyboard-reachable, add Undo after Apply. Consider later, as an opt-in, apply-then-undo for timers and completion; keep preview for deletes and bulk edits. This is a product decision. |
| Expectation gap; low discovery | Show example requests in the empty state and state limits plainly when out of scope. |
| 4 s degrades spoken interaction; 10 s limit | Handle timer and simple commands deterministically in about 1 s; show progress and Cancel for slow model replies. |
| Proactive messages often ignored | Keep check-ins opt-in, short and dismissible; accept status updates ("done with the lab") as input. |
| People over-set reminders; forcing effort is disliked | Do not add thinking friction. Show realistic load when planning so easy capture does not overfill the week. |

**Worth measuring in the app (local only):** Apply / edit / dismiss rate per action type, time to Apply, Undo use, rephrase-after-failure rate. Very fast, near-100% Apply would suggest cards are no longer being read.
