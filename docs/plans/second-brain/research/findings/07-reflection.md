# 07 - Reflection, self-regulated learning and personal informatics

Topic owner: research subagent 07. Read on 2026-12-18. Scoring is done elsewhere; this file does not score itself.
Labels used: **[evidence]** = stated in a source I opened; **[inference]** = my own reasoning from those sources; **[computed]** = arithmetic I did.

---

## 1. Summary (5 lines)

1. The strongest, best-replicated pieces here are *goal setting* (Locke & Latham, effect sizes about d = .42-.80), *prompted progress monitoring* (Harkin et al. 2016, d = .40 for goal attainment, falling to about .19 after publication-bias correction) and *SRL training for university students* (Theobald 2021, g = .37 on achievement).
2. Reflection after work (Di Stefano et al., 10 experiments, N = 4,340; 15 minutes of written reflection gave +22.8% on a final test in a field study) and prompted learning journals (mini meta-analysis g = .78 vs unprompted) are promising but come from fewer research groups.
3. Personal informatics research says the hard part is not collecting data but *keeping going* and *acting on it*: 44-45% of activity/location trackers abandoned tools within three months, and reflection is blocked by lack of time, hard-to-read charts and self-criticism.
4. Feedback and reflection can backfire: about one third of feedback interventions *lowered* performance (Kluger & DeNisi 1996), and abstract "why am I like this" thinking slides into rumination (Watkins 2008); prompts must be concrete, task-focused and short.
5. For BearPlans this points to one closed loop on top of what exists: a guided End Week review (forethought -> performance -> reflection), a 2-minute daily shutdown, a small-wins log, opt-in local mood/energy/sleep check-ins, a semester-goal layer with learning goals, and an honest insights view with small-n warnings; the local Qwen3 model drafts, the user decides.

---

## 2. Core ideas and strategies

### 2.1 Zimmerman's cyclical model of self-regulated learning (SRL)
- **[evidence]** Three phases that repeat: *forethought* (task analysis, goal setting, strategic planning, self-motivation beliefs such as self-efficacy), *performance* (self-control strategies and self-observation / self-recording), and *self-reflection* (self-evaluation against a standard, causal attribution, and self-reaction such as satisfaction or adaptive change). The model is grounded in social cognitive theory and stresses how motivation and self-regulation feed each other (Panadero & Alonso-Tapia 2014 review, source 6). The 4Planning app (source 14) was built on this same model.
- **[inference]** BearPlans already covers two-thirds of the loop: Plan (forethought) and Track/timer (performance + automatic self-recording). What is missing is the *self-reflection* phase that turns last week's data into next week's plan. End Week freezes the snapshot but asks nothing.
- **[evidence]** The 4Planning authors explicitly say their app focused on forethought only and recommend future versions cover monitoring and reflection too (source 14). That is the gap BearPlans can fill.

### 2.2 Goal setting theory (Locke & Latham)
- **[evidence]** Specific, difficult goals beat "do your best"; meta-analytic effect sizes .42 to .80. Mechanisms: direction, effort, persistence, and strategy search. Moderators: commitment, *feedback on progress* (goals + summary feedback beat goals alone), and task complexity (goal effects weaker on complex tasks, e.g. specific-vs-do-your-best d ≈ .77 on simple tasks vs .41 on complex ones) (source 10).
- **[evidence] Learning vs performance goals.** On complex, new tasks, performance goals can cause anxiety and unsystematic strategy search; a specific *learning goal* (e.g. "find 3 strategies that work") beat do-your-best (Winters & Latham 1996, as reported in source 10). *Proximal subgoals* added to a distal goal raised self-efficacy and performance (Latham & Seijts 1999, source 10).
- **[evidence] Students specifically.** Morisano et al. 2010 (RCT, N = 85 struggling McGill students): an 8-step written goal-setting program raised GPA from 2.25 to 2.91 vs 2.26 to 2.46 in controls, and 0% vs 20% dropped below full-time (source 11). Schippers et al. 2020 (quasi-experimental, ~2,900 first-years, Rotterdam): a 4-6 hour online goal-setting program was followed by ~22% more credits earned; more stages completed, more words written and more specific plans predicted more benefit (source 12).
- **[inference]** For Samuel: semester goals should be few and specific, broken into proximal weekly subgoals, and new/complex study areas should get *learning goals* ("understand X well enough to explain it without notes") rather than only output goals ("finish 10 problem sets").

### 2.3 Self-monitoring of goal progress
- **[evidence]** Harkin et al. 2016, Psychological Bulletin, 138 RCTs, N ≈ 19,951: interventions that prompted progress monitoring raised monitoring (d = 1.98) and goal attainment (d = .40). Effects were larger when progress was *physically recorded* (d = .43 vs .29) and when it was *reported to others or made public* (d = .47/.55 vs private .19). Monitoring behavior changed behavior; monitoring outcomes changed outcomes (matching effect) (source 1, source 2).
- **[inference]** BearPlans' automatic focus logging is behavior monitoring; plan-vs-done and goal progress are outcome monitoring. Both matter, and "physically recorded" suggests the review should make the user *write or tick* something, not just look at a chart. Most studies were health behaviors, not studying, so transfer is plausible but untested.

### 2.4 Reflection after work ("learning by thinking")
- **[evidence]** Di Stefano, Gino, Pisano & Staats: ten experiments (N = 4,340) found reflection can beat extra practice, carries over to related tasks, helps most *early* on the learning curve, and *how* one reflects matters (source 3, source 4). In the Wipro call-center field study, trainees who spent the last 15 minutes of each day writing about what they learned scored 22.8% higher on the final test than controls who kept working those 15 minutes; adding 5 minutes of explaining notes to a peer gave 25%. A lab study (N = 202) found +18% on the next round; reflectors also reported higher self-efficacy (source 5).
- **[inference]** This is the direct evidence behind a short *daily shutdown*: 2-5 minutes of "what did I learn / what worked" at the end of a work block. The sharing arm suggests an optional "explain it to a friend/study partner" step, which also matches Harkin's "reported to others" moderator.

