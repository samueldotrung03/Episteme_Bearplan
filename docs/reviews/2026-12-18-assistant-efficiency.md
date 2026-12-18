# Assistant scope and efficiency — December 18, 2026

Baseline `c966eb6` (`origin/design-rules`), isolated branch
`refine/astra-g06-verification`; Linux/Python 3.12.16. No personal data,
credentials, live models, provider requests, settings, shared records, or schema
changes. No commit or push. G-06 and all hardware/live-model gates remain open.

## Existing boundary enforced

The code already advertised a narrow read-tool list to each specialist, but the
dispatcher resolved tool names against the global read registry. The fix derives
the dispatch allowlist from the exact advertised tools. A request outside it
consumes a lookup slot and returns a short correction listing only that route's
available tools; nothing is read and nothing is added to Sources for the denied
call. Errors for wrong arguments also suggest only enabled alternatives. The
existing general reader may still use its six declared read tools. Valid calls,
source cards, proposals, Apply and Undo stay unchanged. No new tools or model
roles were added. This enforces the existing spec rather than changing it.

Acceptance: a plan specialist asking for a lookup outside its assigned scope
gets a local correction and can still complete an allowed day-plan lookup. The
regression uses a fake model and mocked dispatcher, so neither actual lookup is
run; it checks exact dispatch, in-scope source receipt and unchanged DB tables.

```sh
.venv/bin/python -m pytest -q tests/test_assistant_specialist_scope.py \
  tests/test_assistant_g06_journey.py tests/test_assistant_actions.py \
  tests/test_assistant.py tests/test_assistant_answers.py \
  tests/test_assistant_carryover.py tests/test_deadline_not_past.py
```

**115 passed in 12.85s.** `git diff --check` passed. Full combined app checks
belong to the integration branch. Rerun the fixed live 30-case suite on the Mac
before asserting that local model recovery from a denied call is satisfactory.

## Measured simulation: why a small turn can re-send a lot

Temporary SQLite with 60 synthetic Research tasks, each titled “Interview NN”
and with approximately 430 characters of repeated synthetic checklist notes.
Ran `AssistantService` with the repository's deterministic `FakeProvider`,
counted `len(json.dumps(messages).encode())` at each provider invocation,
and compared every DB table before and after each case. No mutations occurred.
Direct case asked “What is planned today?”; paged cases asked to compare
interview tasks by theme, then requested literal “Interview” search pages.
Specialist page sequences used limits/offsets `5/[0]`, `5/[0,5,10,15]`, and
`20/[0,20,40]`. Intents/topics were fixed fixtures, not live-model predictions.

| Scenario | Classifications | Reader requests | Message JSON bytes per reader request | Outcome |
| --- | ---: | ---: | --- | --- |
| Today plan | 1 | 0 | — | Direct code answer, one source group |
| One 5-task page | 1 | 2 | 1,983 → 6,814 | Answer, one source group |
| Four 5-task pages | 1 | 5 | 1,983 → 6,827 → 11,672 → 16,519 → 21,366 | Answer, four source groups |
| 20-task pages | 1 | 2 | 1,983 → 20,344 | Cumulative context limit, stopped before third reader request |

Reader tool schema was another 3,201 JSON bytes per request. Router message
JSON was 4,220–4,234 bytes, plus an 805-byte route schema. Four small pages
therefore re-send **58,367 message JSON bytes** over five reader requests,
plus the repeated schemas and router. These are serialized fixture bytes,
**not tokenizer counts, cache hits, latency, or model-quality results**.

Source checks: `backend/domain/assistant.py` caps reader message JSON at
24,000 bytes per request (not including tool schema), read lookups at 10 and
reader requests at five; one earlier classifier gives six inference requests
maximum, even though only two model *roles* run. Real Ollama requests also
check installed-model membership and tool capabilities. “Direct” skips the
reader, not the classifier; explicit clarification buttons and Apply/Undo are
code-only continuations. Reader requests carry the current turn and its
lookups, not the entire saved chat. `backend/platform/ollama.py` configures
4,096 router and 8,192 reader context tokens; the application's byte cap is
not a token guarantee. Search limits response rows, but it currently filters
matching tasks in Python before slicing pages, a separate scaling issue to
measure if a larger synthetic vault makes lookups slow.

## Recommended next measurement, not implemented or authorized as a new slice

1. **Baseline before tuning.** Run the existing `tools/m5_evaluation.py` on
   installed Qwen3 8B and any candidate separately, with same synthetic data
   and cold/warm repeated cases. Record exact outputs/source IDs, correct
   clarification, unauthorized writes (must stay zero), calls by stage, median
   and p95 end-to-end wall time, and the difference between model load, prompt
   evaluation and generation. Log counts/times only, not prompts or personal
   notes. Ollama documents those fields and, on versions that return it, the
   explicit cached-token count: [Ollama API metrics](https://github.com/ollama/ollama/blob/main/docs/api.md#conventions).
   Don't infer cached tokens from payload size. The historical 30/30 in the
   November review does not certify a new model or build.
2. **Prefer smaller useful results, not simply more context.** Compare the
   current search response with title/project/due/status-only first results;
   retrieve full notes only when asked. Include 5-, 20- and 60-result cases,
   Unicode notes and evidence appearing on later pages. Check answer accuracy
   and necessary sources before promoting it. [Liu et al., TACL 2024](https://aclanthology.org/2024.tacl-1.9/)
   found that long input position can affect retrieval accuracy in their tested
   models/tasks; this motivates a BearPlans A/B, not a performance claim about
   BearPlans or Qwen. No response/context limits were raised tonight.
3. **Keep learning as reviewed evidence, not automatic permissions.** Promote
   a reproduced failure to synthetic regression, keep novel wording held out,
   and rerun prior pass cases before changing prompts, retrieval or model.
   When authorized, consider an explicit Today/Week shortcut that can bypass
   the classifier for a typed read, rather than guessing user intent from any
   free-text phrase. Keep edits and every save behind the same Apply and
   revision checks. Do not store conversation history to improve cache numbers.

Suggested pathspec: `backend/domain/assistant.py`,
`tests/test_assistant_specialist_scope.py`,
`docs/reviews/2026-12-18-assistant-efficiency.md`.
