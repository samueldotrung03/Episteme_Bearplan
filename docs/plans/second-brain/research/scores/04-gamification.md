# Score: 04 - Gamification and motivation science (redesign of BearPlans' forest, coins and streak)

Evaluator: independent evaluator agent, 2026-12-18. What was scored: the approach recommended in section 5 of the findings, "Seasons of the Forest", judged mainly on its minimal first version (5.5) and with the fuller version taken into account. Rubric: research/criteria.md.

## Spot-checks of key claims (3 sources opened)
1. **Deci, Koestner & Ryan 1999** (S2, PDF opened). Matches. Effects on free-choice motivation: engagement-contingent d = -0.40, completion-contingent -0.36, performance-contingent -0.28, unexpected 0.01, verbal rewards +0.33 (college students +0.43, children +0.11). One small slip: the researcher gives +0.31 for verbal rewards on self-reported interest. That is the abstract's figure; the results section prints 0.36. It changes nothing.
2. **Sharif & Shu emergency reserves** (S18, UCLA Anderson Review opened). Matches. Over 270 participants. Rebound after a miss: 55% with a weekly reserve, 47% monthly, 44% easy, 37% hard. Reserve groups reached their goals "up to 40 percent more" than the Easy and Hard groups. The article gives no attainment figure for each condition, so the 40% cannot be checked further.
3. **Duolingo "Improving the streak"** (S14, blog opened). Partly matches. The A/B test numbers are right: +3.3% day-14 retention, +10.5% of daily learners on a streak, +19% among new learners. But "the share with a 7+ day streak rose from about a third to just over half" compares before and after over a year. The findings list it as though it were one of the experiment's results.

## Scores

| Criterion | Score (1-5) | One-sentence justification |
|---|---|---|
| C1 Evidence strength (20%) | 3 | Meta-analyses exist, but they show small, very mixed effects (I² = 83.5%), and the motivational and behavioural effects lose significance in the most rigorous studies; the specific mechanics (weekly target, rest tokens, repair) rest on one field study (Sharif & Shu), consumer-behaviour streak studies and company-reported Duolingo A/B tests, not on RCTs measuring learning or productivity. |
| C2 Fit for a student's day (15%) | 4 | A low-bar weekly target, exam/break pause and plan-kept credit fit uneven student days (lab days, exam weeks, interview days) and the existing weekly plan; but the evidence says it helps him show up more, not learn better, so it is support rather than core study value. |
| C3 Lasting motivation (15%) | 4 | Clearly built on SDT: he chooses targets and rules (autonomy), feedback reports competence, and the design removes known motivation killers (broken-streak display, rigid daily goal, unlimited per-minute pay); but the minimal version has no relatedness and none of the season refresh that is meant to counter the novelty dip around week 4. |
| C4 Wellbeing and low risk (10%) | 4 | A big safety gain over today: rest tokens, pause, wind-down time, daily caps, no streak-risk notifications and a guilt check-in item; what remains is that coins are still expected rewards for study, and more reward types give more room to game the metrics (tiny milestones, planning easy blocks). |
| C5 Build effort for one developer (15%) | 4 | All of it extends existing models (streaks.py, coin_ledger, End Week snapshot, Stats); but the "about 1 week" estimate is optimistic: rebuilding the ledger table, linking timer sessions to planned slots for plan-kept detection, token and pause records, UI, check-in and tests realistically take 8-12 working days. |
| C6 Local AI fit (10%) | 5 | The core needs no LLM; Qwen3 is used only for optional weekly and season prose from a code-built set of facts, checked afterwards, the same pattern the app already uses for dates. |
| C7 Privacy and data ownership (5%) | 5 | Everything stays in local SQLite; the only outbound item is an optional, opt-in co-focus event through the Google Calendar connection he already set up. |
| C8 Measurable inside BearPlans (10%) | 4 | Active days, rebound rate and return days can be computed from saved intervals that are already logged, plus an IMI check-in and a planned ABAB self-experiment; one point off because plan-kept needs new data linking, and with n = 1, a condition he knows and changing term load, proving cause is weak. |

## Weighted total
- C1 3 x 0.20 = 0.60
- C2 4 x 0.15 = 0.60
- C3 4 x 0.15 = 0.60
- C4 4 x 0.10 = 0.40
- C5 4 x 0.15 = 0.60
- C6 5 x 0.10 = 0.50
- C7 5 x 0.05 = 0.25
- C8 4 x 0.10 = 0.40

