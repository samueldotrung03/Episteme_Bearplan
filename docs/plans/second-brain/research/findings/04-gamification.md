# 04 - Gamification and motivation science for BearPlans

Research date: 2026-12-18. Researcher: gamification subagent. Bracketed [inference] marks my own reasoning rather than a finding from a source. Numbers in square brackets like [S1] point to section 8. The web search budget for this session ran out near the end, so a few classics I wanted to open (Kluger & DeNisi 1996 on feedback, Cameron & Pierce 1994, the full Hamari et al. 2014 paper) are not cited as sources; where I mention them it is labelled as background.

---

## 1. Summary

1. Gamification works, but modestly: meta-analyses find small positive effects (cognitive g = .49, motivational g = .36, behavioural g = .25 [S1]; intrinsic motivation g = .26 [S9]), and the motivational and behavioural effects lose significance in the most rigorous studies [S1].
2. Effects follow a novelty curve: strong for about 4 weeks, a dip, then partial recovery from familiarisation [S8]; interventions of 1-3 months beat those longer than a semester [S10]. A game layer must refresh itself, and academic terms are a natural refresh cycle.
3. What you reward matters more than whether you reward: engagement-contingent tangible rewards (paying for time on task) undermine free-choice interest (d = -0.40), positive informational feedback raises it (d = +0.33) [S2]; points raise quantity but not quality [S11]. BearPlans pays 1 coin per focus minute, which is exactly "pay for time on task".
4. Streaks are powerful but brittle: an intact streak motivates, a broken one demotivates more than never having had one, especially when the person blames themselves; repair options soften this [S12][S13]. Slack ("emergency reserves") raised goal attainment by up to 40% and rebound after a miss from 37% to 55% [S18]; Duolingo's lower streak bar raised day-14 retention 3.3% [S14].
5. Recommended direction: keep the forest, but turn it into a semester map that grows from progress, plans kept, review and rest (not raw minutes); replace the rigid 1-hour daily streak with a self-chosen weekly target plus rest tokens and repair; run "seasons" on the academic calendar for fresh starts; use the local Qwen3 model only for optional narrative and reflection prompts; and measure with return days, rebound rate, plan-kept ratio, a short IMI check-in, and a rewards-hidden A/B self-experiment.

---

## 2. Core ideas and strategies

### 2.1 Self-determination theory (SDT) and games
- SDT says lasting (intrinsic or well-internalised) motivation comes from satisfying three needs: autonomy (I chose this), competence (I am getting better), relatedness (I am connected to others).
- Ryan, Rigby & Przybylski (2006) showed across four studies (lab studies with 89, 50 and 58 undergraduates; a survey of 730 MMO players) that autonomy and competence during play predicted enjoyment and wanting to play again; relatedness also mattered in the online-community study. Short-term wellbeing after play depended on need satisfaction, and play was "often draining on average" [S4]. Their PENS questionnaire measures in-game need satisfaction.
- Implication: the "fun" of games is not the points; it is choice, visible growth in skill, and connection. A productivity game layer should be judged by whether it makes Samuel feel more autonomous, more competent and more connected.

### 2.2 Cognitive evaluation theory and the overjustification debate
- Deci, Koestner & Ryan (1999), 128 experiments [S2]: tangible rewards overall reduced free-choice intrinsic motivation (d = -0.34). By contingency: engagement-contingent (reward for doing the task at all) d = -0.40; completion-contingent d = -0.36; performance-contingent d = -0.28. Unexpected tangible rewards had no effect (d = 0.01). Verbal rewards / positive feedback increased free-choice motivation (d = +0.33) and self-reported interest (d = +0.31), and more so for college students (d = 0.43) than children.
- The theory behind it: a reward is read either as controlling ("you are doing this for coins") or informational ("this tells you how competent you are"). Controlling reads undermine, informational reads support.
- The counter-position, Cameron, Banko & Pierce (2001) [S3]: rewards are "generally not harmful"; for low-interest tasks rewards increase free-choice motivation; for high-interest tasks, harm appears mainly when rewards are tangible, expected, and loosely tied to performance level; rewards tied to meeting a performance standard did not reduce intrinsic motivation.
- Where the two camps agree [inference from S2 and S3]: (a) verbal/informational feedback is positive, (b) unexpected rewards are harmless, (c) the risky case is an expected tangible reward given just for engaging, regardless of quality, on a task that was already interesting. Study for a subject you like is a high-interest task; job applications and admin are low-interest tasks, where rewards are less risky and may help.
- Points are not obviously "tangible". Mekler et al. (2017, N = 273) found points, levels and leaderboards increased the number of image tags but not their quality, and did not change intrinsic motivation, competence or autonomy (no undermining, but no boost either) [S11].

### 2.3 Meaningful gamification
- Nicholson's critique of "BLAP" (badges, levels/leaderboards, achievements, points): "BLAP Gamification = Goals + Structure = Game - Play"; rewards used in a controlling way can weaken the wish to continue once rewards stop; BLAP is acceptable for tasks with no intrinsic interest, but non-reward methods should be considered first [S24].
- Nicholson's RECIPE for meaningful gamification: Reflection, Exposition (story), Choice, Information, Play, Engagement (social) [S23]. His underlying principle is organismic integration: people internalise an activity when they can connect it to their own goals and have control over their choices; the system should be customisable so each user finds their own meaning [S24].

