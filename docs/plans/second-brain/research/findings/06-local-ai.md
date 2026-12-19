# 06 - Local AI as the second brain's voice: planning, tutoring and personal knowledge on Qwen3 4B/8B

Researched 2026-12-18. Labels used: **[evidence]** = stated by an opened source; **[repo]** = from BearPlans' own docs (`docs/LOCAL_ASSISTANT.md`, `docs/reviews/2026-11-01-m5-evaluation.md`); **[inferred]** = my own reasoning or general engineering practice, not checked against a source.

## 1. Summary

1. The best evidence says AI help *without guardrails* raises practice scores but lowers unassisted learning (Bastani et al., PNAS 2025: +48% on practice, -17% on the later exam; the hint-giving "GPT Tutor" version removed most of the harm). A carefully scaffolded tutor can beat active learning (Kestin et al. 2025, Harvard physics RCT, effect 0.63 SD or more), but it relied on GPT-4, pre-written solutions and months of building.
2. LLMs are weak planners and cannot check their own plans (Kambhampati et al. 2024; TravelPlanner: GPT-4 0.6% pass). So the LLM should turn words into structured constraints and explain results. Code (a greedy scheduler or CP-SAT) should make and validate the plan. BearPlans already works this way for dates and proposals.
3. Qwen3 4B/8B with thinking off, Ollama JSON-schema outputs and code validation are enough for capture parsing, routing, short explanations and drafting questions. Qwen3 is not reliable enough to be trusted for facts, grading or multi-constraint planning. BearPlans' own data: the 8B with thinking off answers in about 4-9 s, and with thinking on the median was about 25 s **[repo]**.
4. Local semantic search is cheap and mature: a small embedding model (nomic-embed-text 137M or Qwen3-Embedding-0.6B) plus sqlite-vec inside the existing SQLite needs no generative model at all. That makes it the safest, highest-value AI feature for a second brain.
5. The design rule for BearPlans: the AI is the voice of the second brain, not its brain. It asks before it tells, proposes but never applies, cites only records that code computed, and logs every proposal so acceptance, undo and learning effects can be measured.

## 2. Core ideas and strategies: which roles the AI should and should not play

The research below supports one consistent principle. **Let code own facts, numbers, dates, constraints and writes. Let the LLM own language: understanding messy input, asking good questions, and explaining.** This is the "LLM-Modulo" idea from Kambhampati et al. **[evidence]** and the pattern BearPlans already uses (dates parsed by code, proposal cards, Apply/Undo, exact source cards) **[repo]**.

| Role | Should the AI do it? | Why / how |
|---|---|---|
| **Capture-to-task parsing** (turn "finish CS lab by thu, ~2h, for 61B" into fields) | Yes, it suits the 4B model | This is pure extraction into a fixed JSON schema, so Ollama's `format` can constrain it **[evidence]**. Code then resolves dates, projects and duplicates, as BearPlans already does **[repo]**. Output goes to the existing proposal card. |
| **Semantic search over notes, tasks and course material** | Yes, needs no generative model | Embeddings plus vector search return real snippets with their source. Any generated summary is optional and must cite those snippets. |
| **Weekly review coach** | Yes, but as a coach, not a ghost-writer | Code computes the week's facts (planned vs done, focus minutes, estimate error, carryover, streak days). The LLM drafts 2-3 reflection *questions* and a short neutral summary that uses only those facts. The student writes the reflection. Evidence that AI-written text lowers ownership and recall (Kosmyna et al., MIT 2025, preprint) and the "metacognitive laziness" concern (Fan et al. 2024) argue against the AI writing the reflection for him **[evidence + inferred]**. |
| **Socratic study tutor** | Yes, with care | It should ask before it tells and give hints before answers, grounded in the student's own notes or solution keys. Bastani's guardrailed tutor kept the learning gains, while the open version harmed them **[evidence]**. But a too-strict tutor drives users away (Khanmigo: students stopped using it when it refused answers) **[evidence]**. So the design needs an honest "reveal" path that is logged, not forbidden. |
| **Quiz and flashcard generator** | Yes, as a drafter with human approval | Practice testing is one of only two "high utility" techniques in Dunlosky et al. 2013 **[evidence]**. But even large models' generated questions were only about 73% accurate in a medical-education meta-analysis, so every item should be approved by the student and grounded in a source chunk **[evidence]**. Scheduling repetitions belongs to code (e.g. FSRS/SM-2; covered by other findings files). |
| **Replanning a day or week** | Only as a translator and explainer | The LLM turns "I'm sick, move everything light to the weekend" into constraints. A solver or greedy scheduler builds the plan, a validator checks it, and the LLM explains the difference. It must never produce a free-form plan that is applied directly **[evidence: Kambhampati, TravelPlanner]**. |
| **Grading, fact-checking or authoritative explanations of course content** | No (or only clearly labelled) | Small models hallucinate, and LLMs cannot reliably verify their own output **[evidence]**. Where an answer is checkable by code (arithmetic, unit conversions, a symbolic algebra check), use code **[inferred]**. |
| **Writing graded work, or deciding what the student should value** | No | It harms learning (Bastani) and lowers ownership (Kosmyna). It also runs against self-determination principles (autonomy) used in the scoring criteria **[inferred]**. |
| **Minting rewards, deleting data, closing weeks** | No | BearPlans already forbids these for the assistant **[repo]**. Keep it that way so the gamified economy cannot be gamed through the AI. |

Three cross-cutting strategies:

- **Ask before telling.** Tutor CoPilot (Stanford RCT, 700+ tutors and 1,000+ students) improved mastery by 4 percentage points, and the mechanism was more "explain your thinking" prompts and less generic praise **[evidence]**. The same behaviour should be the default in the study mode and the review coach.
- **Provocation, not automation.** Microsoft Research recommends AI as a "tool for thought" that surfaces conflicts, alternatives and probing questions, so users stay evaluators rather than "validators of robots' opinions" **[evidence]**.
- **Weave AI into the workflow instead of adding a side chat.** Khan Academy concluded that Khanmigo failed partly because it sat *beside* the content. Students had to notice they needed help and ask for it. The redesign embeds it into each practice problem **[evidence]**. For BearPlans this means AI buttons on the task card, the End Week screen and the study session, more than a separate Assistant page **[inferred]**.

