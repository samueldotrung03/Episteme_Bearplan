# Score: 06 - Local AI assistants (planning, tutoring, personal knowledge on Qwen3 4B/8B)

Evaluator: independent. Scored on 2026-12-18 against `criteria.md`.
**What was scored:** the approach recommended in section 5 of the findings, "AI as the voice, not the brain". Code owns facts, dates, plans and writes. The LLM parses input, asks questions and explains. Every change goes through a proposal card. The score weighs the **minimal v1** most: the `assistant_events` log, a capture inbox parsed by the 4B model, and a weekly review coach on End Week. The fuller v2-v3 (hybrid search, Socratic tutor, quiz drafter, solver-based replanner) counts as the roadmap.

## Scores

| Criterion | Score (1-5) | Justification |
|---|---|---|
| C1 Evidence strength (.20) | 2 | The cited RCTs (Bastani, Kestin, Tutor CoPilot, Fan, Khanmigo) back the guardrail *principles*. But they test tutoring that v1 leaves out, all used GPT-4-class models or human tutors, and Bastani's guarded tutor only *avoided harm* without beating control. Nothing cited tests a capture parser or an AI review coach. The findings admit there is "no direct evidence for small local models". |
| C2 Fit for a student's day (.15) | 4 | Capture runs every day (loose todos, syllabus lines, deadlines), the review coach runs every week, and search and study mode help with exams and coursework. Most of the study value sits in the later phases, not in v1. |
| C3 Lasting motivation (.15) | 3 | It supports autonomy (the student writes his own reflection, proposes-not-applies, an honest Answer mode) and competence (facts computed by code, no shaming). It does nothing for relatedness, and it is a support layer rather than a motivation engine, so its pull after the first month is unproven. |
| C4 Wellbeing and low risk (.10) | 4 | Explicit guards against over-reliance (Socratic default, a logged reveal, a reliance index), no coins for AI output, neutral tone, and numbers filled in by code. What remains is wrong content from a small model and, in later phases, a tutor that hands out answers. |
| C5 Build effort for one developer (.15) | 4 | v1 reuses the router, proposal cards, date parser, stats and End Week. It adds one table, a capture entry point, a review screen and two eval suites, which makes about 1.5-3 weeks realistic (the findings say 1-2). The fuller version is closer to 8-12 weeks than the stated 4-8. |
| C6 Local AI fit (.10) | 4 | Designed for 4B/8B from the start: no thinking mode, JSON-schema `format`, validation by code and placeholder numbers. Capture on the 4B model is untested, though (the repo's own eval found the 4B model "completed fewer cases"), and quality depends on careful structured output. |
| C7 Privacy and data ownership (.05) | 5 | Everything stays in local SQLite and on localhost Ollama, remote models are rejected, embeddings run locally, and the event log keeps metadata only, never conversation text. |
| C8 Measurable inside BearPlans (.10) | 4 | `assistant_events` gives acceptance, edit-before-apply, undo and validator-rejection rates per intent and model at low cost, and planned-vs-done is already logged. But those measure the *assistant's* quality, while the *student's* gain rests on an n=1 ABAB test and a noisy delayed re-ask comparison. |

## Weighted total

| Criterion | Score | Weight | Product |
|---|---|---|---|
| C1 | 2 | 0.20 | 0.40 |
| C2 | 4 | 0.15 | 0.60 |
| C3 | 3 | 0.15 | 0.45 |
| C4 | 4 | 0.10 | 0.40 |
| C5 | 4 | 0.15 | 0.60 |
| C6 | 4 | 0.10 | 0.40 |
| C7 | 5 | 0.05 | 0.25 |
| C8 | 4 | 0.10 | 0.40 |

0.40 + 0.60 + 0.45 + 0.40 + 0.60 + 0.40 + 0.25 + 0.40 = **3.50 / 5.0**

## Confidence: medium

- **What supports the scores.** I checked three load-bearing claims against their sources, and all three hold (details below). The findings label evidence, repo facts and inferences honestly, and they state the main limits themselves.
- **What keeps confidence at medium.** The benefit of v1 is almost entirely inferred. I did not check the effort estimates against the BearPlans code. The latency and quality numbers for small models depend on hardware and have no eval run behind them yet.

## Single biggest risk

The AI layer may take weeks without measurably helping Samuel study or plan better. Two things make this likely:

- **The positive tutoring results do not transfer cleanly.** Each one used GPT-4 plus content written by experts. A 4B/8B tutor or quiz drafter that is wrong or too eager to give answers can repeat Bastani's pattern: practice scores go up while unassisted learning goes down (-17%).
- **The cheap v1 features have no outcome evidence.** The capture parser and review coach may end up as polish rather than drivers of better work.

If it happens, the time goes to evidence-backed study features from other topics, such as spaced retrieval practice.

## Top 3 features to build (ranked)

1. **Capture inbox, with the `assistant_events` log built alongside it.** It fills an explicit gap (BearPlans has no capture inbox), gets used every day, and is pure extraction into a schema, which suits the 4B model, with code resolving dates and projects through the existing proposal card. The log is what every later AI feature is judged by. **Effort: 4-6 days**, including the 60-case capture eval and a hotkey or Feed field. Before adding the LLM, test whether rules plus the existing date parser already cover most inputs.
2. **Hybrid local search plus a "Related" panel (FTS5 + sqlite-vec + nomic-embed-text, no generative model).** It is the safest, highest-value second-brain feature: real snippets with their sources, nothing to hallucinate, and it fills the semantic search gap. It needs a thin `notes` table first, or there is little to search. **Effort: 7-10 days**, including the notes table, chunking, embedding job, retrieval eval and UI. Pin sqlite-vec, which is pre-v1.
3. **Weekly review coach on End Week.** Code computes the facts, the 8B model writes 2-3 questions with numbers only as placeholders, and the student writes the reflection, which is saved as a note. It turns End Week into a real review, which is another stated gap, at low hallucination risk, and it links weeks together ("last week you said..."). **Effort: 4-6 days**, including the 10-week eval suite.

(I left out the Socratic tutor and the quiz drafter on purpose. They carry the most value and the most risk on a small model. Build them only after spaced repetition exists and with the code-enforced hint ladder.)

## Overstated or wrong in the findings

- **Tutor CoPilot is a weaker analogue than presented.**
  - The study gave AI-suggested prompts to *human* K-12 tutors. It did not put AI in front of a student, so using it as a model for a student-facing "coach that asks" is a stretch.
  - The "10 pp more likely to ask students to explain their thinking" figure comes from a secondary article (FutureEd), not the study abstract. The abstract says "increasing the use of probing questions and reducing generic praise".
  - Calling that "the mechanism" overstates what is a behavioural association.
- **Kestin sample.** "194 analysed students" is really 194 *eligible*. Post-test analyses used 142 students in the AI condition and 174 in the in-class condition, because the design was a crossover. The headline effect is right: 0.63 SD linear, 0.73-1.3 SD quantile.
- **Strong framing from little evidence.** The summary and the review-coach design lean on Kosmyna (a 54-person preprint) and Gerlich (correlational). The findings flag both as weak, which is good, but the design rationale still uses them as support.
- **Repo lessons overgeneralised.**
  - "Every successful project's core is retrieval with citations" rests on a convenience sample of 7 repos.
  - "None of them connects knowledge to time, tasks and learning" was not checked against task or calendar AI tools, which were not surveyed.
- **Effort.** The 4-8 extra weeks for v2-v3 looks optimistic for one developer: a notes data model, PDF/bCourses ingestion, the Socratic ladder, the quiz pipeline, a greedy scheduler then CP-SAT, and 8 eval suites. 8-12 weeks is more realistic.
- **BFCL reading.** "About one in three tool-use scenarios goes wrong" is a loose reading of an aggregate benchmark score. Treat it as a rough signal only.
- **Need for an LLM in capture.** The findings never ask whether capture needs an LLM at all. A rules-first parser could cover most cases faster and with no failure mode from the model.
- **Self-experiment.** Randomly assigning real exam topics to Answer mode could cost Samuel learning on graded material. The randomisation should use low-stakes or review topics.
- **Confirmed as stated, with small caveats.**
  - Bastani (+48% / +127% on practice, -17% unassisted, "largely mitigated" by GPT Tutor): confirmed. The findings correctly note that the tutor did not beat control.
  - Kestin's "a system prompt could not reliably provide enough structure to scaffold problems with multiple parts": confirmed.
  - Tutor CoPilot (700+ tutors, 1,000+ students, +4 pp, +9 pp for lower-rated tutors, about $20 per tutor per year): confirmed.

## Spot-checks performed (sources opened)

1. ideas.repec.org abstract of Bastani et al., PNAS 2025: numbers match.
2. PMC12179260, Kestin et al. 2025: the effect size and the prompt-scaffolding quote match. The sample size wording is slightly off.
3. nssa.stanford.edu, Tutor CoPilot: the headline numbers match. The "explain thinking" figure is secondary.

## Verdict: **Build next**

The approach is sound, private and measurable, and it is the right architecture for any AI in BearPlans. But its evidence for real gains is weak, and the best-supported study features (retrieval practice, spaced repetition) come from other topics.

- **Build first:** the capture inbox plus the `assistant_events` log (about 1 week). It can start alongside whichever topic is built first.
- **After spaced repetition exists:** search, the review coach, then the guarded tutor and quiz drafter.