### 2.4 Octalysis (practitioner framework, not peer-reviewed theory)
- Yu-kai Chou's eight "core drives": Epic Meaning & Calling; Development & Accomplishment; Empowerment of Creativity & Feedback; Ownership & Possession; Social Influence & Relatedness; Scarcity & Impatience; Unpredictability & Curiosity; Loss & Avoidance [S25].
- Useful distinction: "White Hat" drives (meaning, accomplishment, creativity) make people feel capable and in control; "Black Hat" drives (scarcity, unpredictability, loss) create urgency and pressure and can leave "a bad taste"; Chou himself flags unpredictability as the main driver of gambling addiction [S25]. He labels his left/right-brain mapping a memory aid, not neuroscience.
- Use for BearPlans: a checklist to make sure the design leans on white-hat drives. Current BearPlans: accomplishment (trees), ownership (shop), mild loss aversion (streak). Missing: meaning (link to goals/values), creativity (choosing challenges, customising the forest), relatedness.

### 2.5 Streaks, loss aversion and the "what-the-hell" effect
- Silverman & Barasch (J. Consumer Research 2023, seven studies): seeing an intact logged streak (3+ in a row) increases future engagement compared with seeing a broken streak, even with the same underlying behaviour. People adopt "keep the streak" as a goal in itself. The demotivating effect of a broken streak is stronger when people blame themselves and weaker when they can repair it [S12]. Follow-up work found that people judge three-in-a-row as more predictive of future success than the same number of successes scattered across a week, and that streaks may reduce help-seeking [S13].
- Duolingo's published learnings [S14][S15][S16][S17]:
  - Decoupling the streak from the daily goal (one lesson extends the streak instead of the full goal) gave +3.3% day-14 retention, +10.5% learners on a streak (+19% among new learners), and the share of daily learners with a 7+ day streak rose from about a third to just over half within a year. Before the change, learners with "intense" goals were less likely to hold a streak even when active daily [S14].
  - Allowing two equipped Streak Freezes: +0.38% daily active learners, without people taking more days off [S15].
  - Weekend Amulet (keep streak over weekend): +4% return a week later, 5% fewer lost streaks; Streak Wager: Day-7 retention +14%. Duolingo also notes internal research that learners who binge were much more likely to quit than those who paced themselves [S16].
  - Friend Streak (up to 5 friends, social without needing interaction, "like studying next to someone at a library"): 22% more likely to complete the daily lesson [S17].
  - Caveat: these are company-reported A/B results optimised for app engagement, not learning; effects are small relative changes on a huge user base, and the "7-day streak learners are 3.6x more likely to finish" figure is correlational [S15].
- Slack beats rigidity. Sharif & Shu: in a month-long step challenge (>270 students and staff), hard goals with "emergency reserves" (2 skips per week, or 8 per month) reached goals up to 40% more often than easy (5 days/week) or hard (7 days/week) goals; rebound the day after a miss was 55% (weekly reserve) vs 47% (monthly), 44% (easy), 37% (hard). In a separate choice study, 46% preferred the reserve plan [S18].
- What-the-hell effect: after a first lapse, people tend either to course-correct or to abandon the goal; the abandoning tendency is consistent across domains (diet, budget, academics), and the response to the first slip, not the slip, predicts long-run failure (Zemack-Rugar, Corus & Brinberg) [S21].
- Habit science supports forgiveness: in Lally et al., automaticity took about 66 days on average, and missing one opportunity did not significantly affect habit formation; only very inconsistent people failed to form habits [S22]. A streak that resets to zero after one miss communicates something the science says is false.

### 2.6 Goal-gradient and progress illusion
- Kivetz, Urminsky & Zheng (2006): effort accelerates as people near a reward (café card, music-rating site); a 12-stamp card with 2 pre-filled stamps was completed faster than a 10-stamp card needing the same 10 purchases; those who accelerated more were more likely to stay in the program [S19].
- Implication: show progress toward a nearby, meaningful finish line (this week's plan, this course's next milestone) and start progress bars with honest credit for work already done. Note the post-reward drop is a known risk of goal-gradient designs (the abstract I opened does not address it; [inference] plan for the "what next" after each milestone).

### 2.7 Fresh start effect
- Dai, Milkman & Riis (2014): temporal landmarks increase aspirational behaviour. University gym visits rose 33.4% at the start of a week, 14.4% at the start of a month, 47.1% at the start of a semester, 24.3% after school breaks; commitment-contract creation rose 62.9% at week starts and 145.3% at year starts [S20]. Observational data; mechanism (mental accounting periods that separate the past imperfect self) not directly tested.
- Implication: weeks and semesters are BearPlans' natural fresh-start moments. BearPlans already has "End Week"; it could become a ritual of closing the old self and starting a new one.