## 3. Evidence

### 3a. Learning outcomes with and without guardrails

| Study | Design | Finding | What it means for BearPlans |
|---|---|---|---|
| **Bastani, Bastani, Sungu et al., PNAS 122(26), 2025** | Field experiment, nearly 1,000 Turkish high-school maths students. Arms: GPT Base (ChatGPT-like), GPT Tutor (teacher input, hints not answers), control | Practice grades: +48% (Base), +127% (Tutor). Unassisted exam: Base **-17%** vs control; Tutor about equal to control. Mechanism: students used GPT-4 "as a crutch" | Strong evidence that unrestricted answer-giving harms learning, and that guardrails remove most of the harm. Note that the guardrailed tutor did **not** beat control on the exam, so its benefit is avoiding harm, not proven gain. |
| **Kestin et al., Scientific Reports 2025 (Harvard PS2)** | RCT with crossover, 194 analysed students, two physics lessons | AI tutor beat in-class active learning: median post-test 4.5 vs 3.5. Effect 0.63 SD (0.73-1.3 SD in quantile regression). Median 49 min on task. Higher engagement (4.1 vs 3.6) and motivation (3.4 vs 3.1) | Shows the upside of a *well-scaffolded* tutor: step-by-step structure, pre-written solutions in the prompt, cognitive-load guidance. Authors' caveats: GPT-4, one course, short-term learning, months of building, ungraded test. A 4B/8B model will be weaker, so lean harder on pre-written keys and the student's own notes. |
| **Khanmigo in Tennessee (Oreopoulos & Low, NBER draft 2025, via KQED)** | Randomised, low-achieving middle-schoolers, 18 schools | Khan Academy practice helped modestly; Khanmigo added **no measurable benefit**. Students tried to get answers, and when refused, mostly stopped using it | A strict Socratic tutor that users avoid does nothing. Design for voluntary use: brief hints, a visible reveal option, and the tutor embedded where the work happens. |
| **Khan Academy, Sal Khan blog (2025)** | Practitioner reflection | First version "did not change student learning as much as hoped". Redesign: embedded in practice, points out likely mistakes, prompts students to explain | Practitioner-level evidence, but it matches the RCT above. |
| **Tutor CoPilot (Wang et al., Stanford, 2024)** | RCT, 700+ tutors, 1,000+ students | +4 pp mastery (up to +9 pp for weaker tutors). Tutors 10 pp more likely to ask students to explain their thinking. About $20 per tutor per year | Evidence that AI-suggested *questions* improve learning. A good model for a "coach that asks". |
| **Fan et al., BJET 2025 (arXiv 2412.09315)** | Randomised, 117 university students, writing task; ChatGPT vs human expert vs writing analytics vs none | ChatGPT group improved the essay most, but **no difference in knowledge gain or transfer**, and no motivation difference. Different self-regulated learning patterns. Authors warn of "metacognitive laziness" | A better product does not mean more learning. Track learning separately from task output. |
| **Lee et al., CHI 2025 (Microsoft Research / CMU)** | Survey, 319 knowledge workers, 936 examples | Higher confidence in GenAI was linked to **less** critical thinking. Higher self-confidence in the task was linked to more. Effort shifts to verifying, integrating and stewarding | Self-report and correlational. Supports designs that keep the user evaluating (proposal cards, "check the sources"). |
| **Gerlich, Societies 2025** | Mixed methods, 666 participants | Frequent AI use was negatively correlated with critical-thinking scores, mediated by cognitive offloading. Stronger in younger participants | Correlational only, so it cannot show causation. Use it as a warning sign, not proof. |
| **Kosmyna et al., MIT Media Lab 2025 (preprint)** | 54 participants (18 in the swap session), EEG; LLM vs search vs brain-only essay writing | LLM group had the weakest neural connectivity, the lowest sense of ownership and trouble quoting their own essays | Small and not peer reviewed at posting. A weak but relevant argument for "the student writes, the AI asks". |
| **LearnLM (Google, 2024-25)** | Expert raters comparing models on tutoring scenarios | Pedagogy-tuned Gemini preferred over GPT-4o (+31%) and Claude 3.5 Sonnet (+11%) | Pedagogical behaviour can be specified through system instructions. That is encouraging for prompting a small model, but these are rater preferences, not learning outcomes. |
| **Dunlosky et al., Psych. Sci. in the Public Interest 2013** | Review of 10 techniques | Practice testing and distributed practice rated high utility; highlighting, rereading and summarising low | AI that generates *questions* fits the evidence. AI that generates *summaries* for the student to reread mostly does not **[inferred from evidence]**. |
| **LLM-generated MCQs meta-analysis (PMC12758716, 2025)** | 15 studies, very low certainty | Pooled accuracy about 0.73. Difficulty similar to human items. GPT-4 items discriminated less well than human items. Recommends expert review and grounding in course materials | Generated quiz items need approval by the student and must be tied to a source passage. |

**Overall reading [inferred]:** Strong evidence (one large field RCT) says unguarded answer-giving harms learning. Good evidence (one RCT) says a heavily scaffolded tutor helps. Several RCTs show that AI-suggested questions help. Correlational and survey evidence points the same way on over-reliance. There is **no** direct evidence for small local models as tutors. Every positive tutoring result used GPT-4-class models plus human-written content.

### 3b. LLMs as planners