### 2.5 Learning journals and expressive writing
- **[evidence] Prompted learning journals.** Nückles et al. 2020 review (source 15): journals externalize thinking and free working memory; *unprompted* learners write shallowly; cognitive + metacognitive prompts together work best (mini meta-analysis g = .78 prompted vs unprompted); metacognitive prompts before cognitive ones helped. Writing-to-learn overall d ≈ .26, rising to ≈ .44 with metacognitive prompts (Bangert-Drowns 2004 as cited). **Expertise reversal:** prompt benefits *declined* over a 12-week term if prompts stayed fixed; *adaptive fading* preserved gains; prompts have a motivational cost, softened by a "personal utility" prompt.
- **[evidence] Expressive writing (Pennebaker).** Writing 15-30 minutes on 3-5 days about deep thoughts and feelings was linked to fewer doctor visits, better mood and, in students, better grades; benefit tracked a shift toward causal/insight words and a coherent story; writing about college issues helped grades more than writing about trauma (source 16). But the meta-analytic effect is small: r = .075 across 146 randomized studies (Frattaroli 2006, source 17).
- **[evidence] Exam worry writing.** Ramirez & Beilock 2011 (Science): a brief expressive-writing task about test worries right before an exam raised scores, most for habitually test-anxious students (two lab + two randomized classroom experiments) (source 18). Press coverage says 10 minutes; the abstract I opened does not state the duration, so treat "10 minutes" as unverified.

### 2.6 Personal informatics: stage-based and lived models
- **[evidence] Li, Dey & Forlizzi 2010** (survey N = 68, 11 interviews): five stages - preparation, collection, integration, reflection, action - and barriers *cascade* (sparse collection -> nothing to reflect on). Reflection barriers: lack of time (10/68), hard-to-use visualizations (6), *self-criticism about past entries* (5), hard to interpret (5), missing context (3). Action stage: most tools give no guidance on what to do next. Design advice: design the whole pipeline, support iteration, balance automation with control, connect multiple facets of life (source 7).
- **[evidence] Epstein et al. 2015, lived informatics** (168 survey respondents, 22 interviews): stages are deciding, selecting, *tracking-and-acting* (collection and reflection happen together), *lapsing* and *resuming*. Lapse types: forgetting, upkeep burden, skipping (deliberately leaving entries out), suspending (e.g. vacation). Within three months 44% of activity trackers and 45% of location trackers abandoned. Design for lapses and resumption; show old data carefully (it can discourage) and offer a clean slate (source 8).
- **[evidence] Epstein et al. 2016, after abandonment** (193 former trackers): six reasons to stop - cost of collecting, cost of having/sharing data, *discomfort with what the data reveals*, data quality, *learned enough*, life change. After stopping people felt nothing, frustration, *guilt*, freedom, or kept the skills. Recommend support for resuming and "happy abandonment" instead of nagging about missed entries (source 9).
- **[evidence] Choe et al. 2014** (52 Quantified Self talks): pitfalls are tracking too many things (fatigue, messy data), not tracking context/triggers, and weak rigor (no baseline/control). Advice: early feedback on what is worth tracking, support single-case self-experiments with a baseline, mix automatic sensing with light manual entry because manual entry raises awareness (source 19).
- **[evidence] Kersten-van Dijk et al. 2017**: of 6,568 screened papers only 24 tested whether personal-informatics data alone gave actionable insight; many reported insight, results "promising" but methodologically hard to interpret; the link to actual behavior change is unclear (source 20).

### 2.7 Feedback can hurt
- **[evidence]** Kluger & DeNisi 1996: 607 effect sizes, 23,663 observations; average d = .41, but over one third of feedback interventions *decreased* performance. Feedback Intervention Theory: feedback works worse as it draws attention away from the task toward the self (meta-task processes) (source 21).
- **[evidence]** Nückles review: feedback helped weak strategists but *lowered* strategy quality for already-strong learners (expertise reversal) (source 15).
- **[inference]** BearPlans feedback should be about the task and plan ("you planned 9 h of CS problems and did 5.5; estimates for problem sets ran 1.6x"), never about the person ("you were lazy this week"), and should taper as the user gets good at reviewing.

### 2.8 Reflection vs rumination
- **[evidence]** Watkins 2008: repetitive thought is constructive when concrete and experiential ("what happened, how, what next") and unconstructive when abstract and evaluative ("why am I like this, what does it mean about me"), especially with negative mood, low self-esteem or high stress; brooding vs reflective pondering differ in outcomes (source 22).
- **[evidence]** Grant, Franklin & Langford 2002 distinguish *self-reflection* from *insight*; not all reflection produces insight; deliberate reflection like journaling may be more useful than automatic reflection (source 23).

### 2.9 The Progress Principle (small wins)
- **[evidence]** Amabile & Kramer: ~12,000 daily diaries from 238 knowledge workers in 7 companies. Progress in meaningful work was the strongest factor on best days; setbacks the strongest on worst days and two to three times as powerful; small wins nearly as effective as big ones; managers ranked progress *last* as a motivator (source 24).
- **[inference]** Field diary data, correlational, about work teams not students; good design rationale for a small-wins log and for showing progress, weak as causal evidence.

### 2.10 Wellbeing signals: sleep and burnout
- **[evidence]** Okano et al. 2019 (88 MIT chemistry students, Fitbits, 14 weeks): sleep duration, quality and consistency together explained ~24% of grade variance (r = .38, .44, -.36); sleep the night before a test did *not* matter, sleep in the month before did (source 25). Correlational, one course, proprietary sleep score.
- **[evidence]** Abraham et al. 2024 meta-analysis (44 studies, ~26,500 students, during COVID): pooled 56% high emotional exhaustion, 55% high cynicism, 42% low academic efficacy; very high heterogeneity and representativeness bias (source 26).
- **[evidence]** WHO-5 Well-Being Index: five items, 213-article review found good validity and use as an outcome measure and depression screen (source 27).
- **[inference]** Sleep regularity across weeks is the signal worth logging, not last night. Burnout prevalence is high enough that a planning app should protect rest, not only reward hours.

