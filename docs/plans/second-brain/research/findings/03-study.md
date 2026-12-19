# 03 — Evidence-based study methods for a university student (and how BearPlans could use them)

Researcher: topic agent 03. Date: 2026-12-18. Scope: Dunlosky et al. 2013 review, retrieval practice, spacing, spaced-repetition schedulers (SM-2, FSRS), interleaving, elaboration and self-explanation, metacognition and illusions of competence, exam backward planning, Feynman technique / learning by teaching, AI-generated flashcards and quizzes.
Labels used: **[source n]** = backed by source n in section 8. **[inferred]** = my own reasoning or design, not directly from a source. Nothing here is self-scored against the criteria.

Note on method: the web search budget for this run ran out near the end, so a few planned look-ups (the full Kobayashi 2019 meta-analysis numbers, Kornell & Bjork 2008 abstract, Pan et al. author list) could not be completed. Where a page was blocked (captcha), it is listed as "not opened" and not used as evidence.

---

## 1. Summary (5 lines)

1. Two techniques have the strongest, most replicated evidence: **retrieval practice** (practice testing; g ≈ 0.5 vs restudy, ≈ 0.5 in real classrooms) and **spacing** (optimal gaps grow with how long you must remember) [1, 4, 5, 7, 8].
2. Combining them as **successive relearning** (recall to criterion, then relearn in later spaced sessions) raised college exam scores by about a letter grade in course studies; **interleaving** (g ≈ 0.42, but negative for word lists) and **self-explanation** (g ≈ 0.55) are good second-tier tools [9, 11, 16].
3. Students misjudge their own learning (fluency, hindsight and stability biases); delayed self-tests are far more accurate than "feels familiar" judgments, so an app that shows calibration (confidence vs actual recall) adds real value [13, 14].
4. **FSRS** (MIT-licensed, py-fsrs fits BearPlans' Python backend) predicts forgetting better than SM-2 for ~99.6% of 10k Anki users in the developers' own benchmark (caveats apply) [20, 23].
5. AI-drafted cards are useful only as editable drafts with grounding checks: small local models (7–13B class) hallucinate, write non-atomic cards and cite positions instead of text, and self-made cards beat premade ones by ~10% on tests — so Qwen3 should *assist* Samuel's card-writing, not replace it [17, 32, 33, 34].

---

## 2. Core ideas and strategies

### 2.1 The Dunlosky et al. (2013) utility ratings
Ten common techniques were rated by how well they generalise across learners, materials, tasks and settings [1, 2, 3]:

| Utility | Technique | What it means for a student |
|---|---|---|
| High | **Practice testing** | Self-quizzing, flashcards, practice problems, past exams (not the teacher's graded tests) |
| High | **Distributed practice** | Spreading study of the same material over separate sessions instead of cramming |
| Moderate | Elaborative interrogation | Asking "why is this true?" and answering it |
| Moderate | Self-explanation | Explaining to yourself how a step or idea connects to what you know |
| Moderate | Interleaved practice | Mixing problem types/topics within a session |
| Low | Summarization, highlighting/underlining, keyword mnemonic, imagery for text, rereading | Popular, but weak or narrow benefits |

Key point for BearPlans: the techniques students use most (rereading, highlighting) are rated low; the ones that need tooling (scheduled self-testing) are rated high [1, 14, 15]. That is a genuine gap an app can fill.

### 2.2 Retrieval practice (testing effect)
- Pulling information out of memory strengthens it more than putting it in again. Roediger & Karpicke (2006): after a 5-minute delay, rereaders did slightly *better* (81% vs 75%), but after one week the repeated-testing group recalled **61% vs 40%**, despite reading the passage ~3.4 times vs ~14 times. Rereaders were also more confident [6].
- Format matters less than doing it at all; mixed formats were strongest in the Adesope meta-analysis (g = 0.80) and free recall, cued recall and multiple choice all work [4].
- **Strategy:** after every study block, close the material and recall (brain-dump, answer cards, solve a problem). Prefer production (free/cued recall, short answer) over recognition for important material [4, 18; inferred].

### 2.3 Spacing and the "ridgeline"
- The best gap between study sessions grows with the retention interval (how long until the test). Cepeda et al. 2006 (839 assessments, 317 experiments) [7]. Cepeda et al. 2008 (>1,350 people, tests up to a year later): optimal gap ≈ **20–40% of a 1-week test delay**, falling to ≈ **5–10% of a 1-year delay**; too short or too long a gap both cost retention, but too long costs less [8].
- **Strategy for exams [inferred from 8]:** for a midterm in 3 weeks, revisit each unit roughly every 4–7 days; for a final 10 weeks out, first gaps can be 1–2 weeks. For knowledge that must last beyond the course (prerequisites for later CogSci/Data Science courses), let a scheduler like FSRS stretch intervals.

### 2.4 Successive relearning = retrieval + spacing
- Practise until each item is recalled correctly (e.g., 3 correct recalls in session 1), then return in later spaced sessions and relearn to 1 correct recall each time [16].
- In an intro psychology course, concepts practised this way scored **>10 percentage points higher** on exams (≈ a letter grade) than self-studied concepts, and were still well retained 24 days after the exam; replicated in biopsychology and another intro course, with students reporting *less* anxiety. Gains levelled off after ~3 relearning sessions in one lab study [16].
- This is the most directly "student-shaped" protocol and maps neatly onto exam dates [inferred].

### 2.5 Spaced-repetition schedulers
- **SM-2** (SuperMemo, late 1980s): intervals 1 day, 6 days, then previous × E-Factor; EF starts at 2.5, updated from a 0–5 grade, floor 1.3; a grade < 3 restarts the item [19]. Simple, hand-designed, but no explicit probability model.
- **FSRS** (Free Spaced Repetition Scheduler, open-spaced-repetition project): a Difficulty–Stability–Retrievability (DSR) model. Stability S = days until recall probability falls from 100% to 90%. Retrievability R follows a power-law forgetting curve (FSRS-6 learns the curve's decay as parameter w20). Next interval is chosen so predicted R hits the user's *desired retention* (at 0.9, interval ≈ S). Successful reviews multiply S by a factor that is larger when R was low (reviewing near forgetting is most effective), when D is low and when S is still small; a lapse resets S downward. Difficulty is clamped to 1–10 with mean reversion. FSRS-6 uses 21 trainable parameters and models same-day reviews [21, 22, 23].
- FSRS needs per-card state of only (stability, difficulty, state, step, due, last_review); R is computed on the fly. One developer implemented the scheduler in ~100 lines [22, 23].
- Anki made FSRS a built-in option in version 23.10 (Oct/Nov 2023), with in-app parameter optimisation [27, 28].

### 2.6 Interleaving
- Mixing problem types forces you to *choose* the strategy, not just execute it. Strongest for visually similar categories (painting styles) and maths; it hurts for word lists [9, 10].
- **Strategy:** use blocked practice when first learning a new procedure, then interleave across topics for review and exam prep (especially in Data Science/stats problem sets). Do not interleave vocabulary-style cards [9; inferred].

### 2.7 Elaboration, self-explanation, learning by teaching, Feynman technique
- **Self-explanation** (explaining why/how while studying worked examples or text): g = 0.55 across 64 studies (~6,000 participants); beat instructor-provided explanations; multiple-choice self-explanation was weakest [11].
- **Elaborative interrogation** ("why would this be true?") is rated moderate utility by Dunlosky et al. [3]; I did not retrieve a separate meta-analytic number in this run.
- **Learning by teaching / preparing to teach:** expecting to teach (e.g., recording an explanation video for a fictitious student) improved learning over expecting a test in several studies (Fiorella & Mayer 2013/2014); a meta-analysis of *creating teaching materials* found a small effect, g = 0.17 (95% CI 0.04–0.31), with methodological caveats [12]. I could not open the Kobayashi 2019 meta-analysis itself (captcha).
- **Feynman technique** (pick a concept → explain it in plain words as if to a beginner → find the gaps → go back to the source → simplify): I found **no controlled study of the "Feynman technique" as such** — only university advising pages and blogs (search results, not used as evidence). **[inferred]** It is best treated as a packaging of evidence-backed parts: free recall (retrieval), self-explanation, generation, and gap-finding against the source. It is worth building because its components work, not because the label is tested.

### 2.8 Metacognition and desirable difficulties
- **Performance ≠ learning:** conditions that make practice feel smooth (massing, blocking, rereading) boost *retrieval strength* now but not *storage strength*; spacing, interleaving, testing and generation feel harder and work better ("desirable difficulties"). Difficulties are only desirable if the learner can succeed at them [13].
- **Illusions of competence:** fluency (familiar = known), foresight bias (forgetting the answer won't be there on the test), hindsight bias (seeing the answer makes it feel known), stability bias (assuming memory won't decay) [14].
- **Delayed judgments of learning (JOLs)** made from a cue alone were far more accurate (gamma > .9) than immediate ones (gamma < .6) [14]. Students rarely self-test on their own and tend to read effort as a sign of poor learning [15].
- **Strategy:** have the app ask "how sure are you?" *before* revealing the answer, then show calibration over time; make the felt difficulty of spaced/interleaved practice explicit ("this feels harder because it works") [13, 14; inferred].

### 2.9 Exam prep planning (backward planning)
No single source gave a validated "backward planning" protocol; this is a synthesis **[inferred from 7, 8, 16, 4]**:
1. Fix the exam date and scope (units/topics).
2. Work backwards: last 1–2 days = light review of weakest items, no new material; 3–7 days out = full mixed practice exam(s) under time pressure (retrieval + interleaving + calibration check); before that = successive relearning cycles per unit, each unit first learned ≥ 2–3 weeks out where the course allows, with 2–3 relearning sessions spaced several days apart.
3. Convert into calendar tasks with estimates, so the load is visible in the weekly plan.

### 2.10 AI-generated flashcards and quizzes
- **Self-made beats premade.** Pan and colleagues (JARMAC, Dec 2023; six experiments with undergraduates): students who made their own flashcards did better in 5 of 6 experiments, typically ~10% (a letter grade), up to 25% in one; *paraphrasing* when creating cards was best, *copy-paste* was the only method with no significant advantage [17]. **[inferred]** AI cards that Samuel only clicks "accept" on are closer to premade cards; the app should make him rephrase or answer in his own words.
- **Quality of LLM questions:** a systematic review/network meta-analysis (15 studies, mostly health professions) found GPT-4 MCQs not significantly different from human ones on relevance, clarity and distractors, but Llama 2 was worse on clarity and distractors; certainty of evidence "very low"; recommends expert fact-checking, grounding in course material and piloting [32]. A small educator study found 7B models (Llama 2, Mistral) produced lower-quality MCQs than GPT-3.5, often citing "line 5 of the text" instead of the source sentence, and even with the source text injected, at least one question contradicted its source [33]. A hands-on comparison found local 7B–13B models degenerating into nonsense after a few cards, writing non-atomic questions, and struggling with raw scraped text; curating input to fix this took about as long as writing cards by hand [34].
- **Good-prompt principles** (Matuschak): focused (one detail), precise, consistent (same answer each time), tractable (answerable almost always), effortful (must be retrieved, not inferred); avoid yes/no, unordered lists, trivial cues, and memorising the shape of long copied questions [18]. These make good *automatic filters* for AI drafts.

---

## 3. Evidence: honest effect sizes, replication status, thin spots

| Technique | Best estimate | Evidence base | Replication / confidence | Thin spots |
|---|---|---|---|---|
| Practice testing vs restudy | **g = 0.51** (k = 195); all comparisons g = 0.61 fixed / 0.70 random; vs no activity g = 0.93 [4] | Adesope et al. 2017: 272 effects, 118 articles, N = 15,427 [4] | High. Classroom g = 0.67 ≈ lab 0.62 [4]. Classroom meta-analysis: **g = 0.499**, 222 studies, 48,478 students [5] | High heterogeneity (I² = .81) [4]; effect "decreases or even disappears as complexity of materials increases" (van Gog & Sweller 2015, cited in [15]); transfer to inference questions mixed [15]. Feedback not a significant moderator in [4] but is in [5]. |
| Retention interval moderator | g = 0.56 (<1 day), **0.82** (1–6 days), 0.69 (7–42 days) [4] | same | Testing pays off most after a delay; at 5 minutes, rereading can look better [6] | Few studies beyond ~6 weeks |
| Spacing | Benefit robust; optimal gap ≈ 20–40% of a 1-week delay, ≈ 5–10% of a 1-year delay [8] | Cepeda 2006: 839 assessments / 317 experiments / 184 articles [7]; Cepeda 2008: >1,350 people [8] | High for verbal/factual recall | Mostly verbal recall tasks; abstracts I opened give no single pooled d. Less evidence for complex problem solving. |
| Successive relearning | >10 percentage points on course exams; retained 24 days post-exam [16] | Several course studies (intro psych ×2, biopsych) [16] | Medium-high: consistent but few research groups, similar samples/materials [16] | Generalisability beyond undergrad psych content unclear; diminishing returns after ~3 sessions [16] |
| Interleaving | **g = 0.42** overall (238 effects, 59 studies); paintings g = 0.67, maths g = 0.34, **words g = −0.39**, expository texts n.s. [9] | Brunmair & Richter 2019 [9]; Rohrer et al. 2015 classroom maths: 72% vs 38%, **d = 1.05**, two-week delay, 140 grade-7 students [10] | Medium: strong in some domains, reversed in others | Moderated by similarity of categories; little university-level evidence in what I opened |
| Self-explanation | **g = 0.55** (64 studies, ~6,000) [11] | Bisra et al. 2018 [11] | Medium-high | Comparison conditions poorly described; time-on-task not always controlled [11] |
| Learning by teaching / creating materials | Creating teaching materials **g = 0.17** (CI 0.04–0.31) [12] | Ribosa & Duran 2022 via [12] | Low-medium; heterogeneous designs [12] | Kobayashi 2019 numbers not retrieved this run |
| Feynman technique | **No direct controlled evidence found** | — | — | Treated as a bundle of retrieval + self-explanation **[inferred]** |
| Delayed JOLs (metacognition) | gamma > .9 delayed vs < .6 immediate [14] | Review chapter [14] | High in lab | Calibration training transfer to real study behaviour less certain |
| Self-made vs premade flashcards | ~10% better test performance in 5/6 experiments; paraphrasing best, copy-paste no advantage [17] | Pan et al., JARMAC Dec 2023, 6 experiments [17] (via a news article; original not opened) | Medium (one research group) | Sample sizes not in the article I opened |
| FSRS vs SM-2 | FSRS-6 lower log loss than SM-2 for **99.6%** of users; FSRS-6 optimised vs default params better for 84.3% [20] | ~350M reviews, 9,999 Anki collections [20] | Medium: large data, but run by FSRS co-developer (conflict of interest), SM-2 needed an artificial interval→probability conversion, AUC low for all algorithms (~0.63 best shown) [20] | "Better prediction" ≠ proven better exam results; the commonly quoted "~30% fewer reviews for the same retention" is a claim repeated in [22], not a controlled trial |
| LLM-generated questions | GPT-4 ≈ human on relevance/clarity/distractors; Llama 2 worse [32]; 7B models weaker than GPT-3.5 [33] | 15 studies, mostly medicine [32]; 21 raters × 21 questions [33]; one-person blinded rating of 100 cards [34] | **Very low certainty** [32] | No published factuality numbers for Qwen3-4B/8B (the Qwen3 report gives none for these sizes) [35] |

**Overall honesty note [inferred]:** retrieval practice and spacing are among the best-replicated findings in educational psychology; the app-specific parts (FSRS superiority for learning outcomes, AI card quality from 4–8B models, gamified recall rewards) are much thinner and should be treated as things to *measure*, not assume.

---

## 4. Real applications: apps and open-source repos

| Project | What it does well | What it does badly / caveats | Licence & activity (as seen on page) |
|---|---|---|---|
| **Anki** — github.com/ankitects/anki [26, 27, 28] | Gold standard SRS; FSRS built in since 23.10 with on-device parameter optimisation [28]; huge ecosystem | Steep learning curve; card creation is all on the user; no link to tasks, calendar or exam dates; review debt piles up after exams [inferred] | Desktop **AGPL-3.0+**, AnkiDroid GPL-3.0, AnkiMobile paid, AnkiWeb proprietary [27]; 32.4k stars, ~12.6k commits [26]. AGPL means BearPlans should not copy Anki code unless it accepts AGPL obligations [inferred]. |
| **open-spaced-repetition/py-fsrs** [23] | Python FSRS scheduler (`pip install fsrs`), Card/Rating/ReviewLog/Scheduler API; `desired_retention` (default 0.9), learning/relearning steps, `maximum_interval`, fuzzing; optional optimizer (`compute_optimal_parameters`, `compute_optimal_retention`, `reschedule_card`) | Optimizer results may differ slightly from Anki's; no published release notes on the page | **MIT**; 544 stars, 124 commits [23]. Best fit for BearPlans' Python service [inferred]. |
| **open-spaced-repetition/ts-fsrs** [24] | TypeScript scheduler; supports FSRS-3/4.5/5/6/7, default FSRS-7; `preview` shows all four outcomes (good for showing "next due in…" under each button) | v6 needs Node ≥ 24; version mismatch risk vs py-fsrs (FSRS-6, 21 params) [inferred] | **MIT**; 899 stars, 503 commits [24] |
| **open-spaced-repetition/fsrs4anki** [25] | Original FSRS scheduler + optimizer for Anki; links to research notebooks and datasets | Now mostly superseded by Anki's built-in FSRS [28; inferred] | **MIT**; 4.2k stars [25] |
| **srs-benchmark (Expertium write-up)** [20] | Open benchmark of SRS algorithms on 10k users' Anki logs; metrics log loss, RMSE(bins), AUC | Author co-develops FSRS; SM-2 comparison not fully fair [20] | — |
| **obsidian-spaced-repetition** [29] | Flashcards *inside notes* (`Q::A`, multi-line `?`, cloze via `==highlight==`); also "review whole notes" queue; supports FSRS and SM-2 | Tied to Obsidian; 325 open issues [29] | **MIT**; ~2.6k stars, 868 commits [29]. Good model for "cards live next to notes" syntax. |
| **RemNote** [30] | Notes + flashcards in one place with context; uses FSRS (v6) and can switch back to SM-2; lists an "Exam Scheduler" and AI cards | Proprietary SaaS (data exportable per page); exam scheduler details not public [30] | Proprietary [30] |
| **Memdora** (research/commercial system) [31] | FSRS-6; 17 card interaction types; one-gesture generation from reading; shows FSRS retention estimate on each card (metacognition); "reward effort, not presence" | **No controlled user study**; rewards still tied to minutes/volume (5 min, 100 cards/day) which can be gamed; does not address loss of the generation effect [31] | Paper on arXiv [31] |
| SM-2 reference implementations [19] | Trivial to implement; still used widely | No probability model, no personalisation beyond EF [19, 20] | Algorithm description public [19] |

**Lessons for BearPlans [inferred from the table]:** (1) don't build a new scheduler — use py-fsrs; (2) the gap in all these tools is the *link to the rest of student life*: no SRS tool knows the exam date, the weekly plan, or the focus session that just ended; BearPlans already has all three; (3) "cards next to notes" (Obsidian/RemNote) is the right mental model for a second brain; (4) show predicted retention and calibration, not just counts.

---

## 5. Concrete ideas for BearPlans (developed in depth)

All of this section is **[inferred]** design unless a source is cited. It is written against what exists today (projects/tasks, weekly plan, `timer_sessions`, `trees_with_species`, `coin_ledger` with kinds `session_award`/`purchase`, `source_courses`/`source_assignments` from bCourses, Assistant with Apply/Undo cards, Ollama Qwen3 4B/8B).

### 5.1 The study layer: concepts
- **Course** = an existing `source_courses` row and/or a BearPlans project (the bCourses import already links `source_courses.project_id`).
- **Exam** = a dated event attached to a course (midterm, final, quiz) with a scope (topics). Can be created from a bCourses assignment whose title looks like "Midterm"/"Final" (proposed, user confirms — same review pattern as assignments today) or from a Google Calendar event.
- **Topic** = a unit inside a course (e.g., "CogSci 1 – Week 5: Memory"). Exams cover topics.
- **Source** = text Samuel studies from: his own notes, pasted lecture notes/transcripts, slide text. Split into **chunks** so every AI-drafted card can point to the exact passage it came from.
- **Card** = a retrieval prompt. Kinds: `qa` (question/answer), `cloze`, `explain` (self-explanation/Feynman prompt, self-graded against a model answer), `problem` (worked problem or "which method applies?" item, used for interleaving).
- **Review** = one retrieval attempt with a rating, optional pre-reveal confidence (JOL) and timing.
- **Recall check** = a short free-recall prompt right after a focus session (not a card; may *produce* cards).

### 5.2 Data model (SQLite, following BearPlans' existing conventions: 36-char text ids, ISO timestamps, `revision` columns)

```sql
-- 0028_study_layer.sql (sketch)
CREATE TABLE study_topics (
  id TEXT PRIMARY KEY CHECK (length(id)=36),
  project_id TEXT NOT NULL REFERENCES projects(id),
  course_id TEXT REFERENCES source_courses(course_id),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  ordinal INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE exams (
  id TEXT PRIMARY KEY CHECK (length(id)=36),
  project_id TEXT NOT NULL REFERENCES projects(id),
  course_id TEXT REFERENCES source_courses(course_id),
  source_assignment_id TEXT REFERENCES source_assignments(assignment_id),
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('quiz','midterm','final','other')),
  starts_at TEXT NOT NULL,                 -- UTC instant
  predicted_pct REAL,                      -- Samuel's own prediction before the exam (calibration)
  outcome_pct REAL,                        -- score entered afterwards (optional)
  outcome_recorded_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE exam_topics (exam_id TEXT REFERENCES exams(id) ON DELETE CASCADE,
                          topic_id TEXT REFERENCES study_topics(id) ON DELETE CASCADE,
                          PRIMARY KEY (exam_id, topic_id));

CREATE TABLE study_sources (
  id TEXT PRIMARY KEY CHECK (length(id)=36),
  topic_id TEXT REFERENCES study_topics(id),
  kind TEXT NOT NULL CHECK (kind IN ('own_notes','lecture_notes','transcript','slides','reading')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,                      -- stays local
  content_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE study_chunks (
  id TEXT PRIMARY KEY CHECK (length(id)=36),
  source_id TEXT NOT NULL REFERENCES study_sources(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL, heading TEXT, body TEXT NOT NULL
);

CREATE TABLE cards (
  id TEXT PRIMARY KEY CHECK (length(id)=36),
  topic_id TEXT NOT NULL REFERENCES study_topics(id),
  kind TEXT NOT NULL CHECK (kind IN ('qa','cloze','explain','problem')),
  prompt TEXT NOT NULL CHECK (length(prompt) BETWEEN 1 AND 1000),
  answer TEXT NOT NULL CHECK (length(answer) BETWEEN 1 AND 2000),
  source_chunk_id TEXT REFERENCES study_chunks(id),
  source_quote TEXT,                       -- verbatim span the card is grounded in
  origin TEXT NOT NULL CHECK (origin IN ('manual','post_focus','ai_draft')),
  edited_after_ai INTEGER NOT NULL DEFAULT 0 CHECK (edited_after_ai IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('draft','active','suspended','retired')),
  flagged_bad INTEGER NOT NULL DEFAULT 0,  -- "this card is wrong/unclear" during review
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE card_fsrs (                   -- mirrors py-fsrs Card state
  card_id TEXT PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('learning','review','relearning')),
  step INTEGER, stability REAL, difficulty REAL,
  due TEXT NOT NULL, last_review TEXT,
  reps INTEGER NOT NULL DEFAULT 0, lapses INTEGER NOT NULL DEFAULT 0,
  scheduler_version TEXT NOT NULL          -- e.g. 'py-fsrs x.y / FSRS-6'; pin it
);

CREATE TABLE review_sessions (
  id TEXT PRIMARY KEY CHECK (length(id)=36),
  mode TEXT NOT NULL CHECK (mode IN ('due','post_focus','exam_drill','practice_exam','cram')),
  timer_session_id TEXT REFERENCES timer_sessions(id),
  exam_id TEXT REFERENCES exams(id),
  started_at TEXT NOT NULL, ended_at TEXT
);

CREATE TABLE review_log (                  -- append-only, like the time audit trail
  id TEXT PRIMARY KEY CHECK (length(id)=36),
  card_id TEXT NOT NULL REFERENCES cards(id),
  review_session_id TEXT REFERENCES review_sessions(id),
  reviewed_at TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),   -- Again/Hard/Good/Easy
  confidence_pct INTEGER CHECK (confidence_pct BETWEEN 0 AND 100), -- asked BEFORE reveal
  response_ms INTEGER,
  was_due INTEGER NOT NULL CHECK (was_due IN (0,1)),
  r_predicted REAL,                        -- FSRS retrievability just before review
  stability_before REAL, difficulty_before REAL,
  elapsed_days REAL, scheduled_days REAL,
  scheduler_version TEXT NOT NULL
);

CREATE TABLE recall_checks (               -- free recall after a focus session
  id TEXT PRIMARY KEY CHECK (length(id)=36),
  timer_session_id TEXT NOT NULL REFERENCES timer_sessions(id),
  topic_id TEXT REFERENCES study_topics(id),
  text TEXT NOT NULL, created_at TEXT NOT NULL
);

CREATE TABLE scheduler_params (
  id TEXT PRIMARY KEY CHECK (length(id)=36),
  scope TEXT NOT NULL,                     -- 'global' or a project_id
  params_json TEXT NOT NULL, desired_retention REAL NOT NULL,
  fitted_at TEXT NOT NULL, n_reviews INTEGER NOT NULL, log_loss REAL
);

-- coin_ledger: widen kind CHECK to include 'recall_award' and add review_session_id
```

Design notes:
- `review_log` stores the *prediction* (`r_predicted`) at review time. That one column makes calibration of the scheduler, retention by interval bucket and parameter optimisation possible later without recomputation [inferred; FSRS optimisation needs review history, 23].
- Pin the FSRS version (`scheduler_version`): py-fsrs uses FSRS-6 (21 parameters) while ts-fsrs defaults to FSRS-7 [23, 24]. Run scheduling only in the Python service so the frontend never computes intervals [inferred].
- `origin` + `edited_after_ai` lets Samuel later compare retention of AI-drafted vs self-written cards (the Pan finding [17]).
- Courses ending: set cards to `suspended` or `retired` in bulk after a final so review debt does not follow him into the next semester (unless he marks a topic as "keep for later courses").

### 5.3 Scheduling logic: FSRS plus exam awareness
1. **Default:** py-fsrs `Scheduler(desired_retention=0.9, enable_fuzzing=True)` with default parameters [23]. Learning steps 1 min / 10 min within a session.
2. **Personalise later:** once a scope has enough history, run `compute_optimal_parameters` locally (optimizer extra) and store in `scheduler_params`; benchmark shows optimised beats default for ~84% of users [20, 23]. The threshold (e.g., ≥ 1,000 reviews) is an **[inferred]** guess to validate.
3. **Exam overlay [inferred, grounded in 8 and 16]:** FSRS optimises long-term retention, not a specific date. For cards in an exam's scope:
   - If a card's next `due` falls after the exam, insert one extra "pre-exam" review in the window E−3…E−1 days (logged normally so FSRS sees it; FSRS handles early reviews via R and same-day terms [21]).
   - In the final ~14 days, optionally raise desired retention for that scope to 0.95 (more reviews, higher predicted recall on exam day); show the extra daily load before he accepts.
   - Ensure every in-scope topic gets ≥ 3 spaced retrieval sessions before the exam (successive relearning criterion [16]); flag topics that cannot meet this ("Unit 6 only has 2 days left — prioritise it").
4. **Daily load cap:** max new cards/day and max reviews/day per course, with overflow shown honestly rather than silently dropped.

### 5.4 Backward exam planner (uses the existing Plan + Assistant Apply pattern)
When an exam is created, the Assistant (code does the date maths, the model only phrases) proposes a card set of plan items:
- **E−21…E−7:** "Learn Unit N cards (n new, ~m min)" spread across days, starting with the earliest units; `m` estimated from card count × his median seconds/card from `review_log` (fallback ~10–15 s per review card, ~30–60 s per new card — **[inferred]** defaults to replace with his data).
- **Every 3–5 days:** "Relearn Units 1–N (mixed)" sessions = interleaved review of due cards across topics (exclude `cloze` vocabulary-type cards from forced interleaving because interleaving hurt word learning, g = −0.39 [9]).
- **E−7 and E−3:** "Practice exam (timed, 50 min)" built from `problem`/`explain` cards and past exam questions he imports; predicted score asked *before* starting, actual score after → calibration.
- **E−1:** "Light review: weakest 20 cards" (lowest predicted R), no new cards.
Each item is a normal BearPlans task with estimate and planned date, so it shows up in Week view, publishes to Google Calendar, and can be timed. Nothing is created until he presses Apply (current Assistant pattern).

### 5.5 UI

**(a) Review session (new "Study" screen or a tab inside Track)**
- Queue header: "CogSci 1 — 23 due · Midterm in 9 days · predicted exam-day recall 78%".
- Card flow: prompt → *optional* confidence chip row (0/25/50/75/100% "will I get this?") **before** reveal → he types or says the answer in his head → Reveal → answer + source quote ("from Lecture 7 notes ¶3") → Again / Hard / Good / Easy, each showing the next interval (ts-fsrs `preview` or py-fsrs equivalent [24]).
- "Flag card" (wrong/unclear) and "Edit" always one tap away; Matuschak's point that keeping prompts you don't care about drains motivation [18] → "Retire" too.
- End screen: cards reviewed, recall rate on due cards, calibration gap for this session ("you were 15 points overconfident"), coins earned, tree progress.

**(b) Exam countdown (Today / Feed card)**
- Days left; **readiness** = mean FSRS-predicted R on exam day for in-scope active cards (computed: R(t_exam) from S and days until exam [21, 22]); **coverage** = % of in-scope topics with ≥ 1 active card and ≥ 3 spaced sessions; **calibration** last 7 days. Show readiness as a range and label it "model estimate", because FSRS AUC is modest [20].
- Buttons: "Review due now", "Plan backwards" (5.4).

**(c) Retrieval prompt after a focus session**
When a countdown on a task linked to a course/topic ends (`timer_sessions.outcome='completed'`):
1. **Brain-dump (60–90 s):** "Without looking, write the 3 most important ideas from what you just studied." Saved to `recall_checks` (free recall is retrieval practice [4, 6]).
2. **Compare:** show the source chunks he was studying (if any) side by side; he ticks what he missed (immediate feedback).
3. **Make 1–3 cards from it, in your own words** (self-generation/paraphrase beats premade/copy-paste [17]); the model may *suggest* a question, but he writes the answer.
4. **Quick due set:** 3–5 due cards from that topic.
Skippable, never blocking the forest/coin award for the focus session itself (so it doesn't feel like a toll).

**(d) Feynman / explain mode**
- Prompt: "Explain *working memory capacity* to a first-year student in ≤ 150 words." He writes it; then sees the source chunks and a model-generated list of *key terms from the source that his explanation does not mention* and *sentences that may conflict with the source* (hints, not grades). He then edits and can save a `explain` card. This uses the evidence-backed parts (self-explanation g = 0.55 [11], retrieval) while being honest that "Feynman technique" itself is untested.

**(e) Stats additions**
- Retention by interval bucket vs desired retention; calibration curve; reviews/day and minutes; AI-draft acceptance and edit rates; per-exam readiness vs actual score.

### 5.6 Local Qwen3 4B/8B for drafting questions — realistic design and limits

**What the models can plausibly do:** Qwen3-8B scores IFEval 83–85 and MMLU-Redux 79.5–87.5 (non-thinking/thinking); Qwen3-4B IFEval ~81–82, MMLU-Redux 77–84 [35]. Instruction-following is decent; the report lists a 128K context window but gives **no factuality/hallucination numbers for 4B/8B** [35]. Older 7–13B local models produced lower-quality, sometimes degenerate cards [33, 34]. **[inferred]** Expect Qwen3-8B to draft usable *simple* recall cards from clean text, poor cards from slides with fragments or maths, and occasional confident errors.

**Pipeline (all local, code-heavy, model-light) [inferred unless cited]:**
1. **Input:** Samuel pastes his notes / lecture text, or picks a note. Code cleans and chunks by headings (~500–1,000 words per chunk; long contexts degrade small models [34, 35]).
2. **Generation call (Qwen3-8B, Ollama structured output):** pass a JSON schema through Ollama's `format` field, also include the schema in the prompt, temperature 0 [36]. Schema per chunk: up to 5 items of `{kind: "qa"|"cloze", prompt, answer, source_quote, why_it_matters}`. Prompt rules from [18]: one fact per card, no yes/no, no lists longer than 3, answer ≤ 25 words, *only from the given text*, quote the exact supporting sentence.
3. **Code verification (no model):**
   - `source_quote` must be a near-verbatim substring of the chunk (normalised fuzzy match ≥ 0.9) → otherwise reject (catches invented support and "line 5" citations [33]).
   - Answer must share key content words with `source_quote` (overlap threshold) → otherwise flag.
   - Reject yes/no prompts, prompts > 200 chars, answers > 25 words, duplicates (similarity to existing cards in topic).
   - Detect degeneration (repeated characters/tokens) → drop the chunk's output [34].
4. **Optional second pass (Qwen3-4B or 8B, cheap):** "Given TEXT and CARD, is the answer fully supported by TEXT? yes/no/unsure" — a weak extra filter, never a guarantee [inferred].
5. **Draft inbox:** cards arrive as `status='draft'` with the source sentence highlighted. Actions: Accept, **Rewrite in my words** (default emphasis), Edit, Reject (with reason: wrong / trivial / not important / unclear). Nothing enters FSRS until accepted. Track acceptance and edit rates.
6. **"Generation-assist" mode (recommended default):** the model proposes *questions only*; Samuel writes the answers himself, then compares with the source. This keeps the generation/paraphrase benefit [17] and halves the hallucination surface (no model-written answers) [inferred].
7. **No-LLM baseline:** cloze from sentences he highlights (code only), as in Obsidian SR's `==highlight==` syntax [29].

**Realistic limits to state in the UI [inferred from 32–35]:** "Drafts can be wrong. Check every card against its source." Small models struggle with maths/LaTeX, diagrams, slides without sentences, and multi-step reasoning questions; they tend toward low-level fact recall (Bloom "remember"), so `explain`/`problem` cards should mainly be written by Samuel. Latency on a laptop will be seconds to minutes per chunk depending on hardware (not measured here). Thinking mode improves reasoning benchmarks [35] but is slower; test both for this task.

**Other good local-AI uses (lower risk than writing answers):** grading assistance for `explain` cards by listing missing source terms (5.5d); clustering cards into topics; turning a bCourses syllabus/assignment list into a proposed topic list and exam scope (user confirms); phrasing the backward plan.

### 5.7 Tying into timer, forest/coins and streaks (reward recall, not minutes)

Principles [inferred; Memdora warns presence-based rewards invite superficial engagement, 31]:
- **Never tie coins to the rating.** If "Good" earns more than "Again", he is paid to lie to the scheduler, which corrupts FSRS and calibration. Reward *doing due reviews honestly*, not *being right*.
- **Coins:** 1 coin per *due* card reviewed (cap e.g. 60/day), +10 bonus for clearing today's due queue for a course, +5 for a post-focus recall check. No coins for `cram` mode or re-reviewing non-due cards (prevents farming). New ledger kind `recall_award` with `review_session_id`.
- **Memory grove (forest extension):** each course gets a grove; a tree per topic whose size reflects *total stability* of its cards (how long memories last) and whose leaf colour reflects *today's mean predicted recall*. Overdue topics look thirsty but never die (consistent with today's no-penalty streak). This makes the reward *informational* (competence feedback) rather than controlling — the SDT-friendly kind [inferred].
- **Streak:** extend the existing daily streak so a day counts if he gets **1 h confirmed focus OR clears his due queue**; keep the no-penalty rule and allow a weekly "rest day" (avoid streak guilt).
- **Focus sessions remain the anchor:** a study-type countdown can end with the recall check (5.5c); the tree for that session matures as today, and a small extra "fruit" appears if he does the recall check.
- **Celebrate calibration:** a monthly badge for "well calibrated" (|confidence − recall| < 10 points) rewards honest self-assessment, the metacognitive skill the literature says students lack [14].

### 5.8 Minimal first version vs fuller version

**MVP (target ~1–2 weeks for one developer — [inferred])**
- Tables: `study_topics`, `cards`, `card_fsrs`, `review_log`, `review_sessions`, `exams`, `exam_topics`; widen `coin_ledger.kind`.
- Manual card creation (qa + cloze) per project/topic; py-fsrs with default parameters, desired retention 0.9.
- Review screen with optional pre-reveal confidence, flag/edit/retire.
- Exam entity with date and countdown card (days left, due count, cards due before exam).
- Post-focus brain-dump prompt + "make a card in your own words".
- Coins per due review (rating-agnostic); streak counts queue-cleared days.
- Stats: true retention on review cards, reviews/day, calibration curve.
- No LLM required.

**Version 2 (~2–4 weeks more)**
- Sources/chunks + AI draft inbox with verification (5.6), generation-assist mode.
- Exam overlay scheduling + backward planner producing Apply-able plan tasks.
- Interleaved "exam drill" and timed practice exam with predicted vs actual score.
- Feynman/explain mode with missing-term hints.
- Per-course FSRS parameter fitting; memory grove; bulk retire after the final.

**Version 3 / later**
- Semantic search linking cards to all notes (second-brain layer); importing/exporting Anki `.apkg` (file format only; avoid copying AGPL code [27]); post-exam "keep for later courses" decks; self-experiment dashboard (section 6).

---

## 6. How to measure that it works inside BearPlans

All metrics are computable from `review_log`, `exams`, `recall_checks`, `cards` and existing timer data **[inferred design]**.

### 6.1 Learning metrics
- **True retention:** share of *due, review-state* cards rated ≥ Hard (recalled), per week and per interval bucket (1–3 d, 4–10 d, 11–30 d, 30+ d). Target ≈ the desired retention (0.90). Much lower → intervals too long or cards bad; much higher → wasted reviews.
- **Scheduler calibration:** compare `r_predicted` vs actual recall in bins (RMSE-bins) and log loss — the same metrics as the open benchmark [20]. Re-fit parameters if calibration drifts.
- **Leech rate:** cards with ≥ 8 lapses (**[inferred]** threshold) → usually badly written cards; prompt rewrite.
- **Readiness vs outcome:** predicted exam-day recall for in-scope cards vs actual exam score (only a rough relation; exams test more than cards).

### 6.2 Metacognition metrics
- **Calibration bias:** mean(confidence) − mean(recall) on reviews where confidence was given; positive = overconfident.
- **Brier score** of confidence as a probability; **resolution** (gamma between confidence and recall) — the literature uses gamma for JOL accuracy [14].
- **Exam prediction error:** `predicted_pct` − `outcome_pct` per exam; expect it to shrink over the semester if the feature works.

### 6.3 Behaviour / workload metrics
- Reviews per day and minutes per day (from `response_ms` and session times); % of days due queue cleared; backlog size; study return days per week.
- AI drafts: acceptance rate, rewrite/edit rate, rejection reasons, and later `flagged_bad` rate of accepted AI cards vs manual cards.
- Retention of AI-accepted-unedited vs AI-edited vs self-written cards (tests the Pan effect [17] on his own data).

### 6.4 A self-experiment Samuel can run (within-subject, modelled on successive-relearning course studies [16])
1. **Unit of randomisation:** concepts (e.g., 40–60 key concepts per course for a midterm). BearPlans randomly assigns each concept to **A = BearPlans retrieval + spacing** or **B = his usual method** (rereading/notes) with similar time budget (tracked by the timer on separate tasks "Study A-set" / "Study B-set").
2. **Pre-register** in a BearPlans note: concept list, assignment (by code, with a seed), outcome = % correct on exam questions mapped to each concept, plus a **30-day post-exam self-quiz** (cards hidden until then) on all concepts.
3. **Analysis:** paired difference in % correct between A and B items; also calibration. **[inferred]** With ~40 items per arm, the standard error of a difference in proportions is around 10 points, so one exam cannot detect a 10-point effect reliably; pool across 2–3 exams/courses, or analyse at the item level with a mixed model (item and exam effects).
4. **Second mini-experiment:** within his cards, randomly mark half of AI drafts as "accept as is allowed" and half as "must rewrite in own words"; compare retention after 2–4 weeks.
5. **Ethics/self-care note:** never assign a whole exam's critical material to B; use it on lower-stakes quizzes or on a subset of concepts so his grades are not put at risk [inferred].

---

## 7. Risks and failure modes

1. **Review debt and burnout.** SRS queues grow; after exams, piles of due cards feel like guilt. Mitigate with daily caps, bulk retire/suspend after a course, visible load forecasts, "vacation mode" that shifts due dates [inferred].
2. **Corrupted ratings from incentives.** If rewards depend on correctness, he will rate "Good" too often, breaking FSRS and calibration. Keep rewards rating-agnostic (5.7) [inferred].
3. **Learning false facts from AI cards.** Small models hallucinate and mis-cite [32, 33, 34]; no Qwen3-4B/8B factuality data exists in the report [35]. Mitigate with grounding checks, draft inbox, flags, and generation-assist mode.
4. **Losing the generation effect.** Accepting premade AI cards gives less learning than writing/paraphrasing them [17]. Default to "rewrite in my words".
5. **Rote over understanding.** Cards favour isolated facts; testing benefits shrink for complex material and transfer is mixed [15]. Balance with `explain` and `problem` cards and practice exams.
6. **Misapplied interleaving.** Hurts word/vocabulary learning (g = −0.39) [9]; don't force-mix those.
7. **Overtrusting the scheduler's numbers.** FSRS discrimination is modest (AUC ~0.6) and the benchmark is run by its developers [20]; present readiness as an estimate.
8. **Card-writing time exceeds benefit.** Writing good prompts is hard and feedback on bad prompts arrives months later [18]. Start with few, high-value cards per lecture; show time spent creating vs reviewing.
9. **Cram-mode conflict.** Exam overlays and raised retention near exams can turn into cramming; keep them bounded and show long-term cost [8, inferred].
10. **Discouragement from honest metrics.** Seeing 60% recall or overconfidence can sting; frame as "this is what the test-yourself effect looks like" — desirable difficulty [13].
11. **Engineering risk.** New migrations on top of 27; FSRS version drift between py-fsrs (FSRS-6) and ts-fsrs (FSRS-7) [23, 24]; licence contamination if Anki (AGPL) code is copied [27]. Pin versions, keep scheduling server-side, use MIT libraries.
12. **Privacy/copyright.** Lecture notes and slides are course material; keeping them local is fine, but never sync them to third parties or publish generated decks [inferred]. All AI runs locally via Ollama (Ollama's cloud does not support structured outputs anyway [36]).

---

## 8. Sources (every URL opened; one-line note each)

1. https://www.psychologicalscience.org/news/releases/which-study-strategies-make-the-grade.html — APS press release on Dunlosky et al. 2013: practice testing and distributed practice rated highest; rereading/highlighting/summarisation low.
2. https://www.kent.edu/kent/news/success/all-study-strategies-not-created-equal-according-kent-state-researchers — Kent State release on the same review (high vs low utility techniques).
3. https://www.unb.ca/fredericton/cetl/services/teaching-tips/instructional-methods/effective-learning-techniques.html — UNB teaching page listing all 10 Dunlosky techniques with high/moderate/low ratings.
4. https://education.wsu.edu/documents/2018/01/rethinking-use-tests.pdf/ — Adesope, Trevisan & Sundararajan 2017 meta-analysis: g = 0.61/0.70 overall, 0.51 vs restudy, moderators (format, feedback, delay, setting).
5. https://www.pubmed.gov/33683913/ — Yang et al. 2021 classroom testing meta-analysis: g = 0.499, 222 studies, 48,478 students.
6. https://source.washu.edu/2006/03/repeated-testtaking-better-for-retention-than-repeated-studying/ — WashU news on Roediger & Karpicke 2006: 61% vs 40% at 1 week; 81% vs 75% at 5 min.
7. https://pubmed.ncbi.nlm.nih.gov/16719566/ — Cepeda et al. 2006 distributed-practice meta-analysis abstract (839 assessments; optimal gap grows with retention interval).
8. https://pubmed.ncbi.nlm.nih.gov/19076480/ — Cepeda et al. 2008 "temporal ridgeline": >1,350 people; optimal gap 20–40% of 1-week delay, 5–10% of 1-year delay.
9. https://pubmed.ncbi.nlm.nih.gov/31556629/ — Brunmair & Richter 2019 interleaving meta-analysis: g = 0.42; paintings 0.67, maths 0.34, words −0.39.
10. https://link.springer.com/article/10.3758/s13423-014-0588-3 — Rohrer et al. 2015 classroom interleaved maths: 72% vs 38%, d = 1.05.
11. https://www.bps.org.uk/research-digest/self-explanation-powerful-learning-technique-according-meta-analysis-64-studies — BPS digest of Bisra et al. 2018 self-explanation meta-analysis: g = 0.55, 64 studies.
12. https://www.frontiersin.org/articles/10.3389/fpsyg.2023.1095285/pdf — Kobayashi 2023 opinion piece on learning by teaching/creating materials; reports g = 0.17 (Ribosa & Duran 2022); no Feynman mention.
13. https://bjorklab.psych.ucla.edu/wp-content/uploads/sites/13/2016/04/EBjork_RBjork_2011.pdf — Bjork & Bjork 2011 "Making things hard on yourself, but in a good way": desirable difficulties, storage vs retrieval strength.
14. https://bjorklab.psych.ucla.edu/wp-content/uploads/sites/13/2016/07/RBjork_Dunlosky_Kornell_2012.pdf — Bjork, Dunlosky & Kornell review of self-regulated learning: illusions of competence, delayed-JOL accuracy (gamma > .9 vs < .6).
15. https://www.nature.com/articles/s44159-022-00089-1 — Carpenter et al. 2022 (Nature Reviews Psychology) on spacing and retrieval practice: underuse, boundary conditions (complexity, transfer).
16. https://journals.sagepub.com/doi/full/10.1177/09637214221100484 — Rawson & Dunlosky 2022 on successive relearning: >10 pts on course exams, retention 24 days post-exam.
17. https://tech.yahoo.com/general/articles/tech-tools-premade-flashcards-students-100004163.html — News article on Pan et al. (JARMAC, Dec 2023): self-made flashcards ~10% better; paraphrasing best, copy-paste no advantage.
18. https://andymatuschak.org/prompts/ — Matuschak "How to write good prompts": focused, precise, consistent, tractable, effortful; failure modes.
19. https://www.gwern.net/docs/www/www.supermemo.com/89c4aa4e8e1fada3b52b9f6ceccda5a327f56037.html — Archived SuperMemo description of the SM-2 algorithm (intervals, E-Factor formula).
20. https://expertium.github.io/Benchmark.html — Open SRS benchmark: ~350M reviews/10k users; FSRS-6 beats SM-2 for 99.6% of users on log loss; caveats and conflict of interest.
21. https://expertium.github.io/Algorithm.html — Explanation of the FSRS DSR model, power-law forgetting curve, stability/difficulty updates, same-day reviews.
22. https://borretti.me/article/implementing-fsrs-in-100-lines — FSRS implemented in ~100 lines; per-card state, formulas, pitfalls; repeats "~30% fewer reviews" claim.
23. https://github.com/open-spaced-repetition/py-fsrs — py-fsrs (MIT, 544 stars): Scheduler parameters, 21 FSRS-6 weights, optimizer functions.
24. https://github.com/open-spaced-repetition/ts-fsrs — ts-fsrs (MIT, 899 stars): FSRS-3…7 support, default FSRS-7, preview/review API, Node ≥ 24.
25. https://github.com/open-spaced-repetition/fsrs4anki — fsrs4anki (MIT, 4.2k stars): FSRS scheduler and optimizer for Anki.
26. https://github.com/ankitects/anki — Anki source repo: 32.4k stars, ~12.6k commits.
27. https://en.wikipedia.org/wiki/Anki_(software) — Anki licences (desktop AGPL-3.0+, AnkiDroid GPL-3.0, AnkiWeb proprietary), FSRS added in 23.10, SM-2 history.
28. https://docs.ankiweb.net/releases/changes/changes/23.10 — Anki 23.10 release notes: FSRS integrated, parameters computed in-app.
29. https://github.com/st3v3nmw/obsidian-spaced-repetition — Obsidian SR plugin (MIT, ~2.6k stars): cards inside notes, cloze syntax, note review, FSRS + SM-2.
30. https://www.remnote.com/feature/fsrs — RemNote FSRS page: notes-integrated cards, FSRS v6, exam scheduler and AI cards listed (proprietary).
31. https://arxiv.org/pdf/2607.25096 — Memdora paper: AI SRS with FSRS-6, 17 interaction types, effort-based rewards; no controlled study yet.
32. https://pmc.ncbi.nlm.nih.gov/articles/PMC12758716/ — Systematic review/network meta-analysis of LLM-generated MCQs (15 studies): GPT-4 ≈ human, Llama 2 worse, very low certainty.
33. https://arxiv.org/html/2506.04851v1 — Biancini et al. 2024: Llama 2/Mistral 7B vs GPT-3.5 MCQ generation, educator ratings, citation-by-position problem.
34. https://www.r-bloggers.com/2024/01/comparing-gpt-4-3-5-and-some-offline-local-llms-at-the-task-of-generating-flashcards-for-spaced-repetition-e-g-anki/ — Blinded comparison of GPT vs local 7–13B models for flashcards: degeneration, non-atomic cards.
35. https://arxiv.org/html/2505.09388v1 — Qwen3 Technical Report: Qwen3-4B/8B benchmarks (IFEval, MMLU-Redux, etc.), thinking modes; no small-model factuality data.
36. https://docs.ollama.com/capabilities/structured-outputs — Ollama structured outputs: JSON schema via `format`, include schema in prompt, temperature 0.

Local files read (not web sources): research/bearplans_summary.md, research/criteria.md, and BearPlans migrations in (repo root)/backend/storage/migrations (0001, 0002, 0006, 0010, 0016) to align table names (`timer_sessions`, `coin_ledger`, `source_courses`, `source_assignments`, `projects`).

Pages attempted but not usable (captcha or fetch error; not used as evidence): https://pubmed.ncbi.nlm.nih.gov/18578849/ (Kornell & Bjork 2008), https://www.scinapse.io/papers/2886178087 (Kobayashi 2019), https://bjorklab.psych.ucla.edu/wp-content/uploads/sites/13/2016/07/Kornell_Bjork_2008_PsychScience.pdf (robots error).
