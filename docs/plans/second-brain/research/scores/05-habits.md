# Score: 05 - Habit formation and behaviour change

Evaluator: independent. Scored: the findings' section 5 recommendation (a habit layer with required anchor + tiny version + Loop-style strength score + comeback rewards + weekly SRBAI), judged mainly on its minimal first version (5.8 MVP, no LLM), with the fuller version taken into account where the rubric asks about the whole approach.

Spot-checks (3 load-bearing claims, sources opened 2026-12-18):
1. Milkman et al. 2021 megastudy [13]: confirmed. Top arm was "Bonus for Returning after Missed Workouts", +0.40 visits/week (+27%), 24 of 53 arms significant, only 8% of arms still significant in the 4 weeks after.
2. Stawarz et al. 2015 [10]: confirmed. 115 apps reviewed; reminders helped repetition but hindered automaticity; event-based cues increased automaticity; positive reinforcement ineffective; 4-week study. Participant count not on the abstract page (the researcher says so).
3. Singh et al. 2024 meta-analysis [2]: confirmed, with one nuance. 20 studies (2,601 people); time-to-habit medians 59-66 / means 106-154 days, range 4-335, from only 4 studies; SMD 0.69 (95% CI 0.49-0.88), I² = 87%. The pooled SMD comes from **12 studies (19 conditions)**, not all 20. The paper's text says 5 studies were high quality, which conflicts with its own table (11 below the cutoff).
I also re-derived the Loop score math: multiplier 0.5^(1/13) = 0.948 (13-day half-life); 31% / 80% / 96% / 99% after 7 / 30 / 60 / 90 perfect days; one miss at 96% drops it to 91%. All correct.

## Scores

| Criterion | Score (1-5) | One-sentence justification |
|---|---|---|
| C1 Evidence strength | 3 | Two meta-analyses back it (habit interventions SMD 0.69, but with high risk of bias and I² = 87%; if-then plans d = 0.65 on goal attainment, an older estimate with no bias correction) plus one large preregistered RCT, but almost none of it is about studying or productivity, and the key "event cue beats reminder" principle rests on one small 4-week HCI study. |
| C2 Fit for a student's day | 4 | The templates (daily retrieval review, plan tomorrow, End Week planning, start-of-desk timer, Friday job-search batch) touch his day every day, but habits support the deadline and exam work rather than being the core of it, and finals or travel break the anchors. |
| C3 Lasting motivation | 4 | Self-chosen habits, a forgiving strength score and comeback rewards support autonomy and competence, and the design aims at automaticity, which outlasts the app's prompts; relatedness is missing, and the megastudy shows incentive effects mostly fade once removed. |
| C4 Wellbeing and low risk | 4 | Strength-not-streak, never showing a zero, pause mode, a cap of 1-3 habits, small coins and neutral wording address guilt and overjustification well; what remains is tracking burden, coin-driven check-offs without doing the habit, and missed-day dots that can still feel like failure. |
| C5 Build effort for one developer | 4 | The MVP reuses existing patterns (SQLite migrations, coins, End Week snapshot, Stats), but with this repo's test discipline, a schema change to the immutable End Week snapshot, a heatmap and the SRBAI flow, it is closer to 2 weeks than 1; a trimmed core fits in about a week. |
| C6 Local AI fit | 5 | The MVP needs no LLM, and the optional Qwen jobs (rephrasing if-then plans, suggesting anchors, phrasing a weekly summary from numbers computed in code) are small structured-output tasks that suit 4B/8B behind the existing Apply card. |
| C7 Privacy and data ownership | 5 | Everything stays in local SQLite, and the researcher rightly rules out social or party features. |
| C8 Measurable inside BearPlans | 4 | Return-after-miss rate, adherence, strength score, completion-time variance and reminder dependency are easy to log, and SRBAI is a validated 4-item automaticity measure; but whether habits improve study outcomes (planned-vs-done, carryover) can only be tested in an n = 1 design with semester confounds. |

## Weighted total