### 2.11 LLM-assisted journaling (newest, thinnest)
- **[evidence]** MindScape (Nepal et al. 2024): 8-week exploratory study, 20 college students, LLM journaling prompts tailored with phone sensing (sleep, location, conversation). Reported +7% positive affect, -11% negative affect, +6% self-reflection, PHQ-4 decreasing week over week; no randomized control in the abstract (source 28).

---

## 3. Evidence: honest effect sizes, replication status, thin spots

| Idea | Best evidence | Effect size | Replication / quality | Thin spots |
|---|---|---|---|---|
| Specific, difficult goals | Locke & Latham 2002 summary of meta-analyses (src 10) | d ≈ .42-.80; smaller on complex tasks (.41-.48) | Hundreds of studies, decades, lab + field; one of the most replicated findings in I/O psychology | Mostly work tasks; complex academic learning is where effects are weakest; learning-goal evidence is smaller |
| Written goal-setting program for students | Morisano 2010 RCT (src 11); Schippers 2020 cohort (src 12) | GPA +0.45 relative; ~22% more credits | Small RCT (N = 85) + large non-randomized cohorts | Morisano effect only in native English speakers; Schippers not randomized and cohorts differed in rules |
| Prompted progress monitoring | Harkin 2016, 138 RCTs (src 2) | d = .40 on attainment; **.19 after trim-and-fill** | Large, randomized | Mostly health behaviors; publication bias halves the effect |
| SRL training at university | Theobald 2021, 49 studies (as reported in src 13) | achievement g = .37; motivation .35; metacognitive strategies .40 | Meta-analysis of classroom studies | I could not open Theobald's own abstract (paywall/bot checks); numbers taken from Chen 2022 which cites it. Interventions are human-taught courses, not apps |
| SRL training at school | Dignath & Büttner 2008 (src 29) | mean ES ≈ .69 across 84 studies | Two meta-analyses | Primary/secondary pupils; researcher-led training beat teacher-led (implementation drop-off) |
| SRL app (planning only) | 4Planning, quasi-experimental N ≈ 119 (src 14) | grade 5.87 vs 5.15 on 1-7 | Self-selected groups, one course | Weak design; app covered forethought only |
| Reflection after work | Di Stefano et al., 10 experiments N = 4,340 (src 3-5) | +18% next round (lab), +22.8% final test (field) | Several studies within one research team; **Gino co-author** - note that some of Francesca Gino's *other* papers were retracted in 2023 over data concerns (I did not open a source on this here; treat as context, not verified in this file). The Wipro study was a separate field team | Independent replication of this specific paradigm is the open question |
| Prompted learning journals | Nückles 2020 review (src 15) | g = .78 prompted vs unprompted | Mostly one German research network | Effects fade if prompts never change; motivational cost |
| Expressive writing | Frattaroli 2006 (src 17) | r = .075 (≈ d .15) | 146 RCTs, real but small | Large early effects shrank over time; mixed results on mood |
| Exam worry writing | Ramirez & Beilock 2011 (src 18) | significant gain, larger for anxious students | 4 experiments, one team | Later replications are mixed in the wider literature (not verified in a source opened here - **[inference/unverified]**) |
| Feedback | Kluger & DeNisi 1996 (src 21) | mean d = .41, >1/3 negative | Classic, large | Shows feedback is risky, not how to fix it in apps |
| Progress principle | Amabile & Kramer diaries (src 24) | descriptive; setbacks 2-3x progress | Large diary corpus, one team | Correlational; work teams, not students |
| Sleep and grades | Okano 2019 (src 25) | R² ≈ .24 | One course, N = 88 | Correlational; can't say sleep causes grades |
| Personal informatics -> behavior change | Kersten-van Dijk 2017 (src 20) | n/a | 24 qualifying studies | Insight reported, behavior change unclear |
| LLM journaling | MindScape (src 28) | % changes, no control | N = 20, 8 weeks | Pilot only; uses sensing BearPlans does not have |

**Overall honest read [inference]:** the *components* (goals, monitoring, metacognitive prompts, reflection) have solid evidence, mostly in the d = .2-.5 range. Evidence that *an app* delivering them changes grades is thin and mostly quasi-experimental. BearPlans should be built so Samuel can see within a few weeks whether the loop helps *him* (section 6), rather than assuming the meta-analytic effect transfers.

---

## 4. Real applications: apps and open-source repos

| Tool | What it does well | What it does badly / lessons | Link |
|---|---|---|---|
| **ActivityWatch** (MPL-2.0, ~19k stars, Python) | Automatic, local-first time tracking: active app and window title, AFK detection, browser and editor watchers; data stays on device; categories; local web UI | Raw window logs need categorizing to mean anything; automatic data alone gives no reflection or action; sync still in development | https://activitywatch.net/ , https://github.com/ActivityWatch |
| **jrnl** (Python CLI) | Plain-text, human-readable journal, optional AES encryption, natural dates ("yesterday:"), external editor; data ownership by design | Blank-page journaling with no prompts - exactly the "unprompted = shallow" case in Nückles; no link to tasks | https://github.com/jrnl-org/jrnl |
| **Memos** (MIT, ~64k stars) | Fast capture timeline, Markdown, tags, self-hosted, per-memo visibility | A capture timeline, not a reflection tool; no review cadence, no goals | https://github.com/usememos |
| **Obsidian Periodic Notes** plugin (MIT, ~1.1k stars) | Daily/weekly/monthly notes from templates; the template *is* the guided review; large community of weekly-review workflows | Template fatigue; reviews disconnected from real task/time data unless hand-copied; last push Aug 2024 | https://awesome.ecosyste.ms/projects/github.com%2Fliamcain%2Fobsidian-periodic-notes |
| **Exist** (commercial) | 1-9 mood rating in two taps + optional "why" note; combines with sleep/activity to surface correlations | Correlations from one person's data shown with little statistics; author's own blog hedges about confounders and inaccurate sleep data | https://exist.io/about/mood/ , https://exist.io/blog/what-exist-has-told-me/ |
| **Daylio** (commercial) | No-typing micro-diary (mood + activity icons); "Year in Pixels"; activity-mood correlations; data kept on device, no server | Correlations without uncertainty; streak-style goals can create guilt (inference from Epstein 2016) | https://daylio.net/ |
| **TummyTrials** (research app) | Turns self-tracking into a proper n-of-1 experiment: fixed length, randomized alternating days, compliance check, randomization test, plain-English evidence sentence | Users read "no evidence" as "proven safe" and showed confirmation bias; monotony; strict cut-offs caused missed reports | https://pmc.ncbi.nlm.nih.gov/articles/PMC5432136 |
| **4Planning** (research app) | SRL-model app for first-years: goals, weekly schedule, to-dos, gamified narrative, teacher feedback | Only forethought; no monitoring/reflection; weak study design | https://pmc.ncbi.nlm.nih.gov/articles/PMC9204486/ |
| **MindScape** (research app) | LLM generates journaling prompts from context (sleep, location, social) | Pilot, cloud LLM, passive sensing; privacy cost BearPlans should avoid | https://arxiv.org/abs/2409.09570v1 |

