# 02 — Planning, time management and focus

Research for BearPlans (Samuel's local-first planner). Read on 2026-12-18. Every claim below is tied to a numbered source in section 8. Anything marked **[inference]** is my own reasoning, not something a source says. Facts about BearPlans' code come from reading the repo's migrations and `backend/domain/*.py` on 2026-12-18, marked **[repo]**.

---

## 1. Summary (5 lines)

1. Time-management *behaviour* goes with better wellbeing (r = .31) and academic performance (r = .26). It barely relates to standardized test scores (r = .01), and the evidence is mostly correlational [1]. The strongest *causal* lever with meta-analytic support is if-then planning: d = .65 in the 2006 meta-analysis [2]. Newer, bias-aware estimates are smaller (MCII g ≈ .24–.34 [4]; physical activity d ≈ .14, as cited in [25]).
2. People underestimate their own task times in a consistent way. Students' thesis predictions were off by about 22 days (34 vs 55.5) [9]. Making them tie their past completion times to the current task removed the bias in one study [9]. Backward planning also removed it [10]. BearPlans already stores estimate *and* actual focus time, so it can do personal "outside view" calibration that none of the reviewed open-source tools do **[inference]**.
3. Structured breaks (Pomodoro-like) beat self-chosen breaks in one study (less fatigue, more concentration, same output in less time) [6]. A 2025 replication-style study found no advantage [7], and the only Pomodoro review is a low-quality scoping review [8]. Treat break style as a personal experiment, not settled science.
4. Procrastination is predicted by task aversiveness, low self-efficacy, impulsiveness and distractibility (r ≈ .38–.45), and strongly by low conscientiousness (r = −.62) [15]. Temporal Motivation Theory suggests three levers: make success feel likely, make value salient, and shorten the delay [16]. Interventions work, and CBT-style ones work best [17].
5. Recommended for BearPlans: (a) a calibrated-estimate chip plus a daily capacity bar, (b) a 2-minute shutdown review with reason codes and a written "next step", (c) if-then/WOOP plans for stuck tasks, (d) a weekly review step added to End Week, and (e) a deterministic (non-LLM) auto-placement proposal shown through the existing Apply card. Each one is measurable with data BearPlans already logs.

---

## 2. Core ideas and strategies

| # | Idea | What it is, in one line | The lever it pulls |
|---|---|---|---|
| A | **Time-blocking / timeboxing** | Give a task a specific calendar slot with a fixed length, rather than leaving it on a list. | *Structuring* and *protecting* time, two of the three components of time management in [1]. Also a concrete when/where cue, which is a form of implementation intention [2]. |
| B | **Implementation intentions (if-then plans)** | "If situation X, then I do Y." | The cue triggers the action automatically. This helps both getting started (d = .61) and staying on track against distractions (d = .77) [2]. |
| C | **Mental contrasting + implementation intentions (WOOP: Wish, Outcome, Obstacle, Plan)** | Imagine the outcome, name the main *inner* obstacle, then write an if-then plan for that obstacle. | Builds commitment and plans for the specific failure point [4][5]. |
| D | **Planning fallacy + reference-class (outside-view) estimates** | People's own forecasts are optimistic. Correct them using the distribution of how long similar past tasks actually took. | Accurate expectations lead to realistic plans, less carryover and less guilt [9][10][11]. |
| E | **Unpacking / backward planning** | Break a task into steps, or plan backwards from the deadline. | In some studies this makes predictions longer and less biased. The effect is conditional (see section 3) [10]. |
| F | **Pomodoro / structured breaks** | Fixed work/break cycles (25/5, or 24/6 in [6]), versus self-chosen breaks or "Flowtime" (break length proportional to work length) [7]. | Effort regulation: less fatigue, steadier motivation [6]. Contested [7]. |
| G | **Deep work / attention residue** | Switching away from an unfinished task leaves "residue" that hurts performance on the next one [12]. Interruptions make people work faster but with more stress [13]. | Batch the work, protect blocks, close loops cleanly before switching. |
| H | **Prioritisation (Eisenhower matrix, Most Important Tasks, urgency scores)** | Separate important from urgent. Pick 1–3 Most Important Tasks per day. | Counters the *mere urgency effect*: people pick urgent but low-payoff tasks over important ones, and reminding them of payoffs at choice time reduces this [18]. |
| I | **Daily shutdown / weekly review rituals** | Close each day and each week: review, triage what is left, write next steps, pick priorities. | Making a plan for an unfinished goal reduced its intrusive cognitive effects in lab studies [19]. *Adapting* is the third component of time management in [1]. |
| J | **Energy- and chronotype-aware scheduling** | Put demanding work at your personal peak time. | Synchrony effect: performance tends to be best when the task's timing matches a person's circadian peak [22][23]. |
| K | **Procrastination science (Temporal Motivation Theory)** | Motivation = (Expectancy × Value) / (Impulsiveness × Delay) [16]. | Raise expectancy (smaller steps), raise value (link to goals), cut delay (nearer sub-deadlines), cut impulsiveness (remove distractions) [15][16]. |
| L | **Rough scheduling for leisure** | Plan free time for a day or part of a day, not an exact hour. | Scheduling leisure at an exact time made it feel like work and reduced enjoyment, across 13 studies [21]. |

---

## 3. Evidence: what supports or contradicts each idea

Evidence grades (my own, used only to organise this section): **Strong** = several meta-analyses or large RCTs; **Moderate** = a meta-analysis with caveats, or several controlled studies; **Weak** = one or two studies or mostly correlational; **Practitioner** = no direct research found.

### A. Time management in general and time-blocking — Moderate (correlational) for time management; Practitioner for time-blocking itself
- **Aeon, Faber & Panaccio (2021)** meta-analysis [1]: 158 studies, about 53,957 people.
  - Time management correlates with job performance r = .26, academic achievement r = .26, wellbeing r = .31 (life satisfaction r = .43) and distress r = −.22 (psychological distress −.36).
  - For students, behaviour-based academic performance was r = .43, GPA r = .21, and standardized tests r = .01. Time management was tied much more strongly to procrastination in school (r ≈ .49) than at work.
- **Caveats [1]:**
  - High heterogeneity, and mostly cross-sectional data, so causation is not established.
  - Moderate publication bias for job performance and distress.
  - Interventions were often poorly described.
  - Conscientiousness correlates r = .45 with time management, so part of the "effect" may be personality.
- The authors' framing (structure, protect, adapt) maps directly onto app features. Their headline result is that time management helps **wellbeing** more than performance [1]. **[inference]** For BearPlans, this argues for designing planning features to reduce stress, not to squeeze out more output.
- **Britton & Tesser (1991)**, reported second-hand on Wikiversity [24]: short-range planning predicted college GPA. The "36% of variance" figure comes from that secondary page and I did not verify it in the primary paper. Treat it as unconfirmed.
- I found **no controlled study of "time-blocking" as such**. Its support is indirect: it is a concrete when/where plan (B) and a protected block (G). It also has a known cost: exact scheduling reduces enjoyment of leisure [21].

### B. Implementation intentions — Strong in 2006; smaller in newer bias-corrected work
- **Gollwitzer & Sheeran (2006)** [2][3]: 94 studies, d = .65 overall, d = .61 for problems getting started, d = .77 for staying on track. The if-then wording matters: conditional statements produced closer adherence than non-conditional ones [2].
- **Newer, smaller estimates** (the 2006 figure probably overstates current, bias-corrected effects):
  - A 2025 trial's literature review [25] cites a 2024 meta-analysis by Sheeran et al. with d = .14 for physical activity, and reports that motivation strongly moderates the effect (d = .79).
  - In that 2025 trial, the implementation-intentions-only arm showed **no change** in physical activity [25].
  - I could not open the 2024 meta-analysis itself, only its reference list [26], so these numbers are second-hand.
- **[inference]** An honest expectation for a student app is a small-to-moderate benefit, mostly on *getting started*, and mostly for tasks the student already wants to do.

### C. WOOP / MCII — Moderate
- **Wang et al. (2021)** meta-analysis [4]: 24 effect sizes, 15,907 participants, g = 0.336. Adjusted for publication bias (trim-and-fill), g = 0.242.
  - Academic goals: g = 0.26.
  - Experimenter-led delivery: g = .465. Document-based delivery: g = .277.
  - Moderator power was low.
  - **[inference]** An in-app prompt is closer to "document-based", so expect the lower figure.
- **Kizilcec & Cohen (2017)**, two field RCTs with 17,963 MOOC learners [5]:
  - An under-8-minute MCII writing exercise did **not** significantly raise completion overall.
  - In individualist-country learners it raised completion by about 1.8 and 3.8 percentage points (32% and 15% relative). The pattern replicated across the two experiments.
  - MC alone and II alone did nothing.
  - It helped most when the main obstacle was everyday obligations, not "lack of time" [5].
  - Lesson: effects are real but small and depend on context, and the combination matters.

### D/E. Planning fallacy and calibration — Strong for the bias; Moderate for fixes
- **Buehler, Griffin & Ross (1994)** [9]:
  - Thesis completion: predicted 33.9 days, actual 55.5. Only 29.7% finished by their best guess, and even only 48.7% by their *pessimistic* guess.
  - Everyday academic projects: predicted 5.8 days, actual 10.7. Only 37% were on time, despite 74% confidence.
  - Predictions still correlated with actual time (r ≈ .77). So people's estimates contain signal: they are **biased, not useless**.
  - People attributed their own past lateness to external, one-off causes.
  - **Fix that worked (Study 4):** the "recall-relevant" condition had people recall past completion times, choose a date based on them, and describe how the past connects to the current task. This removed the bias (−0.1 days) and raised on-time completion to 60%, versus 29%. Recalling the past *alone* did not help, and absolute error did not improve [9].
- **Backward planning** (Wiese, Buehler & Griffin 2016), 4 studies [10]: predictions became later and less biased (g ≈ −.39). Actual completion did **not** change; only the prediction moved.
- **Unpacking/segmentation** has mixed support [10]:
  - It helps in some studies (Kruger & Evans 2004) and not in others.
  - It is weaker when tasks have few parts, easy parts, or are far in the future.
  - Detailed planning can sometimes make the bias worse.
- **Reference-class forecasting** [11]: (1) choose a class of similar past cases, (2) get the distribution of their outcomes, (3) place the new case in it and add an uplift that matches the risk you accept. The evidence offered is mostly case examples plus one study in which students' expectations became about 20% more realistic [11]. Thin as experimental evidence, but the method is simple and fits BearPlans' data exactly **[inference]**.

### F. Pomodoro and breaks — Weak and conflicting
- **Biwer et al. (2023)**, 87 Dutch students in a real one-day self-study session [6]:
  - Arms: self-regulated breaks vs 24/6 vs 12/3.
  - Self-regulated students took longer sessions and longer breaks, and reported more fatigue and distraction and less concentration and motivation.
  - Mental effort and task completion did **not** differ, so the systematic groups got the same work done in less time.
- **Smits, Wenzel & de Bruin (2025)**, 94 students, 2-hour session, self-regulated vs Pomodoro 25/5 vs Flowtime [7]:
  - **No** overall differences in motivation, productivity, task completion or flow.
  - Motivation declined faster in the Pomodoro and Flowtime arms, and fatigue rose faster with Pomodoro.
  - All three hypotheses were unsupported. Small groups (n = 25–36).
- **Scoping review (2025)** [8]: 32 studies by its abstract, 25 reports in its results. It is internally inconsistent, used a single reviewer, did no meta-analysis, and rates its own certainty "moderate to low".
- **Bottom line:** no robust evidence that one break scheme is best. Some evidence that *pre-committed* breaks reduce fatigue for some students. This is a good topic for a personal experiment (section 6).

### G. Attention residue and interruptions — Weak to moderate (lab studies)
- **Leroy (2009)**, 2 experiments [12]:
  - Switching away from an unfinished task hurts performance on the next task.
  - Finishing the prior task is not enough by itself to switch well; finishing it *under time pressure* helped people disengage.
  - Small lab samples; the widely quoted "attention residue" idea rests on a few studies.
- **Mark, Gudith & Klocke (2008)**, 48 participants [13]:
  - Interrupted people finished an email task *faster* (20.3–20.6 vs 22.8 minutes) with the same quality.
  - They reported more stress (9.1–9.5 vs 6.9 on a 1–20 scale), frustration, time pressure and effort.
  - **[inference]** The cost of interruptions shows up as wellbeing rather than output, which matches [1]'s emphasis on wellbeing.
- **Zeigarnik effect** (unfinished tasks are remembered better): a 2025 meta-analysis found **no** general memory advantage for unfinished tasks. It did find a general tendency to *resume* them (the Ovsiankina effect) [20]. So avoid "Zeigarnik" claims in the UI. "Leaving a clear next step helps you resume" is the safer claim.

### H. Prioritisation — Weak to moderate (lab)
- **Mere urgency effect** (Zhu, Yang & Hsee 2018), 5 experiments [18]:
  - People pick tasks with a short completion window over tasks with larger payoffs, even when the urgent task needs less time than its window allows.
  - The effect is stronger in people who see themselves as busy.
  - **Reminding people of payoffs at the moment of choice reduced it** [18].
- **Taskwarrior's urgency score** [29] is a transparent weighted sum: due 12.0, blocking 8.0, high priority 6.0, active 4.0, age 2.0, blocked −5.0, and so on. Its own documentation says it is only an approximation of personal importance. Practitioner design, not research.
- I found no RCT of the Eisenhower matrix or of "Most Important Tasks" as such: **practitioner**.

### I. Shutdown and review rituals — Weak
- **Masicampo & Baumeister (2011)**, *JPSP*:
  - Plan-making can eliminate the cognitive effects of unfulfilled goals, such as intrusive thoughts and lingering accessibility.
  - I could only open a secondary summary [19]; PubMed would not load.
  - It belongs to the same lab era as ego-depletion, whose large replication failed. I found no direct replication either way, so treat it as **unreplicated**.
- **Sunsama** [32] builds a product around a daily planning flow. Practitioner evidence only.
- **[inference]** The safest justification for reviews is mechanical: they are where carryover gets triaged and estimates get corrected. In [1]'s terms, that is the *adapting* component.

### J. Chronotype and energy — Weak to moderate (correlational)
- **Rodríguez Ferrante et al. (2023)** [22], 259 secondary-school students randomly assigned to school shifts:
  - Later chronotype went with lower math grades in every shift, most strongly in the morning (a synchrony effect).
  - Effects were small (partial η² ≈ .04).
  - It is a teenage sample, so the result may not transfer to university students.
- **NSF-indexed study** of 858 science undergraduates [23]:
  - Evening types slept worse and used more bedtime social media, more naps and more late caffeine.
  - About 6% switched from "definitely" one type to the other, linked to changes in these habits.
  - **[inference]** Self-labelled chronotype is partly habit, so an app should *measure* when focus goes well rather than trust a questionnaire label.
- The same page summarises other work: each extra hour of nightly sleep early in term went with +0.07 end-of-term GPA [23]. Correlational.

### K. Procrastination — Strong for correlates; Moderate for interventions
- **Steel (2007)**, 691 correlations [14][15]:
  - Procrastination correlates with task aversiveness r = .40, self-efficacy r = −.38, impulsiveness r = .41, distractibility r = .45, organisation r = −.36, conscientiousness r = −.62 and self-control r = −.58.
  - Academic performance: r = −.19.
  - Prevalence: 80–95% of college students procrastinate, and about half chronically [15].
- **Temporal Motivation Theory**: M = (E × V) / (Γ × D) [16].
- **Van Eerde & Klingsieck (2018)**, 24 studies, N = 1,173 [17]:
  - Interventions produce a "large" reduction that is stable at follow-up.
  - CBT tended to beat self-regulation training.
  - The abstract gives no number, and the authors call the CBT advantage tentative.

### L. Rough scheduling — Moderate (13 studies, one lab)
- **Tonietto & Malkoc (2016)** [21]: scheduling leisure at an exact time reduced anticipation and enjoyment. Rough scheduling (a day, or a part of a day) avoided this. Scheduling did help people follow through, so the trade-off is follow-through versus enjoyment.
- BearPlans already supports date-only placements **[repo]**: `placement_times` is optional per placement.

---

## 4. Real applications: apps and open-source repos

| Tool | What it does well | What it does badly or lacks | Relevance to BearPlans |
|---|---|---|---|
| **Super Productivity** (MIT, ~23.2k stars, local-first, no account) [27] | Timeboxing; a schedule timeline next to calendar events; time tracking; Pomodoro, Flowtime and countdown focus modes; break reminders; Kanban and Eisenhower boards; an "anti-procrastination" helper; time sheets; optional E2E-encrypted or self-hosted sync. | The README I read does not mention estimate-vs-actual calibration or a daily or weekly review ritual. It may exist elsewhere in the app; not verified. | Closest open-source peer. It shows that Flowtime and Pomodoro presets plus an Eisenhower view are standard. BearPlans could differentiate on *calibration and reviews* **[inference]**. |
| **Taskwarrior urgency** [29] | A transparent, tunable linear priority score. The docs give good advice: change coefficients by about 1.0 and do not let one term dominate. | A CLI tool. The score is opaque to most users unless explained, and the docs admit it only approximates importance. | Model for an *explainable* "suggested order" in Today ("due in 2 days +12, Most Important Task +6…"). |
| **Timewarrior** [30] | An on-modify hook starts and stops tracking when a Taskwarrior task starts or stops; tags carry project and description; weekly and daily summaries. | CLI only; no planning, no estimates. | BearPlans' timer already does this better (crash recovery, review). No action needed. |
| **taskcheck** (a fork of 00sapo/taskcheck; this fork has 0 stars) [28] | A *non-AI* greedy auto-scheduler. Inputs: an `estimated` hours field, per-task "time maps" (working-hour templates), iCal busy times and urgency. It fills each day with the most urgent tasks that fit, in blocks of up to 2 hours. If a task would miss its deadline, it lowers the urgency weight by 0.1 and reruns. Has a dry-run mode. | Needs Taskwarrior; tasks without estimates are skipped; Google Calendar export not built; tiny user base. | **The most directly portable algorithm** for BearPlans: deterministic, explainable, and needs no LLM. |
| **FluidCalendar** (MIT; Next.js, Prisma, PostgreSQL) [31] | Open-source Motion alternative: auto-schedules tasks into free slots based on work hours and buffer preferences; Google, Outlook and CalDAV. | README says "ACTIVE DEVELOPMENT VERY BUGGY", not production-ready; heavy server stack; algorithm not documented in the README. | Proof that people want "Motion but self-hosted". The stack is not a fit for BearPlans' SQLite/Python setup. |
| **Sunsama** (commercial) [32] | A daily planning flow; an "agentic" planner beta that writes a plan and then shows a **Review Plan** screen listing every change by day with per-action undo; offers to extend shutdown when you plan late; timeboxes into solo focus holds. | Paid and cloud-based; the page I read does not document workload limits or rollover. | Its review-then-apply pattern mirrors BearPlans' assistant Apply card and Undo **[repo]**, which suggests BearPlans' design is already in line with a market leader. |
| **Vikunja** (AGPL-3.0, Go, self-hosted) [34] | List, Kanban, Gantt and table views over the same data; dependencies; recurring tasks; CalDAV; REST API; imports from Todoist and Trello. | Review page lists no time tracking, estimates or focus features. | Shows the value of recurring tasks and dependencies, both gaps in BearPlans. Not a planning-science tool. |
| **Planify** (open-source, Linux GTK) [33] | A clean Todoist-like interface; recurring tasks, priorities, reminders; Todoist and CalDAV sync. | No Pomodoro timer (the reviewer missed one); notifications show only the title. | Little to borrow beyond recurring tasks. |
| **Reclaim / Motion** (commercial auto-schedulers) | Only search results seen; I did not open their pages, so no claims are made here. | — | — |

**Pattern across tools [inference, from the pages above]:** no reviewed tool closes the loop from *estimate* to *actual*, then to a *calibrated suggestion* and a *capacity check against the calendar*. Super Productivity and Timewarrior track time. Taskcheck and FluidCalendar schedule from estimates but take those estimates at face value. BearPlans already has estimates, actual focus time and immutable closed-week snapshots **[repo]**. That is unusual and is its natural advantage here.

---

## 5. Concrete ideas for BearPlans, developed in depth

### 5.0 What exists today [repo]
- `tasks.estimate_minutes` (1–10080) and a date-only `tasks.deadline`.
- `planned_items(task_id, planned_date)`: one task can be placed on several days. `placement_times.start_time` is optional and has **no duration**. `placement_positions` sets the order within a day.
- `closed_weeks` and `closed_placements` are immutable (they have triggers against change). `carryover_operations` records carryover receipts.
- `timer_sessions` stores task and project, `duration_minutes`, `active_microseconds`, and an `outcome` of completed, finished_early or interrupted. `timer_intervals` holds the active time.
- `statistics.py` already reports estimate vs actual. It also counts "missed work": a planned leaf task still unfinished when its week closed counts once.
- The assistant proposes changes on an Apply card with Undo. Dates are parsed by code.

**Gaps that matter for this topic:**
1. There is no **per-placement planned minutes**, so "how loaded is Tuesday?" is unknowable when a task spans several days.
2. There is no **history of estimates**. If Samuel edits an estimate after the work, calibration becomes dishonest.
3. There is no **capacity**.
4. There is no **reason** recorded for a carryover.
5. There is no **session self-report** (focus or energy).

### 5.1 Feature 1: "Reality check" calibrated estimates (outside view) — highest value per effort
- **What:** When Samuel types an estimate, show a chip under it, for example: "Similar tasks took you 1.5× your guess. Suggested: 75 min. 80% of the time you finished within 110 min." One tap accepts the suggestion. Stats gets a "Calibration" card.
- **How (deterministic code, no LLM):**
  - **Reference class.** Use the same project first. If there are fewer than 8 completed samples, use the same `kind` (see data model). If still fewer, use all tasks in the same size bucket (≤30, 31–90, 91–240, or more than 240 minutes).
  - **Ratio.** For each completed leaf task, ratio r = actual focus minutes / *first* estimate. Use the median ratio as the bias correction and the 80th percentile for the "safe" estimate. Drop tasks with zero sessions, because their work was untimed.
  - **Required step.** Show the past examples inline ("CS 61B project 2: guessed 120, took 210"). The connecting step is what removed the bias in [9]; recall alone did not.
  - **Optional backward-planning prompt** for tasks with deadlines more than 7 days away: "Working back from the deadline, when must you start?" [10].
- **Honest limits:**
  - Focus minutes undercount real time (reading on the bus, untimed work), so ratios *understate* overruns **[inference]**. Label the metric "focus time vs estimate", not "true time".
  - It needs about 20–30 completed, timed tasks before suggestions are stable **[inference]**. Show "Learning your pace (8/20)" until then.
- **Qwen's role:** optional. It can classify a new task's `kind` from its title into a fixed list (essay, problem set, reading, coding, application, admin…) using constrained JSON output. Qwen3 4B should handle short-label classification; use the 8B if accuracy is poor **[inference]**. **The model never computes ratios.**

### 5.2 Feature 2: Daily capacity bar and gentle overplanning warning
- **What:** Each day column on the Week board and on Today shows a bar: planned minutes against available minutes. Available minutes = the capacity template for that weekday, minus Google Calendar events already read into Plan **[repo: calendar reading exists]**. Planned minutes are *calibrated*, i.e. estimate × personal ratio, with a toggle to show raw estimates.
  - Example: "Tue: 5h20 planned (calibrated) / 4h free → about 1h20 likely to carry over."
  - Default capacity is learned. After 4 closed weeks, set it to the median of minutes actually focused on that weekday. The user can override it.
- **Why:** it addresses the planning fallacy at day level [9], and adds the *protecting* component of time management [1]. Carryover is already tracked, so the bar should predict it.
- **Tone:** neutral colours (no red); a one-line suggestion, never a block. The wellbeing gains in [1] argue against guilt-inducing UI **[inference]**.

### 5.3 Feature 3: Two-minute shutdown review (daily) with reason codes and a "next step"
- **What:** A short evening flow, opened from Today or a notification at a chosen time.
  1. Tick what got done.
  2. For each unfinished placement, choose **Move** (tomorrow / pick a day / back to the backlog) and a **reason**: underestimated · interrupted · low energy · avoided it · priorities changed · blocked. One tap each.
  3. For moved tasks, optionally write **"Next physical step"** (one line, e.g. "open pset 4, do Q2(a)"). It is stored on the task and shown when the timer starts.
  4. Optionally, pick up to 3 **Most Important Tasks** for tomorrow.
- **Why:**
  - Plan-making for unfinished goals [19], with weak evidence.
  - Resumption is a real tendency [20], so a clear next step lowers the cost of starting again.
  - Clean disengagement reduces residue [12].
  - Reason codes turn carryover into data: "avoided it" points to a procrastination problem (section 5.5), while "underestimated" feeds calibration (5.1).
- **Qwen's role:** none required. Optionally, free-text reasons can be mapped to the fixed codes (4B, constrained JSON).

### 5.4 Feature 4: If-then plans and WOOP, used where they help most
- **Task-level if-then (fast):**
  - When a task is placed, or when it has been carried over at least once, show an optional "When/where?" line: "If ___ (time/place/after what), then I will ___ (first step)." Planning with a time fills the cue automatically: "If it's Tue 14:00 at Moffitt, then I open Q1."
  - The if-then wording matters [2]. Keep the two-slot format rather than a free note.
- **Week-level WOOP (in the weekly review, 5.6):**
  - Pick 1–3 weekly outcomes. For each: Wish → Best outcome → Main *inner* obstacle → If-then plan.
  - The obstacle step is what made MCII work and II alone fail [5].
- **Qwen's role (realistic):**
  - Suggest 3 likely obstacles and 2 if-then phrasings from the task title, deadline and Samuel's past reason codes (for example, "you often mark 'interrupted' on Tuesdays").
  - Short, creative text is within an 8B model's ability, but its suggestions will be generic **[inference]**. Always editable and never auto-saved; uses the existing Apply pattern.
- **Expectation:** small effects, g ≈ .24–.34 for MCII [4], probably lower for app prompts. Measure it (section 6) rather than assume.

### 5.5 Feature 5: A "stuck task" helper, based on Temporal Motivation Theory
- **Trigger:** a task carried over 2 or more times, or marked "avoided it" twice. BearPlans can count carryovers from `closed_placements` and carryover receipts **[repo]**.
- **Offer (one card, three choices), each mapped to a lever in M = EV/(ΓD) [16]:**
  1. **Break it down.** Raises expectancy and lowers aversiveness [15]. Qwen 8B proposes 3–5 subtasks, which the user edits and applies. BearPlans has exactly one level of subtasks, which fits.
  2. **Set a nearer checkpoint.** Reduces delay. "Draft outline by Thu" becomes a subtask with its own deadline.
  3. **Write a when/where plan** (5.4).
  - Plus **Drop it**: deleting is a valid outcome and avoids zombie tasks.
- **Why:** these are the strongest correlates of procrastination [15], and interventions do reduce it [17]. CBT-style reframing is beyond an app's scope; do not imitate therapy **[inference]**.

### 5.6 Feature 6: Weekly review built into End Week
- **Today [repo]:** End Week freezes a snapshot; carryover is reviewed.
- **Add a 10-minute guided flow before the freeze:**
  1. **Numbers (code-computed):** planned vs done (minutes and count), carryover rate, median estimate ratio this week vs all-time, focus hours by project, sessions interrupted, upcoming deadlines in the next 14 days from bCourses and tasks.
  2. **Carryover triage:** each unfinished task gets Keep (pick a day) / Break down / Defer to backlog / Drop.
  3. **Next week's outcomes** with WOOP (5.4), linked to tasks.
  4. **One-line reflection:** "What helped? What got in the way?"
- **Qwen's role:**
  - Write a 3-bullet plain-language summary *from a JSON of the computed numbers*. The prompt says not to invent numbers, and code checks that every number in the output appears in the input.
  - 8B is reasonable for summarising structured input; 4B may drop details **[inference]**.
- Closed weeks are immutable, so store review answers in a new `weekly_reviews` table keyed by `week_start`.

### 5.7 Feature 7: Proposed auto-placement ("Fill my week"), deterministic, on the Apply card
- **What:** A button (or an assistant request such as "plan my week") produces a *proposal*. It places unplaced and carried-over tasks into free time and shows the result on the existing Apply card with Undo.
- **Algorithm (taskcheck-style [28], code only):**
  - **Free windows** = capacity template minus calendar events minus already-placed blocks.
  - **Order** tasks by *slack* = (deadline − today) − calibrated remaining work ÷ daily capacity. Then by weekly-outcome link (payoff salience [18]), then by importance.
  - Fill each day greedily up to about 85% of capacity. The buffer is because the planning fallacy predicts overrun **[inference on the 85% number]**.
  - Split tasks longer than 120 minutes into blocks of at most 120 minutes on different days (taskcheck's default block size [28]).
  - Tasks with a "peak" demand go into learned peak hours (5.8).
  - If a deadline is infeasible, say so ("Essay needs about 6h of focus before Fri; only 4h free"), rather than silently overpacking.
  - Leisure or "life" items get a day-only placement, with no time slot [21].
- **Why not the LLM:** scheduling is a constraint problem. A 4B/8B model will make arithmetic and overlap errors **[inference]**. It can turn "keep Wednesday evening free, I'm tired after lab" into structured constraints (JSON with a date and time window), which code validates. This matches the assistant's existing "dates parsed by code" rule **[repo]**.
- **Publishes** the timed blocks to the BearPlans Google calendar, as today **[repo]**.

### 5.8 Feature 8: Learned energy and focus map (chronotype by measurement)
- **What:** After each timer session, a 2-tap rating: focus 1–5 and energy 1–5. Optional and skippable.
- After about 40 rated sessions, compute focus quality by hour of day: mean rating, the share of sessions completed rather than interrupted or finished early, and confirmed minutes as a share of planned minutes.
- Show a heat strip ("Your best focus: 10:00–12:00, 20:00–22:00"). Tag tasks "deep" or "light" and suggest deep tasks for peak windows.
- **Why:** the synchrony effect exists but is small [22]. Self-labels are unreliable and shift with habits [23], so measure rather than ask.
- **Caution:** Keep it descriptive. No sleep or medical advice beyond neutral observations such as "sessions after 23:00 get lower ratings".

### 5.9 Feature 9: Break modes as a choice, not dogma
- Add timer presets:
  - **Countdown** (today's behaviour).
  - **Pomodoro 25/5**, with a long break after 4 rounds.
  - **52/17-style long block**: practitioner pattern, label it as such.
  - **Flowtime**: count up, then break length proportional to work (5 min for ≤25, 8 for ≤50, 10 for >50, as operationalised in [7]).
- **Break-start nudge:** "Stand up / water / look far away", plus the "next step" note to reduce residue [12].
- **Evidence-honest default:** keep countdown as the default and offer an experiment (section 6). [6] and [7] disagree.
- **Coins:** break minutes earn no coins, but **break time should not break the "confirmed focus" streak logic** **[inference; check `streaks.py` allocation rules]**.

### 5.10 Data model changes (SQLite migrations 0028+)
Follows the repo's conventions: UUID text ids, revision columns, and immutable logs where honesty matters.

```sql
-- 0028_planning_calibration.sql
ALTER TABLE tasks ADD COLUMN kind TEXT CHECK (kind IS NULL OR length(kind) <= 40);
ALTER TABLE tasks ADD COLUMN importance INTEGER CHECK (importance IS NULL OR importance BETWEEN 1 AND 3);
ALTER TABLE tasks ADD COLUMN next_step TEXT CHECK (next_step IS NULL OR length(next_step) <= 200);

-- Every estimate ever set; the FIRST row per task is the honest one for calibration.
CREATE TABLE estimate_log (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id)=36),
  task_id TEXT NOT NULL,
  estimate_minutes INTEGER NOT NULL CHECK (estimate_minutes BETWEEN 1 AND 10080),
  source TEXT NOT NULL CHECK (source IN ('user','suggestion_accepted','assistant','import')),
  suggested_minutes INTEGER,          -- what the Reality check showed, if anything
  recorded_at TEXT NOT NULL
);  -- + no-update/no-delete triggers like closed_weeks

-- Planned length of one day's block (also the timebox length when start_time exists).
CREATE TABLE placement_minutes (
  placement_id TEXT PRIMARY KEY NOT NULL REFERENCES planned_items(id) ON DELETE CASCADE,
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 5 AND 720)
);

CREATE TABLE capacity_template (
  weekday INTEGER PRIMARY KEY CHECK (weekday BETWEEN 0 AND 6),
  focus_minutes INTEGER NOT NULL CHECK (focus_minutes BETWEEN 0 AND 960),
  window_start TEXT, window_end TEXT, -- 'HH:MM'
  learned INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE capacity_override (day TEXT PRIMARY KEY, focus_minutes INTEGER NOT NULL);

-- 0029_reviews.sql
CREATE TABLE daily_reviews (
  day TEXT PRIMARY KEY, closed_at TEXT NOT NULL,
  mits_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(mits_json))
);
CREATE TABLE review_items (
  id TEXT PRIMARY KEY, day TEXT NOT NULL REFERENCES daily_reviews(day),
  task_id TEXT NOT NULL, placement_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('done','moved','backlog','dropped')),
  reason TEXT CHECK (reason IN ('underestimated','interrupted','low_energy','avoided',
                                'priorities_changed','blocked') OR reason IS NULL)
);
CREATE TABLE weekly_reviews (
  week_start TEXT PRIMARY KEY REFERENCES closed_weeks(week_start),
  metrics_json TEXT NOT NULL CHECK (json_valid(metrics_json)),  -- numbers shown, frozen
  reflection TEXT, created_at TEXT NOT NULL
);
CREATE TABLE intentions (            -- if-then and WOOP, task- or week-level
  id TEXT PRIMARY KEY, task_id TEXT, week_start TEXT,
  wish TEXT, outcome TEXT, obstacle TEXT,
  if_cue TEXT NOT NULL, then_action TEXT NOT NULL,
  arm TEXT CHECK (arm IN ('plan','control') OR arm IS NULL),  -- self-experiment assignment
  created_at TEXT NOT NULL
);

-- 0030_session_feedback.sql
CREATE TABLE session_feedback (
  session_id TEXT PRIMARY KEY REFERENCES timer_sessions(id),
  mode TEXT NOT NULL CHECK (mode IN ('countdown','pomodoro_25_5','flowtime','long_block')),
  focus INTEGER CHECK (focus BETWEEN 1 AND 5),
  energy INTEGER CHECK (energy BETWEEN 1 AND 5),
  rated_at TEXT
);
CREATE TABLE experiments (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, arms_json TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('day','task','week')),
  start_day TEXT NOT NULL, end_day TEXT, seed INTEGER NOT NULL
);
CREATE TABLE experiment_assignments (
  experiment_id TEXT NOT NULL REFERENCES experiments(id),
  unit_key TEXT NOT NULL, arm TEXT NOT NULL, PRIMARY KEY (experiment_id, unit_key)
);
```

- `session_feedback` is a side table rather than a change to `timer_sessions`. That table has strict CHECKs and recovery logic **[repo]**, so it should not be touched.
- `weekly_reviews` freezes the numbers shown, so that later session corrections (which have an audit trail **[repo]**) do not rewrite history. This follows the rule in `statistics.py` that "closed-week snapshots are never reinterpreted" **[repo]**.

### 5.11 UI sketch (in words)
- **Estimate field:** a "Reality check" chip with ×ratio, a suggested value, and an expandable list of 3 similar past tasks.
- **Week board:** a thin capacity bar under each day header (calibrated planned / free) and a "Fill my week" button that opens the Apply card.
- **Today:** a Most Important Tasks strip (at most 3) at the top. Each task row shows its "next step". A "Shut down day" button appears after a configured time.
- **Timer start:** shows the task's next step and if-then plan. The mode selector sits beside the duration. At the end there is a 2-tap rating sheet.
- **End Week:** a 4-step stepper (Numbers → Triage → Outcomes/WOOP → Reflection), then the existing freeze.
- **Stats:** a new "Planning" tab. Calibration plot (estimate vs actual, log scale, 45° line), planned-vs-done trend, carryover reasons pie, focus-by-hour heat strip, experiment results.

### 5.12 Gamification tie-in (careful)
- **Do not** pay coins for planned-vs-done ratio or calibration accuracy. That invites gaming, such as padding estimates or under-planning **[inference]**.
- Make calibration *informational* feedback: "Your estimates are 18% closer than last month." This supports competence without controlling **[inference, based on self-determination theory reasoning; no source opened for SDT here]**.
- A cosmetic tree variant could unlock once, for completing a first month of weekly reviews (process, not outcome). Keep it modest.

### 5.13 Minimal first version vs fuller version
| | **v1 (about 1–2 weeks solo, [inference])** | **Fuller (about 4–6 more weeks, [inference])** |
|---|---|---|
| Calibration | `estimate_log`; median ratio by project; chip with 3 examples; Stats card | Reference classes by `kind` (Qwen classification), P80 "safe" estimate, backward-planning prompt |
| Capacity | `placement_minutes`; manual weekday capacity; raw-vs-calibrated load bar | Learned capacity; calendar subtraction; carryover forecast |
| Shutdown | Daily review with reason codes and a next step | Most Important Tasks, notifications, reason trends |
| If-then / WOOP | Two-slot if-then on carried-over tasks | Weekly WOOP; Qwen obstacle suggestions; experiment arms |
| Weekly review | Numbers + triage added to End Week | Qwen summary with number check; outcomes linked to tasks |
| Scheduling | — | Deterministic "Fill my week" on the Apply card |
| Focus | 2-tap session rating; Pomodoro and Flowtime presets | Energy heat map; deep/light tags; break nudges |
| Experiments | — | `experiments` tables + Stats readout |

---

## 6. How to measure whether it works inside BearPlans

### 6.1 Core metrics (all computable from local data)
| Metric | Definition | Data source | Good direction |
|---|---|---|---|
| **Planned-vs-done (count)** | Placements in a closed week whose task completed by week close ÷ all placements | `closed_placements`, task `completed_at` **[repo]** | Up, but a stable 70–85% is healthy **[inference]**; 100% may mean under-planning |
| **Planned-vs-done (minutes)** | Confirmed focus minutes on planned tasks ÷ planned (calibrated) minutes | `timer_intervals`, `placement_minutes` | Nearer 1.0 |
| **Estimate bias** | Median of log(actual / first estimate) over completed, timed leaf tasks; report as × factor | `estimate_log`, timer data | Toward 0 (×1.0) |
| **Estimate accuracy** | Median absolute log error; or % of tasks within ±25% | same | Down / up |
| **Calibration of P80** | % of tasks finished within the suggested "80%" value | same | ≈80% (higher means too padded, lower too optimistic) |
| **Carryover rate** | Carried-over placements ÷ placements per closed week; mean carryovers per completed task | carryover receipts | Down |
| **Start latency** | Days from first planned date to first timer session on that task | planned_items, timer_sessions | Down |
| **Deadline hit rate and slack** | % of tasks with a deadline completed on or before it; median days early | tasks | Up |
| **Session quality** | % of sessions `completed` (rather than finished_early or interrupted); mean focus rating | timer_sessions, session_feedback | Up |
| **Reason mix** | Share of "avoided" and "underestimated" among moved items | review_items | "Avoided" down |
| **Wellbeing guardrails** | Confirmed focus after 23:00; days with more than 6h of focus; a weekly 1-tap stress rating (1–5) in the review | timer, weekly_reviews | Not rising |
| **Process adherence** | % of weeks with a review done; % of days with shutdown | reviews | Stable (it is the habit, not the goal) |

### 6.2 Self-experiments Samuel can run (Spring 2027)
General rules **[inference]**:
- Run **2 baseline weeks** first, with features hidden and logging only.
- Pre-register the metric and the decision rule in a note in the app before starting.
- Randomise by the app's seeded coin flip, not by choice.
- Analyse with a simple permutation test, or just compare medians with bootstrap intervals.
- N = 1 means **only large effects are detectable**. Exam weeks confound everything, so mark them and exclude or stratify.

1. **If-then plans (task-level randomisation).**
   - For every task with a deadline that is newly planned or carried over, the app assigns `plan` or `control` (50/50).
   - Outcomes: start latency, on-time completion, and carryover count.
   - With about 10–15 eligible tasks a week over 12 weeks (about 120–180 tasks), a start-latency difference of about d = 0.5 is detectable with roughly 64 tasks per arm at 80% power (standard two-sample power figure **[inference]**). Binary on-time differences need far more tasks, so treat them as descriptive.
2. **Break mode (day-level randomisation).**
   - Each study day is assigned Pomodoro 25/5 or self-regulated/Flowtime.
   - Outcomes: mean focus rating, % sessions completed, and confirmed minutes per hour of scheduled study.
   - About 30 days gives about 15 per arm: enough for a large effect only. This is exactly the open question between [6] and [7].
3. **Calibrated estimates (A/B/A/B by 2-week blocks).**
   - Reality-check chip ON vs OFF.
   - Outcomes: estimate bias and carryover rate.
   - Expect learning to carry over into OFF blocks, which makes the test conservative. Report it honestly.
4. **Capacity warning.** Same block design. Outcomes: planned-vs-done minutes and evening-overwork guardrail.

**Stats output:** an "Experiments" card showing each arm's median, 90% bootstrap interval, number of units, and the verdict against the pre-registered rule ("keep", "drop", or "inconclusive, extend").

---

## 7. Risks and failure modes

1. **Planning overhead beats its benefit.** Reviews, if-then fields and ratings each cost taps. Mitigation: every step is optional and skippable; target under 2 minutes daily and under 10 weekly; track adherence and remove prompts that are rarely used **[inference]**.
2. **Guilt and anxiety.** Red overload bars, "missed" counts and streak-like review pressure can backfire. Time management's biggest payoff is wellbeing [1], and interruptions mainly cost stress [13]. Mitigation: neutral colours, no penalties, "carryover is normal" framing.
3. **Goodhart and metric gaming.** Rewarding planned-vs-done invites under-planning; rewarding calibration invites padded estimates. Mitigation: keep these metrics informational, and keep coins tied to focus as today.
4. **Biased actuals.** Focus minutes miss untimed work, so ratios understate overruns, and tasks never timed are excluded. Mitigation: label clearly; optionally allow "add untimed minutes" at completion.
5. **Estimate rewriting.** Editing estimates after the fact destroys calibration. Mitigation: an immutable `estimate_log`, using the first estimate.
6. **Overstated science.** Implementation-intention effects in newer, bias-aware work are much smaller than d = .65 [2][25]. MCII helped only some groups [5]. Pomodoro evidence conflicts [6][7][8]. The Zeigarnik effect did not survive meta-analysis [20]. The Masicampo & Baumeister finding is unreplicated [19]. Mitigation: no hard science claims in the UI; run the experiments in section 6.
7. **Rigidity.** Exact timeboxes for everything conflict with *adapting* [1], and scheduling leisure reduces enjoyment [21]. Mitigation: day-only placements for life and leisure; auto-placement leaves a buffer of about 15%.
8. **Local LLM errors.** A 4B/8B model may invent obstacles, subtasks or numbers, or give generic advice. Mitigation: code does all arithmetic and scheduling; the LLM only suggests text on the Apply card; summaries are checked against the input numbers.
9. **Chronotype over-interpretation.** Small, correlational effects [22], and self-labels shift with habits [23]. Mitigation: show descriptive heat maps from Samuel's own sessions, not a "you are a night owl" label; give no sleep or medical advice.
10. **Cold start.** Calibration needs about 20+ completed, timed tasks; energy maps need about 40 rated sessions **[inference]**. Mitigation: a "learning your pace" state, and seeding from existing history (BearPlans already has saved sessions and estimates).
11. **Self-experiment confounds.** Exam weeks, illness and course load swamp the effects. Mitigation: randomise, stratify by week type, and report "inconclusive" honestly.

---

## 8. Sources (every URL opened)

1. https://pmc.ncbi.nlm.nih.gov/articles/PMC7799745 — Aeon, Faber & Panaccio (2021), *PLOS ONE* meta-analysis "Does time management work?": 158 studies; r values for performance, wellbeing and distress; structure/protect/adapt definition.
2. https://cancercontrol.cancer.gov/brp/research/constructs/implementation-intentions — NCI summary of Gollwitzer & Sheeran (2006): 94 studies, d = .65 / .61 / .77; importance of if-then format.
3. https://www.socmot.uni-konstanz.de/publications/implementation-intentions-and-goal-achievement-meta-analysis-effects-and-processes — Konstanz publication page for Gollwitzer & Sheeran (2006), bibliographic details only.
4. https://pmc.ncbi.nlm.nih.gov/articles/PMC8149892 — Wang et al. (2021) MCII meta-analysis: g = .336, trim-and-fill .242; delivery-mode moderator.
5. https://pmc.ncbi.nlm.nih.gov/articles/PMC5410783 — Kizilcec & Cohen (2017), *PNAS*: two MOOC RCTs (N = 17,963); MCII effects only for individualist-country learners.
6. https://cris.maastrichtuniversity.nl/en/publications/understanding-effort-regulation-comparing-pomodoro-breaks-and-sel — Biwer et al. (2023) abstract: systematic vs self-regulated breaks, N = 87.
7. https://pmc.ncbi.nlm.nih.gov/articles/PMC12292963/ — Smits, Wenzel & de Bruin (2025): Pomodoro vs Flowtime vs self-regulated, N = 94, no overall differences; operationalises Flowtime.
8. https://link.springer.com/article/10.1186/s12909-025-08001-0 — 2025 scoping review of the Pomodoro Technique: low or moderate certainty, internal inconsistencies.
9. https://bear.warrington.ufl.edu/brenner/mar7588/Papers/buehler-et-al-1994.pdf — Buehler, Griffin & Ross (1994) full paper: thesis predictions; the recall-relevant manipulation.
10. https://dlab.sauder.ubc.ca/sjdm/journal/16/16101/jdm16101.html — Wiese, Buehler & Griffin (2016) backward planning, 4 studies; review of the unpacking literature.
11. https://arxiv.org/pdf/1302.3642 — Flyvbjerg, "From Nobel Prize to Project Management": the three steps of reference-class forecasting and its evidence.
12. https://ideas.repec.org/a/eee/jobhdp/v109y2009i2p168-181.html — Leroy (2009) abstract: attention residue; time pressure helps disengagement.
13. https://interruptions.net/literature/Mark-CHI08.pdf — Mark, Gudith & Klocke (2008), CHI: interrupted work is faster but more stressful (N = 48).
14. https://prism.ucalgary.ca/handle/1880/47914 — Steel (2007) abstract: 691 correlations; main predictors of procrastination.
15. https://www.gwern.net/docs/www/dspace.ucalgary.ca/d0e2e3ffb1b3a53dd76867a247dd2c7a641dc9a6.pdf — Steel (2007) full text: correlation sizes; prevalence among students.
16. https://en.wikipedia.org/wiki/Temporal_motivation_theory — TMT equation and terms.
17. https://dare.uva.nl/id/12627c11-4b2f-401a-b9fc-1a7ee4d7cf91 — van Eerde & Klingsieck (2018) procrastination intervention meta-analysis (24 studies); CBT strongest.
18. https://hub.jhu.edu/2018/05/31/meeting-deadlines-time-management-behaviors — JHU summary of Zhu, Yang & Hsee (2018) mere urgency effect; a payoff reminder reduces it.
19. https://www.psychologytoday.com/us/blog/dont-delay/201111/the-power-of-a-plan — Secondary summary of Masicampo & Baumeister (2011), "plan making eliminates cognitive effects of unfulfilled goals" (primary not accessible).
20. https://ideas.repec.org/a/pal/palcom/v12y2025i1d10.1057_s41599-025-05000-w.html — 2025 meta-analysis of the Zeigarnik and Ovsiankina effects: no memory advantage; a general resumption tendency.
21. https://source.washu.edu/2016/03/scheduling-takes-fun-free-time/ — Tonietto & Malkoc (2016), 13 studies: exact scheduling reduces leisure enjoyment; rough scheduling fix.
22. https://pmc.ncbi.nlm.nih.gov/articles/PMC10284813 — Rodríguez Ferrante et al. (2023), *npj Science of Learning*: chronotype × school shift; synchrony effect; small effects.
23. https://par.nsf.gov/biblio/10486484 — Chronotype and habits in 858 science undergraduates; chronotype switching; related sleep-GPA abstracts.
24. https://en.wikiversity.org/wiki/University_student_time_management — Secondary overview of student time-management studies (Britton & Tesser 1991 and others); figures not verified in primaries.
25. https://pmc.ncbi.nlm.nih.gov/articles/PMC11920387/ — Divine & Astill (2025) trial; cites a Sheeran et al. 2024 meta-analysis (d = .14 for physical activity; motivation moderator).
26. https://informahealthcare.com/doi/ref/10.1080/10463283.2024.2334563?scroll=top — Reference list of a 2024 implementation-intention meta-analysis (abstract not visible; used only to confirm it exists).
27. https://github.com/johannesjo/super-productivity — Super Productivity README: features, MIT, ~23.2k stars, local-first.
28. https://github.com/linuxcaffe/taskcheck — taskcheck (fork of 00sapo/taskcheck): a non-AI greedy auto-scheduler for Taskwarrior.
29. https://taskwarrior.org/docs/urgency/ — Taskwarrior urgency coefficients and tuning advice.
30. https://timewarrior.net/docs/taskwarrior/ — Timewarrior and Taskwarrior hook integration; summary report.
31. https://github.com/jjc6676/fluid-calendar — FluidCalendar (fork of dotnetfactory/fluid-calendar): open-source Motion alternative; "very buggy" warning.
32. https://help.sunsama.com/docs/daily-planning — Sunsama daily planning and agentic planning flow, with a review-then-apply screen.
33. https://itsfoss.com/news/planify-task-manager/ — Planify review: features, Todoist and CalDAV sync, no Pomodoro.
34. https://www.linuxlinks.com/vikunja-to-do-app-organize-life/ — Vikunja overview: views, AGPL, self-hosting, CalDAV.

**Tried but could not open:** https://pubmed.ncbi.nlm.nih.gov/36859717/ (Biwer 2023 on PubMed; used the Maastricht record [6] instead) and https://pubmed.ncbi.nlm.nih.gov/21688924/ (Masicampo & Baumeister 2011; used the secondary summary [19]).
