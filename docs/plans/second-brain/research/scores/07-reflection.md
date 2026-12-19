# Score: 07 - Reflection, self-regulated learning, personal informatics and goals

Evaluator: independent evaluator agent, 2026-12-18. Scored against research/criteria.md.
What was scored: the approach recommended in section 5 of the findings, judged mainly on its minimal first version (5.9 v1). That version is a guided End Week review, a 2-minute daily shutdown, a small-wins log, a template week summary with no LLM, and measurement hooks. The v2/v3 additions (goal layer, check-ins, Qwen drafts, insights, self-experiments) are noted where they change a score.

**Source checks:** I could not check any claims online. The shared web-search budget for this run was used up before I started, so I made no searches or fetches. The checks below come from the findings file's own consistency and from what I already know of the literature. That is why confidence is medium.

## Scores

| Criterion | Score (1-5) | One-sentence justification |
|---|---|---|
| C1 Evidence strength (.20) | 3 | The parts have meta-analytic support: goal setting d ≈ .42-.80, Harkin's 138 RCTs on monitoring (d = .40, about .19 after bias correction) and SRL training (g = .37), but the v1 features rest mostly on one team's reflection experiments (Di Stefano), correlational diaries (Amabile) and monitoring studies of health behaviours, and there is almost no evidence that an app delivering these changes grades. |
| C2 Fit for a student's day (.15) | 4 | A daily shutdown and a weekly review sit right on top of the classes, deadlines and side projects Samuel already plans in BearPlans, but the approach is a meta-layer: it does not directly help with studying or exam preparation. |
| C3 Lasting motivation (.15) | 4 | It supports autonomy well (skip buttons, dropping a task counts as a decision, the user approves AI suggestions) and competence too (estimate calibration, visible wins), and it plans for lapses and prompt fading, but relatedness is close to nothing (a manual text export) and weekly reviews are a known novelty-fade habit. |
| C4 Wellbeing and low risk (.10) | 4 | It is deliberately designed against rumination, guilt and harmful feedback (concrete what/how/next prompts, a lighter set on bad weeks, no streaks), but a weekly look at "planned vs done" can still feed self-criticism, the completion coin bonus can turn reviews into a click-through chore, and the v2 WHO-5/mood layer drifts toward screening. |
| C5 Build effort (.15) | 3 | v1 has five pieces (a 4-step review wizard with a new table and capacity check, the shutdown, the wins log, the template summary and a metrics panel); in a codebase with 27 migrations and about 1,260 tests that is realistically 2-3 weeks, not the claimed 1-2, and the full v1-v3 plan is 2+ months. |
| C6 Local AI fit (.10) | 5 | v1 needs no LLM, and the later Qwen3 role is narrow (code computes every number, the model only writes sentences, output is validated against the input, it is a draft only), which suits a 4B/8B model. |
| C7 Privacy (.05) | 5 | All new data is local SQLite, check-ins are off by default and can be deleted in one click, and sharing is a manual export. |
| C8 Measurable inside BearPlans (.10) | 4 | Review completion, done-ratio, estimate calibration and carryover age come straight from existing tables, with a baseline in closed_weeks, but the main outcome can be gamed: the capacity check makes Samuel plan less, which raises done-ratio without any extra work, and n = 1 with semester confounds limits what can be concluded. |

## Weighted total

| C | Score | Weight | Product |
|---|---|---|---|
| C1 | 3 | 0.20 | 0.60 |
| C2 | 4 | 0.15 | 0.60 |
| C3 | 4 | 0.15 | 0.60 |
| C4 | 4 | 0.10 | 0.40 |
| C5 | 3 | 0.15 | 0.45 |
| C6 | 5 | 0.10 | 0.50 |
| C7 | 5 | 0.05 | 0.25 |
| C8 | 4 | 0.10 | 0.40 |

0.60 + 0.60 + 0.60 + 0.40 + 0.45 + 0.50 + 0.25 + 0.40 = **3.80 / 5.0**