Note: Gyroscope and Day One were in the brief but I did not open sources for them, so they are not described here.

**Patterns worth copying [inference]:** two-tap entry (Exist, Daylio), local storage (ActivityWatch, Daylio), template-driven reviews (Periodic Notes), and evidence sentences with honest uncertainty (TummyTrials). **Patterns to avoid:** blank-page journaling, correlation charts without sample-size caveats, and tracking many variables at once.

---

## 5. Concrete ideas for BearPlans

Everything below builds on existing pieces: `closed_weeks` (immutable snapshot JSON), `planned_items`, `timer_sessions`/`timer_intervals`, projects/tasks, Stats (estimate vs actual), coins/forest/streak, and the Apply-card assistant. All new data is local SQLite, consistent with the app today.

### 5.1 Guided weekly review: turn End Week into the forethought -> performance -> reflection loop

Today End Week freezes a snapshot and offers carryover. Proposal: End Week becomes a 10-15 minute, 4-step flow. Because `closed_weeks` rows are read-only by trigger, the review is a **separate table** keyed by `week_start` (a review can be written after close, and edited for 48 h, then locked - **[inference]** a short edit window keeps the "frozen history" idea without punishing typos).

**Step 1 - Look back (performance, automatic, 1 min).** Pre-filled cards from data BearPlans already has, no typing:
- Planned vs done: tasks planned / completed, planned minutes vs confirmed focus minutes, by project.
- Estimate accuracy: median actual/estimate ratio this week and the 4-week trend (Stats already computes estimate vs actual).
- Focus pattern: which days and time blocks had confirmed focus (shows when work actually happens).
- Small wins this week (from 5.3) and trees grown.
- Goal progress bars (from 5.5).
- Frame all of it as task facts, not judgments (Kluger & DeNisi, src 21).

**Step 2 - Reflect (self-reflection, 3-5 min).** Three concrete prompts, chosen from a small bank and rotated, each with a short text box and a "skip" button:
- *Cognitive/metacognitive pair (Nückles: metacognitive first)* - "Which plan held up, and which didn't? What got in the way, concretely?" then "What's one thing you understood better this week, in your own words?"
- *Strategy prompt (Zimmerman attribution to strategy, not ability)* - "Pick one task that went over its estimate. What would you do differently, not 'try harder'?"
- *Progress prompt (Amabile)* - "Which small win mattered most?"
- Rule: prompts ask "what/how/next", never "why are you like this" (Watkins, src 22). No prompt about personal failures on bad weeks; if the week's done-ratio is low, switch to a lighter prompt set ("What's one thing you'd protect next week?").
- **Fading:** after the user writes substantive answers for ~4 weeks, prompts shrink to one optional line plus "same as usual?" (expertise reversal, src 15). Let the user re-enable the full set.