| Criterion | Score | Weight | Product |
|---|---|---|---|
| C1 | 3 | 0.20 | 0.60 |
| C2 | 4 | 0.15 | 0.60 |
| C3 | 4 | 0.15 | 0.60 |
| C4 | 4 | 0.10 | 0.40 |
| C5 | 4 | 0.15 | 0.60 |
| C6 | 5 | 0.10 | 0.50 |
| C7 | 5 | 0.05 | 0.25 |
| C8 | 4 | 0.10 | 0.40 |
| **Total** | | 1.00 | **3.95 / 5.0** |

0.60 + 0.60 + 0.60 + 0.40 + 0.60 + 0.50 + 0.25 + 0.40 = 3.95

## Confidence: medium
All three spot-checked claims matched their sources, the Loop math is correct, and the findings label their own inferences honestly. Confidence is not high for three reasons: the step from gym, flossing and diet studies to student study habits is inference; the most distinctive design rule (event anchors over reminders) rests on one small study; and the effort estimate depends on how much of the MVP is really built.

## Single biggest risk
The habit layer becomes one more check-off list that Samuel stops logging once the semester gets busy. Habit trackers are commonly abandoned, effects in the megastudy mostly vanished once the scaffold was gone, and missing logs would also kill the measurement plan, so the feature would neither help nor show whether it helped. Mitigation: start with 1-3 habits, prefer auto-detected anchors (BearPlans events, timer auto-log), and keep check-in to one tap.

## Top 3 features to build (ranked)
1. **Habit object with a required "After I..." anchor, a tiny version, and a Loop-style strength score, with skip and pause (no streak reset).** This is the core that fills the "no recurring tasks or habits" gap, and every other feature depends on it; the score formula is proven, deterministic and easy to test. *Effort: 4-5 days.*
2. **Comeback bonus plus streak repair for the existing focus streak (or renaming it to "active days this week").** It copies the best arm of the 61,293-person megastudy and the broken-streak findings, reuses the coin system, and gives a clean before/after metric (return-after-miss rate). *Effort: 1-1.5 days.*
3. **Event anchors from BearPlans' own events (focus session completed, End Week pressed, first open today) that show an in-app prompt at that moment.** It is the one evidence-backed idea the reviewed apps lack, it is cheap because BearPlans already emits these events, and it lets the app measure whether the cue happened. *Effort: 2-3 days.* (The weekly SRBAI prompt comes next, at about 1.5 days.)

## What the researcher overstated or got wrong
- **Meta-analysis scope:** SMD 0.69 is pooled from 12 of the 20 studies (19 conditions), not the whole review, and the review's own quality statements contradict each other. The headline "habit interventions raise habit scores" is weaker than it reads.
- **Implementation intentions labelled "strong":** d = 0.65 is from the 2006 Gollwitzer & Sheeran meta-analysis, it measures goal attainment rather than automaticity, and it comes via a secondary chapter. The researcher hedges it as an upper bound but still leads with it.
- **"Cue first, reminder second" as design principle #1** rests mainly on one 4-week HCI study whose sample size isn't reported (plus reviews by the same research group). The direction is plausible; calling it a firm rule is not justified.
- **Transferring the megastudy to coins:** the winning arm was a roughly $0.09 points bonus, at a gym, for planned workouts. Applying it to self-set study habits with in-app coins is inference, and persistence after the scaffold was poor (8% of arms).
- **Habit stacking "supported indirectly by Lally's design"** is a stretch; Lally tested self-chosen cues, not stacking as a method.
- **Temptation-bundling replication** is cited through a blog summary, not the paper itself.
- **MVP "about 1-2 weeks"** is optimistic for the full list (heatmap, score chart, SRBAI, coins, End Week snapshot change, tests); about 2 weeks is more realistic.
- **Untested parameters:** counting a "tiny" check-in as a full completion, and asking SRBAI every week (adds burden and reactivity), are design guesses. The researcher flags the first, not the second.
- **Minor:** the doc says "one missed day does not reset progress" as a general finding; it comes from one study (Lally), and the researcher's own table rightly limits it.

## Verdict: Build now (trimmed MVP: features 1-2, then 3)
It is cheap, local, needs no LLM, directly fills a listed gap, and is easy to measure. Hold back the fuller version (LLM if-then cards, extension friction, temptation-bundle tags, curve fitting) until 6-8 weeks of real logging show he keeps using it.
