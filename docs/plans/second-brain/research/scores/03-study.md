# Score: 03 — Evidence-based study methods (retrieval practice, spacing, FSRS)

Evaluator: independent evaluator agent, 2026-12-18. What was scored: the approach the findings recommend in section 5. Its core is a study layer (cards, py-fsrs scheduling, exams, a review screen, a recall check after each focus session, and coins for doing due reviews whatever the rating), and section 5.8 gives its MVP. Version 2/3 items (AI draft inbox, exam overlay, memory grove) count only where noted.

## Scores

| Criterion | Score (1-5) | One-sentence justification |
|---|---|---|
| C1 Evidence strength (20%) | 5 | The core of the approach rests on several large meta-analyses with consistent effects: retrieval practice (Adesope 2017, g = 0.51 vs restudy, N = 15,427; Yang 2021, g = 0.499, 222 classroom studies, 48,478 students) and spacing (Cepeda 2006/2008). Successive relearning adds course-level replications. The app-specific extras (FSRS's effect on learning outcomes, gamified recall, calibration UI) are thin, and the findings say so. |
| C2 Fit for a student's day (15%) | 4 | It is used every day of the term for classes, quizzes and exams, and it plugs into bCourses, the weekly Plan and the timer. It does nothing for the job search or side projects, and between terms it mostly sits idle. |
| C3 Lasting motivation (15%) | 3 | The competence feedback is real (retention, calibration, readiness), and it supports autonomy (his own cards, retire/flag, skippable prompts). But there is no relatedness, and SRS habits are known to decay once queues build up after the first exam crunch; the mitigations (caps, bulk retire) are proposed but unproven. |
| C4 Wellbeing and low risk (10%) | 4 | The reward design is careful: coins don't depend on the rating, so there is no incentive to lie, cram/farming earns nothing, the streak has no penalty, and there is a rest day. What remains is guilt from review debt and the sting of honest overconfidence numbers. |
| C5 Build effort for one developer (15%) | 3 | The MVP adds 7 tables, a coin_ledger migration, py-fsrs integration, a new review screen, an exam entity and countdown, a post-focus prompt, a streak rule change and calibration stats. With BearPlans' test discipline (~1,260 tests) that is realistically 2-3 weeks, not the claimed 1-2. |
| C6 Local AI fit (10%) | 5 | The MVP needs no LLM at all. The optional Qwen3-8B card drafting is properly fenced in: structured output, a check that each card's quote is really in the source, a draft inbox, and a mode where the model writes questions only. |
| C7 Privacy and data ownership (5%) | 5 | Everything is SQLite plus local Ollama, and course material never leaves the laptop. |
| C8 Measurable inside BearPlans (10%) | 4 | review_log (including r_predicted and pre-reveal confidence) directly gives true retention, calibration (Brier/gamma), queue-cleared days and return days. Whether grades improve is much harder to show: exams are confounded, items are few, and the findings themselves admit one exam can't detect a 10-point effect. |

## Weighted total

| Criterion | Score | Weight | Product |
|---|---|---|---|
| C1 | 5 | 0.20 | 1.00 |
| C2 | 4 | 0.15 | 0.60 |
| C3 | 3 | 0.15 | 0.45 |
| C4 | 4 | 0.10 | 0.40 |
| C5 | 3 | 0.15 | 0.45 |
| C6 | 5 | 0.10 | 0.50 |
| C7 | 5 | 0.05 | 0.25 |
| C8 | 4 | 0.10 | 0.40 |

1.00 + 0.60 + 0.45 + 0.40 + 0.45 + 0.50 + 0.25 + 0.40 = **4.05 / 5.0**

## Confidence: medium

- **High confidence on C1, C6 and C7.** I spot-checked three load-bearing claims against their sources and all three held:
  - **Yang et al. 2021 (PubMed):** g = 0.499, 222 studies, 48,478 students, as cited.
  - **Expertium FSRS benchmark:** 99.6% of users with lower log loss than SM-2, 84.3% where optimized beats default parameters, 9,999 collections and ~350M reviews. The author also admits that the SM-2 comparison cannot be made fully fair and that AUC is "rather unimpressive" for every algorithm. The findings quote all of this correctly.
  - **Rawson & Dunlosky 2022:** "more than 10% (a full letter grade)" on course exams, retention tested 24 days after the exam, reduced anxiety (Higham et al. 2021), and little gain beyond about 3 relearning sessions. This matches, with one wording issue listed below.
- **Medium on C3 and C5.** These are judgement calls about adherence and effort that no source settles.

## Single biggest risk

He stops using it after the first exam crunch. In the MVP every card is written by hand, which takes a lot of time, and due queues pile up once a midterm passes. The evidence only pays off if he keeps doing spaced reviews over weeks, so card-creation burden and review debt (not the science) decide whether this works.

## Top 3 features to build (ranked)

1. **Cards + py-fsrs review screen with an append-only review_log.**
   - Contents: manual qa/cloze cards; Again/Hard/Good/Easy with the next interval shown; flag/edit/retire; review_log storing r_predicted; coins for due reviews whatever the rating.
   - Why first: this is the high-utility core (retrieval + spacing) and it makes everything else measurable.
   - Effort: about 6-8 days.
2. **Recall check after a focus session.**
   - Contents: a 60-90 s brain-dump when a course-linked countdown ends, then "make 1-3 cards in your own words".
   - Why: it reuses the existing timer and tree flow, it is the integration no SRS tool has, and it doubles as a low-friction card-creation path that keeps the generation/paraphrase benefit.
   - Effort: about 2-3 days.
3. **Exam entity + countdown + backward planner.**
   - Contents: code does the date maths and produces Apply-able Plan tasks (learn → spaced relearn sessions → practice exam → light review), so the work shows up in Week view and Google Calendar.
   - Why: it ties studying to deadlines BearPlans already knows from bCourses. Ship the countdown with "cards due before exam" first, and keep the "readiness %" figure out until there is data behind it.
   - Effort: about 4-6 days (countdown alone ~2).

## What the researcher overstated or got wrong

- **The MVP "~1-2 weeks" is optimistic.** The listed scope is closer to 2-3 weeks for one developer who writes tests. A real 1-week slice would be feature 1 alone.
- **"More than 10 percentage points" (sections 2.4 and 3).** The source says "more than 10% (a full letter grade)" and doesn't specify percentage points. The direction and size are right, but the unit is the researcher's.
- **The self-made-flashcard claim (Pan et al., ~10%) comes from a Yahoo news article, not the paper,** and comes from one research group. It is presented confidently, and the MVP rests its "write in your own words" default on it. The design choice is still sensible, but the magnitude is unverified.
- **Interleaving is stretched.** Brunmair & Richter is about category/problem-type learning, and Rohrer 2015 is grade 7 maths. Applying "don't interleave cloze/vocabulary cards" to a multi-course flashcard queue is an extrapolation, not a finding. It is labelled partly [inferred], but the specific g = -0.39 rule is applied more precisely than the evidence allows.
- **Readiness number.**
  - The UI mock shows a precise "predicted exam-day recall 78%" in the queue header, even though the findings themselves say FSRS discrimination is modest (AUC roughly 0.6s).
  - Exam questions are not cards either.
  - Show a range or a coarse label, or leave it out of the MVP.
- **Raising desired retention to 0.95 in the last 14 days is not evidence-based.** It also increases the review load substantially, which is exactly the cram/burnout pattern the risks section warns about.
- **Confidence asked on every card adds friction to every review.** Sample it (e.g. 1 card in 5) so calibration data doesn't cost adherence.
- **Missing cold-start help.** The MVP has no import of existing decks or notes, so the creation burden falls entirely on manual writing. Anki .apkg import is pushed to v3, though it is cheap relative to its adoption value.
- **What it got right, to be fair:**
  - It labels inferred content honestly.
  - It flags the FSRS benchmark's conflict of interest and the "30% fewer reviews" claim as untested.
  - Its reasoning about rating-agnostic rewards is correct.
  - It admits the self-experiment's statistical power is low.

## Verdict: **Build now**

It has the strongest evidence of any likely topic, needs no LLM, is fully local, and fits the data BearPlans already has (timer, Plan, bCourses). Starting before the spring term gives a full semester of review_log data. Build it as the trimmed version: features 1 → 2 → 3, with no AI drafting until the manual loop shows he keeps reviewing.