**Step 3 - Plan forward (forethought, 3-5 min).**
- Carryover review (exists) now shows each task's age ("carried 3 weeks") with options keep / shrink / drop / turn into a learning goal. Dropping is framed as a decision, not a failure (Epstein's "happy abandonment" idea applied to tasks - **[inference]**).
- Pick 1-3 weekly focus outcomes linked to semester goals (5.5), each with a proximal target (Locke & Latham proximal subgoals).
- **Capacity check:** BearPlans proposes a realistic capacity = median confirmed focus minutes of the last 4 weeks; shows planned minutes (with estimates scaled by the user's own actual/estimate ratio) against it. Over-capacity triggers a gentle "this is 140% of your usual week" note, not a block. **[inference]** This attacks the planning fallacy with the user's own data.
- One implementation intention for the hardest item ("When ___, I will ___") - optional.

**Step 4 - Close (10 s).** Optional 1-5 rating "How useful was this review?" (this is a measurement hook, section 6). Award a fixed coin bonus for *completing* the review regardless of how the week went (rewarding the process, not the outcome; avoids incentivizing inflated numbers - **[inference]**).

### 5.2 Two-minute daily shutdown
Based on the Wipro 15-minute reflection result (src 5), scaled down for adherence (Li 2010: lack of time is the #1 reflection barrier).
- Trigger: user-chosen time, or offered when the last timer of the day ends after a set hour. One notification at most; no streak penalty if skipped.
- Screen: today's done list (auto), then 2 fields: "One thing I learned or figured out today" and "First thing tomorrow" (sets tomorrow's top task in Plan). Optional third: energy 1-5 (5.4).
- Takes ≤ 2 minutes by design; text optional.
- "First thing tomorrow" doubles as a forethought step and lowers start friction the next morning **[inference]**.
- Optional "share" button exports the learned line as text for a study partner (sharing arm of Di Stefano; Harkin public-reporting moderator). Nothing is sent by the app.

### 5.3 Small-wins log
- Every completed task and every finished focus session is a candidate win automatically (zero effort). The user can also add a manual win in one line ("finally got recursion") and star up to 3 per week as "meaningful".
- The Feed shows a weekly "progress strip" of wins rather than only minutes.
- On a setback day (low done-ratio, a timer abandoned), the shutdown shows "Wins this week so far" first. **[inference]** Amabile found setbacks weigh 2-3x more than progress, so the UI should make progress visible exactly when setbacks are salient.
- Gamification hook: a starred win can plant a special "milestone" tree in the forest (cosmetic). Keep it rare and unexpected-ish rather than a per-item price, to limit reward crowding (this belongs to the gamification topic; noted only as a link).

### 5.4 Mood / energy / sleep check-ins (opt-in, local)
- Off by default. Turn on in Settings with a plain explanation of what is stored (local SQLite only) and a one-click "delete all check-in data".
- Daily, two taps: **energy 1-5** and **mood 1-5** (Exist/Daylio style), optional one-line note. **Sleep**: bedtime and wake time (two pickers, defaults to yesterday's values so it's one tap if unchanged), or "skip". No wearable integration in v1.
- Weekly derived values: average sleep duration, **sleep regularity** (standard deviation of bedtime and wake time; Okano found inconsistency mattered, src 25), average energy.
- Weekly optional **WHO-5** (5 items, ~30 s) as the wellbeing outcome for self-experiments (src 27). If WHO-5 is very low two weeks in a row, show a gentle, non-diagnostic note pointing to campus support (e.g. university counseling) and suggest a lighter plan. **[inference]** This needs careful wording; the app must not present itself as a screening tool.
- Lapse design (Epstein 2015/2016): no red marks or broken chains for missed check-ins; after 7+ days missed, a single "Want to restart check-ins, pause them, or turn them off?" card; suspended periods (exam week, travel) are explicit and excluded from stats.
- Limit the variables: only energy, mood, sleep. Choe found tracking too many things causes fatigue (src 19).

### 5.5 Goal layer: semester goals -> projects -> tasks, with learning goals
- New entity **Goal** above Project: `title`, `kind` (`learning` | `performance` | `wellbeing`), `why` (one line, personal value - linked to commitment in src 10 and to Schippers' value writing in src 12), `term` (e.g. "Spring 2027"), `target` (optional measurable), `status`.
- Projects link to 0..1 goal; tasks inherit. A "Semester setup" wizard at the start of term, modeled on Morisano's 8 steps but cut to ~20 minutes: (1) write about the ideal end of term, (2) pick 2-4 goals, (3) for each: why it matters, obstacles, first subgoal, how you'll know, (4) commit. **[inference]** Schippers found more words and more specific plans predicted more benefit, so the wizard should encourage specificity, but must stay short enough to finish.
- **Learning goals** are first-class: examples "Be able to derive backprop without notes", "Find two study strategies that work for CogSci readings". Progress on learning goals is self-rated weekly (1-5 "how close am I?") plus linked evidence (tasks done, focus minutes, notes), not just a count.
- Goal progress appears in the weekly review Step 1 and in Stats. Goals can be "retired" (learned enough / changed priorities) without counting as failed.
- Mid-term check (week ~8): one screen "keep / adjust / drop each goal".

### 5.6 Insights view: honest correlations with small-n warnings
- Pairs offered (only if the user has check-ins on): sleep duration and regularity, energy, mood vs confirmed focus minutes, done-ratio, estimate accuracy. Also data-only pairs that need no check-ins: weekday vs focus; time-of-day vs session completion; planned load vs done-ratio.
- **Statistics shown plainly:** Spearman correlation, n days, and an evidence sentence like TummyTrials ("weak hint", "possible pattern", "not enough data"). Never show a correlation with n < 14 days. **[computed]** Critical |r| for p < .05 (two-sided): n = 14 -> .53, n = 21 -> .43, n = 28 -> .37, n = 42 -> .30, n = 60 -> .25. So in a 2-week window only very strong relationships are distinguishable from noise; most real effects need 4-8 weeks.
- Always show the caveat: "This is a pattern in your data, not proof of cause. Busy exam weeks can lower both sleep and focus." Show a scatter plot, not just a number. Mark exam/suspended weeks.
- Avoid multiple-comparisons traps: show at most 3-5 pre-chosen pairs, not a mining of every combination (**[inference]**; Exist-style "surprising correlations" invite false discoveries).
- Point users from a hint to a self-experiment (6.5) rather than to a conclusion. That moves from Li's "reflection" stage to "action".

### 5.7 Local Qwen3 4B/8B: drafting the week summary and prompts

**What it can do well [inference - I did not open a Qwen3 model card in this session, so capacities here are from general knowledge of small local models and should be tested]:**
- **Week summary draft:** Code computes all numbers (planned/done, minutes, ratios, wins, goal progress) and passes them as structured JSON; the model only turns them into 4-6 plain sentences. Numbers in the output are validated against the input (regex check that every number in the text exists in the JSON; otherwise fall back to a template). This mirrors BearPlans' existing rule that dates are parsed by code, not the model.
- **Prompt selection/personalization:** model picks 2-3 prompts from the fixed bank and fills slots ("Your CS 61B problem sets ran 1.7x over estimate - what would you change?"). Constrained to the bank, so prompts stay concrete and non-judgmental.
- **Theme extraction from the user's own reflections:** over 4+ weeks, cluster recurring blockers ("started late", "underestimated readings") into a short list the user can confirm or reject. Output as JSON with quotes from the user's text so they can check it.
- **Next-week plan suggestions** as Apply cards (existing pattern): e.g. "Move 2 h of CogSci reading to Tuesday morning, where 70% of your focus happened" - user must Apply.

**Limits and guardrails:**
- Small models can invent numbers, misattribute causes and sound authoritative; never let the model compute statistics or state causes. All causal language blocked by prompt and post-filter ("because", "caused") in summaries **[inference]**.
- Tone control: system prompt forbids evaluating the person; describe tasks and plans only (Kluger & DeNisi). Test with a "bad week" fixture.
- No therapy-like responses to mood notes. If check-in notes contain distress language, the model does not counsel; the app shows the static support note (5.4).
- Runs on demand during review, not continuously; summary is a draft the user can edit or discard. The 8B model for the summary if latency allows; the 4B for prompt slot-filling. Everything stays local.
- MindScape (src 28) used a frontier cloud LLM with sensing; BearPlans' version is deliberately narrower.

### 5.8 Data model (SQLite, new migrations) [inference - a design proposal]

```sql
-- Goal layer
CREATE TABLE goals (
  id TEXT PRIMARY KEY, title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('learning','performance','wellbeing')),
  why TEXT, term TEXT NOT NULL, target TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','achieved','retired')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
ALTER TABLE projects ADD COLUMN goal_id TEXT REFERENCES goals(id);
CREATE TABLE goal_checkins (            -- weekly self-rated progress, esp. learning goals
  goal_id TEXT NOT NULL REFERENCES goals(id), week_start TEXT NOT NULL,
  progress INTEGER CHECK (progress BETWEEN 1 AND 5), note TEXT,
  PRIMARY KEY (goal_id, week_start));

-- Weekly review (separate from immutable closed_weeks)
CREATE TABLE week_reviews (
  week_start TEXT PRIMARY KEY REFERENCES closed_weeks(week_start),
  started_at TEXT NOT NULL, completed_at TEXT, locked_at TEXT,
  metrics_json TEXT NOT NULL CHECK (json_valid(metrics_json)),  -- planned/done/ratios computed at review time
  answers_json TEXT CHECK (json_valid(answers_json)),            -- [{prompt_id, text, skipped}]
  ai_summary TEXT, ai_summary_edited INTEGER DEFAULT 0,
  capacity_minutes INTEGER, planned_minutes_next INTEGER,
  usefulness INTEGER CHECK (usefulness BETWEEN 1 AND 5));
CREATE TABLE week_focus_outcomes (
  id TEXT PRIMARY KEY, week_start TEXT NOT NULL, goal_id TEXT REFERENCES goals(id),
  text TEXT NOT NULL, achieved INTEGER);                 -- set in next week's review

-- Daily shutdown and small wins
CREATE TABLE day_shutdowns (
  date TEXT PRIMARY KEY, completed_at TEXT NOT NULL,
  learned TEXT, first_tomorrow_task_id TEXT, energy INTEGER CHECK (energy BETWEEN 1 AND 5));
CREATE TABLE wins (
  id TEXT PRIMARY KEY, date TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('task','session','manual')),
  ref_id TEXT, text TEXT, starred INTEGER DEFAULT 0, created_at TEXT NOT NULL);

-- Opt-in wellbeing
CREATE TABLE checkins (
  date TEXT PRIMARY KEY, mood INTEGER CHECK (mood BETWEEN 1 AND 5),
  energy INTEGER CHECK (energy BETWEEN 1 AND 5),
  bedtime TEXT, waketime TEXT, note TEXT, created_at TEXT NOT NULL);
CREATE TABLE checkin_pauses (id TEXT PRIMARY KEY, start_date TEXT NOT NULL, end_date TEXT, reason TEXT);
CREATE TABLE wellbeing_scales (
  id TEXT PRIMARY KEY, date TEXT NOT NULL, scale TEXT NOT NULL,  -- 'WHO5','SRL5'
  items_json TEXT NOT NULL CHECK (json_valid(items_json)), score INTEGER NOT NULL);

-- Self-experiments
CREATE TABLE experiments (
  id TEXT PRIMARY KEY, question TEXT NOT NULL, condition_a TEXT NOT NULL, condition_b TEXT NOT NULL,
  outcome_metric TEXT NOT NULL, start_date TEXT NOT NULL, days INTEGER NOT NULL,
  schedule_json TEXT NOT NULL CHECK (json_valid(schedule_json)),   -- randomized A/B per day
  status TEXT NOT NULL, result_json TEXT);
```
Settings flags: `checkins_enabled`, `ai_review_enabled`, `shutdown_time`, prompt-fading state. Backups already cover the DB; the delete-check-ins action must also clear them from future backups.

### 5.9 Minimal first version vs fuller version

**v1 (roughly 1-2 weeks for one developer - [inference]):**
- Guided End Week: Step 1 auto cards from existing stats, Step 2 three fixed prompts with skip, Step 3 carryover with keep/shrink/drop + capacity check, Step 4 usefulness rating. `week_reviews` table.
- 2-minute daily shutdown (learned line + first task tomorrow).
- Small-wins log: automatic wins + manual add + star.
- Template week summary (no LLM): sentences filled by code.
- Measurement hooks from section 6 (review completion, plan accuracy, usefulness).

**v2 (another 2-3 weeks):**
- Goal layer + semester setup wizard + learning goals + goal check-ins.
- Opt-in check-ins (energy, mood, sleep) with pause and delete.
- Qwen3 draft summary with number validation; prompt slot-filling from the bank; prompt fading.

**v3 (later):**
- Insights view with small-n rules and evidence sentences.
- Self-experiment runner (randomized A/B days, randomization test).
- Theme extraction across reflections; optional ActivityWatch import (local REST) for automatic "off-plan" time; WHO-5 weekly.

---

## 6. How to measure it works inside BearPlans

All metrics computed locally from tables above; shown to Samuel in a hidden "Is this helping?" developer panel or Stats tab. **[inference]** for all thresholds.

1. **Review completion rate** = completed `week_reviews` / closed weeks. Also median minutes per review and % prompts skipped. Target: ≥ 75% of weeks over a semester. Watch the *trend after week 4* (novelty fade); Epstein suggests lapses will happen, so also track **time to resume** after a missed review.
2. **Shutdown return days** = days with a `day_shutdowns` row / workdays. Expect lower than reviews; a falling curve with rising review completion means the daily step is too heavy.
3. **Plan accuracy trend** (the key outcome):
   - *Done-ratio* = confirmed focus minutes on planned tasks / planned minutes, per week.
   - *Estimate calibration* = median(actual/estimate) per week; good if it moves toward 1.0 and its spread narrows.
   - *Carryover age* = mean weeks a task has been carried; should fall.
   - *Over-planning* = planned minutes / capacity minutes; should approach ~1.0.
   Compare 4 weeks before the feature vs the weeks after (an interrupted time series; Samuel has history in `closed_weeks` and Stats, which makes a baseline possible).
4. **Goal progress** = weekly focus outcomes achieved / set; learning-goal self-ratings over the term; goals achieved vs retired vs abandoned at term end.
5. **Short self-report scale (monthly, 1 minute) - [inference: my own composite, not a validated instrument]**:
   - WHO-5 (validated, src 27) for wellbeing.
   - 5 SRL items on a 1-7 scale, adapted in spirit from the Zimmerman phases: "I set specific goals before I study", "I plan my week based on how long things actually take", "I notice early when a plan isn't working", "After a week I think about which strategies worked", "I change my approach based on that reflection". Label in the app as a personal check, not a validated measure. For a real study, use a validated SRL questionnaire (e.g. MSLQ subscales - not opened here).
   - Review usefulness (1-5, Step 4) as the in-the-moment signal.
6. **Self-experiment Samuel can run (single-case, ABAB or randomized days):**
   - *Question:* "Does a 2-minute daily shutdown improve next-day start and plan accuracy?"
   - *Design:* 6 weeks. Weeks 1-2 baseline (no shutdown, A), weeks 3-4 shutdown (B), weeks 5-6 baseline again or randomized day-by-day assignment (BearPlans generates the schedule; TummyTrials-style). Randomized days are stronger against exam-week confounds; ABAB is easier to follow.
   - *Outcomes:* minutes from first app open to first confirmed focus session; daily done-ratio; next-day energy (if check-ins on).
   - *Analysis:* randomization test or simple mean difference with a bootstrap interval; report as an evidence sentence; pre-register the question and outcome in the `experiments` row before starting so he can't move the goalposts (Choe: rigor and baseline; TummyTrials: confirmation bias).
   - *Caveat:* n ≈ 14-21 per condition finds only large effects ([computed] see 5.6); "no evidence" ≠ "no effect".
   - Second candidate experiment for later: "weekly review with vs without AI draft" -> review minutes and usefulness rating.

---

## 7. Risks and failure modes

| Risk | Why (source) | Mitigation in design |
|---|---|---|
| **Tracking fatigue / abandonment** | 44-45% abandon activity/location tracking in 3 months (src 8); manual entry cost is a top reason (src 9); too many variables (src 19) | Auto-fill from existing data; only 3 manual signals; 2-minute cap on daily step; no streaks on reflection; explicit pause; resume cards not nags |
| **Rumination and self-criticism** | Abstract "why" thinking with negative mood is unconstructive (src 22); self-criticism on past entries blocks reflection (src 7); discomfort with revealed data (src 9) | Concrete what/how/next prompts; lighter prompt set on bad weeks; no "why" prompts; option to hide old entries / clean slate |
| **Feedback that hurts** | >1/3 of feedback interventions lowered performance, especially self-focused feedback (src 21); feedback hurt strong learners (src 15) | Task-level wording only; AI tone constraints; fade feedback as competence grows; no peer comparison |
| **Over-planning and guilt** | Guilt after lapsing (src 9); setbacks weigh 2-3x (src 24) | Capacity check from own history; drop-as-decision; wins shown on setback days |
| **False insights** | Small n, confounds, multiple comparisons (src 20, Exist blog src 31; [computed] critical r) | Min 14 days; few pre-chosen pairs; caveat text; route to experiments |
| **Prompt staleness / expertise reversal** | Fixed prompts lose benefit over 12 weeks (src 15) | Rotating bank + adaptive fading |
| **Metric gaming** | If coins reward review "scores", users may inflate (inference) | Reward completing the review, not the numbers |
| **Wellbeing data sensitivity** | Mood/sleep are sensitive; sharing cost is a reason to quit (src 9) | Off by default, local only, one-click delete, never sent to the LLM unless review AI is on (still local) |
| **AI overreach** | Small local model may invent numbers or causes ([inference]) | Code computes numbers; output validation; drafts only; Apply cards |
| **Evidence overconfidence** | App-level evidence thin (src 14, 20); Gino-coauthored line awaits independent replication | Treat as hypotheses; measure locally (section 6) |
| **Burnout masked by productivity metrics** | High student burnout prevalence (src 26) | Wellbeing goal kind; WHO-5 trend; rest days count as planned, not empty |

---

## 8. Sources (every URL opened)

1. https://www.apa.org/news/press/releases/2015/10/progress-goals - APA press release on Harkin et al.: 138 studies, 19,951 participants; frequency, physical recording and public reporting strengthen effects.
2. https://eprints.whiterose.ac.uk/id/eprint/87431/1/bul%20harkin%20raw%20final.pdf - Harkin et al. 2016 full text: d = 1.98 on monitoring, d = .40 on attainment, trim-and-fill .19, moderators.
3. https://www.hbs.edu/faculty/Pages/item.aspx?num=63487 - Di Stefano et al. abstract: 10 experiments, N = 4,340, reflection beats practice under conditions.
4. https://papers.ssrn.com/abstract=2414478 - SSRN abstract of "Learning by Thinking": same summary, spillover and early-curve findings.
5. https://www.library.hbs.edu/working-knowledge/reflecting-on-work-improves-job-performance - HBS Working Knowledge: Wipro field study (+22.8%, +25% with sharing), lab studies (+18%), self-efficacy.
6. https://revistas.um.es/analesps/article/view/analesps.30.2.167221 - Panadero & Alonso-Tapia 2014 review abstract of Zimmerman's cyclical model (three phases).
7. https://my.eng.utah.edu/~cs5540/au16/readings/PersonalInformatics-Li2010.pdf - Li, Dey & Forlizzi 2010: five stages, barriers with counts, cascading barriers, design implications.
8. https://my.eng.utah.edu/~cs5540/au16/readings/PersonalInformatics-Epstein2015.pdf - Epstein et al. 2015 lived informatics: lapsing types, abandonment rates, design implications.
9. https://pmc.ncbi.nlm.nih.gov/articles/PMC5428074 - Epstein et al. 2016 "Beyond Abandonment": six reasons to stop, guilt/freedom after tracking, resuming.
10. https://goal-lab.psych.umn.edu/orgpsych/2020/readings/5.%20Motivation/Locke%20&%20Latham%20(2002).pdf - Locke & Latham 2002: effect sizes, moderators, learning goals, proximal goals.
11. https://archive.otis.edu/sites/default/files/GoalSettingJAP2010.pdf - Morisano et al. 2010 RCT: goal-setting program raised GPA and retention in struggling students.
12. https://repub.eur.nl/pub/123006/Schippers-et.al-2020-CEP.pdf - Schippers et al. 2020: goal-setting cohorts earned ~22% more credits; quasi-experimental caveats.
13. https://www.frontiersin.org/articles/10.3389/fpsyg.2022.1021101 - Chen 2022 L2 SRL meta-analysis; reports Theobald 2021 effect sizes (g = .37 achievement etc.).
14. https://pmc.ncbi.nlm.nih.gov/articles/PMC9204486/ - 4Planning SRL app quasi-experiment (Chile), forethought-only, limitations.
15. https://link.springer.com/doi/10.1007/s10648-020-09541-1 - Nückles et al. 2020 review of journal writing for SRL: prompts g = .78, fading, expertise reversal.
16. https://sanlab.psych.ucla.edu/wp-content/uploads/sites/31/2016/03/Pennebaker_Psychscience_1997.pdf - Pennebaker 1997: expressive writing paradigm, outcomes incl. grades, linguistic mechanisms.
17. https://pubmed.ncbi.nlm.nih.gov/17073523/ - Frattaroli 2006 meta-analysis: 146 RCTs, r = .075.
18. https://pubmed.ncbi.nlm.nih.gov/21233387/ - Ramirez & Beilock 2011: writing about test worries improved exam scores, esp. anxious students.
19. https://my.eng.utah.edu/~cs5540/au16/readings/PersonalInformatics-Choe2014.pdf - Choe et al. 2014: QS pitfalls (too many things, no context, weak rigor), design implications.
20. https://library.selfresearch.org/research/personal-informatics-self-insight-and-behavior-change-a-critical-review-of-current-literature/ - Kersten-van Dijk et al. 2017 critical review summary: 24 of 6,568 studies, insight yes, behavior change unclear.
21. https://cris.huji.ac.il/en/publications/the-effects-of-feedback-interventions-on-performance-a-historical/ - Kluger & DeNisi 1996 abstract: d = .41, >1/3 negative, FIT.
22. https://ore.exeter.ac.uk/repository/bitstream/10871/11162/2/watkinsconstructiveunconstructiveRT.pdf - Watkins 2008: constructive vs unconstructive repetitive thought; concrete vs abstract.
23. https://www.sbp-journal.com/index.php/sbp/editors_pick_Dec_2014 - Grant, Franklin & Langford 2002 SRIS summary: reflection vs insight.
24. https://hbswk.hbs.edu/item/6685.html - Amabile & Kramer progress principle: 12,000 diaries, setbacks 2-3x, small wins.
25. https://pmc.ncbi.nlm.nih.gov/articles/PMC6773696 - Okano et al. 2019: sleep quality/duration/consistency explain ~24% of grade variance; night-before not significant.
26. https://www.nature.com/articles/s41598-024-52923-6.pdf - Abraham et al. 2024 meta-analysis of university student burnout prevalence (COVID era), caveats.
27. https://pubmed.ncbi.nlm.nih.gov/25831962/ - Topp et al. 2015 WHO-5 systematic review: valid, sensitive outcome measure.
28. https://arxiv.org/abs/2409.09570v1 - MindScape 8-week LLM journaling pilot with 20 college students.
29. https://doi.org/10.1007/s11409-008-9029-x - Dignath & Büttner 2008: 84 school studies, mean ES .69, researcher-led > teacher-led.
30. https://exist.io/about/mood/ - Exist mood tracking: 1-9 rating, optional note, correlations.
31. https://exist.io/blog/what-exist-has-told-me/ - Exist founder's own correlations, with hedges about confounders and sleep data accuracy.
32. https://daylio.net/ - Daylio: two-tap micro-diary, correlations, on-device storage.
33. https://activitywatch.net/ - ActivityWatch: local-first automatic time tracker, MPL-2.0.
34. https://github.com:443/ActivityWatch - ActivityWatch GitHub org: repo list and stars (~19k main repo).
35. https://github.com/jrnl-org/jrnl - jrnl CLI journal: plain text, optional AES encryption.
36. https://github.com/usememos - Memos org: self-hosted Markdown timeline notes, ~64k stars, MIT.
37. https://awesome.ecosyste.ms/projects/github.com%2Fliamcain%2Fobsidian-periodic-notes - Obsidian Periodic Notes plugin metadata: templates, ~1.1k stars, last push 2024.
38. https://pmc.ncbi.nlm.nih.gov/articles/PMC5432136 - TummyTrials n-of-1 self-experiment app: design, adherence, misinterpretation of "no evidence".
39. https://dare.uva.nl/id/cc0d130e-f2c8-483c-9e87-aa82ec15c87b - Social-comparison learning dashboard RCTs: raised extrinsic motivation and achievement, no metacognition effect (not used as a recommendation; noted as a contrast to the "no peer comparison" choice, which is a wellbeing/autonomy judgement).

Opened but returned nothing usable (bot checks or redirects): x-mol.com Theobald page, scinapse.io Theobald page, courses.cs.washington.edu Li 2010 PDF (login), people.bath.ac.uk Zimmerman 2002 PDF (redirect), home.ubalt.edu Locke & Latham PDF (error). The session's web-search budget ran out near the end, so a Qwen3 model card and Gyroscope/Day One pages were not checked.
