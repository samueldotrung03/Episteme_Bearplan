# Reliability of small local models (4B–12B) for a chat planner

Web research, 2026-12-22. "Read" = the page was fetched and read through a summarising fetch tool (so figures are one step from the source; re-check before quoting publicly). "Snippet" = search result only. Models and benchmarks differ between studies, so do not compare numbers across rows.

## 1. Measured accuracy

**Single-turn vs multi-turn**
- Qwen3 report, BFCL v3 overall: 8B 68.1 thinking / 60.2 non-thinking; 4B 65.9 / 57.6. https://arxiv.org/html/2505.09388 (read, first part)
- BFCL v3 multi-turn (secondary aggregator of the Gorilla CSV, dated 2026-05-28), https://benchmarklist.com/benchmarks/bfcl_v3_multiturn/ (read):

| Model | Overall % | Miss-func % | Miss-param % |
|---|---|---|---|
| Qwen3-8B (FC) | 41.75 | 42 | 40 |
| Qwen3-4B-2507 (FC) | 22.12 | 21 | 15.5 |
| Gemma-3-12B (prompt) | 5.75 | 7.5 | 5 |
| Gemma-3-4B (prompt) | 0.38 | 0 | 0.5 |

  Specialised 8B models score far higher (xLAM-2-8B 70), so size is not the only factor. The official leaderboard (https://gorilla.cs.berkeley.edu/leaderboard.html, snippet) was not read.
- The official BFCL multi-turn score does not check whether the model actually asked for missing information. https://arxiv.org/abs/2610.04429 (abstract read). So "miss-param" above is not a measure of good clarification.

**When not to call / missing arguments**
- When2Call (NAACL 2025), https://arxiv.org/html/2504.18851v1 (read). No Qwen3 or Gemma 3. Qwen2.5-7B-Instruct: macro F1 32.0; follow-up F1 49.9; "unable" F1 11.3; called a tool instead of asking on 38.6% of follow-up cases (that rate was derived from the paper's confusion matrix). Targeted training on a Minitron 8B cut it from 69.5% to about 25%, not to zero. The macro F1 includes an empty "direct" class scored 0.

**Irrelevant tools**
- Qwen3 first-token tool-call rate on irrelevant tools: 4B 0.16% and 8B 0.04% for random tool/query pairs, but 40% and 34% when the query's details map cleanly onto the irrelevant tool's parameters; up to 90% / 82% at the highest mapping level. "Refuse if no tool fits" prompting helped only modestly. https://arxiv.org/html/2604.11322 (read, first part)

**Nested / multi-call**
- NESTful: Llama-3.1-8B full-sequence accuracy 0.06 (1-shot) to 0.16 (3-shot); best 7–8B model listed 0.22. No Qwen3/Gemma 3. https://arxiv.org/html/2409.03797v3 (read)

**Multi-turn conversation**
- All tested LLMs, including small open ones, averaged 39% worse when the request is revealed over several turns; models commit to early assumptions and do not recover. Generation tasks, not tool calling. https://arxiv.org/abs/2505.06120 (abstract read)

**Intent / slot extraction**
- No measured intent or slot accuracy for Qwen3 4B/8B or Gemma 3 4B/12B was found. A 41-model intent study omits them. https://arxiv.org/html/2607.27421 (read). This is the largest evidence gap for a 13-intent router.

## 2. Failure types

- **Gemma 3 has no native tools in Ollama:** no "tools" tag (https://ollama.com/library/gemma3, read); a `tools=` request returns HTTP 400, which a harness can misread as "model chose not to call" (https://arxiv.org/html/2609.26693v1, read). JSON-schema routing does not need native tools.
- **Invented values:** see When2Call above. In a local-agent study, values given for missing records were 3.4–4.5%, pooled over 15 models. https://arxiv.org/html/2612.08648 (read)
- **After a tool fails:** Qwen3-4B/8B retried only 38% / 33% of temporary outages (JSON-in-prompt); 8B reached 83% with the native tool interface. Gemma 3 4B: 0% retries, 33% task success vs Qwen3 92% / 75%. 96 tasks per model, Ollama, RTX GPU. Same source.
- **Date arithmetic:** large models (GPT-4, Gemini 1.5 Pro) scored about 13–16% on date-duration questions, often off by one day. https://arxiv.org/html/2406.09170 (read). Small Llama 3.2 3B / Phi-3.5 mini were 58% / 66% wrong on date-logic questions (https://arxiv.org/pdf/2412.13377, snippet).
- **Counting:** Llama 3 8B counting a word in a list: 37% right at length 10, 11% at 15, 2% at 20; Mistral 7B similar. https://arxiv.org/html/2409.07638 (read). Older models.
- **Tool-list length:** Qwen2.5-7B BFCL fell from 76.95 to 69.24 with 20 candidate functions (https://arxiv.org/html/2603.11495v1, read). Conflicting nuance: for a 7B model, widening a retrieved shortlist from 4 to 16 *gained* 7.3 points (more often contains the right tool), while a 0.5B lost 11.6 (https://neurips.cc/virtual/2026/171201, abstract read). A 13-way intent choice was not measured.
- **Skipping the lookup / ignoring instructions:** When2Call covers the decision, but no rate was found for Qwen3 or Gemma 3 answering from memory when a lookup exists. Not verified.

## 3. Constrained decoding and Ollama

**Decoding effects (conflicting)**
- Format restrictions hurt reasoning tasks but often helped classification; key order matters (a model put "answer" before "reason" and so never reasoned first). Mostly large API models, 2024. https://arxiv.org/html/2408.02442 (read)
- A newer study attributes most drops to mismatched prompts/output formats rather than token masking. https://arxiv.org/abs/2610.35328 (abstract read)
- Free reasoning followed by a constrained answer beat fully constrained output (Llama-3.1-8B on FOLIO 46.3% vs 39.4%; logic/maths, not extraction). https://arxiv.org/html/2502.09061 (read, first part)
- Under a strict JSON contract, 7–9B models (not Qwen3/Gemma 3) lost much accuracy with constrained decoding versus a well-written prompt on maths. https://arxiv.org/html/2605.02363 (read)
- No study isolates a short reasoning field for small-model intent extraction. Test it.

**Ollama behaviour**
- Pass a JSON schema in `format`; docs advise also putting the schema in the prompt, temperature 0, and validating the reply. https://docs.ollama.com/capabilities/structured-outputs.md (read)
- llama.cpp grammars do not show the schema to the model, silently skip some schema features, and (from examples) emit keys in schema order. https://raw.githubusercontent.com/ggml-org/llama.cpp/master/grammars/README.md (read). That Ollama preserves field order is inference; verify on the installed version.
- **Thinking + format bug:** `format` was silently ignored with `think:false` on some models; fixed in 0.31.2. One user report says Qwen3 was affected from 0.30.0 (unconfirmed). https://github.com/ollama/ollama/issues/14645 (read)
- **MLX builds on Mac:** `format` silently ignored on `-mlx` models (0.32.0, Apple M4), GGUF builds honoured it; closed as duplicate of #16563, fix status not checked. https://github.com/ollama/ollama/issues/17183 (read). Further MLX issues: non-terminating whitespace, stray "." prefix (https://github.com/ollama/ollama/issues/18567, https://github.com/ollama/ollama/issues/18441, snippets). `qwen3:8b` default tag is Q4_K_M, 5.2 GB (https://ollama.com/library/qwen3:8b, read).
- Thinking default is per model (`/api/show`); set `think` explicitly. https://docs.ollama.com/capabilities/thinking.md (read)
- **Context default (docs conflict):** 4k under 24 GiB VRAM, 32k at 24–48, 256k above (https://docs.ollama.com/context-length.md); FAQ says 4096 (https://docs.ollama.com/faq.md); Modelfile page says 2048 (https://docs.ollama.com/modelfile.md). All read. Set `num_ctx` explicitly.
- **Truncation:** oldest messages are dropped, system messages and the last message kept; the last message is kept even if still too long. https://raw.githubusercontent.com/ollama/ollama/main/server/prompt.go (read, main branch). Default-on was seen only for the generate handler (nil = true, MLX excluded), https://raw.githubusercontent.com/ollama/ollama/main/server/routes.go (read, partial).
- `keep_alive` default 5 minutes; negative keeps loaded; 0 unloads. FAQ (read).
- **Determinism:** default temperature 0.8, seed 0 (Modelfile page, read). No primary Ollama statement guaranteeing identical output at temperature 0 + seed was found. A BFCL reproduction saw 22–147 of 800 verdicts change between nominally equivalent runs, most for Qwen3-8B (arXiv link not identified in the search summary; snippet, treat as unverified).

## 4. Code-side techniques

| Technique | Evidence | Strength |
|---|---|---|
| Server accepts/repairs near-miss arguments (rename a lone wrong key, wrap a single object in a list) | llama3.1:8b 10/30→24/30; five other models +6 to +21 cells. Authors: not a clean ablation, possible regression to mean. Retry, fewer tools, hints not measured. https://arxiv.org/html/2609.21341 (read) | Weak–moderate |
| Error text that says what to fix | Removing error meaning cost about 10 points (2612.08648, snippet); better wording alone did not stop one model resending a bad shape (2609.21341, read) | Mixed |
| Harness retries outages itself | Small models mostly do not (2612.08648, read) | Moderate |
| Fewer / shortlisted tools | See section 2; also edge-device study, baselines not reported (https://arxiv.org/html/2411.15399v1, read) | Mixed, depends on size and recall |
| Few-shot examples | +21.5 points from 0→5 examples (https://arxiv.org/pdf/2604.20148, snippet); 1.3B coder 1%→56% task accuracy but other small models stayed at 0 (https://arxiv.org/html/2504.19277, read). Fine-tuning helped far more | Moderate, weak for 8B |
| Consolidated tools returning high-signal, computed context; actionable errors | Vendor guidance, not an experiment: https://www.anthropic.com/engineering/writing-tools-for-agents (read) | Guidance |
| Validate function names and arguments before executing | Vendor guidance for Gemma 4: https://gemma.ai/get-started/capabilities/function-calling/ (read) | Guidance |
| Compute dates and counts in code | Supported indirectly by the failure data in section 2; LLM-writes-code time normalisation (https://arxiv.org/pdf/2507.06450, snippet) is not the same comparison | Inferred |
| Check copied spans against the message | **No study measuring this was found** | Unmeasured |
| Validate + one retry | **No isolated measurement found for small models** | Unmeasured |
| Abstain / ask | Models often fail to ask on their own (When2Call; Abstain-R1 https://arxiv.org/pdf/2604.17073, snippet); no prompt-only rate for Qwen3 8B | Problem shown, fix unmeasured |

## 5. Evaluation

- Repeat runs. τ-bench's pass^k (succeeds in all k trials) exposed inconsistency; gpt-4o was under 25% pass^8 in retail. https://arxiv.org/abs/2406.12045 (abstract read)
- Treat test cases as a sample; report error intervals and use paired comparisons between variants. https://arxiv.org/abs/2411.00640 (abstract read)
- Score the decision to act separately on matched complete/incomplete pairs: decision accuracy = mean of "acted when complete" and "held back when incomplete". https://arxiv.org/abs/2610.04429 (abstract read). One-sentence prompt changes moved this while the official score sometimes did not notice.
- Separate serving errors (HTTP 400, unparsed calls, ignored format) from model decisions; report per-seed, not only pooled. https://arxiv.org/html/2609.26693v1 (read)
- Read transcripts, keep a held-out set (Anthropic guide above).

## Implications for a chat planner

**Supported by evidence**
1. 8B beats 4B on multi-turn tool use; Gemma 3 4B/12B are poor at BFCL multi-turn and have no native Ollama tools. Keep qwen3:8b unless a local test says otherwise.
2. Do not rely on the model to decide that information is missing or that no action fits; small models often act anyway.
3. Keep date arithmetic and counting out of the model.
4. Pin Ollama version, a GGUF tag, `think`, `num_ctx`, temperature, seed; check `format` is really enforced.

**My inference (not measured)**
- Span verification in Python should block most invented values, but not a real span put in the wrong slot, a wrong intent, or a dropped second request. Test those three.
- Include hard negatives whose details fit an intent's slots but whose goal does not ("don't add it", "did I add X?", past-tense statements): the 2604.11322 pattern.
- Give every route an explicit "none / unclear" intent; have code require slots per intent and ask.
- The second read-only call should return computed facts (counts, weekdays, totals), with few tools. If a question clearly needs data, have code fetch it rather than let the model choose whether to.
- Keep history short and carry pending-action state in code, given multi-turn degradation and silent truncation.
- A warm model (`keep_alive`) avoids reload delay.

**Suggested evaluation**
- Cases per intent (at least 30) plus adversarial sets: missing argument, two requests in one, irrelevant, negation, correction of a prior turn, relative dates, follow-ups.
- Run each case 3–5 times; report pass-all-k.
- Primary safety metric: unsafe-action rate (a write proposed when none or a different one was wanted). Also: wrong-slot rate, missed-ask rate, needless-ask rate, parse/serving failures, latency.
- Statistics (standard "rule of three", not from the sources): 0 failures in n independent cases gives a 95% upper bound of about 3/n; to claim under 1% unsafe needs about 300 distinct unsafe-opportunity cases. Repeats of one case are not independent.
