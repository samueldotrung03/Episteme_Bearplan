# Score: 01 Personal knowledge management / "second brain" (evaluator report)

Evaluated 2026-12-18 against `research/criteria.md`.
What is scored: the recommended approach in section 5 of `findings/01-pkm.md`, mainly its **minimal first version**. That version has five parts: capture inbox and Clarify (A), resume notes and shutdown on the timer (B), the guided weekly review on End Week (D), PARA-lite areas and archive (E), and a knowledge layer ("bring your own vault" or native notes with FTS5). It uses informational feedback only, with no coins.

## Scores

| Criterion | Score (1-5) | One-sentence justification |
|---|---|---|
| C1 Evidence strength (20%) | 3 | The mechanisms underneath have meta-analytic or strong lab support: intention offloading at 45% vs 5% forgetting, implementation intentions at d = 0.65 over 94 studies, and resumption tendency at about 67% vs 50%. But the features themselves (GTD capture/review, PARA, weekly review, resume notes) have no controlled tests, so this is "a few controlled studies" and indirect, not a 5. |
| C2 Fit for a student's day (15%) | 4 | Capture, resume notes, a weekly review that shows bCourses deadlines, and areas for Academics, Career and Side projects all touch his daily life. Exam learning is not helped until the notes-to-retrieval bridge (Feature G), which sits only in the fuller version. |
| C3 Lasting motivation (15%) | 3 | It supports autonomy (AI suggests, he decides, nothing is paid for) and competence (informational feedback such as resume rate), but it does nothing for relatedness. PKM rituals are known to be abandoned when upkeep exceeds payoff (the findings' own risk 3), so durability past the first month is uncertain. |
| C4 Wellbeing and low risk (10%) | 4 | No coins per note, no streak penalties, and time-boxed reviews keep overjustification and gaming risk low. An unprocessed inbox, a review that feels like a chore, and "system-building as procrastination" are real but moderate risks. |
| C5 Build effort for one developer (15%) | 2 | The findings say "about 2-3 weeks total," but their own estimates add up to about 19-30 working days, or 4-6 weeks: A 5-7.5 d, B 2-4 d, D 5-10 d, E 2-4 d, vault index about 5 d. Adding `tasks.status` (someday/waiting) also reaches into Google Tasks two-way sync, carryover, Plan and Stats, and that work is not counted. B plus A alone would score 4. |
| C6 Local AI fit (10%) | 5 | The minimal version needs no LLM. Later uses fit Qwen3 4B/8B well: structured classification, summaries written only from a code-built JSON of facts, and a 0.6B embedder. |
| C7 Privacy and data ownership (5%) | 5 | Everything stays in local SQLite or a local Markdown folder, and no third party is involved. The findings even flag keeping job-application data out of any semantic index. |
| C8 Measurable inside BearPlans (10%) | 4 | The metrics are concrete and easy to log: inbox latency, review completion, resume use rate, and planned-vs-done from the existing snapshots. But the ABAB plan's 2-week phases give only 2 weekly data points per phase for planned-vs-done, and "carryover 3+ weeks in a row" cannot change inside a 2-week phase. The primary outcome is also a self-report from the person who built the feature. |

## Weighted total

| Criterion | Score | Weight | Points |
|---|---|---|---|
| C1 | 3 | 0.20 | 0.60 |
| C2 | 4 | 0.15 | 0.60 |
| C3 | 3 | 0.15 | 0.45 |
| C4 | 4 | 0.10 | 0.40 |
| C5 | 2 | 0.15 | 0.30 |
| C6 | 5 | 0.10 | 0.50 |
| C7 | 5 | 0.05 | 0.25 |
| C8 | 4 | 0.10 | 0.40 |
| **Total** | | 1.00 | **3.50 / 5.0** |

Sum: 0.60 + 0.60 + 0.45 + 0.40 + 0.30 + 0.50 + 0.25 + 0.40 = 3.50.

If the scope were cut to Features B and A only (no AI), C5 would rise to 4 and the total would be 3.80.

## Confidence: medium

- I checked three load-bearing sources and all three match the file: Gilbert et al. 2022, the 2025 Zeigarnik/Ovsiankina meta-analysis, and Karpicke & Blunt 2011.
- I checked the table names the file relies on against the migrations in `src/`: `timer_sessions`, `closed_weeks`, `source_courses`, `task_capture_operations` and the default 'Inbox' project. All exist.
- Confidence is not high because the evidence is about mechanisms, not about these features; the effort estimates are uncertain; and I did not open the Gollwitzer & Sheeran 2006 meta-analysis or the Bergman et al. 2008 paper.

## Single biggest risk

The "second brain" framing pulls toward building a second product: a native notes editor, backlinks, embeddings and "ask my notes." That work is a lot for one developer to keep up (the findings point to Reor, archived in March 2026), and building the system can replace studying. Meanwhile, the evidence-backed value is in the small parts: capture, resume and review.

## The 3 features most worth building (ranked)

1. **Feature B: resume note and next step on the focus timer, plus an optional shutdown.** It is the cheapest feature and needs no LLM. It hooks into the timer he already uses every day, and it rests on the best-supported mechanisms in the file (resumption tendency, if-then plans, intention offloading). **Effort: 3-5 days** including migration and tests (the findings say 2-4).
2. **Feature A: capture inbox and Clarify screen, without the AI pre-fill at first.** It fills the clearest "second brain" gap (no place for loose thoughts) and generalizes the review-before-it-becomes-a-task pattern he already built for bCourses. **Effort: 7-10 days**, because the new someday/waiting task status touches Google Tasks sync, carryover and Stats (the findings say 5-7.5).
3. **Feature D: guided weekly review on End Week, with SQL facts only and no AI paragraph yet.** It reuses the frozen snapshot, Stats queries and calendar and bCourses data, and turns closing the week into an actual review with "projects with no next action." **Effort: 7-10 days.**

Feature G (notes to retrieval questions) has the strongest learning payoff. It belongs with the study topic and depends on a spaced-repetition system that does not exist yet, so it is not ranked here.

## Overstated or wrong in the findings

- **Effort understated.** "Minimal: about 2-3 weeks total" contradicts the findings' own estimates for each feature, which add up to about 4-6 weeks. The knock-on cost of adding `tasks.status` is not counted.
- **The Ovsiankina effect is stretched.** The 2025 meta-analysis shows people *tend to resume* interrupted tasks (about 67%). It does not show that a written resume note improves resumption. That design leap needs resumption-cue research, which is not cited, and should be presented as a hypothesis (Experiment 3 is the right test).
- **"A link graph is concept mapping by another name" goes too far.** Karpicke & Blunt compared time-matched study of a single text and did not test a long-term linked note system. The study was also disputed at the time: a comment in *Science* (from my background knowledge, not checked here) argued that concept mapping was misrepresented. The effect sizes themselves are reported correctly (d = 1.50; 1.07; 1.01; 84%).
- **The "numerically small" framing is slightly off.** In Gilbert et al. 2022 this phrase describes a small but highly significant *correlation* between the lab offloading task and fulfilling a real-world intention over one week. The review presents that as validity evidence, not as evidence that reminders help little in real life. The 45% vs 5% and 50-60% vs 90-100% figures are quoted correctly.
- **Implementation intentions are cited from a summary.** The d = 0.65 comes from an NCI summary rather than the paper, and an optional, skippable "if... then" text field is a weak version of the intervention the meta-analysis tested.
- **Correct and fairly hedged:** the Zeigarnik null result (ratio 0.99, dz = 0.15, 59 publications), the failed replications of the Google effect and of longhand vs laptop notes, the generation effect (d = 0.40), and the plain statement that GTD, PARA and Zettelkasten have no controlled tests. Qwen speed and accuracy claims are labeled as estimates.

## Verdict: **Build now** (scoped)

Build Feature B, then Feature A without AI. Feature D follows as the next step. Leave the knowledge layer (vault index or native notes), semantic search and "ask my notes" for **Later**, and build them only if the section 6 metrics show retrieval problems.