### 2.8 Variable rewards and dark patterns
- Zagal, Björk & Lewis (2013) define "dark game design patterns" as elements whose purpose is questionable or unethical (the page I opened gives only the abstract; the paper's categories include temporal, monetary and social-capital patterns - background knowledge, not verified in this session) [S26].
- Duolingo misuse study (Hadi Mogavi et al. 2022; ~30,600 forum comments + 15 interviews): leaderboards and leagues led to XP farming, repeating easy content, "binge learning" without retention, cheating, anxiety, self-recrimination and even wrist strain; recommendations were to make gamification optional and personalised, weight rewards by difficulty/importance, reward deeper learning instead of raw XP, and explain to users what the game is for [S27].
- Habitica field study (Diefenbach & Müssig 2019, N = 45 over two weeks + one in-depth interview): all users experienced counterproductive effects; the most common was being punished during especially productive periods because they could not tick tasks in time; some relabelled tasks to avoid punishment. Perceived inappropriateness of the reward system predicted motivation decline over time [S28].
- Forest app case study (Chen 2024, 14 long-term users): reward tokens and unlockable species keep users returning but some reported they could not concentrate without the app, "revenge smartphone use" after sessions, and exploiting bugs while rationalising it as focus; 13/14 spontaneously described failure experiences [S33].

---

## 3. Evidence: honest effect sizes, novelty decay, when gamification backfires

### 3.1 Effect sizes
| Source | Design | Effect | Caveats |
|---|---|---|---|
| Sailer & Homner 2020 [S1] | Meta-analysis, education | Cognitive g = .49 (19 studies, 1,686 people); motivational g = .36 (16 studies, 2,246); behavioural g = .25 (9 studies, 951) | Motivational and behavioural effects not significant in high-rigor subset; cognitive held. Game fiction and competition-plus-collaboration helped behavioural outcomes. |
| Li, Hew & Du 2024 [S9][S10] | Meta-analysis, 35 classroom interventions, ~2,500 students | Intrinsic motivation g = .26; autonomy g = .64; competence g = .28 (barely significant); relatedness g = 1.78 (only 4 studies) | I² = 83.5% (very heterogeneous). Duration 1-3 months largest (g = .61); longer than a semester negligible or negative. Same-instructor comparisons g = .61 vs different instructors g = -.14, a sign that weak designs inflate effects. |
| Koivisto & Hamari 2019 [S5] | Review of 819 papers, 273 empirical | Results "generally favour" gamification but the amount of mixed results is "remarkable" | Points/badges/leaderboards dominate; weak theory and inconsistent measures. |
| Hamari, Koivisto & Sarsa 2014 [S6] | Literature review | Positive effects, "greatly dependent on the context" and on the users; novelty effects a possible confound | Page opened gave no study count. |
| Deci, Koestner & Ryan 1999 [S2] | Meta-analysis, 128 experiments | Engagement-contingent rewards d = -0.40 on free-choice motivation; positive feedback d = +0.33 | Lab tasks, short sessions; disputed by [S3]. |
| Mekler et al. 2017 [S11] | Online experiment, N = 273 | Points/levels/leaderboards: more output, same quality, no change in intrinsic motivation | One session; novelty not tested. |

Honest reading [inference]: expect a small, real effect on behaviour (on the order of a quarter of a standard deviation), most of it on how often and how much Samuel engages, not on how well he learns. Gamification will not replace good study methods; it can help him show up.

### 3.2 Novelty decay
- Rodrigues et al. 2022 (756 CS1 students over 14 weeks, quasi-experimental): the gamification effect on behaviour was positive at first, declined after about four weeks, bottomed out, then partially recovered (familiarisation effect) from roughly weeks 6-10 without returning to its starting level; it was never negative. Studies shorter than ~12 weeks may mislead [S8].
- Li, Hew & Du: effects strongest at 1-3 months, negligible or negative beyond a semester [S10].
- Implication [inference]: BearPlans should expect the current forest to lose pull after about a month of use. Designing seasons of roughly a semester (with mini-arcs every few weeks) aligns with when effects are strongest, and measuring at week 4 and week 8 is the minimum to see the dip and recovery.

### 3.3 When gamification backfires
- Mandatory badges + leaderboard in a university course: lower satisfaction, lower intrinsic motivation and lower final exam scores than an identical non-gamified course, with motivation partly explaining the grade drop (Hanus & Fox 2015, summary source) [S7]. Explanations: social comparison and loss of autonomy.
- Punishment systems misfire on good days (Habitica) [S28].
- Reward for quantity produces gaming and shallow work (Duolingo XP farming [S27]; points raise quantity not quality [S11]).
- Broken streaks demotivate more than no streak, especially with self-blame [S12]; rigid all-or-nothing goals have the worst rebound after a miss (37%) [S18]; the first slip can trigger giving up [S21].
- Dependency and compensatory overuse (Forest users) [S33].
- Binge use predicts quitting (Duolingo internal research) [S16].

---

## 4. Real applications: apps and open-source repos

| App / repo | What it does well | What it does badly / lessons | Link |
|---|---|---|---|
| Habitica (GPL-3.0 code; CC BY-NC-SA assets) | Full RPG framing of habits, dailies and to-dos; levels, gold, gear; parties and quests; volunteer community; public API with clear etiquette (X-Client header, rate-limit headers, 30 s delay for background scripts) [S29][S30][S31] | Health damage for missed dailies punishes busy days; users relabel tasks to dodge penalties [S28]; community disruption after moderators left (2022) and Tavern/guilds removal (2023) [S31]; public code pull requests paused as of Aug 2026 [S29] | https://github.com/HabitRPG/habitica |
| Duolingo (closed source, public learnings) | Best-documented streak experiments: low bar to extend, freezes, weekend amulet, wager, friend streak [S14]-[S17] | Engagement-optimised; leagues and XP enable farming, anxiety, binge learning [S27] | https://blog.duolingo.com/improving-the-streak |
| Forest (closed source) | Clear metaphor; focus session grows a tree; Deep Focus app blocking; plant-together with friends; real trees via Trees for the Future [S32] | Dead trees and "whole forest falls" social penalty; no independent effectiveness study on its own site; users report dependency and revenge use [S32][S33] | https://forestapp.cc/ |
| Florodoro (GPL-3.0, Python/PyQt5) | Procedurally generated plants grown while studying; "overstudy" option; plant gallery + statistics [S34] | Rewards time only, small project (39 stars at snapshot) | https://github.com/xiaoxiae/Florodoro/ |
| Pomodoro Park | Forest-like tree park, choose tree types, cross-device sync [S35] | Time-only rewards; under development | https://github.com/GnussonNet/pomodoro_park |
| Life RPG (GPL-3.0, Android) | Self-defined quests with four difficulty levels, XP, coins, skill tree, character evolution; local-first, no account, no third-party analytics; online features opt-in [S36] | Also includes leaderboard and "bets" on habits (black-hat risk) | https://github.com/hellArcom/life_rpg |
| Scholar Quest (Obsidian plugin) | Passive XP for academic work: papers marked read, net new words above previous peak, atomic notes with links, project milestones; calibration so experienced users do not start at level 1; awards each paper once (anti-farming) [S38] | Still XP-for-output; word-count rewards can push quantity over quality [inference] | https://forum.obsidian.md/t/scholar-quest-a-plugin-that-silently-awards-xp-for-research-work/117297 |
| Obsidian Life RPG vault (MIT) | Zero-database, event-sourced: stats recomputed from daily markdown logs; quartile payouts for epic quests (goal-gradient); XP for conceptual notes [S39] | HP penalties for procrastination; 0 HP halves income (punitive) | https://forum.obsidian.md/t/obsidian-life-rpg-a-zero-db-gamification-vault-customjs-dataview/114861 |
| obsidian-rpg plugin | Simple levels | XP per second with vault open and per file: a pure engagement reward, easy to game [S37] | https://github.com/name/obsidian-rpg |

Patterns worth borrowing [inference]: Scholar Quest's "award once per artefact" and calibration; the Obsidian vault's event-sourced, recompute-from-logs approach (BearPlans' streak is already computed this way); Life RPG's local-first, opt-in social; Duolingo's slack mechanics. Patterns to avoid: HP damage, social penalties, XP-per-second.

---

## 5. Concrete ideas for BearPlans

### 5.1 Critique of the current design against the evidence
Read from the repo: `trees` (one per countdown, outcome `mature` or `unfinished`, species pine/birch/oak/cherry), `coin_ledger` (kinds `session_award` and `purchase` only, 1 coin per confirmed minute), shop prices Birch 30, Oak 60, Cherry 120, and `domain/streaks.py`, which derives the daily streak read-only from saved intervals with a fixed 1-hour threshold.

What is already good:
- No leaderboard and no social comparison (avoids the Hanus & Fox failure) [S7].
- No penalty for a missed day and no health/death mechanic (avoids the Habitica failure) [S28].
- Rewards are cosmetic, not purchasable with money (no monetary dark patterns).
- Credit is "confirmed" time with an audit trail, and the streak is derived from records rather than stored, which is honest and hard to corrupt.
- Stats (estimate vs actual, focus by project) are informational feedback, the kind of reward that supports intrinsic motivation [S2].

Problems:
1. It rewards minutes, not learning or progress. Coins per minute are engagement-contingent: the strongest undermining category in Deci et al. (d = -0.40) [S2]. Studying for CogSci, which Samuel finds interesting, is the high-interest case where even the sceptics see harm from expected rewards loosely tied to performance [S3]. Time-based points raise quantity, not quality [S11], and invite padding (long timers on easy tasks) [inference, consistent with S27].
2. The 1-hour daily threshold is Duolingo's pre-2021 mistake: tying the streak to a demanding daily goal, which made intense users lose streaks despite daily activity [S14]. A student's days are uneven: lecture-heavy days, exam days, interview days, travel. A 25-minute review on a lab day counts for nothing.
3. All-or-nothing streak with reset to zero. "No penalty" is good, but the visible counter still drops to 0, which is the broken-streak display shown to reduce later engagement, especially with self-blame [S12]; hard daily goals have the worst rebound (37% vs 55% with a weekly reserve) [S18]; habit science says one miss does not matter [S22]. There is no freeze, rest day or repair.
4. Shallow economy. Three species cost 210 coins total, about 3.5 hours of focus [inference from repo prices]. Within the first week everything is bought and coins become meaningless, which accelerates the novelty dip expected around week 4 [S8].
5. The forest is a pile, not a story. Trees are listed newest first; they do not show which course, project or goal they served. Nicholson's exposition, information and reflection elements are missing [S23][S24]. There is no link between the game and Samuel's values or term goals (Octalysis "Epic Meaning" absent) [S25].
6. `unfinished` trees record failure per session. Mild, but Forest's dead trees are the mechanic linked to guilt-tinged dependency [S33] [inference: the risk is small here because unfinished trees are not "dead"; keep it that way].
7. It rewards only one behaviour: sitting in a timer. Planning, keeping a plan, finishing a milestone, reviewing the week, resting and sleeping are invisible to the game, though they are the behaviours of a well-run student life.
8. No relatedness at all, and no choice: Samuel cannot set his own target, challenge or rules (low autonomy) [S4].

### 5.2 Redesigned game layer: "Seasons of the Forest"
Design principles (each traceable to evidence):
- Reward progress and process quality, not time (S2, S11, S27).
- Make feedback informational, never controlling (S2).
- Give slack: weekly targets, rest tokens, repair (S14, S15, S16, S18, S22).
- Use term-based seasons for fresh starts and to refresh novelty (S8, S10, S20).
- Samuel chooses his targets and challenges (S4, S24).
- Show progress toward near, meaningful finish lines (S19).
- No punishment, no leaderboards, no random loot boxes (S7, S25, S27, S28).

#### A. What to reward (and how)
Move from one currency for minutes to a few "growth events", each with a clear meaning. Keep coins (people like the shop), but earn them from these events:

| Event | Trigger BearPlans can detect | Why |
|---|---|---|
| Plan kept | A planned block (planned date/time on Plan) is started within a window (e.g. ±2 h) and reaches its estimate, or a week ends with ≥ X% of planned tasks done | Rewards planning fidelity, the core skill of a "second brain"; performance-contingent rather than engagement-contingent [S2][S3] |
| Milestone done | A task tagged as milestone (or a parent task whose children are all done) completes | Rewards progress, not time |
| First step | Starting a task that has been carried over 2+ times | Targets procrastination where rewards help most (low-interest tasks) [S3] |
| Review done | End Week completed with a short reflection (3 prompts) | Reflection (Nicholson R) [S24]; fresh-start ritual [S20] |
| Rest kept | A planned rest block or day off, taken as planned | Wellbeing; makes rest legitimate instead of a streak break |
| Recall / mastery (when study objects exist) | Retrieval practice or flashcard review sessions; improvement in recall score | Rewards learning, not seat time; depends on the study-tools topic being built |
| Focus time (kept, downweighted) | Confirmed focus minutes, with a daily cap (e.g. the first 3 hours count) | Keeps continuity with today's design, removes incentive to grind |

Rules:
- Each artefact pays once (Scholar Quest's anti-farming rule) [S38].
- Plan-kept and milestone credit scale with Samuel's own estimate, not with minutes actually spent, so working faster is never punished.
- Cap per-day credit, and give nothing for sessions after a "wind-down time" Samuel sets (avoids rewarding late-night cramming) [inference].
- Unlocks for big milestones are a surprise (unexpected rewards did not undermine, d = 0.01 [S2]), but not random per session (no variable-ratio slot machine) [S25].

#### B. Streak redesign: "Active weeks" plus a gentle daily chain
- Primary metric: active weeks. Samuel picks a weekly target of days (default 4 of 7) and what counts as an "active day" from a menu: one focus session of ≥ 25 min, or one task completed, or a review done, or a recall session. Low bar, as in Duolingo's change [S14].
- Rest tokens: 2 per week granted automatically (Sharif & Shu's weekly reserve, the best rebound condition) [S18]. A planned rest day costs no token.
- Repair: a missed day can be repaired within 48 hours by doing an extra active session (softens the broken-streak effect [S12]).
- Exam / break mode: Samuel can pause the chain for exam week or travel, with a note; the chain shows as "paused", not broken.
- Display: show "active days this season" (a count that never resets) and "best run this season" alongside the current chain. Never show a "you broke your streak" message; after a miss, say what is still possible ("2 more active days keeps this week") [S13][S21].
- Keep the derived, read-only computation that `domain/streaks.py` already uses, adding token and pause records as inputs.

#### C. The forest as a visual map of the semester
- Each season (term) has its own landscape. Each project or course is a grove/region (e.g. CogSci 1, Data Science, Job search, BearPlans dev). Deadlines from bCourses and Plan appear as landmarks along a time axis (weeks of the term left-to-right) [inference: design idea].
- Trees are planted in the grove of the task's project, in the week column they happened. Species signals the kind of work (study, assignment, job application, build); size signals milestone or plan-kept, not minutes.
- End Week adds a visible "ring" or row: the frozen weekly snapshot becomes a band of the map, with the week's reflection attached (click a band to read what Samuel wrote that week).
- Progress toward the next course milestone (midterm, project due, final) shows as a path filling up, with honest head-start credit for tasks already done (goal-gradient) [S19].
- Rest days show as clearings, not gaps; a paused exam week shows as weather (snow, rain) rather than emptiness.
- Result: at the end of the term, the forest is a readable picture of where effort went, which is information, not just decoration (Nicholson's Information and Reflection) [S24].

#### D. Seasons tied to the academic term
- Season start (first day of term, entered once, or pulled from bCourses term dates if available): a fresh-start ritual [S20]: choose 3 term goals (each linked to projects), choose a weekly active-day target, choose 1-2 season challenges, and optionally write a short letter to end-of-term self.
- Mid-season checkpoint (e.g. week 6-8, near midterms and the expected novelty dip [S8]): a mini fresh start: re-pick challenges, unlock a new tree palette, review goals.
- Season end: recap (numbers by code, optional prose by Qwen3), the forest is archived as "Fall 2026" and stays browsable; a new empty landscape begins. This prevents endless grind and matches the evidence that effects are strongest over 1-3 months and fade beyond a semester [S10].
- Summer season can have different defaults (internship, side projects) [inference].

#### E. Narrative (optional)
- Game fiction helped behavioural outcomes in Sailer & Homner [S1], and Nicholson lists Exposition as an element [S23]; but forced fiction can feel childish. Make it opt-in with a light default: Samuel is a ranger tending a forest across seasons (fits the bear brand).
- Narrative appears only at weekly and season moments (weekly chronicle, season recap), not after every session, to avoid noise.

#### F. Informational vs controlling feedback (copy rules)
Write all game text to report competence and choice, not obligation [S2]:
- Good: "You kept 6 of 8 planned blocks this week, up from 4." "Your estimates were within 15% on CogSci tasks." "You chose a rest day Thursday; your week is still on target."
- Avoid: "You must...", "Don't lose your streak!", "You failed to...", red alarms, countdown pressure, guilt notifications.
- No push notifications about streak risk by default; if Samuel opts in, one gentle reminder at his chosen time.

#### G. User-chosen challenges
- A weekly or season challenge picker with 3-5 suggestions plus "write your own" (Choice [S24], autonomy [S4]). Examples: "3 retrieval sessions for CogSci 1 this week", "Apply to 4 summer 2027 internships", "Finish the BearPlans migration before Friday", "No work after 11 pm on 4 nights", "Take a full day off".
- Each challenge has a target, a metric BearPlans can check (or self-report), and its own emergency reserve (e.g. one skip) [S18].
- Completion gives a milestone tree in the relevant grove; failure simply expires with a reflection prompt ("Too big? Wrong week?") rather than a penalty.

#### H. Relatedness with data kept local
- Season card / weekly card export: a PNG or markdown summary Samuel can share manually with a friend or study group (nothing leaves the laptop automatically).
- Study-buddy pact via existing Google Calendar connection: a shared calendar event "study together" that BearPlans recognises as a co-focus session; the forest marks those trees as shared [inference: uses the calendar connection the user already chose; still sends an event to Google, so keep it opt-in].
- Dedications: dedicate a grove or a tree to a person or reason ("for my family", "for first-gen students") - relatedness and meaning without any network.
- Future-self relatedness: season-start letter shown at season end.
- Avoid leaderboards and team penalties (Forest's "whole forest falls") [S7][S32].
- If a real friend streak is ever wanted: peer-to-peer file exchange of a signed weekly summary (no server) - low priority given the build cost [inference]. Duolingo's friend streak shows the effect can be meaningful (+22%) [S17].

### 5.3 Data model changes (SQLite, following existing migration style)
[inference: proposed schema; names are suggestions]
- `seasons`: id, name, starts_on, ends_on, theme, goals_json, weekly_target_days, active_day_rule (`focus_25` / `task_done` / `review` / `recall` / `any`), closed_at, recap_text, recap_facts_json.
- `groves`: id, season_id, project_id, position/order, biome, dedication (nullable).
- `trees` (rebuild, as migration 0010 did): add task_id (nullable), project_id, season_id, week_start, kind (`study` / `assignment` / `job` / `build` / `rest` / `milestone` / `challenge`), size (`small` / `medium` / `large`), size_basis (`plan_kept` / `milestone` / `focus`), shared (bool). Keep existing rows as kind `focus`.
- `reward_events` (generalises `coin_ledger`): id, kind (`session_award`, `plan_kept`, `milestone`, `first_step`, `review_done`, `rest_kept`, `recall`, `challenge_complete`, `purchase`, `surprise_unlock`), amount, source_type, source_id, created_at, with a unique index per (kind, source_id) to enforce "pays once". Migrate existing `coin_ledger` rows; the current CHECK constraint only allows two kinds, so a table rebuild is needed.
- `streak_tokens`: id, week_start, kind (`granted` / `used` / `repair` / `pause_start` / `pause_end`), date, note. The streak stays derived from intervals + these rows.
- `challenges`: id, season_id, week_start (nullable for season challenges), title, metric (`recall_sessions`, `tasks_in_project`, `focus_minutes`, `self_report`, ...), target, reserve_skips, status, created_by (`user` / `suggested`).
- `reflections`: week_start, prompts/answers json, energy 1-5, mood 1-5 (optional), linked to the closed week snapshot.
- `motivation_checkins`: id, date, instrument (`imi_short`), item_id, score, phase (`rewards_visible` / `rewards_hidden`).
- `experiment_periods`: id, starts_on, ends_on, condition (`visible` / `hidden`), assigned_by (`coin_flip`), notes.
- `narrative_entries`: id, scope (`week` / `season`), ref_id, text, model, facts_hash, accepted (bool).
- Planned blocks already exist (planned date/time); plan-kept detection needs a link from timer sessions to the planned slot (session.task_id + planned_time window), which may need a column on timer sessions or a derived query.

### 5.4 How the local Qwen3 model could help, and its limits
Good uses (structured facts in, short prose out):
- Weekly chronicle and season recap: code computes all numbers into a JSON fact sheet; Qwen3 8B writes 2-4 sentences in the chosen narrative voice; numbers are inserted by code templates or validated against the facts after generation; fallback to a plain template if validation fails. Matches BearPlans' existing pattern of "dates parsed by code, not the model" [inference].
- Reflection prompts tailored to the week (e.g. "Your CogSci blocks slipped twice on Tuesdays; what got in the way?"), generated from facts, shown as suggestions Samuel can ignore.
- Challenge suggestions from upcoming deadlines (bCourses, Plan) and last season's patterns, shown as an Apply card like current assistant proposals.
- Naming trees, groves and seasons; light flavour text.
Limits:
- A 4B/8B model can invent numbers, misattribute tasks or drift into judgemental or patronising tone; never let it compute rewards, decide streak status or award coins.
- Tone control needs a fixed system prompt with the copy rules in 5.2F and a short banned-phrase check ("you failed", "you should", "lazy").
- Latency is acceptable for weekly/season batch jobs; not needed per session.
- Narrative novelty also fades [inference from S8]; keep it optional and infrequent.

### 5.5 Minimal first version vs fuller version
Minimal (estimated about 1 week on top of existing models) [inference]:
1. Streak policy: settings for weekly target days, active-day rule (default "25 min focus or 1 task done"), 2 rest tokens per week, 48-hour repair, pause; display "active days this term" and "best run". Changes confined to `domain/streaks.py`, one small migration and the Track/Stats UI.
2. Reward events: add `plan_kept`, `milestone`, `review_done` to the ledger (table rebuild); daily cap on focus coins; extend the shop with a few more species so coins stay meaningful.
3. Copy rewrite to informational feedback; remove any "broken" language.
4. A "hide rewards" toggle and an `experiment_periods` table for the self-experiment.
5. A 6-item monthly check-in (see 6.2).
Fuller version (estimated 3-6 weeks) [inference]:
- Seasons with fresh-start rituals and archived forests; semester map with groves and week bands; challenges with reserves; reflections attached to End Week; goal-gradient milestone paths; Qwen3 chronicle and recap; dedications and exportable season cards; recall/mastery rewards once study tools exist; optional co-focus via calendar.

---

## 6. How to measure it works inside BearPlans

### 6.1 Behavioural metrics from data BearPlans already logs or can log easily
- Return days per week (days with any BearPlans activity) and active days per week (days meeting the active-day rule).
- Habit retention: share of weeks that hit the weekly target in weeks 1-4, 5-8 and 9-12 after launch; specifically check for the week-4 dip and week 6-10 recovery pattern [S8].
- Rebound rate: share of missed days followed by an active day the next day (Sharif & Shu's metric) [S18]; target ≥ 50%.
- Plan-kept ratio: planned blocks started within the window and completed / planned blocks; weekly planned-vs-done ratio from End Week snapshots.
- Estimate accuracy trend (already in Stats): a competence signal.
- Weekly reviews completed per month.
- Free-choice behaviour (the classic intrinsic-motivation measure [S2]): unplanned, self-initiated focus sessions on study tasks, especially during rewards-hidden weeks.
- Gaming and wellbeing guards: share of sessions clustered just above a reward threshold, sessions after wind-down time, days above 8 hours of focus, weeks with zero rest; these should not rise after the redesign.
- Outcome-linked (slower, partly outside the app): assignments submitted on time (bCourses), self-reported exam prep confidence.

### 6.2 Short in-app SDT/IMI check-in
- Use adapted items from the Intrinsic Motivation Inventory: interest/enjoyment (the self-report measure of intrinsic motivation), perceived choice, perceived competence, and pressure/tension (a negative predictor). The IMI authors say subscales can be used independently and items reworded for the activity, though multi-item subscales beat single items; academic use is permitted and commercial use needs permission [S40]. For a personal tool this is fine [inference]; if BearPlans is ever distributed commercially, ask the Center for Self-Determination Theory or write original items.
- Suggested cadence: 6-8 items, 7-point scale, every 2 weeks and at the end of each experiment block (about 1 minute). Example adapted wording (paraphrased, not copied from the instrument): enjoyment of studying this week; feeling of choice about what I worked on; feeling competent at my coursework; feeling pressured or tense about my BearPlans numbers.
- Add one game-specific item: "The forest/streak made me feel guilty or anxious this week" (1-7). A rising score is an early warning.
- Optional: in-game need satisfaction items inspired by PENS (autonomy, competence) [S4].
- Caveat: self-report and behaviour correlate only modestly (about 0.4) [S40]; use both.

### 6.3 Self-experiment Samuel can run (n-of-1, ABAB)
- Question: does the visible game layer increase engagement without lowering interest, and does behaviour survive when the game is hidden?
- Design: 8 weeks inside one term, avoiding finals week. Four 2-week blocks alternating Rewards Visible (A) and Rewards Hidden (B), order chosen by coin flip (ABAB or BABA). In B, coins, trees, streak counters and narrative are hidden; tasks, plans, timer and stats remain. One-week blocks are possible but noisier because weekday patterns and deadlines dominate [inference].
- Pre-register in a note: primary outcome = active days per week and free-choice study sessions; secondary = plan-kept ratio, rebound rate, IMI interest/enjoyment and pressure/tension; decision rule (e.g. keep a feature only if visible weeks are not worse on interest and pressure, and better or equal on active days).
- Log confounds per week (midterm, interview, illness, travel) in the reflection.
- Analysis: per-block means with a simple plot; compare A vs B; look at the first days after switching to Hidden (a sharp drop suggests behaviour was reward-dependent; holding steady suggests internalisation).
- Limits: n = 1, Samuel knows the condition, term load changes week to week, and novelty and familiarisation shift over time [S8]; treat as personal evidence for design decisions, not a scientific result.
- After launch of the fuller version, repeat a single Hidden week each season as a "withdrawal check".

---

## 7. Risks and failure modes
1. Overjustification: rewards for already-interesting study crowd out interest [S2]; mitigation: reward plans kept and milestones, keep time rewards capped, prefer informational feedback, measure free-choice behaviour and IMI interest.
2. Streak anxiety and the what-the-hell effect: one miss leads to giving up [S12][S21]; mitigation: weekly target, rest tokens, repair, pause, cumulative counts.
3. Metric gaming / Goodhart: padding timers, splitting tasks into tiny milestones, marking plans after the fact [S11][S27]; mitigation: pay once per artefact, scale by estimate, cap daily credit, show honest stats.
4. Novelty decay: forest stops mattering around week 4 [S8]; mitigation: seasons, mid-season refresh, challenges.
5. Compulsive use and dependency: needing the app to focus, overwork, late-night grinding, binge sessions [S16][S33]; mitigation: wind-down time, rest rewards, overwork warning, no loss-aversion notifications.
6. Punishing good days: busy, productive days that do not fit the tracker (Habitica) [S28]; mitigation: no penalties, manual "counted elsewhere" days, low bar.
7. Controlling tone from the local model: judgemental or wrong narrative [inference]; mitigation: facts-in/prose-out, validation, banned phrases, optional.
8. Developer procrastination: building the game layer instead of studying or job hunting [inference]; mitigation: ship the minimal version first, timebox the fuller version.
9. Complexity creep: too many currencies and rules reduce clarity (Nicholson: the system should leave room for the user's own meaning) [S24]; mitigation: two concepts only (growth events and seasons).
10. Social features leaking data or creating comparison pressure [S7]; mitigation: manual export only, no leaderboards.
11. Weak evidence base in parts: Duolingo numbers are company-reported and engagement-focused; the Forest evidence is qualitative; streak research is mostly consumer-behaviour lab and field studies; the strongest evidence (meta-analyses) shows small effects with high heterogeneity [S1][S10][S15].
12. Measurement self-deception: n = 1 with known condition and changing workload [inference]; mitigation: pre-registration, ABAB, logging confounds.

---

## 8. Sources (every URL opened)
1. https://link.springer.com/article/10.1007/s10648-019-09498-w - Sailer & Homner 2020, gamification of learning meta-analysis; effect sizes and moderators.
2. https://depts.washington.edu/techdocs/papers/deciExtrinsicRewardsAndIntrinsicMotivation99.pdf - Deci, Koestner & Ryan 1999 meta-analysis (128 studies); reward-contingency effect sizes.
3. https://link.springer.com/doi/10.1007/BF03392017 - Cameron, Banko & Pierce 2001; rewards not pervasively harmful, conditions for harm.
4. https://www.rochester.edu/warner/lida/wp-content/uploads/2022/11/02bfe513dd59366750000000.pdf - Ryan, Rigby & Przybylski 2006; SDT and video game need satisfaction, PENS.
5. https://webpages.tuni.fi/gamification/2019/06/24/the-rise-of-motivational-information-systems-a-review-of-gamification-research/ - Koivisto & Hamari 2019 review summary (819 papers; mixed results).
6. https://gamification-research.org/2013/09/does-gamification-work-a-look-into-research/ - Hamari, Koivisto & Sarsa 2014 summary; context-dependent effects, novelty caveat.
7. https://www.smhp.psych.ucla.edu/pdfdocs/gamil.pdf - Secondary summary of Hanus & Fox 2015 (gamified course lowered motivation and grades).
8. https://link.springer.com/article/10.1186/s41239-021-00314-6 - Rodrigues et al. 2022; novelty effect then familiarisation over 14 weeks.
9. https://repository.hku.hk/handle/10722/348034 - Li, Hew & Du 2024 meta-analysis abstract; IM, autonomy, competence, relatedness effect sizes.
10. https://link.springer.com/10.1007/s11423-023-10337-7 - Same paper, full-text details: heterogeneity, duration and instructor moderators.
11. https://glassmanlab.seas.harvard.edu/annotated_works/mekler17.pdf - Mekler et al. 2017; points/levels/leaderboards raise quantity, not quality or intrinsic motivation.
12. https://www.colorado.edu/business/faculty-research/2023/04/19/or-track-how-broken-streaks-affect-consumer-decisions - Silverman & Barasch 2023 abstract; broken streaks, self-blame, repair.
13. https://udel.edu/udaily/2024/march/power-of-streaks-motivation-jackie-silverman - University news on Silverman's streak research and design advice.
14. https://blog.duolingo.com/improving-the-streak - Duolingo: decoupling streak from daily goal; A/B results.
15. https://blog.duolingo.com/how-duolingo-streak-builds-habit - Duolingo: streak freezes, animations, 7-day streak correlation.
16. https://blog.duolingo.com/how-streaks-keep-duolingo-learners-committed-to-their-language-goals/ - Duolingo: weekend amulet, streak wager, binge vs pacing.
17. https://blog.duolingo.com/product-lessons-friend-streak/ - Duolingo friend streak design and +22% completion.
18. https://anderson-review.ucla.edu/emergency-reserves/ - Sharif & Shu emergency reserves; goal attainment and rebound rates.
19. https://business.columbia.edu/faculty/research/goal-gradient-hypothesis-resurrected-purchase-acceleration-illusionary-goal - Kivetz, Urminsky & Zheng 2006 goal-gradient abstract.
20. https://faculty.wharton.upenn.edu/wp-content/uploads/2014/06/Dai_Fresh_Start_2014_Mgmt_Sci.pdf - Dai, Milkman & Riis 2014 fresh start effect; landmark magnitudes.
21. https://news.vt.edu/content/news_vt_edu/en/articles/2014/05/050214-pamplin-failureresponse.html - Zemack-Rugar et al.; response to first slip, what-the-hell effect.
22. https://www.ucl.ac.uk/news/2009/aug/how-long-does-it-take-form-habit - Lally et al.; ~66 days to automaticity, one miss does not matter.
23. https://link.springer.com/10.1007/978-3-319-10208-5_1 - Nicholson, RECIPE for meaningful gamification (abstract).
24. https://meaningfulplay.msu.edu/proceedings2012/mp2012_submission_79.pdf - Nicholson 2012; BLAP critique, OIT, user-centred meaningful gamification.
25. https://yukaichou.com/gamification-analysis/octalysis-complete-gamification-framework/ - Octalysis eight core drives, white hat vs black hat (practitioner).
26. https://deceptive.design/articles/dark-patterns-in-the-design-of-games - Zagal, Björk & Lewis 2013 dark game design patterns (abstract only).
27. https://arxiv.org/pdf/2203.16175 - Hadi Mogavi et al. 2022; gamification misuse in Duolingo, design recommendations.
28. https://epub.ub.uni-muenchen.de/77668 - Counterproductive effects of gamification, Habitica field study (N = 45).
29. https://raw.githubusercontent.com/HabitRPG/habitica/develop/README.md - Habitica repo README; open source, PRs paused Aug 2026.
30. https://github.com/HabitRPG/habitica/wiki/API-Usage-Guidelines - Habitica API rules (X-Client, rate limits, 30 s delay).
31. https://en.wikipedia.org/wiki/Habitica - Habitica mechanics, license (GPL-3.0 code), history and community changes.
32. https://forestapp.cc/ - Forest app mechanics and claims; no independent study cited.
33. https://spir.aoir.org/ojs/index.php/spir/article/download/13920/11946/89953 - Chen 2024 Forest case study (14 long-term users): dependency, revenge use, failure.
34. https://github.com/xiaoxiae/Florodoro/ - Florodoro, GPL-3.0 procedural-plant pomodoro timer.
35. https://github.com/GnussonNet/pomodoro_park - Pomodoro Park, Forest-like tree park app.
36. https://f-droid.org/packages/com.arcom.life_rpg/ - Life RPG (GPL-3.0), local-first gamified habit tracker.
37. https://github.com/name/obsidian-rpg - Obsidian RPG plugin; XP per second and per file.
38. https://forum.obsidian.md/t/scholar-quest-a-plugin-that-silently-awards-xp-for-research-work/117297 - Scholar Quest Obsidian plugin; passive XP for academic work.
39. https://forum.obsidian.md/t/obsidian-life-rpg-a-zero-db-gamification-vault-customjs-dataview/114861 - Obsidian Life RPG vault; event-sourced stats from markdown logs.
40. https://selfdeterminationtheory.org/intrinsic-motivation-inventory/ - IMI subscales, subset use, terms of use.
41. https://archivioge.itd.cnr.it/download/gamificationECGBL2014.pdf - 2014 review of ~119 education gamification papers (context only; no Hamari numbers).

Opened but returned no usable content (not relied on): https://pubmed.ncbi.nlm.nih.gov/10589297/ (empty page), https://www.jmir.org/2023/1/e42541/PDF (empty), https://research.aalto.fi/fi/publications/does-gamification-work-a-literature-review-of-empirical-studies-o/ (site error).

Also read locally: the BearPlans repo files `backend/storage/migrations/0009_growing_forest.sql`, `0010_coins_and_shop.sql`, `backend/domain/streaks.py`, `backend/domain/rewards.py`, `backend/domain/forest.py` (to ground the critique and data model).
