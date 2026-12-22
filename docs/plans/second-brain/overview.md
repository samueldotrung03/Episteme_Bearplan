# BearPlans as a second brain: research overview

> **December 21 revision.** The [milestone crosswalk](README.md) and [master plan](../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review.

Dec 18, 2026 · @Samuel Do

## Summary

Build a study layer first: flashcards scheduled by spaced repetition, plus a short recall check after each focus session. It scored highest (4.05 of 5), rests on the strongest evidence of anything researched, and fills the biggest gap in BearPlans before spring classes start.

Alongside it, fix the reward rules in a few days. Today BearPlans pays one coin per focus minute and resets a one-hour daily streak after any miss. Research says paying for time on task is the reward type that most reduces interest, and broken streaks discourage people more than having no streak.

The strongest approaches, with their scores:

1. **Study layer (spaced retrieval):** 4.05. Cards scheduled by the open FSRS algorithm, a review log, an exam countdown and a recall prompt after focus sessions.
2. **Habits with anchors:** 3.95. A few routines tied to an “After I...” cue, tracked with a forgiving strength score instead of a streak.
3. **Reward redesign:** 3.95. A weekly target you choose, rest days, a repair window, an exam pause, and coins for reviews and plans kept, with a cap on focus coins.
4. **Planning calibration:** 3.90. Estimates checked against your own past focus time, and a daily capacity bar on the Week board.
5. **Guided weekly review:** 3.80. End Week becomes a short look back, three prompts, and a plan for next week sized to what you usually finish.

Two more scored lower for now: capture and notes (3.50, rising to 3.80 if kept small) and new local AI features (3.50). The scores sit close together, so treat a gap under 0.2 as a tie. The clearest pattern is agreement: five of the seven research tracks proposed some form of guided weekly review on End Week, so that one screen can carry ideas from all of them.

Every evaluator found the researchers’ build estimates too low, usually by about half. Plan on the longer numbers in the roadmap below.

## BearPlans today

BearPlans is already a strong local-first planner and focus tracker; what it lacks for a second brain is a place for knowledge, studying and reflection. Read from the public [Episteme\_Bearplan repo](https://github.com/samueldotrung03/Episteme_Bearplan) on Dec 18, 2026.

| Area | What exists now |
| --- | --- |
| Tasks | Projects, tasks, one level of subtasks; notes up to 2,000 characters, date-only deadline, estimate in minutes |
| Planning | Monday to Sunday board, planned dates and times, drag to move, End Week freezes a snapshot, reviewed carryover |
| Focus | Countdown timer (1 to 180 min) on a task, careful sleep and crash recovery, saved active intervals |
| Game layer | A tree per countdown, forest view, 1 coin per focus minute, cosmetic tree shop, daily streak at 1 hour of focus |
| Stats | Focus time by day, project and task; completion counts; estimate versus actual; audited corrections |
| Assistant | Local Qwen3 4B or 8B through Ollama; answers questions and proposes changes that wait for Apply, with Undo |
| Connections | bCourses assignments (added after review), Google Calendar read and publish, Google Tasks sync |
| Other | Job application helper with profile, saved answers and a browser extension |

Gaps for a second brain:

- No knowledge layer: no linked notes, no capture inbox for loose thoughts, no search over personal material.
- No study layer: no flashcards, quizzes, spaced repetition or retrieval practice tied to courses.
- No goals, habits or recurring tasks above or beside projects.
- No reflection loop beyond closing the week: no prompts, journal, or mood, energy and sleep signals.
- The game layer rewards only focus minutes, so it pays for time spent, not learning or progress.

## Evaluation criteria

Every approach is scored 1 to 5 on eight criteria set before any research began, then weighted into one score out of 5.0. Separate evaluator agents, who did not do the research, gave the scores.

| Criterion | Weight | A 5 means | A 1 means |
| --- | --- | --- | --- |
| Evidence strength | 20% | Several meta-analyses or large trials agree | Opinion or anecdote only |
| Fit for a student’s day | 15% | Helps daily with classes, exams, job search, side projects | Rarely relevant to student life |
| Lasting motivation | 15% | Supports autonomy, competence and connection; still works after a month | Novelty-driven or controlling; fades or backfires |
| Wellbeing and low risk | 10% | Little risk of burnout, guilt, reward crowding out interest, or gaming the metric | High risk of those |
| Build effort for one developer | 15% | Days to a week on top of what BearPlans already has | Months, or a new product |
| Local AI fit | 10% | Needs no model, or works well on Qwen3 4B or 8B | Needs a frontier cloud model |
| Privacy | 5% | All data stays on the laptop | Personal data goes to outside services |
| Measurable in BearPlans | 10% | A clear metric the app can log, such as recall rate or planned-versus-done | No practical way to tell if it helps |

Each evaluator also gave a confidence level, the biggest risk, and a verdict: build now, build next, later, or skip.

## Scoreboard

The study layer leads because it is the only approach with a 5 on evidence; the others tie closely behind it. Scores are 1 to 5 per criterion, sorted by weighted total.

| Approach | Evidence | Student fit | Motivation | Wellbeing | Build effort | Local AI | Privacy | Measurable | Total | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Study layer | 5 | 4 | 3 | 4 | 3 | 5 | 5 | 4 | 4.05 | Build now |
| Habits | 3 | 4 | 4 | 4 | 4 | 5 | 5 | 4 | 3.95 | Build now, trimmed |
| Reward redesign | 3 | 4 | 4 | 4 | 4 | 5 | 5 | 4 | 3.95 | Build now, small slice |
| Planning calibration | 3 | 5 | 3 | 4 | 3 | 5 | 5 | 5 | 3.90 | Build now, top 3 features |
| Weekly review and goals | 3 | 4 | 4 | 4 | 3 | 5 | 5 | 4 | 3.80 | Build now, narrowed |
| Capture and notes | 3 | 4 | 3 | 4 | 2 | 5 | 5 | 4 | 3.50 | Build now, only resume notes and inbox |
| New local AI features | 2 | 4 | 3 | 4 | 4 | 4 | 5 | 4 | 3.50 | Build next |

What the columns show:

- **Evidence** separates the field. Retrieval practice and spacing have large classroom meta-analyses; everything else rests on a few studies or on studies outside student life.
- **Lasting motivation** is the weak spot almost everywhere. No approach does much for connection with other people, and daily or weekly rituals tend to fade after the first month.
- **Local AI** scores high because almost every first version needs no model at all. The model is most useful later, for drafting text from numbers that code has already computed.
- **Build effort** is where evaluators disagreed most with the researchers. Capture and notes dropped to 2 because its parts add up to 4 to 6 weeks, not the 2 to 3 claimed.

Confidence was medium for every approach. The reflection evaluator could not open sources because the shared web search allowance had run out, so that score is judged from the findings alone.

## Approach deep dives

Each approach below gives what the evidence says, what to build first, how to tell if it works, and the biggest risk. The seven full reports, with table designs and every source, and the seven score sheets are in `research/findings/` and `research/scores/` next to this file.

### 1. Study layer: spaced retrieval (4.05, build now)

**Evidence.** Testing yourself beats rereading by g = 0.51 across lab studies ([Adesope 2017](https://education.wsu.edu/documents/2018/01/rethinking-use-tests.pdf/)) and g = 0.50 across 222 real classrooms with 48,478 students ([Yang 2021](https://www.pubmed.gov/33683913/)). The best gap between reviews is about 20 to 40% of the time left before a test a week away ([Cepeda 2008](https://pubmed.ncbi.nlm.nih.gov/19076480/)). Successive relearning, recalling each item to a set number of correct answers across spaced sessions, raised college exam scores by about a letter grade ([Rawson and Dunlosky 2022](https://journals.sagepub.com/doi/full/10.1177/09637214221100484)). Making concept maps or linked notes is not studying: self-testing beat concept mapping by d = 1.0 to 1.5 ([Karpicke and Blunt 2011](https://www.bates.edu/research/files/2018/07/science.1199327.full_.pdf)).

**Build first.**

- Cards you write yourself, scheduled by [py-fsrs](https://github.com/open-spaced-repetition/py-fsrs) (MIT licence, Python, fits the backend). FSRS predicted forgetting better than Anki’s older algorithm for 99.6% of 10,000 users in its [open benchmark](https://expertium.github.io/Benchmark.html), though the benchmark is run by an FSRS developer.
- An append-only review log that stores the predicted recall at each review, so BearPlans can show true retention and how well your confidence matches your recall.
- A free-recall prompt when a focus session ends: write what you remember before the tree is saved.
- An exam entity with a countdown and a backward planner that proposes study tasks through the existing Apply cards.
- Coins for doing due reviews, never tied to the rating you give, so there is no reason to rate dishonestly.

**Measure.** Retention by interval, confidence versus recall, days the queue was cleared. For a real test, randomly split each course’s concepts between BearPlans review and your usual method and compare on quizzes, pooled over two or three exams.

**Risk.** Writing cards by hand is slow and queues pile up after the first exam crunch. AI-drafted cards come later and stay drafts: self-made cards beat premade ones by about 10%, and small local models often merge several facts into one card.

### 2. Habits with anchors (3.95, build now, trimmed)

**Evidence.** Habits reached their plateau after a median of 66 days, with a range of 18 to 254 ([Lally 2010](https://core.ac.uk/download/70653523.pdf)); a 2024 review found medians of 59 to 66 days ([Singh 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11641623/)). Missing one day did not set people back. Reminders made people repeat a behaviour but slowed real automaticity, while cues tied to an event helped ([Stawarz 2015](https://discovery.ucl.ac.uk/id/eprint/1468224/)). In a gym study of 61,293 people, the best arm paid a tiny bonus for coming back after a miss, and most effects faded once the program ended ([Milkman 2021](https://Www.Gwern.net/doc/statistics/prediction/2021-milkman.pdf)).

**Build first.** A habit needs an “After I...” anchor and a tiny version. Track it with a strength score like [Loop Habit Tracker’s](https://github.com/iSoron/uhabits) (a 13-day half-life, so one miss drops 96% to 91%), with skip and pause instead of a reset. Anchor routines to events BearPlans already logs, such as a finished focus session or pressing End Week. Add a small comeback bonus.

**Measure.** The validated 4-question automaticity check (SRBAI) once a week, the strength score, and how often you return the day after a miss.

**Risk.** The habit list becomes one more checklist you stop logging once the semester gets busy. Keep it to one to three habits.

### 3. Reward redesign (3.95, build now, small slice)

**Evidence.** Gamification helps learning a little (g = 0.49), but motivation and behaviour effects fade in the strictest studies ([Sailer and Homner 2020](https://link.springer.com/article/10.1007/s10648-019-09498-w)), and novelty peaks around week 4 ([Rodrigues 2022](https://link.springer.com/article/10.1186/s41239-021-00314-6)). Rewards paid for time on task reduced free-choice interest the most (d = -0.40, [Deci, Koestner and Ryan 1999](https://depts.washington.edu/techdocs/papers/deciExtrinsicRewardsAndIntrinsicMotivation99.pdf)). Broken streaks lowered later engagement, and letting people repair a streak softened that ([Silverman and Barasch 2023](https://www.colorado.edu/business/faculty-research/2023/04/19/or-track-how-broken-streaks-affect-consumer-decisions)). Weekly skip allowances raised goal success by up to 40% ([Sharif and Shu](https://anderson-review.ucla.edu/emergency-reserves/)). Duolingo reports that lowering its streak bar raised day-14 retention by 3.3% ([Duolingo](https://blog.duolingo.com/improving-the-streak)), a company figure about engagement, not learning.

**Build first.** Replace the one-hour daily streak with a weekly target you choose, two rest tokens a week, a 48-hour repair window, an exam or break pause, and a “days active this term” count that never resets. Cap focus coins per day. Add End Week feedback that reports facts, such as plans kept and estimate accuracy. Add a switch to hide rewards and a short check-in every two weeks using a few items from the [Intrinsic Motivation Inventory](https://selfdeterminationtheory.org/intrinsic-motivation-inventory/).

**Measure.** Weekly-target retention at weeks 4, 8 and 12; return rate after a miss; the check-in. Self-experiment: alternate two-week blocks with rewards shown and hidden.

**Risk.** Paying coins for plans kept or milestones still weakens interest a little (d = -0.36 and -0.28 in the same meta-analysis), so the gain over today is real but small, and new reward types open new ways to game the numbers. The full “Seasons of the Forest” idea, with the forest as a map of the term, should wait for a term of check-in data.

### 4. Planning calibration (3.90, build now, top 3 features)

**Evidence.** Time management relates to wellbeing (r = .31) and academic results (r = .26) across 158 studies, but mostly through correlation ([Aeon 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC7799745)). People underestimate task time in a steady way; students’ thesis guesses were off by about 22 days ([Buehler 1994](https://bear.warrington.ufl.edu/brenner/mar7588/Papers/buehler-et-al-1994.pdf)). In that study, linking past completion times to the new task made predictions honest, but actual completion did not speed up. If-then plans show d = 0.65 across 94 studies, shrinking to about g = 0.24 to 0.34 in bias-aware estimates ([Wang 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8149892)). Pomodoro evidence conflicts.

**Build first.** A “reality check” on each estimate that shows your past estimate-versus-actual for similar tasks, with an estimate log that cannot be edited. A daily capacity bar on the Week board that subtracts calendar events. A weekly review on End Week (merged with approach 5). BearPlans already stores both estimates and actual focus time; none of the open-source planners reviewed, such as [Super Productivity](https://github.com/johannesjo/super-productivity), close that loop.

**Measure.** Estimate error over time, planned-versus-done, carryover rate, deadline hit rate.

**Risk.** Focus time undercounts real work such as reading away from the laptop, so calibration can mislead; and a capacity bar can read as “you are behind”.

### 5. Guided weekly review and goals (3.80, build now, narrowed)

**Evidence.** Prompting people to check their progress helps them reach goals (d = .40 across 138 trials, about .19 after correcting for publication bias, [Harkin 2016](https://eprints.whiterose.ac.uk/id/eprint/87431/1/bul%20harkin%20raw%20final.pdf)). Goal setting shows d = .42 to .80 ([Locke and Latham 2002](<https://goal-lab.psych.umn.edu/orgpsych/2020/readings/5.%20Motivation/Locke%20&%20Latham%20(2002).pdf>)); a goal-setting program raised GPA in struggling students ([Morisano 2010](https://archive.otis.edu/sites/default/files/GoalSettingJAP2010.pdf)). Prompted learning journals beat unprompted ones by g = .78 ([Nückles 2020](https://link.springer.com/doi/10.1007/s10648-020-09541-1)). Over a third of feedback interventions made performance worse, especially feedback about the person rather than the task ([Kluger and DeNisi 1996](https://cris.huji.ac.il/en/publications/the-effects-of-feedback-interventions-on-performance-a-historical/)). About 44 to 45% of tracker users quit within three months ([Epstein 2015](https://my.eng.utah.edu/~cs5540/au16/readings/PersonalInformatics-Epstein2015.pdf)).

**Build first.** End Week becomes four steps: look back at numbers computed by code, answer three short concrete prompts, keep, shrink or drop each carried task, then plan next week against your usual focus capacity. Store reviews in their own table, since closed weeks are read-only. The evaluator moved semester goals (with learning goals, not only grade goals) up to second place, because goals have the strongest evidence here. A 2-minute daily shutdown comes third.

**Measure.** Review completion rate, plan accuracy trend, goal progress. Watch out: planned-versus-done can rise just by planning less.

**Risk.** You stop doing reviews in exam weeks. Mood, energy and sleep check-ins and an insights view should wait until reviews hold at 75% or more for six weeks; and no correlation should be shown from fewer than 14 days of data.

### 6. Capture and notes (3.50, rising to 3.80 if kept small)

**Evidence.** Writing intentions down helps: people forgot about 45% of intentions from memory versus about 5% with reminders ([Gilbert 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9971128)). People tend to resume unfinished tasks, though unfinished tasks are not remembered better ([2025 meta-analysis](https://ideas.repec.org/a/pal/palcom/v12y2025i1d10.1057_s41599-025-05000-w.html)). PARA, progressive summarization, Zettelkasten and daily notes have no controlled studies, and GTD’s own scientific defenders say it is untested ([Heylighen and Vidal 2008](https://web-archive.southampton.ac.uk/cogprints.org/6289/1/Heylighen-Vidal-GTD-Science.pdf)). The “Google effect” failed two replications ([FLoRA](https://forrt.org/flora-replication-atlas/doi/10.1126/science.1207745/)).

**Build first.** A “where did I stop, next step” note when the focus timer ends, shown the next time that task starts (3 to 5 days, no AI). Then a capture inbox with a global hotkey and a Clarify screen: task, note, someday, waiting for, or trash.

**Later.** A notes layer, links between notes and tasks, and semantic search. A cheaper path is to index an existing Markdown or Obsidian folder instead of building an editor. [Reor](https://github.com/reorproject/reor), a full local-AI notes app, was archived in March 2026, a sign of how costly a standalone notes product is to maintain.

**Risk.** Drifting into a second product, and “collecting” notes that feel productive but are never used.

### 7. New local AI features (3.50, build next)

**Evidence.** In a study of about 1,000 students, open AI help raised practice scores by 48% but lowered later exam scores by 17%; a hint-only tutor removed most of the harm but did not beat studying without AI ([Bastani 2025](https://ideas.repec.org/a/nas/journl/v122y2025pe2422633122.html)). A carefully scaffolded tutor beat active learning by about 0.63 SD, but used GPT-4 and pre-written solutions ([Kestin 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12179260/)). Students abandoned Khanmigo when it refused answers ([KQED](https://www.kqed.org/mindshift/66662/students-didnt-get-answers-from-khanmigo-they-didnt-want-its-questions-either)). LLMs are poor planners and cannot check their own plans ([Kambhampati 2024](https://arxiv.org/html/2402.01817v3)). No study tests small local models as tutors.

**Build first.** The capture inbox parsed by the 4B model into the existing proposal card, plus a log of every proposal shown, applied, edited or undone. Next, local search with a “Related” panel that needs no generative model, using [sqlite-vec](https://github.com/asg017/sqlite-vec) and a local embedding model inside the existing database. Then a weekly review coach where code computes the numbers and the model only drafts questions.

**Later.** A Socratic study mode with a hint ladder enforced by code and an always-available “Show me” button that is logged, not blocked. Replans where the model turns your words into constraints, a scheduler builds the plan, code checks it, and the model only explains it.

**Practical notes.** Keep Qwen3’s thinking mode off for interactive tasks (about 4 to 9 seconds per answer instead of about 25 by BearPlans’ own measurement), use JSON-schema output, and set Ollama’s context length, which defaults to 4K on smaller machines and would cut off retrieved notes. Treat imported course text as untrusted, since it can carry prompt injection.

**Risk.** Weeks of AI work that do not measurably help you study or plan, or an answer-giving tutor that repeats the Bastani pattern.

## Recommended build order

Spend winter break on the study layer and the reward fix, then add the weekly loop once classes start. Effort numbers are the evaluators’ corrected estimates for one developer, not the researchers’ lower ones.

1. **Reward and streak fix (winter break, 4 to 6 days).** Weekly target with rest tokens, 48-hour repair and an exam pause; a daily cap on focus coins; coins for due reviews; a switch to hide rewards; a two-week check-in.
2. **Study layer (winter break, 2 to 3 weeks).** Hand-written cards on py-fsrs, review screen, append-only review log, recall prompt after focus sessions, exam countdown. Ready before the first quizzes of spring term.
3. **Weekly loop (first month of spring term, 2 to 3 weeks).** One guided End Week review that merges five tracks: numbers from code, three prompts, keep, shrink or drop carried tasks, reality-check estimates and a capacity check. Add the resume note on the timer and semester goals.
4. **Habits and capture (mid-term, 2 to 3 weeks).** One to three anchored habits with a strength score and comeback bonus; the capture inbox, parsed by the 4B model into Apply cards; a log of every assistant proposal.
5. **Later (summer and beyond).** Local search over notes and tasks; a Socratic study mode; AI-drafted questions that you approve; solver-based replans; indexing an Obsidian or Markdown folder; the full “Seasons of the Forest” game layer.

To tell whether the whole system works, track five numbers from the start: card retention, planned-versus-done, estimate error, return rate after a missed day, and the two-week motivation check-in. A falling check-in score is the signal to cut rewards back, whatever the other numbers say.

One limit applies to every self-experiment here: with one person and a changing course load, results show what works for you, not proof that a feature causes it.

## Local AI and CLI assistant plan

The detailed plan for making local Qwen3 (4B and 8B) and a `bearplans` command line the app’s assistant is in its own doc: [BearPlans local AI and CLI assistant plan](local-ai-cli-plan.md). It has six phases with checkable steps, a measurable “Done when” line for each milestone, a tool catalog, an evaluation harness with pass levels, and full sections on limitations and opportunities.

How all the pieces work together as one system (architecture, a day and a week with it, each workstream’s plan with checkable steps, and review results) is in the [BearPlans AI system design](ai-system-design.md).

In short: build one shared tool list inside the BearPlans service that the CLI, the local model and outside agents all use; reads run at once and every write is a proposal you Apply, with Undo and an audit log. The 8B stays the default, and the 4B takes over a job only after it passes that job’s tests. Todos stay on your Tasks page, so BearPlans keeps its tasks only as focus targets for the timer. The useful core (Phases 0 to 2) is about 22 to 32 focused days, done by about early March if you start over winter break.

## Sources

The research agents opened about 265 pages; the list below holds the ones this overview leans on. Each full report in the research folder lists every page its agent opened.

**BearPlans**

- [Episteme\_Bearplan repository](https://github.com/samueldotrung03/Episteme_Bearplan): README, roadmap, assistant guide, schema migrations

**Study and memory**

- [Adesope, Trevisan and Sundararajan 2017](https://education.wsu.edu/documents/2018/01/rethinking-use-tests.pdf/): practice testing meta-analysis
- [Yang et al. 2021](https://www.pubmed.gov/33683913/): classroom testing meta-analysis
- [Cepeda et al. 2008](https://pubmed.ncbi.nlm.nih.gov/19076480/): optimal spacing gaps
- [Rawson and Dunlosky 2022](https://journals.sagepub.com/doi/full/10.1177/09637214221100484): successive relearning
- [Karpicke and Blunt 2011](https://www.bates.edu/research/files/2018/07/science.1199327.full_.pdf): retrieval practice versus concept mapping
- [Brunmair and Richter 2019](https://pubmed.ncbi.nlm.nih.gov/31556629/): interleaving meta-analysis
- [FSRS benchmark](https://expertium.github.io/Benchmark.html) and [py-fsrs](https://github.com/open-spaced-repetition/py-fsrs)
- [Matuschak, How to write good prompts](https://andymatuschak.org/prompts/)

**Habits**

- [Lally et al. 2010](https://core.ac.uk/download/70653523.pdf) and [Singh et al. 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11641623/): time to form habits
- [Stawarz, Cox and Blandford 2015](https://discovery.ucl.ac.uk/id/eprint/1468224/): reminders versus event cues in habit apps
- [Milkman et al. 2021](https://Www.Gwern.net/doc/statistics/prediction/2021-milkman.pdf): gym megastudy
- [Gardner et al. 2012](https://pmc.ncbi.nlm.nih.gov/articles/PMC3552971): SRBAI automaticity scale
- [Loop Habit Tracker](https://github.com/iSoron/uhabits): habit strength score

**Motivation and gamification**

- [Deci, Koestner and Ryan 1999](https://depts.washington.edu/techdocs/papers/deciExtrinsicRewardsAndIntrinsicMotivation99.pdf): rewards and intrinsic motivation
- [Sailer and Homner 2020](https://link.springer.com/article/10.1007/s10648-019-09498-w): gamification of learning meta-analysis
- [Rodrigues et al. 2022](https://link.springer.com/article/10.1186/s41239-021-00314-6): novelty effect over 14 weeks
- [Mekler et al. 2017](https://glassmanlab.seas.harvard.edu/annotated_works/mekler17.pdf): points raise quantity, not quality
- [Silverman and Barasch 2023](https://www.colorado.edu/business/faculty-research/2023/04/19/or-track-how-broken-streaks-affect-consumer-decisions): broken streaks
- [Sharif and Shu, emergency reserves](https://anderson-review.ucla.edu/emergency-reserves/)
- [Duolingo, improving the streak](https://blog.duolingo.com/improving-the-streak)
- [Dai, Milkman and Riis 2014](https://faculty.wharton.upenn.edu/wp-content/uploads/2014/06/Dai_Fresh_Start_2014_Mgmt_Sci.pdf): fresh start effect
- [Intrinsic Motivation Inventory](https://selfdeterminationtheory.org/intrinsic-motivation-inventory/)

**Planning**

- [Aeon, Faber and Panaccio 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC7799745): time management meta-analysis
- [Buehler, Griffin and Ross 1994](https://bear.warrington.ufl.edu/brenner/mar7588/Papers/buehler-et-al-1994.pdf): planning fallacy
- [Wang et al. 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8149892): mental contrasting with implementation intentions
- [Smits, Wenzel and de Bruin 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12292963/): Pomodoro versus self-regulated breaks
- [Steel 2007](https://prism.ucalgary.ca/handle/1880/47914): procrastination meta-analysis
- [Super Productivity](https://github.com/johannesjo/super-productivity)

**Reflection and goals**

- [Harkin et al. 2016](https://eprints.whiterose.ac.uk/id/eprint/87431/1/bul%20harkin%20raw%20final.pdf): monitoring goal progress
- [Locke and Latham 2002](<https://goal-lab.psych.umn.edu/orgpsych/2020/readings/5.%20Motivation/Locke%20&%20Latham%20(2002).pdf>): goal setting
- [Morisano et al. 2010](https://archive.otis.edu/sites/default/files/GoalSettingJAP2010.pdf): goal setting and GPA
- [Nückles et al. 2020](https://link.springer.com/doi/10.1007/s10648-020-09541-1): journal writing prompts
- [Kluger and DeNisi 1996](https://cris.huji.ac.il/en/publications/the-effects-of-feedback-interventions-on-performance-a-historical/): feedback interventions
- [Epstein et al. 2015](https://my.eng.utah.edu/~cs5540/au16/readings/PersonalInformatics-Epstein2015.pdf): lived informatics and lapsing
- [Di Stefano et al., learning by thinking](https://www.hbs.edu/faculty/Pages/item.aspx?num=63487)

**Knowledge management**

- [Gilbert et al. 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9971128): intention offloading
- [Heylighen and Vidal 2008](https://web-archive.southampton.ac.uk/cogprints.org/6289/1/Heylighen-Vidal-GTD-Science.pdf): the science behind GTD
- [Zeigarnik and Ovsiankina meta-analysis 2025](https://ideas.repec.org/a/pal/palcom/v12y2025i1d10.1057_s41599-025-05000-w.html)
- [FLoRA replication atlas on the Google effect](https://forrt.org/flora-replication-atlas/doi/10.1126/science.1207745/)
- [GTD weekly review checklist](https://gettingthingsdone.com/wp-content/uploads/2014/10/Weekly_Review_Checklist.pdf)
- [Reor](https://github.com/reorproject/reor) and [Khoj](https://github.com/khoj-ai/khoj)

**AI and learning**

- [Bastani et al. 2025](https://ideas.repec.org/a/nas/journl/v122y2025pe2422633122.html): generative AI can harm learning
- [Kestin et al. 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12179260/): Harvard physics AI tutor trial
- [Fan et al. 2024](https://arxiv.org/abs/2412.09315v1): metacognitive laziness
- [Khanmigo study coverage](https://www.kqed.org/mindshift/66662/students-didnt-get-answers-from-khanmigo-they-didnt-want-its-questions-either)
- [Kambhampati et al. 2024](https://arxiv.org/html/2402.01817v3): LLMs and planning
- [Qwen3 release](https://qwenlm.github.io/blog/qwen3/), [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs), [Ollama context length](https://docs.ollama.com/context-length)
- [sqlite-vec](https://github.com/asg017/sqlite-vec)

Limits of this research: several agents ran out of web searches near the end, so a few claims rest on secondary summaries, which the full reports label. The Pan et al. flashcard result was read in a news report, not the paper, and the Theobald 2021 figure came from a paper that cites it.