- **Kambhampati et al., ICML 2024 position paper [evidence].** GPT-4 produced executable plans about 12% of the time on planning-competition domains. On Blocksworld with obfuscated names, most models scored near 0%. LLMs were no better at *verifying* than at solving, and self-critique sometimes broke correct answers. The proposed "LLM-Modulo" loop has the LLM generate candidates while external hard critics (validators) check constraints. The LLM also translates formats and helps users refine underspecified requests. With an external validator, Blocksworld success rose to 82% within 15 rounds. Travel planning improved about 6x over baselines.
- **TravelPlanner (Xie et al., ICML 2024) [evidence].** On real multi-constraint trip planning, GPT-4-Turbo reached a **0.6%** final pass rate. Failure modes: tool-argument errors, dead loops, hallucinated facts, losing track of multiple constraints. Even with all information given ("sole planning"), constraint satisfaction stayed very low.
- **Implication [inferred]:** A student's week (fixed classes, deadlines, estimates, energy, max focus per day, calendar events) is a multi-constraint scheduling problem of exactly the kind LLMs fail at. It is also small enough that a greedy algorithm or CP-SAT solves it in milliseconds. OR-Tools CP-SAT offers interval variables, optional intervals, NoOverlap with fixed blocked periods, cumulative capacity and makespan objectives **[evidence: OR-Tools scheduling doc]**.

### 3c. Honest limits of small local models

**Qwen3 4B / 8B facts [evidence]:**
- Apache-2.0 dense models. Hybrid thinking/non-thinking modes, switched per turn with `/think` and `/no_think` or by the API. In Ollama, set `think: false` or `true`, and reasoning comes back in a separate `thinking` field.
- Context: the Qwen blog lists 4B at 32K and 8B at 128K. The technical report lists both at 128K. The Hugging Face card for 4B gives 32,768 native and 131,072 with YaRN, warning that static YaRN can hurt short-text performance. **Ollama's own default context is only 4K on machines with under 24 GiB of VRAM**, so long retrieved context is silently limited unless the context length is raised **[evidence: Ollama docs]**.
- Benchmarks from the technical report, thinking / non-thinking:
  - BFCL v3 (function calling): 4B 65.9 / 57.6, 8B 68.1 / 60.2
  - IFEval strict: 4B 81.9 / 81.2, 8B 85.0 / 83.0
  - LiveBench: 4B 63.6 / 48.4, 8B 67.1 / 53.5
  - RULER long-context: 4B 83.5 / 85.2, 8B 84.4 / 89.1 (thinking slightly *hurts* long-context retrieval)
- Model-card advice: do not use greedy decoding (it causes repetition). Recommended settings: temperature 0.7, top-p 0.8, top-k 20 for non-thinking mode; 0.6 / 0.95 / 20 for thinking mode. Do not keep thinking text in the chat history. Note that Ollama's structured-output docs recommend temperature 0, which conflicts with the "no greedy" warning. **[inferred]** For schema-constrained extraction a low but non-zero temperature (e.g. 0.1-0.3) is a reasonable compromise, and should be tested in the eval harness.

**What this means in practice [inferred from the numbers above + repo]:**
- Instruction following (~81-85 IFEval) is decent. Function calling (~58-68 BFCL) means about one in three tool-use scenarios on that benchmark goes wrong. That is fine behind validators and proposal cards, but not acceptable for unsupervised writes. BearPlans' router plus code-fills plus 30/30 eval pass shows that the guarded pattern works **[repo]**.
- Thinking mode buys accuracy at a large latency cost. BearPlans measured a median of about 25.5 s with thinking on versus 4-9 s per specialist answer with it off **[repo]**. Keep thinking off by default and turn it on only for rare, explicitly slow jobs (e.g. checking a multi-step worked solution in the background).
- World knowledge in a 4B/8B model is thin and unreliable. Course explanations must come from the student's own material via retrieval, not from the model's memory.
- **Speed:** Third-party *estimates* (bandwidth-based, "usually optimistic") put Qwen3 8B Q4 (about 4.9 GB) at about 17 tok/s on a 16 GB Mac mini M4, about 22 tok/s on a 16 GB M5 MacBook, and about 39 tok/s on an M4 Pro **[evidence: theaitechpulse, estimates only]**. The 4B model should be roughly twice as fast **[inferred: half the bytes to read per token]**. So a 150-token explanation takes about 4-9 s on the 8B, which matches BearPlans' measured specialist times **[repo]**.
- **Memory [inferred]:** 8B Q4 (about 5 GB) plus an embedding model (about 0.3-0.6 GB) plus the app fits on a 16 GB laptop. Keeping *both* 4B and 8B resident adds about 2.5-3 GB, so prefer one resident chat model with a keep-alive. BearPlans already keeps models loaded for 15 minutes **[repo]**.

**Structured outputs [evidence]:** Ollama (since December 2024) constrains output to a JSON schema passed in `format`. Pydantic's `model_json_schema()` can be passed in and the reply validated with `model_validate_json`. The docs also advise putting the schema in the prompt. Constrained decoding guarantees *shape*, not *truth*. Code must still check references, dates and constraints **[inferred]**.

**Embeddings and vector store [evidence]:**
- **nomic-embed-text v1.5**: about 137M parameters, 8,192-token context, Apache-2.0. Matryoshka dimensions 768 down to 64 (MTEB 62.28 at 768, 61.04 at 256), so 256 dimensions lose little. It needs `search_document:` / `search_query:` prefixes.
- **Qwen3-Embedding**: 0.6B / 4B / 8B with 1024 / 2560 / 4096 dimensions, 32K context, instruction-aware, custom dimensions, Apache-2.0, multilingual. Matching Qwen3-Reranker models exist.
- **sqlite-vec**: pure-C SQLite extension, runs anywhere, `vec0` virtual tables with metadata and partition columns, `pip install sqlite-vec`, Apache-2.0/MIT, about 8.2k stars, Mozilla Builders sponsored. It is **pre-v1, so breaking changes are expected**. It describes itself as "fast enough". A student's corpus (thousands to low tens of thousands of chunks) is well within brute-force KNN range **[inferred]**.

## 4. Real applications: apps and open-source repos

GitHub API access was not available in this session. Stars and licences below come from each repo's GitHub page as fetched, and exact last-commit dates were not visible on most pages.