## Confidence: medium
- **Why it isn't high:** I could not open any source (no search budget left). The file is careful: it labels evidence, inference and computed figures, and it flags its own weak spots. Several numbers match what I already know: Locke & Latham .42-.80, Theobald g = .37, the Wipro +22.8%, Frattaroli r = .075, and Kluger & DeNisi's d = .41 with over a third of effects negative.
- **What I could not confirm:** the Harkin moderator values, the Nückles g = .78 and the Morisano subgroup claim.
- **Why it isn't low:** the C5 and C8 judgments depend on the app summary, not the sources. The scores are robust to ±0.2 on the evidence numbers.

## Single biggest risk
The review never becomes a habit. Weekly reflection and personal tracking are exactly the behaviours the cited literature shows people drop: 44-45% abandon trackers within 3 months, and lack of time is the top barrier to reflection. Exam weeks, which are when Samuel most needs the review, are also when he is most likely to skip a 10-15 minute End Week flow. If he stops doing it, the loop gives nothing, and a growing list of skipped reviews becomes a source of guilt.

## Top 3 features to build (ranked)
1. **Guided End Week review: auto look-back cards, 3 concrete prompts with skip, carryover keep/shrink/drop with "carried N weeks", and a capacity check against the median focus of the last 4 weeks.**
   - Why: it closes the missing self-reflection phase of Zimmerman's cycle using data BearPlans already freezes, and it is directly measurable.
   - Effort: about 5-7 days.
2. **Semester goal layer with learning goals and 1-3 weekly focus outcomes linked to goals.**
   - Why: it has the strongest evidence in the file (goal setting, proximal subgoals, the Morisano RCT) and fills the "no goals layer" gap. I would move it ahead of the shutdown and the wins log, which the findings put first despite their weaker evidence.
   - Effort: about 5-8 days, if the wizard is kept short.
3. **Two-minute daily shutdown: "one thing I learned" plus "first thing tomorrow", which sets tomorrow's top task.**
   - Why: it is cheap, happens every day, gives a forethought step that lowers start friction the next morning, and is easy to test with the ABAB experiment in section 6.
   - Effort: about 2-3 days.

(The small-wins log is a close fourth: about 2 days, but its rationale is correlational.)

## Overstatements and errors
- **The evidence is front-loaded.** The summary leads with the best-replicated findings (goal setting, monitoring, SRL training), but v1 builds the features with weaker evidence (reflection, small wins) and pushes the goal layer to v2.
- **Harkin's "public" moderator is used to justify a manual share export.** BearPlans is private by design, so the expected effect is at the private end (the file gives d = .19 for private reporting). That is also the same figure the file gives for the trim-and-fill correction, so check that the two .19 values have not been mixed up.
- **The Di Stefano result is stretched.** It compared 15 minutes of reflection against 15 more minutes of work, for call-centre trainees, on a training test. Shrinking it to a 2-minute student shutdown is an untested dose and population, and the shutdown rationale presents it as more direct than it is. All of this line of work comes from one research group. The Gino caveat is handled fairly: as far as I know, this paper is not among her retracted ones.
- **Nückles g = .78 compares prompted journals with unprompted journals,** not journaling with no journaling. It also comes mainly from one research network.
- **4Planning (self-selected groups) and Schippers (non-randomised cohorts) are weak designs.** The file says so in its table, but the prose still uses them as support.
- **The claim that Morisano's effect held only for native English speakers is unverified.** It matters for non-native English speakers and should be checked before it is used either way.
- **"v1 in 1-2 weeks" is optimistic;** 2-3 weeks is more realistic.
- **The measurement plan has a gaming hole.** A done-ratio that rises because plans shrink looks like success. The plan should also track absolute confirmed focus minutes and weekly focus outcomes achieved.
- **The completion coin bonus rewards skipping every prompt.** Either require at least one written answer, or give no coins for reviews at all.
- **"Never show n < 14" is still weak.** The file's own computed critical r (.53 at n = 14) shows a 2-week window is close to useless, so the insights view should default to 4+ weeks.

## Verdict: **Build now**
Build only a narrowed v1: the guided End Week review with capacity check, then the shutdown. Add the goal layer next (Build next). Wait on check-ins, insights and self-experiments until review completion has held at 75% or more for 6+ weeks.
