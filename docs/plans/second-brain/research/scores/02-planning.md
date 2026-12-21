# Score: 02 Planning, time management and focus

Evaluator: independent. Evaluated on 2026-12-18 against research/criteria.md.
**What was scored:** the approach recommended in section 5 of the findings, in its minimal first version (section 5.13 v1). That version has six parts:
- an immutable `estimate_log` and a "Reality check" calibration chip with a Stats card;
- `placement_minutes` and a manual weekday capacity bar showing raw and calibrated load;
- a daily shutdown with reason codes and a "next step";
- a two-slot if-then plan on carried-over tasks;
- numbers and carryover triage added to End Week;
- a 2-tap session rating and Pomodoro/Flowtime presets.

The fuller version (auto-placement, Qwen summaries, experiments, energy map) was not scored. It counts only where it affects risk.

## Scores

| Criterion | Score (1-5) | Justification |
|---|---|---|
| C1 Evidence strength (.20) | 3 | The planning-fallacy bias is robustly shown. But the fixes rest on single studies, and those studies moved predictions rather than completion. The if-then and MCII meta-analyses shrink to small effects once bias is corrected (g = .24 trim-and-fill). Time-management benefits are correlational. Shutdown reviews and Pomodoro evidence are weak or conflicting. |
| C2 Fit for a student's day (.15) | 5 | It hits deadlines, weekly planning, carryover, estimates and job-search and side-project tasks every single day, inside screens Samuel already uses (Plan, Track, End Week). |
| C3 Lasting motivation (.15) | 3 | It supports competence (informational calibration feedback) and autonomy (everything optional, the Apply card), and it is not novelty-driven. But it gives nothing for relatedness, and daily and weekly rituals are known to decay after the first weeks. No source here shows they persist. |
| C4 Wellbeing and low risk (.10) | 4 | The design is careful: neutral colours, no coins for planned-vs-done or for calibration, carryover framed as normal. What remains is tap overhead, a capacity bar that could still read as "you are behind", and self-labelling tasks as "avoided it". |
| C5 Build effort for one developer (.15) | 3 | The researcher's "1-2 weeks" for v1 is optimistic. The work is about 5 migrations with immutability triggers, 2 new flows (shutdown and the End Week stepper), and changes to the Week and Today boards, the timer end sheet, timer modes and Stats, all under a test suite of about 1,260 tests. Realistically that is 3-4 weeks solo. |
| C6 Local AI fit (.10) | 5 | v1 needs no LLM at all. Qwen is optional later, for bounded jobs (constrained-JSON classification, a summary checked against its input numbers). |
| C7 Privacy and data ownership (.05) | 5 | All new data lives in the local SQLite file. Calendar subtraction uses the Google Calendar reading that BearPlans already does, and no new third party is added. |
| C8 Measurable inside BearPlans (.10) | 5 | Estimate bias, carryover rate, planned-vs-done, start latency and deadline hit rate can all be computed from tables that exist or are proposed. A sound N=1 randomisation plan is included. |

## Weighted total

```
C1 3 x .20 = 0.60
C2 5 x .15 = 0.75
C3 3 x .15 = 0.45
C4 4 x .10 = 0.40
C5 3 x .15 = 0.45
C6 5 x .10 = 0.50
C7 5 x .05 = 0.25
C8 5 x .10 = 0.50
-----------------
Total        3.90 / 5.0
```

## Confidence: medium

- **Checked against primary sources (3 spot-checks, all opened):**
  - Buehler et al. 1994: the numbers are accurate, but one omission matters (see below).
  - Aeon et al. 2021: all r values, k, N, the conscientiousness r = .45 and the publication-bias notes match.
  - Wang et al. 2021: g = .336, trim-and-fill .242, academic g = .255, experimenter-led g = .465 vs document-based .277. All match.