**Total = 0.60 + 0.60 + 0.60 + 0.40 + 0.60 + 0.50 + 0.25 + 0.40 = 3.95 / 5.0**

## Confidence: medium
All three spot-checked numbers match their sources, apart from the small framing issue in Duolingo item 3. The design reasoning is careful and labels its own guesses. But no study tests this combination of features for one university student using a productivity app. The evidence comes from other settings: classroom meta-analyses, lab reward studies, step challenges and a language app. I also could not check the effort estimate against the repo code; I judged it from the summary and the files the findings list.

## Single biggest risk
The redesign may not fix the problem it diagnoses. It moves coins from "per minute" (engagement-contingent, d = -0.40) to "plan kept" and "milestone done". In Deci et al., those are completion- and performance-contingent rewards, and they also undermine interest (d = -0.36 and -0.28). By that meta-analysis the gain is only about 0.04-0.12 d. The real protection rests on the disputed Cameron et al. view and on wording the feedback as information. Meanwhile the new reward types make gaming easier: splitting tasks into tiny milestones, or planning easy blocks so they count as "kept". An n-of-1 test where he knows the condition is poor at catching this.

## Top 3 features to build (ranked)
1. **Streak redesign: self-chosen weekly target, 2 rest tokens a week, 48-hour repair, exam/break pause, "active days this term" counter that never resets, no "broken" wording.** The best-supported part (Sharif & Shu rebound 55% vs 37%; Duolingo low-bar and freeze A/B tests; Silverman & Barasch on broken streaks; Lally on single misses), and it fixes a design that the evidence suggests is harmful today. Effort: 3-5 days.
2. **Informational End-Week feedback: plan-kept ratio, estimate accuracy and change since last week, in the copy rules from 5.2F, shown as feedback rather than as coins.** Positive informational feedback is the only reward type that raised intrinsic motivation (d = +0.33, +0.43 for college students), and it reuses End Week snapshots and Stats. Effort: 2-3 days.
3. **"Hide rewards" toggle plus a 6-item check-in every 2 weeks (IMI interest, choice, competence, pressure, plus a guilt item).** It costs little and lets him find out whether the game layer helps or hurts before he spends weeks on the fuller version (seasons, map, reward rebuild). Effort: 2 days.
Deliberately not in the top 3: the coin_ledger rebuild for plan_kept and milestone rewards. Wait until the check-in data shows that coins add anything beyond feedback. Add the daily cap on focus coins (half a day) now.

## Overstated or wrong in the findings
- **The reward redesign as the fix for overjustification.** 5.2A calls plan-kept rewards "performance-contingent rather than engagement-contingent" as if that solves the problem. The findings' own source (S2) shows completion-contingent (-0.36) and performance-contingent (-0.28) rewards still undermine free-choice motivation. The benefit depends on S3's contested position.
- **Problem 1 in 5.1 applies d = -0.40 straight to BearPlans' coins.** Those coins are virtual and cosmetic. Section 2.2 itself notes that points are "not obviously tangible", and that Mekler et al. found no undermining from points. The current design's harm is probably smaller than claimed.
- **Duolingo 7+ day streak share.** The rise from "about a third" to "just over half" is a before-and-after figure over a year, not an A/B result, yet it is listed among the experiment's effects.
- **Effort.** "About 1 week" for the minimal version leaves out the table rebuild, the work to detect a kept plan (the findings admit a new column may be needed), and tests in a codebase with about 1,260 tests. 8-12 days is more realistic, and 3-6 weeks for the fuller version is also likely low.
- **Source list.** S37 (github.com/name/obsidian-rpg) looks like a placeholder address and may not be a real repo. Not load-bearing.
- **Minor.** Verbal rewards on self-reported interest: 0.31 (abstract) vs 0.36 (results section). The fresh-start magnitudes (S20) are observational gym and commitment-contract data, not evidence about productivity apps. The findings do say so.
- **What it gets right.** It does not oversell overall effect sizes. Its own reading of "about a quarter of a standard deviation, mostly on showing up, not on learning quality" is honest and fits the meta-analyses.

## Verdict: Build now
Build now for the minimal slice above: streak redesign, informational End-Week feedback, focus-coin cap, hide toggle and check-in, about 1.5-2 weeks. Do the fuller "Seasons of the Forest" (semester map, groves, challenges, narrative) next, and only if the check-in and ABAB data from one term support it.