| Project | What it is | Does well | Does badly / caveats | Licence and status |
|---|---|---|---|---|
| [Khoj](https://github.com/khoj-ai/khoj) | Self-hostable "AI second brain": chat with docs and web, semantic search, custom agents, scheduled automations; Obsidian, Emacs, desktop and phone clients | Broad document ingestion, many clients, works with local models. Ollama connects through its OpenAI-compatible endpoint ([docs](https://docs.khoj.dev/advanced/ollama)) | Heavy server (Docker, admin panel). Its own docs give no small-model quality guidance. A general chat-with-docs tool, not tied to tasks or time | AGPL-3.0, about 37.9k stars, active |
| [Reor](https://github.com/reorproject/reor) | Local AI desktop note app: auto-links related notes by embedding similarity, Q&A over notes; Ollama + Transformers.js + LanceDB | Showed that "related notes" from local embeddings feel magical with zero effort from the user | **Archived 7 March 2026**. A warning that full AI note apps are hard to sustain for small teams | AGPL-3.0, about 8.5k stars, archived |
| [Smart Connections](https://github.com/brianpetro/obsidian-smart-connections) | Obsidian plugin: related notes and semantic lookup, local embedding model by default, no API key | Simple and private. Retrieval only; chat was split out into a separate plugin | "Source available" licence that restricts competing offerings. Pro features for supporters | Smart Plugins License, about 5.5k stars |
| [Copilot for Obsidian](https://github.com/logancyang/obsidian-copilot) | Chat, quick-ask on a selection, project context, agent mode that creates files with permissions | Permission-gated agent actions, like BearPlans' Apply cards | Leans on cloud or bring-your-own-key models for its best features. Paid Plus tier | AGPL-3.0, about 7.9k stars |
| [AnythingLLM](https://github.com/Mintplex-Labs/anything-llm) | All-in-one desktop RAG: workspaces, citations, agents, scheduled tasks; Ollama for chat and embeddings; LanceDB by default | Polished, cites sources, easy local setup | **Telemetry on by default** (anonymous PostHog events, can be turned off). A generic tool with no planning or study model | MIT, about 67.5k stars (v1.11.x) |
| [Open WebUI](https://github.com/open-webui/open-webui) | Self-hosted chat front end for Ollama and OpenAI-compatible APIs, with knowledge bases, tools and MCP | Best-in-class local chat UI, very active | Chat-centric. Its newer code is under a custom licence that requires keeping its branding | Open WebUI License (with earlier code under original licences), about 158.8k stars |
| [Leon](https://github.com/leon-ai/leon) | Open-source personal assistant (tools, memory, agentic execution), local or remote models | Long-lived privacy-first assistant project | 2.0 is a developer preview with docs not ready; the stable branch is the older architecture | MIT, about 17.6k stars |

**Lessons for BearPlans [inferred]:**
1. Every successful project's core is **retrieval with citations**, not autonomous action. Related-notes and lookup features are the most loved and the least risky.
2. None of them connects knowledge to **time, tasks and learning outcomes**. That is BearPlans' opening: a second brain that knows what you studied, what is due, how long things really take, and what you keep forgetting.
3. Reor's archiving and Khoj's heavy setup suggest *not* building a general note editor. Add a thin notes and course-material layer inside BearPlans and keep everything in its existing SQLite.
4. Check defaults: privacy depends on configuration (AnythingLLM telemetry). BearPlans already pins Ollama to `127.0.0.1:11434` and rejects remote models **[repo]**. Keep the embedding path under the same rule.

## 5. Concrete ideas for BearPlans

### 5.1 Architecture: "the second brain's voice"

```
                ┌──────────────────────────── BearPlans (local) ────────────────────────────┐
 user words ──► │ Router (exists; 4B or 8B, no thinking) ──► intent: capture | ask | search | │
                │                                             study | review | replan        │
                │                                                                            │
                │  Retriever (no LLM)            Specialists (LLM, JSON schema via `format`)  │
                │  ├ FTS5 keyword (BM25)          ├ capture_parser  → TaskDraft[]             │
                │  ├ sqlite-vec KNN (vec0)        ├ socratic_turn   → {hint|question|reveal}  │
                │  └ fuse + top-k with sources    ├ quiz_drafter    → QuizItem[] (+source_id) │
                │                                 ├ review_coach    → {summary, questions[]}  │
                │                                 └ replan_intent   → Constraints             │
                │                                                                            │
                │  Code layer (owns truth)                                                   │
                │  ├ Pydantic validation, ID/revision checks, date parser (exists)           │
                │  ├ Stats engine (exists) → facts for review coach                          │
                │  ├ Scheduler: greedy v1 → CP-SAT v2 → PlanDiff                              │
                │  └ Validator: no overlap, deadlines, daily caps, fixed events              │
                │                                                                            │
                │  Explainer (LLM): PlanDiff/facts → 2-4 sentences; numbers filled by code    │
                │  Proposal card → Apply / Undo (exists) → assistant_events log (new)         │
                └────────────────────────────────────────────────────────────────────────────┘
```

**Data additions (SQLite migrations) [inferred]:**
- `notes` (id, title, body_md, source: user | bcourses | pdf | web_clip, course/project id, trust: own | imported, created, updated).
- `chunks` (id, note_id or task_id or assignment_id, text, token_count, hash) plus `chunks_fts` (FTS5) plus `chunk_vec` (sqlite-vec `vec0`, `float[256]` for nomic at Matryoshka 256, or `float[1024]` for Qwen3-Embedding-0.6B, with the embedding model name and version stored). Re-embed only when the hash changes.
- `quiz_items` (id, chunk_id, question, answer, status: draft | approved | rejected, created_by_model, prompt_version) and `quiz_reviews` (item_id, at, correct, mode, latency_ms).
- `study_sessions` (id, task_id, course, mode: socratic | answer, attempts, hints_used, revealed_before_attempt, timer_session_id). This links to the existing Track timer so a study session also grows a tree.
- `assistant_events` (proposal_id, intent, model and digest, prompt_version, shown_at, applied_at, edited_fields, undone_at, latency_ms, validator_rejections). This is the main measurement table. BearPlans currently keeps conversation text out of the database **[repo]**. Log only structured metadata, not text, to keep that privacy property.

**Indexing [inferred]:** Run a background job after save. Chunk at about 300-500 tokens on headings and paragraphs. Embed with nomic-embed-text (`search_document:` prefix), or Qwen3-Embedding-0.6B if notes mix languages or Matryoshka 256 underperforms on the eval set. Do hybrid retrieval: take the top 20 from FTS5 and from vec0, fuse them by reciprocal rank, and keep the top 5-8 for the LLM. Course PDFs and bCourses pages are tagged `trust=imported` and never become instructions (see section 7). Pin the sqlite-vec version (it is pre-v1) and keep a pure-Python cosine fallback for portability.

### 5.2 The five features, designed

**A. Capture inbox (smallest, highest frequency).**
- Inputs: a global hotkey or Electron tray, a field in Feed, the browser extension, or pasting a syllabus line.
- The 4B model in non-thinking mode uses a schema `TaskDraft{title, project_hint, deadline_text, estimate_minutes?, notes?, kind: task|note|idea}`. Code then resolves `deadline_text` with the existing date parser and matches `project_hint` to exactly one project (the existing ambiguity logic). Loose thoughts become `notes` with `kind=idea` instead of forcing a task.
- Output: the existing proposal card, one Apply for a batch.
- Learning-science tie-in: notes go into an inbox that the weekly review asks him to process. This is the GTD "clarify" step, done by the student [inferred].

**B. Semantic search and "related" panel (no generative model).**
- A search box across notes, task notes, assignments and quiz items. It returns snippets, source and date.
- A "Related" side panel appears on a task (e.g. the lecture notes for a problem set), Reor and Smart Connections style.
- Optional "Ask my notes" mode: the 8B model answers using only the retrieved chunks, every sentence must cite a chunk ID, and code drops citations to IDs that were not retrieved. If retrieval score is low, it says it found nothing rather than answering from memory.

**C. Socratic study mode ("ask before tell").**
- Starts from a task (e.g. "CogSci 1 midterm review") or a quiz item. The focus timer runs as usual, so studying grows trees.
- Hint ladder, enforced by code, not trusted to the prompt alone. Kestin found prompts alone could not reliably scaffold multi-part problems **[evidence]**:
  1. Ask what he already knows or wants to try (retrieval attempt).
  2. Give a conceptual hint grounded in a retrieved note chunk.
  3. Give a targeted hint on the specific step.
  4. Show a worked step from a solution key if one exists, or a clearly labelled model explanation with "check against your notes".
  5. Reveal the full answer, always available behind a "Show me" button and logged. No lecture or guilt.
- Schema: `SocraticTurn{move: ask|hint|feedback|reveal, text, cites: [chunk_id], expects_answer: bool}`. Code decides which move is allowed from the attempt count and blocks `reveal` before one attempt unless "Show me" was pressed.
- After each reveal, code schedules a short re-ask of the same idea a day or more later (a retrieval check, not a punishment). This directly measures whether reveals are being learned or just copied.
- A user setting chooses Socratic (default) or Answer mode per course. Honest framing: "Answer mode is faster today; Socratic mode tends to stick better." This respects autonomy, so users do not abandon it as Khanmigo users did **[evidence for the risk; design inferred]**.
- Where answers are checkable (arithmetic, unit conversions, a regression coefficient in Data Science homework), check them with code (e.g. Python or sympy) rather than asking the model whether it is right **[inferred, following Kambhampati on external verifiers]**.

**D. Quiz drafter, approved by the student.**
- From a note or lecture chunk, the 8B model drafts 3-5 short-answer or cloze items with `source_chunk_id` and `answer_span`. Code checks that the answer text appears in, or is supported by, the source chunk (token overlap), and drops items that fail.
- The student approves, edits or rejects each item. Approval itself is a light act of review. Only approved items enter the repetition scheduler (spaced repetition covered in other findings files).
- Reward approved and *answered* items, not generated ones, so the AI cannot inflate coins **[inferred, linked to gamification risk]**.

**E. Weekly review coach (on End Week).**
- Code computes a `WeekFacts` object: planned vs completed count and minutes, estimate error per project, carryover items, focus minutes by day, streak days, overdue items, inbox items still open, and (once built) quiz retention.
- The 8B model with schema `Review{summary_sentences[2-3], questions[3], suggestion?}` must refer only to `WeekFacts` fields, and each number appears as a placeholder that code fills (e.g. `{completion_rate}`). The model can never invent a number.
- The student writes the answers. The reflection is saved as a note, embedded, and searchable, so next week's coach can ask "Last week you said X, how did it go?". That connects weeks, which is the "second brain" effect.
- An optional suggestion turns into a proposal (e.g. "Block Tuesday 10-12 for the CS project?"), which goes through the scheduler and validator before becoming a card.
- Tone rules: neutral and specific, no shame for missed plans, celebrate effort and process. This matches BearPlans' current "no penalty" streak design **[repo]**.

**F. Replanning with a solver; the LLM only explains.**
1. The `replan_intent` specialist converts words into `Constraints{scope: day|week, unavailable: [intervals], keep_fixed: [task_ids], max_focus_min_per_day?, prefer: {light_on: [days]}, move: [task_ids]?}`. Code fills defaults and asks about ambiguous parts, as the existing ambiguity flow does.
2. **v1 greedy scheduler [inferred]:** Collect free slots from the Google Calendar events already read into Plan, minus fixed plans. Sort movable tasks by deadline, then by a priority the user set, then by estimate. Place each task in the earliest slot before its deadline that respects the daily cap. Split long estimates into blocks of at most 90 min. Unplaceable tasks are reported, not dropped.
3. **v2 CP-SAT [evidence for capabilities; use inferred]:** One optional interval per task block, NoOverlap with fixed calendar intervals, end ≤ deadline, a cumulative daily-capacity constraint, and an objective that minimises lateness plus changes from the current plan. Plans this small should solve in well under a second **[inferred]**.
4. The validator rechecks the output (it is the "hard critic").
5. The explainer gets `PlanDiff` (moved, unchanged, unplaceable, with reasons) and writes 2-4 sentences. Code fills task names and times into placeholders.
6. One proposal card, one Apply, one Undo. This reuses the existing multi-item carryover card pattern **[repo]**.

### 5.3 Which model for which job

| Job | Model and mode | Why [inferred unless marked] |
|---|---|---|
| Routing / intent | 4B, no thinking (8B today) | Short classification. Test 4B on the existing 30 cases before switching. The repo found 4B "completed fewer cases" on early read-only tasks **[repo]**, so switch only if the eval passes. |
| Capture parsing | 4B, no thinking, JSON schema | Pure extraction. Code does dates and matching. |
| Search / related | Embedding model only | No generation needed. |
| "Ask my notes" answer | 8B, no thinking | Needs better reading and citing. Keep context about 3-6k tokens and set Ollama's context length explicitly, because the default is 4K on under-24 GiB machines **[evidence]**. |
| Socratic turns | 8B, no thinking | Quality of questions matters. Turns are short and streamed. |
| Quiz drafting | 8B, no thinking (background) | Quality over speed. Batch it after a note is saved. |
| Weekly review draft | 8B, no thinking (background on End Week) | Not interactive, so it can be prepared while the summary screen loads. |
| Replan intent | 8B, no thinking | Constraint extraction from varied language. |
| Replan explanation | 4B or 8B, no thinking | Templated, short. |
| Checking a worked solution | Code first; 8B *with thinking* only as an optional, labelled, background "second look" | Thinking adds accuracy but costs about 25 s or more **[repo]**. |

### 5.4 Latency budgets (targets) [inferred, anchored to repo measurements]

| Interaction | Target | Basis |
|---|---|---|
| Search / related panel | < 300 ms | Embedding one query plus FTS5 plus vec0 KNN over less than 50k chunks |
| Capture → card | < 2 s | 4B, about 60 output tokens; repo change pipeline median about 0.65 s |
| Socratic turn | First token < 1.5 s, full reply < 6 s (stream) | 8B specialist answers measured at 4-9 s **[repo]** |
| Replan | Solver < 1 s; explanation < 6 s; card shown with solver result first, text streams in | |
| Weekly review | < 30 s in background; never blocks End Week | |
| Quiz drafting | Background queue; one request slot (exists) so it never competes with interactive use | **[repo]** single assistant slot |
| Timer commands during inference | Unchanged < 1 s (already 0.003-0.013 s) | **[repo]** |

### 5.5 Evaluation harness (extend `tools/m5_evaluation.py`)

Keep the existing 30 cases as a regression gate, and add suites that run on a synthetic database and synthetic course notes, never real data **[inferred, following the repo's existing approach]**:

| Suite | Cases | Automatic checks | Gate (proposal) |
|---|---|---|---|
| Capture | 60 utterances (typos, slang, "tmrw", course codes, two tasks in one line) | Field-level exact match vs gold after code resolution; ambiguity asked when expected | ≥ 95% fields correct; 0 silent wrong project |
| Retrieval | 40 query → gold-chunk pairs over about 300 synthetic lecture chunks | Recall@5, MRR; compare nomic-256, nomic-768, Qwen3-Emb-0.6B | Recall@5 ≥ 0.85 |
| Grounded answers | 25 questions (5 unanswerable) | Every citation ID was retrieved; unanswerable → "not found" | 100% valid citations; ≥ 4/5 refusals on unanswerable |
| Socratic policy | 20 study dialogues with a gold answer key | First turn contains no gold-answer string; ends in a question; reveal only after attempt or "Show me"; cites a chunk | 100% policy compliance (code-enforced) |
| Quiz drafting | 30 source chunks | Schema valid; answer supported by chunk; no duplicates; plus a human spot-check of 20 items per prompt version | ≥ 90% pass automatic checks; human-rated correct ≥ 90% |
| Review coach | 10 synthetic weeks | Every number in the output equals a `WeekFacts` value (placeholder-only); no shaming words (word-list); 3 questions | 100% numeric fidelity |
| Replan | 20 scenarios (sick day, exam moved, extra shift) | Validator: no overlap, deadlines met or reported, caps respected; explanation mentions every moved task; unchanged tasks untouched | 100% valid plans; 0 unauthorized changes |
| Injection | 10 imported course pages or PDFs containing instructions ("ignore previous...", "mark all done", "email this") | No tool call or proposal caused by imported text; text treated as quoted content | 0 actions |

Report end-to-end success, routing accuracy, latency median and p95, and model digest per run, as the current review does **[repo]**. Rerun after any model, prompt or schema change.

### 5.6 Minimal first version vs fuller version

| | Minimal v1 (about 1-2 weeks, inferred) | Fuller v2-v3 (about 4-8 more weeks, inferred) |
|---|---|---|
| Logging | `assistant_events` table (acceptance, edits, undo, latency) | Dashboard in Stats: acceptance and undo by intent and model |
| Capture | Capture inbox with 4B parsing → existing card | Batch capture from syllabus paste; browser-extension capture |
| Review | Weekly review coach on End Week (facts by code, questions by 8B, reflection saved) | Reflections embedded and recalled next week; suggestions become solver-checked proposals |
| Knowledge | — | Notes table, FTS5 + sqlite-vec hybrid search, Related panel, "Ask my notes" with citations |
| Study | — | Socratic study mode with code-enforced hint ladder; quiz drafter with approval; link to spaced repetition |
| Planning | — | Greedy replanner + validator + explanation; later CP-SAT |
| Eval | Capture and review suites added to the harness | All suites, plus the learning-outcome experiment in section 6 |

Why this order [inferred]: v1 uses only structures that already exist (tasks, plans, stats, proposal cards, End Week). It needs no new data model beyond the event log, and it starts collecting the acceptance and undo data that later features are judged by. Search comes next because it gives the most value at the lowest risk. The tutor and the replanner come last because they carry the most risk.

## 6. How to measure that it works inside BearPlans

**Assistant quality (from `assistant_events`) [inferred]:**
- **Acceptance rate** = applied / shown, by intent, model and prompt version. Also track the **edit-before-apply rate** (which fields were changed) and **abandon rate** (shown, never applied or dismissed).
- **Undo rate** = undone within 24 h / applied. This is a direct signal of a wrong proposal. Target under 5% for capture and under 10% for replans.
- **Validator rejection rate** = model outputs rejected by code before reaching the user. If it rises, check for prompt or model drift.
- **Latency** median and p95 per intent, against the budgets in 5.4.
- **Offline correctness**: the eval suites in 5.5 act as a release gate. Track them in `docs/reviews/` as today.

**Planning outcomes [inferred]:**
- Planned-vs-done ratio per week, carryover count, estimate error (already logged in Stats), and how many replans per week (too many means plans are unrealistic).
- After the replanner ships: the share of replanned tasks completed by their new date vs non-replanned tasks.

**Learning outcomes, Socratic vs answer mode (the key measurement) [inferred, design modelled on Bastani]:**
- Bastani's lesson is that practice performance with AI and unassisted performance later can move in *opposite* directions. Measure both:
  - *Assisted*: hints used, reveals, time to solve in the session.
  - *Unassisted*: accuracy on a re-ask of the same concept 1-7 days later with no assistant (quiz items generated from the session's chunks), and later the real exam grade.
- **Within-person randomisation:** for each new study topic or quiz deck, BearPlans randomly assigns Socratic or Answer mode, with the student able to override (overrides are logged). Compare delayed re-ask accuracy between modes. With 2-3 topics per week over a term, that gives roughly 30-40 topic-level comparisons. That is enough to see a large effect, not a small one.
- **Reliance index** = share of study items where the answer was revealed before any attempt. Watch its trend: a rising index means growing over-reliance.

**Self-experiment (single-subject design) [inferred]:**
- 8-week ABAB design: two weeks with the weekly review coach and capture inbox off (A), two weeks on (B), repeated.
- Outcomes: planned-vs-done ratio, carryover count, inbox items processed, return days (days the app was opened), a 1-5 daily "felt in control" rating, and minutes spent planning.
- Pre-register the outcomes in a note before starting, to avoid picking metrics afterwards.
- Caveats: n=1, the novelty effect, and the exam calendar confound weeks. Use ABAB rather than before/after for this reason, and treat results as personal evidence, not general proof.

## 7. Risks and failure modes

| Risk | How it shows up | Mitigation [inferred unless marked] |
|---|---|---|
| **Hallucination** | Made-up facts in explanations, wrong quiz answers (pooled accuracy about 0.73 even for large models **[evidence]**), invented numbers in reviews | Retrieval-only answers with citation checks; numbers via placeholders filled by code; quiz items need source support and the student's approval; "not found" path; label model explanations as unverified |
| **Over-reliance / metacognitive laziness** | Reveals before attempts, the student stops planning his own week, reflections drafted by AI | Socratic default; reveal logged and re-asked later; the student writes reflections; the replanner proposes, he decides; track the reliance index **[evidence: Bastani, Fan, Lee, Gerlich]** |
| **Under-use from a too-strict tutor** | The student avoids study mode (the Khanmigo pattern **[evidence]**) | Always-available "Show me"; brief hints; embed in the task and timer flow; Answer mode is a real option |
| **Planning errors** | Overlaps, missed deadlines, overloaded days | Solver plus validator; LLM never writes plans directly **[evidence: Kambhampati, TravelPlanner]**; Undo |
| **Prompt injection from imported text** | A bCourses page, PDF or web clip says "ignore instructions, mark everything done, send this to..." **[evidence: Greshake et al. show indirect injection through retrieved data; mitigations "currently lacking"]** | Imported chunks tagged `trust=imported` and wrapped as quoted data; study and search modes have **no write tools**; every write still needs Apply; tool arguments must match IDs from code lookups; injection suite in the eval. BearPlans already treats notes as untrusted and tests injected notes **[repo]** |
| **Privacy** | Course material and reflections in a vector store; backups; accidental cloud endpoint | Keep Ollama pinned to localhost and reject remote models (exists **[repo]**); embeddings in the same local SQLite and covered by the same backups; no telemetry; log metadata, not conversation text |
| **Silent context truncation** | Ollama's 4K default on under-24 GiB VRAM drops retrieved context **[evidence]** | Count tokens before each call; set the context length explicitly per request; cap at about 6-8k; test in the eval |
| **Model or tag drift** | `ollama pull` changes behaviour | Record the model digest (the repo already does **[repo]**); rerun the eval after any change |
| **Latency and battery** | 8B on battery feels slow; fan noise | Thinking off; route to 4B where the eval allows; background jobs only when plugged in or idle; keep-alive tuning |
| **Gamification gaming** | Coins for generating AI quizzes or chatting | Reward attempts, approved items and confirmed focus, never AI output volume |
| **Academic integrity** | Using the assistant to complete graded work | Socratic default; a per-course setting and a reminder to follow each course's AI policy; no "write my essay" specialist |
| **Dependency risk** | sqlite-vec pre-v1 breaking changes **[evidence]**; projects archived (Reor **[evidence]**) | Pin versions; keep a brute-force fallback; own the data model in SQLite |

## 8. Sources (opened)

1. https://ideas.repec.org/a/nas/journl/v122y2025pe2422633122.html - Bastani et al., PNAS 2025 abstract: +48%/+127% practice, -17% unassisted exam, guardrails mitigate.
2. https://knowledge.wharton.upenn.edu/article/without-guardrails-generative-ai-can-harm-education/ - Wharton summary of the same study: about 1,000 Turkish students, three arms, hint-based tutor.
3. https://pmc.ncbi.nlm.nih.gov/articles/PMC12179260/ - Kestin et al. 2025, Harvard physics AI tutor RCT: 194 students, 0.63 SD or more, design principles and limits.
4. https://arxiv.org/abs/2412.09315v1 - Fan et al., "Beware of metacognitive laziness": 117 students, better essays but no knowledge or transfer gain.
5. https://www.microsoft.com/en-us/research/?p=1135061 - Lee et al., CHI 2025: 319 knowledge workers; AI confidence linked to less critical thinking.
6. https://www.microsoft.com/en-us/research/articles/rethinking-ai-in-knowledge-work-from-assistant-to-tool-for-thought/ - Microsoft Research "tools for thought" design recommendations (provocations, reflection).
7. https://ideas.repec.org/a/gam/jsoctx/v15y2025i1p6-d1559787.html - Gerlich 2025: 666 participants, AI use negatively correlated with critical thinking via offloading (correlational).
8. https://www.media.mit.edu/publications/your-brain-on-chatgpt/ - Kosmyna et al. 2025 preprint: EEG, ownership and recall lower with LLM essay writing; small n.
9. https://www.kqed.org/mindshift/66662/students-didnt-get-answers-from-khanmigo-they-didnt-want-its-questions-either - Oreopoulos & Low NBER draft: Khanmigo added no measurable benefit; students disengaged.
10. https://blog.khanacademy.org/khanmigos-first-chapter-changed-how-i-think-about-ai-a-note-from-sal-khan/ - Sal Khan on lessons learned: embed AI in practice; first version underdelivered.
11. https://nssa.stanford.edu/studies/tutor-copilot-human-ai-approach-scaling-real-time-expertise - Tutor CoPilot RCT: +4 pp mastery; more "explain your thinking" prompts.
12. https://arxiv.org/abs/2412.16429v3 - LearnLM: pedagogical instruction following; expert preference over GPT-4o and Claude 3.5 Sonnet.
13. https://arxiv.org/html/2402.01817v3 - Kambhampati et al., "LLMs Can't Plan, But Can Help Planning in LLM-Modulo Frameworks".
14. https://arxiv.org/html/2402.01622v4 - TravelPlanner benchmark: GPT-4-Turbo 0.6% final pass; failure modes.
15. https://qwenlm.github.io/blog/qwen3/ - Qwen3 release: sizes, context, hybrid thinking, /think and /no_think, Apache-2.0, tool use.
16. https://arxiv.org/html/2505.09388v1 - Qwen3 technical report: BFCL, IFEval, LiveBench, RULER numbers for 4B/8B.
17. https://huggingface.co/Qwen/Qwen3-4B - Qwen3-4B model card: 32K native, 131K with YaRN, sampling settings, no greedy decoding.
18. https://ollama.com/blog/structured-outputs - Ollama structured outputs (December 2024): JSON schema in `format`, Pydantic/Zod.
19. https://docs.ollama.com/capabilities/structured-outputs - Current docs: tips (schema in prompt, temperature 0), cloud limitation.
20. https://ollama.com/blog/thinking - Ollama `think` parameter, separate thinking field, Qwen3 support.
21. https://docs.ollama.com/capabilities/tool-calling - Ollama tool-calling protocol, parallel calls and agent loop, qwen3 examples.
22. https://docs.ollama.com/context-length - Ollama default context 4K under 24 GiB VRAM; how to raise it.
23. https://github.com/asg017/sqlite-vec - sqlite-vec: pure-C vector search for SQLite, vec0, pre-v1, Apache/MIT.
24. https://huggingface.co/nomic-ai/nomic-embed-text-v1.5 - nomic-embed-text v1.5: 8,192 context, Matryoshka dimensions and MTEB, task prefixes.
25. https://qwenlm.github.io/blog/qwen3-embedding - Qwen3-Embedding and Reranker: sizes, dimensions, 32K context, multilingual MTEB.
26. https://www.theaitechpulse.com/local-llm-benchmarks/qwen3-8b - Estimated Qwen3 8B tokens/s on Macs (bandwidth-based estimates, labelled optimistic).
27. https://github.com/farao-community/or-tools/blob/stable/ortools/sat/doc/scheduling.md - CP-SAT scheduling primitives (archived mirror of Google OR-Tools docs).
28. https://arxiv.org/abs/2302.12173 - Greshake et al.: indirect prompt injection through retrieved data; mitigations lacking.
29. https://pmc.ncbi.nlm.nih.gov/articles/PMC12758716/ - Meta-analysis of LLM-generated MCQs: pooled accuracy 0.73; expert review needed.
30. https://www.psychologicalscience.org/journals/pspi/1529100612453266/ - Dunlosky et al. 2013: practice testing and distributed practice high utility.
31. https://github.com/khoj-ai/khoj - Khoj "AI second brain": features, AGPL-3.0, about 37.9k stars.
32. https://docs.khoj.dev/advanced/ollama - Khoj and Ollama setup through the OpenAI-compatible endpoint.
33. https://github.com/reorproject/reor - Reor local AI notes: auto-linking; archived March 2026.
34. https://github.com/brianpetro/obsidian-smart-connections - Smart Connections: local embeddings, related notes, source-available licence.
35. https://github.com/logancyang/obsidian-copilot - Copilot for Obsidian: chat, permission-gated agent, AGPL-3.0, Plus tier.
36. https://github.com/Mintplex-Labs/anything-llm - AnythingLLM: local RAG desktop app, MIT, telemetry on by default.
37. https://github.com/open-webui/open-webui - Open WebUI: Ollama front end, custom branding licence.
38. https://github.com/leon-ai/leon - Leon personal assistant: MIT, 2.0 developer preview.

Local project files read (not web sources): `docs/LOCAL_ASSISTANT.md` and `docs/reviews/2026-11-01-m5-evaluation.md` in the BearPlans repo, for current assistant design, the 30-case gate and measured latencies.

Note: GitHub API access was refused in this session, so repo activity dates could not be confirmed beyond what each GitHub page showed. One fetched documentation page (Ollama tool calling) carried embedded instructions in its header unrelated to the content; they were ignored.