- **Not verified by me:**
  - the repo facts (I relied on the summary file and the researcher's [repo] notes);
  - the 2024 Sheeran meta-analysis figure (d = .14), which the researcher also only saw second-hand;
  - Biwer 2023 and Smits 2025.
- **The effort estimate is the least certain score.**

## Single biggest risk

The plan gets more accurate, but the work does not get done faster. In the key study, the bias fix changed predictions and left actual completion time unchanged. So the payoff depends on Samuel *acting* on the capacity bar, by planning less per day. Meanwhile the added daily taps (shutdown, ratings, if-then fields) invite abandonment after a few weeks, or right at exam time when planning matters most.

## Top 3 features to build (ranked)

1. **Reality-check calibration with an immutable `estimate_log` (chip with 3 past examples, plus a Stats calibration card).**
   - Why: it uses data only BearPlans has (estimate, actual focus time and closed weeks), needs no LLM, and is directly measurable.
   - Design notes: show past examples so Samuel must actively connect past to present. In the source study, recall alone did nothing. Compute bias from the user's raw first guess, not from accepted suggestions.
   - Effort: about 3-4 days.
2. **Daily capacity bar (`placement_minutes` plus a manual weekday capacity, minus calendar events already read, showing calibrated load).**
   - Why: this is the mechanism that turns better forecasts into lighter, realistic days. Without it, calibration only changes a number.
   - Effort: about 4-5 days.
3. **Weekly review inside End Week (code-computed numbers, then carryover triage with one-tap reason codes and an optional next step).**
   - Why: it plugs into an existing ritual, so it adds no new daily habit. Reason codes feed calibration and flag "stuck" tasks. The daily shutdown can come later if adherence data shows the weekly review is used.
   - Effort: about 4-6 days.

## Overstated or wrong in the findings

- **Buehler Study 4 is read too generously.** "Raised on-time completion to 60%, versus 29%" means finishing by one's *own predicted* date, and it rose because predictions moved later. The paper reports that actual completion times did not differ between conditions (6.8 / 6.3 / 7.0 days, F < 1), and absolute error did not improve. The researcher noted the absolute error but left out the unchanged completion times. Section 2's line "accurate expectations lead to realistic plans, less carryover and less guilt" is therefore inference, not a finding. (The researcher did flag the same pattern for backward planning.)
- **The chip is not the tested manipulation.** The effective condition made people *write* how past tasks relate to the current one. A passive chip with one-tap accept is closer to being handed an outside-view number, and its effect is unknown.
- **The v1 effort estimate ("about 1-2 weeks") is low** for the six parts v1 bundles. About 3-4 weeks is more realistic.
- **Wang 2021 is broader on paper than in substance.** About 87% of its 15,907 participants come from the two Kizilcec MOOC trials. The academic-goal estimate rests on k = 5, N = 414, with a wide CI (.06-.45). The quoted numbers themselves are correct.
- **The uniqueness claim is thin.** "None of the reviewed open-source tools do calibration" is based on READMEs only, and the researcher admits this for Super Productivity. To my knowledge (not checked here), Super Productivity does show estimate vs time spent per task, though not calibrated suggestions. The differentiator is calibrated suggestions plus a capacity check, not estimate-vs-actual tracking as such.
- **Mechanical metric improvement.** Once suggestions are accepted, the "first estimate" bias shrinks by construction. The `source` / `suggested_minutes` columns allow a fix, but section 6 should say explicitly to measure the raw guess.
- **Minor:**
  - The thresholds (20-30 tasks, 40 sessions, the 85% buffer) and the 70-85% "healthy" planned-vs-done band are inferences. They are labelled as such, but the UI should treat them as defaults to tune.
  - The d = .14 figure for implementation intentions is second-hand. It is flagged as such.

## Verdict: **Build now**

Scope it as features 1-3 above, about 2-3 weeks in total. Hold the daily shutdown, session ratings, timer presets and everything in the "fuller" column until 4+ weeks of usage data show the reviews are being used and carryover is moving.
