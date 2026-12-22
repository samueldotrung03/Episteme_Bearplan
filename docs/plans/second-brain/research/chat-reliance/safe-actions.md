# Turning natural-language requests into safe changes to tasks, plans and timers

Researched 2026-12-22 with web search and page fetch only. **read** = the page was opened; fetched pages were condensed by a small model, so check wording and numbers against the source before quoting. **snippet only** = seen in search results, not opened.

## 1. Several changes in one message

**Accuracy**
- On 2024-era 7B-class models, whole-sentence intent accuracy fell sharply with more intents: MixATIS 77.6–80.4% (one), 50.9–55.3% (two), 28.0–31.5% (three); MixSNIPS 88–90%, 80–81%, 65–68%. [read](https://arxiv.org/html/2403.04481v3)
- With more instructions per prompt, all-satisfied success falls while per-instruction success stays fairly high. [snippet only](https://arxiv.org/html/2509.21051v1)

**Production patterns**
- Todoist Ramble lists several proposed tasks in a preview, accepts spoken corrections ("Actually I meant…", "Remove that"), and adds nothing until the person ends the session or presses Add. The page describes this for new tasks only, not edits to existing ones. [read](https://www.todoist.com/help/articles/dictate-to-add-tasks-with-ramble-P1Raq7vVF)
- HAX G9 includes undo of automated actions and batch editing among its correction patterns. [read](https://www.microsoft.com/en-us/haxtoolkit/guideline/support-efficient-correction/)
- Editors and agent tools offer per-change keep/undo, side-by-side old and new values, and rechecking a stale preview. [snippet only](https://code.visualstudio.com/learn/foundations/reviewing-and-controlling-agent-changes), [snippet only](https://www.braze.com/docs/user_guide/brazeai/operator/reviewing_actions)

**Gaps.** I found no controlled study comparing one batch card with one-at-a-time confirmation, and none on partial-failure wording. Approval habituation is raised as a risk ([CaMeL](https://arxiv.org/html/2503.18813), read), but I found no primary source for the widely repeated approval-rate percentages.

## 2. Follow-ups and references

- SMCalFlow keeps a dataflow graph of the dialogue. `refer` retrieves an earlier node (favouring recent, salient ones); `revise` builds a modified *copy* of an earlier computation. Failures are stored as results, the agent asks, and the answer is applied as a revision. [read](https://ar5iv.labs.arxiv.org/html/2009.11423)
- Explicit refer/revise beat inlining: all turns .665 vs .606; reference turns .574 vs .465; revision turns .565 vs .474. [same, read](https://ar5iv.labs.arxiv.org/html/2009.11423) Even then, reference and revision turns were well below perfect.
- State-tracking accuracy falls on later turns, partly from early errors carrying forward; the common metric overstates this. [snippet only](https://arxiv.org/pdf/2203.03123)
- LLMs averaged a 39% drop in multi-turn, underspecified settings versus single-turn, mainly from unreliability; after a wrong turn they "do not recover". [read](https://arxiv.org/abs/2505.06120) (Generation tasks, not action assistants.)
- Google's conversation design: support one-step correction ("No, 7 AM"), do not treat a correction as a plain rejection, and do not restart the whole dialogue to fix one detail. [read](https://developers.google.com/assistant/conversation-design/confirmations)

## 3. Clarification

- HAX G10: when unsure of the goal, disambiguate or do less. [read](https://www.microsoft.com/en-us/haxtoolkit/guideline/scope-services-when-in-doubt/)
- Google: explicit confirmation is for actions hard to undo (e.g. deletion) or costly misunderstanding; otherwise restate and proceed. [read](https://developers.google.com/assistant/conversation-design/confirmations)
- Failed answers: second prompt gives more help (options, examples, best guess), not a repeat; give up gracefully after two no-matches and offer another route. [read](https://developers.google.com/assistant/conversation-design/errors) (Written for voice.)
- PAIR: for likely typos ask "did you mean", say what the system cannot do, and let the person take over. [read](https://pair.withgoogle.com/chapter/errors-failing/)
- Candidate count: in search clarification panes, two options got the lowest satisfaction; 3–5 were better with no consistent best (MIMICS-Duo "good": .65 at two, .75–.85 at 3–5). [read](https://arxiv.org/html/2402.01934v1) Web search, not task assistants.
- Tool-using LLMs tend to invent missing arguments instead of asking. [read, abstract](https://arxiv.org/abs/2409.00557) Benchmarks disagree on whether models over- or under-ask. [snippet only](https://arxiv.org/html/2602.10525v1)

**Gap.** No measured limit on the number of clarifying questions for task assistants. More questions and turns went with lower satisfaction in product search ([snippet only](https://arxiv.org/html/2402.01934v1), related work).

## 4. Dates, times, durations

| Phrase | Documented behaviour |
|---|---|
| "Friday" | Chrono by default may pick the *past* Friday; `forwardDate: true` picks the coming one ([read](https://github.com/wanasit/chrono/blob/master/README.md)). Todoist: the coming one ([read](https://www.todoist.com/help/articles/introduction-to-dates-and-time-q7VobO)). Recognizers-Text returns both past and future when unanchored ([read](https://github.com/microsoft/Recognizers-Text/discussions/2501)). |
| "next Friday" | Duckling: the Friday in the following week ([read](https://raw.githubusercontent.com/facebook/duckling/main/Duckling/Time/EN/Rules.hs)). Todoist: "the second Friday to occur"; its own page's further explanation is muddled ([read](https://www.todoist.com/help/articles/introduction-to-dates-and-time-q7VobO)). Speakers disagree; no percentage found ([snippet only](https://www.druide.com/en/reports/theres-always-next-week)). |
| "this weekend" | Todoist: the coming Saturday; "next weekend": the second-next; weekend day configurable. Duckling: an interval Friday 18:00 to Monday 00:00 ([read](https://raw.githubusercontent.com/facebook/duckling/main/Duckling/Time/Helpers.hs)). |
| "next week" | Todoist: next Monday, configurable. |
| "end of month" / "end of week" | Todoist: last day of the month. Duckling has an "end of month" rule and a generic "end of <week>" rule; I found no exact "end of week" definition. |
| "in 3 days" | Todoist: counted from today. |
| "11/12" | Duckling US rules: month/day ([read](https://raw.githubusercontent.com/facebook/duckling/main/Duckling/Time/EN/US/Rules.hs)). dateparser: default `DATE_ORDER` MDY, but locale order preferred by default ([read](https://dateparser.readthedocs.io/en/latest/settings.html)). So the same text means different days by locale. |
| Year rollover, past dates | dateparser `PREFER_DATES_FROM` defaults to `current_period`, not future (same page). Todoist rolls a passed *time* to tomorrow; its page does not say what a typed past date does. |
| "midnight", "12 am/pm" | NIST calls them ambiguous (which day, which boundary) and suggests 11:59 p.m., 12:01 a.m. or 24-hour form ([read](https://www.nist.gov/pml/time-and-frequency-division/times-day-faqs)). Duckling maps midnight to hour 0. |
| DST | RFC 5545: a repeated local time means the first occurrence; a skipped one uses the pre-gap offset ([read](https://www.rfc-editor.org/rfc/rfc5545#section-3.3.5)). Python `fold=0/1` selects the offset; it does not raise ([read](https://docs.python.org/3/library/zoneinfo.html), which documents only the repeated case). |

- Fantastical previews the parsed item while the person types, lets them adjust it, and treats quoted text as literal. [read](https://flexibits.com/fantastical/help/adding-events-and-tasks)
- Todoist lets a click turn a wrongly recognised date word back into plain text ("monthly report"). [read](https://www.todoist.com/help/articles/use-task-quick-add-in-todoist-va4Lhpzz)

**Not verified:** SUTime's rules (site unreachable); Fantastical's rules for "next <weekday>" (not on the page read).

## 5. Name matching

The weakest-evidenced question. I found no study of fuzzy matching in task assistants and no vendor design rule on when it is safe to act on a fuzzy match.
- HAX's example: ask "Bill G. or Bill C.?" instead of calling the wrong one. [read](https://www.microsoft.com/en-us/haxtoolkit/guideline/scope-services-when-in-doubt/)
- PAIR: ask "did you mean" for likely typos. [read](https://pair.withgoogle.com/chapter/errors-failing/)
- Contact-resolution patents score near matches and then confirm or offer a choice. [snippet only](https://patents.google.com/patent/US10706843) (Possible designs, not shipped behaviour.)

## 6. Untrusted text in titles and notes

- OWASP LLM01 (2025): constrain behaviour; validate output formats; filter input and output; least privilege; human approval for high-risk actions; segregate and mark external content; adversarial testing. [read](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)
- OWASP Excessive Agency (LLM06 in 2025): minimise tools, their functions and permissions; avoid open-ended tools; run in the user's context; require approval; check authorisation downstream (complete mediation); sanitise. [read](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/) A 2026 edition renumbers it. [snippet only](https://cloudsecurityalliance.org/articles/the-owasp-top-10-for-llm-applications-2026-what-changed-and-why-it-matters)
- Design patterns: **action-selector** (model maps a request to predefined actions; results never return to it), plan-then-execute, dual model, context minimisation. For a calendar assistant: confirmation helps only if the person is attentive; even a quarantined model can be manipulated. [read, first 100k characters](https://arxiv.org/html/2506.08837v2)
- CaMeL keeps untrusted data out of control flow (77% vs 84% AgentDojo utility undefended); approval fatigue and side channels remain. [read](https://arxiv.org/html/2503.18813)
- Spotlighting (marking untrusted text) cut attack success from over 50% to under 2% in its tests [read](https://arxiv.org/abs/2403.14720), but adaptive attackers bypassed 12 published defences, most above 90% [read](https://arxiv.org/abs/2510.09023). Do not treat marking or prompt instructions as a boundary.

## Implications for a chat planner

### What the evidence supports
1. A small model should not be assumed reliable on two or three changes at once.
2. Previewing several proposed items before anything is saved is shipped practice.
3. Explicit reference and revision operations beat leaving the model to infer history.
4. Ask when the goal is unclear; support one-step correction; stop looping after about two failures.
5. Relative dates have no universal meaning: documented tools disagree.
6. The strongest injection control is architectural: the model cannot choose actions from stored text.

### My inferences (not tested by any source here)
- **Compound messages:** split into clauses first (code or a separate model pass), run the existing one-change pipeline on each, and show one card with a row per change that can be unticked. Show "2 of 3 understood" with the unread clause quoted; never drop one silently. Apply ticked rows in order, recheck each revision, report each result, keep successes, and give Undo both per row and for the batch. If one row depends on another, block it when the first fails. Cap the batch (about five).
- **Follow-ups:** keep a small code-owned record, not a transcript: the last shown list in order (for "the second one"), the last proposed card, the last applied change and the open question. Resolve "it" only when exactly one candidate exists. "Move it to Friday" before Apply replaces the card; after Apply it makes a new revision-checked change. "Cancel" drops the pending card or question; "undo that" targets the last applied change and says which. If a message could mean either, ask. Expire the record on a timeout, app restart or new list. This keeps the model memoryless.
- **Clarification:** one question per missing field; show up to about five candidates with distinguishing details (date, project, status) plus "none of these"; accept number, name or correction; after two misses, open the normal editor.
- **Dates:** always print the resolved weekday and full date on the card. Ask, or offer two choices, for "next <weekday>", numeric dates, midnight, past dates and DST gaps or repeats. Pick future dates by default and state the rule. Keep "in 3 days" (a date) separate from "3 days" (a duration).
- **Names:** act directly only on a unique exact match after light normalisation (case, spacing, punctuation, leading "the"). Treat plurals, typos, partial names and duplicates as *choices to offer*, even when there is only one. Never fuzzy-match silently for complete, delete or timer finish.
- **Untrusted text:** never put notes in the classifier prompt; send titles only if unavoidable, delimited. Accept only a fixed set of actions and check that every copied value appears in the *current user message*. Render titles and notes as plain text, with no live links or remote images. Test with hostile titles.

### Still open
Batch versus sequential confirmation, fuzzy-match thresholds, and how long follow-up state should live need your own tests with real users.
