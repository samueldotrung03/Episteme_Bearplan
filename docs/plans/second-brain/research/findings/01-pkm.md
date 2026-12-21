# 01: Personal knowledge management and "second brain" systems for BearPlans

Researched 2026-12-18. Topic: Building a Second Brain (CODE, PARA, progressive summarization), Zettelkasten and evergreen notes, GTD (capture, clarify, weekly review), linked notes and daily notes (Obsidian, Logseq and similar), and the cognitive science of external memory and offloading.

Method note: every source in section 8 was opened with a fetch tool. The search budget for this session ran out near the end, so a few planned checks (for example the original Storm & Stone 2015 paper and the full text of Masicampo & Baumeister 2011) could not be opened. Where I describe them from background knowledge, I say so. GitHub star counts come from the repository pages as fetched (some were cached copies from Sept-Nov 2026). The GitHub API was not available in this session.

---

## 1. Summary

1. The best-supported part of "second brain" practice is the small, boring core: write intentions down outside your head (reminders cut forgotten intentions from about 45% to about 5% in one lab study) and turn open goals into concrete plans (implementation intentions, 94 studies, d = 0.65).
2. The big, visible parts (PARA folders, Zettelkasten link graphs, progressive highlighting, daily notes) have essentially no controlled evidence. Support is practitioner experience, a 7-person interview study and single-author reports.
3. Several popular "science" claims are weak: the Google effect failed two replications, the Zeigarnik memory effect did not hold up in a 2025 meta-analysis (resuming interrupted tasks did), and "longhand beats laptop" failed replication.
4. Learning science warns that building linked notes is not studying: retrieval practice beat concept mapping by d = 1.0-1.5 (Karpicke & Blunt 2011), and generating material yourself beats reading it (generation effect d = 0.40). So AI should not write Samuel's notes for him, and notes should feed retrieval practice.
5. For BearPlans, the strongest next step is a capture inbox, a clarify flow, resume notes on the focus timer and a guided weekly review on top of End Week. These are cheap, measurable and fit Qwen3 4B/8B well. A full linked-notes editor is high cost with weak evidence. Indexing an existing Markdown or Obsidian folder is a cheaper path to "knowledge" features.

---

## 2. Core ideas and strategies

### 2.1 GTD (David Allen): capture, clarify, organize, reflect, engage
- **What it does:** The five steps (gettingthingsdone.com) are: **Capture** everything that has your attention into a collection tool. **Clarify** each item: is it actionable? If yes, define the next action, and the project if it needs more than one step. If no, it becomes trash, reference or someday/maybe. **Organize** reminders in the right places. **Reflect**: review and update the system often. **Engage**: choose what to do next from a trusted system.
- **Weekly Review** (official checklist PDF): *Get Clear* (collect loose papers, get the inbox to zero, empty your head), *Get Current* (review action lists, past and upcoming calendar, waiting-for list, project and outcome lists, checklists), *Get Creative* (review someday/maybe, "be creative and courageous").
- **Why it should work (theory):** Heylighen & Vidal (2008) justify GTD through distributed and extended cognition (working memory is small and recall unreliable, so offload to stable external stores), situated cognition and stigmergy (cues in the environment trigger action), cybernetic feedback (frequent review corrects errors better than long-range plans) and flow (clear next actions with fast feedback).
- **What BearPlans already has:** tasks, projects, a default "Inbox" project, weekly planning and End Week with carryover. **Missing:** a pre-task inbox for loose thoughts, a clarify step, a waiting-for list, a someday/maybe list, and a review that goes beyond freezing the week.

### 2.2 Building a Second Brain (Tiago Forte): CODE, PARA, progressive summarization
- **CODE** (Capture, Organize, Distill, Express): this is the book's well-known four-step framing. I could not confirm it from a page I opened, so treat this line as background knowledge. The idea is to keep what resonates, file it by where it will be used, compress it over time, and turn it into output.
- **PARA** (every.to introduction): **Projects** are "a series of tasks linked to a goal, with a deadline." **Areas** are "a sphere of activity with a standard to be maintained over time" (health, finances). **Resources** are topics of ongoing interest. **Archives** hold inactive items from the other three. Material is sorted by *actionability*, not by subject. Daily work looks at Projects, weekly reviews add Areas, monthly reviews add Resources. Finished projects move to Archives and can be reused.
- **Progressive summarization** (Forte Labs): Layer 0 is the source. Layer 1 is what you capture. Layer 2 bolds key passages. Layer 3 highlights the best of the bold. Layer 4 is an executive summary in your own words. The final step is a remix into new output. Key guidelines: *opportunistic compression* (summarize a little each time you revisit, never up front), use attention you are already spending, highlight sparingly, keep earlier layers. The stated goal is to make notes **discoverable** for a future self who has little patience.

### 2.3 Zettelkasten and evergreen notes (Luhmann, Matuschak)
- **Luhmann:** Bielefeld University's archive describes about 90,000 note slips written from 1951 to 1996, which it calls his "intellectual autobiography." His output was nearly 600 publications, including over 40 monographs. The archive is being transcribed and turned into a linked database. This is the existence proof that the PKM community cites. It is one unusual scholar, not evidence for everyone.
- **Evergreen notes** (Andy Matuschak's working notes): notes should be **atomic** (about one thing, captured as completely as possible; too broad hides ideas, too fragmented breaks connections), **concept-oriented**, **densely linked**, with titles that work "like APIs" (complete, positive sentences). Associative links are preferred over hierarchies, and tags are called an ineffective way to associate notes. "Knowledge work should accrete": understanding should build up over time.
- **Matuschak's own warnings** (important for BearPlans): "Note-writing practices are generally ineffective." They give weak feedback, people plateau, and no expert standard exists. "'Better note-taking' misses the point; what matters is 'better thinking'." Note-taking is an "attractive nuisance": visible, tangible, and it feels productive even when it is not. "Collecting material feels more useful than it usually is." Most texts are not worth detailed notes, and he suggests spaced repetition as a cheap way to keep a few key details.
- **Collector's fallacy** (Christian Tietze, zettelkasten.de): saving and bookmarking gives an immediate reward, so we keep doing it, but having a text on hand adds no knowledge. Remedies: take notes in your own words while reading, keep research, reading and assimilation cycles short, set time limits and track results.

### 2.4 Networked notes and daily notes (Obsidian, Logseq, Roam-style tools)
- Bidirectional links (`[[note]]`), backlinks panes, graph views, block references, and a **daily note** as the default landing place for each day's thoughts, tasks and links. Periodic Notes (an Obsidian plugin with 827k downloads) extends daily notes to weekly and monthly notes with templates.
- Tasks inside notes: obsidian-tasks adds due and scheduled dates, recurrence and query blocks across a vault. Dataview turns frontmatter and `Key:: Value` fields into a queryable database.
- AI layer: tools like Reor, Smart Connections and Khoj embed notes locally to show "related notes" and answer questions over them (retrieval-augmented generation).

### 2.5 Cognitive science of external memory (cognitive offloading)
- **Risko & Gilbert (2016, Trends in Cognitive Sciences):** offloading means using physical action to reduce mental demand, such as writing notes or setting reminders. People decide whether to offload from **metacognitive beliefs** (their confidence and how reliable they think the tool is), not only from actual demand. People offloaded about 40% of the time even with two items, when memory was already at ceiling. *Benefits:* intention offloading improves follow-through, and saving one list improved memory for the next list (saving-enhanced memory, Storm & Stone 2015, as reported in the review). *Costs:* lower memory for offloaded or photographed content, GPS weakening route memory, automation complacency, and internet search inflating people's sense of their own knowledge. The model predicts a self-reinforcing loop: relying on the tool lowers confidence, which drives more reliance.
- **Intention offloading review (Gilbert et al. 2022, Psychonomic Bulletin & Review):** reminders are "a highly effective strategy." In one study people forgot about 45% of intentions using memory alone versus about 5% with reminders. In the optimal-reminders task, accuracy was 50-60% unaided versus 90-100% with reminders. People **over-rely** on reminders compared with what is optimal, driven by underconfidence and effort avoidance. Feedback that raises confidence reduces over-reliance.
- **Plan making (Masicampo & Baumeister 2011, JPSP 101(4), 667-683):** the claim is that unfulfilled goals keep intruding on thought and hurt unrelated tasks, and that making a specific plan removes this interference. I could open only secondary descriptions (Psychology Today, a Wake Forest blurb), not the paper. From background knowledge, it reports several experiments using word accessibility, mind-wandering during reading and anagram performance. Treat the details as unverified here.
- **Implementation intentions (Gollwitzer & Sheeran 2006, via the NCI summary):** "If situation Y, then I will do Z" plans had a medium-to-large effect on goal attainment across 94 studies (d = 0.65). The effect was d = 0.61 for getting started and d = 0.77 for staying on track. Vague plans add little.

---

## 3. Evidence: what supports it, what contradicts it, and where it is thin

| Claim | Evidence | Strength | Notes |
|---|---|---|---|
| Writing intentions down (reminders) improves follow-through | Gilbert et al. 2022 review: about 45% forgotten vs about 5% with reminders; 50-60% vs 90-100% accuracy | **Strong, lab-based** | Large effects but mostly lab tasks. The link from the lab task to a real week of intentions was "numerically small." People over-use reminders. |
| Specific if-then plans help goal attainment | Gollwitzer & Sheeran 2006: 94 studies, d = 0.65 | **Strong (meta-analysis)** | Older meta-analysis, so effects may be inflated by publication bias (not assessed in the summary I read). Precision matters. |
| Planning frees the mind from unfinished goals | Masicampo & Baumeister 2011 | **Moderate, single paper** | I found no large replication. Baumeister's lab is associated with ego depletion, which failed replication. That says nothing directly about this paper, but it is a reason to test it on yourself. |
| Unfinished tasks stick in memory (Zeigarnik) | 2025 meta-analysis (59 publications) | **Contradicted for memory** | Ratio of interrupted to completed recall 0.99, so no reliable advantage (dz = 0.15 in the small subset that allowed it). **But** the Ovsiankina effect, resuming interrupted tasks, held at about 67% vs 50% chance. Design implication: a resume cue matters more than a "relief from intrusive memory" story. |
| GTD reduces stress and improves productivity | Heylighen & Vidal 2008 | **Theory only** | The authors state "there are as yet no empirical studies confirming these claims." They found 14 academic documents citing Allen and none tested the method. I found no RCT of GTD as a whole system. |
| "Google effect": we remember where information is, not what it is | Sparrow et al. 2011 | **Failed replication** | Camerer et al. 2018 (p = .26 and .45, same direction) and Hesselmann 2020 both failed. McGill OSS: the saving-and-folder results appeared in a 2021 UC Santa Cruz replication only after a practice run showed participants that saving was reliable. |
| Offloading has memory costs | Risko & Gilbert 2016 (photo-taking, GPS, search inflating confidence) | **Moderate, mixed** | Real for the offloaded content itself. The other side: saving-enhanced memory suggests offloading frees capacity for new material. Net effect depends on whether you need the content in your head (exams) or only access to it (logistics). |
| Taking and **reviewing** notes helps learning | Kobayashi 2005 meta-analysis (33 studies) | **Moderate** | Described as "substantial" overall effects (the numbers were not on the page I could open). Interventions such as providing frameworks or instructor notes add a modest, significant benefit, and lower-level students benefit more. |
| Longhand notes beat laptop notes | Mueller & Oppenheimer 2014 | **Failed replication** | Morehead, Dunlosky & Rawson 2019 found small, non-significant effects in a mini meta-analysis and called a verdict "premature." Urry et al. 2021 failed a direct replication, though word count did predict quiz scores. Do not design around handwriting. |
| Generating material yourself beats reading it | Bertsch et al. 2007 meta-analysis: 86 studies, 445 effect sizes, 17,711 participants, d = 0.40 | **Strong** | Effects are larger at delays over 1 day (d = 0.64) and for cued recall (d = 0.55). **Design implication:** AI-written summaries remove the generation benefit. |
| Building linked notes or maps produces deep learning | Karpicke & Blunt 2011 (Science) | **Contradicted as a study strategy** | Retrieval practice beat elaborative concept mapping: Exp. 1 d = 1.50 (n = 80). Exp. 2 d = 1.07 on short answers and d = 1.01 even on a concept-map test (n = 120; 84% of students did better with retrieval). Students wrongly predicted mapping would work better. A link graph is concept mapping by another name. |
| PARA, progressive summarization and Zettelkasten work | Forte, Matuschak, Tietze, Luhmann archive, Reck 2023 (single-author ASEE report), Ferreira et al. 2025 (7 interviews) | **Anecdote and qualitative only** | No controlled studies found. Ferreira et al.: retrieval strategy shapes how people organize. Folder plus search were most used and graph view was not a reported strategy. A weekly inbox routine appeared. Reck: "PKM systems must be individualized." |
| Better search replaces organization | Bergman et al. 2008 (two field studies) | **Contradicted** | People retrieved their own files by navigating folders in 56-68% of cases and searched in only 4-15%, even with better search engines. Better search did not reduce reliance on folders. This suggests keeping a simple structure (projects and areas) and using semantic search as a fallback, not the main path. |

**Bottom line on evidence:** The mechanisms underneath GTD have decent support: offloading intentions, concrete plans and resuming interrupted work. The "knowledge" half of a second brain (linking, highlighting, PARA) is mostly untested and conflicts with learning science when used as a way to study. For a student, notes should be a staging area for retrieval practice and for doing work, not the goal.

---

## 4. Real applications: apps and open-source repos

| Tool | What it does well | What it does badly / lessons | Link |
|---|---|---|---|
| **Obsidian + obsidian-tasks** (4.1k stars, MIT) | Tasks live inside notes, with due and scheduled dates, recurrence and query blocks that filter, group and sort. Toggling a task anywhere updates the source file. | Tasks are text with emoji metadata, which makes them fragile for a planner. Planning (weeks, time blocks, carryover) is weak compared with BearPlans. | github.com/obsidian-tasks-group/obsidian-tasks |
| **Dataview** (9.4k stars, MIT) | Turns frontmatter and inline `Key:: Value` fields into a SQL-like queryable database. | Power-user tool. JS queries run with full plugin access. 639 open issues. Lesson: users want structured queries over notes, and BearPlans already has structure in SQLite. | github.com/blacksmithgu/obsidian-dataview |
| **Periodic Notes** (827k downloads, MIT) | Daily, weekly and monthly notes from templates. | Last updated about five years ago, which shows how hard it is to maintain even a popular plugin. | community.obsidian.md/plugins/periodic-notes |
| **Logseq** (45.0k stars, AGPL-3.0) | Privacy-first, local-first outliner with journals, PDF annotation and tasks. Markdown or Org files. | The move to a database version is in beta with "data loss is possible" warnings. Lesson: moving from files to a DB is risky. BearPlans already starts from SQLite with careful migrations, which is a strength. | github.com/logseq/logseq |
| **Joplin** (56.9k stars) | Markdown notebooks and tags, end-to-end encrypted sync, web clipper extension, plugins. | A classic folder app with no real linking or AI. The web clipper is the feature to copy (BearPlans already has an extension). | github.com/laurent22/joplin |
| **Trilium (TriliumNext)** (38.6k stars, AGPL-3.0) | Deep tree hierarchy, **cloning** one note into several places, relation maps, attributes, scripting, self-hosted sync. | Complex. Cloning is a good answer to "a note belongs to a course *and* a project." | github.com/TriliumNext/Trilium |
| **Reor** (8.5k stars, AGPL-3.0) | Local AI notes: Ollama models, chunked embeddings in a vector DB, automatic related notes, RAG Q&A, semantic search. | **Archived on 7 March 2026, read-only.** A warning for a solo developer that a full local-AI notes app is a lot to sustain. Better to add a thin layer than a new editor. | github.com/reorproject/reor |
| **Smart Connections** (5.5k stars, source-available) | Ships a **local embedding model** with no API key, a related-notes view, semantic lookup, "private and offline by default." | Chat was split into separate and paid plugins. The related-notes sidebar is the part people value. | github.com/brianpetro/obsidian-smart-connections |
| **Khoj** (37.9k stars, AGPL-3.0) | Self-hostable "AI second brain": local models (llama3, qwen, gemma, mistral), semantic search over PDF, Markdown, Word and org files, an Obsidian client, scheduled automations. | Big server-style product. Shows demand for "ask my notes" and scheduled digests. | github.com/khoj-ai/khoj |
| **Qwen3-Embedding on Ollama** | 0.6B (639 MB, 32K context), 4B (2.5 GB) and 8B (4.7 GB) sizes. The 8B model ranked first on MTEB multilingual (70.58, June 2025). It covers over 100 languages, which matters for Vietnamese and English notes. | Embedding dimension for the smaller sizes is not stated on the page. The 0.6B model is the realistic laptop choice alongside a chat model. | ollama.com/library/qwen3-embedding |

Cross-cutting lessons (my inference from the above):
- Successful tools keep **plain, exportable data** (Markdown or SQLite) and grow a plugin ecosystem. Most "second brain" users already have Obsidian or Notion, so competing on the editor is a losing game for one developer.
- The AI features that survive are **related notes** and **search by meaning**, not autonomous agents.
- None of these tools ties notes to **measured focus time, weekly plans and deadlines**. BearPlans does. That is its differentiator: notes as context for doing and studying, not a separate library.

---

## 5. Concrete ideas for BearPlans

Design principles drawn from the evidence:
- **P1. Offload intentions, not understanding.** Capture, plans and resume cues should be quick and trusted (strong evidence). Course knowledge should flow toward retrieval practice, not just get filed (Karpicke & Blunt).
- **P2. AI suggests, Samuel generates.** Qwen may classify, propose links, draft questions and compute summaries of *facts*. It should not write evergreen notes or explanations for him (generation effect).
- **P3. Reward processing and use, never collecting.** No coins per note or per capture (collector's fallacy, Skinner-style saving loop).
- **P4. Code computes, the model phrases.** Follow BearPlans' existing rule ("dates parsed by code, not the model"). Counts, dates and lists come from SQL. The model only rewords and classifies, and every change goes through the existing Apply/Undo card.
- **P5. Fit the house style.** UUID TEXT keys (36 characters), `created_at`/`updated_at`/`revision`, CHECK constraints, immutable receipts with triggers (as in `closed_weeks` and `assistant_actions`).

### Feature A. Capture inbox and Clarify flow (GTD capture and clarify) — **highest priority**
- **What:** A global hotkey in the Electron shell (for example Ctrl/Cmd+Shift+Space) opens a one-line capture box over any app. The browser extension gets "Capture selection/page." Captures land in a raw **Inbox**, separate from the existing default "Inbox" project, which holds *tasks*. Captures are not yet decided.
- **Clarify screen** (new tab under Plan or Feed): one card at a time with buttons **Task** (choose project, optional date, estimate), **Note** (becomes a note, see Feature C), **Event**, **Someday/Maybe**, **Waiting for** (who, follow-up date), **Trash**, and **2-minute: do it now** (marks done and logs it).
- **Qwen's role (realistic):** a structured-output classification, `{kind: task|note|event|someday|waiting|trash, title, project_guess, date_text}`. Code parses `date_text`, as it does today. Accuracy expectation (my estimate, not measured): 4B is fine for task vs note with a few-shot prompt. Project guessing is better done by code (string match against project names and recent captures), with the model as tie-breaker. The suggestion pre-fills the card and Samuel taps once. Never auto-file.
- **Data model:**
  ```sql
  CREATE TABLE captures (
    id TEXT PRIMARY KEY CHECK (length(id)=36),
    text TEXT NOT NULL CHECK (length(trim(text))>0 AND length(text)<=4000),
    source TEXT NOT NULL CHECK (source IN ('hotkey','extension','assistant','mobile_import','manual')),
    source_url TEXT,
    captured_at TEXT NOT NULL,
    clarified_at TEXT,
    outcome TEXT CHECK (outcome IN ('task','note','event','someday','waiting','trash','done_now')),
    outcome_ref TEXT,            -- id of created task/note
    ai_suggestion_json TEXT CHECK (ai_suggestion_json IS NULL OR json_valid(ai_suggestion_json)),
    ai_suggestion_accepted INTEGER CHECK (ai_suggestion_accepted IN (0,1)),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
  );
  ALTER TABLE tasks ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','someday','waiting'));
  ALTER TABLE tasks ADD COLUMN waiting_on TEXT;     -- person/thing
  ```
- **Ties in:** Feed shows "Inbox: 7 to clarify." End Week warns if the inbox is not empty. The assistant gets a read tool ("what's in my inbox?") and an Apply action `clarify_capture`. bCourses imports already use a "review before it becomes a task" step, so Clarify generalizes a pattern Samuel already built.
- **Effort:** about 1-1.5 weeks for MVP (table, hotkey, Clarify UI, without the AI suggestion).

### Feature B. Resume notes and shutdown on the focus timer (Ovsiankina effect, plan making, intention offloading) — **highest priority, cheapest**
- **What:** When a countdown ends or is paused, a two-field prompt appears (skippable, about 15 seconds): "Where did you stop?" and "Next step when you return (if... then...)". Next time Samuel starts a timer on that task, the resume note shows at the top. An optional end-of-day **Shutdown** asks: "Anything still on your mind? Capture it," with one tap to Inbox, then "Shutdown complete."
- **Why:** Resuming interrupted tasks is the effect that survived the 2025 meta-analysis (about 67%). If-then next steps are implementation intentions (d = 0.65). Writing open loops down is the Masicampo & Baumeister mechanism (to be tested, see section 6).
- **Data:** `ALTER TABLE timer_sessions ADD COLUMN stop_note TEXT CHECK (length(stop_note)<=500); ADD COLUMN next_step TEXT CHECK (length(next_step)<=300);` plus `daily_shutdowns(date PK, completed_at, open_loops_captured INTEGER, mind_load_0_10 INTEGER)`.
- **Qwen:** none needed. Optionally, it can turn "next step" into a proposed subtask through an Apply card.
- **Gamification:** Do not pay coins for notes. Use informational feedback instead, for example "You resumed 9 of 11 tasks from your own note this week." A finished shutdown could add a small visual detail to the forest (lanterns at dusk) as a cosmetic, not a currency. This keeps it informational, not controlling (self-determination theory).
- **Effort:** 2-4 days.

### Feature C. Notes that live next to the work (a light evergreen and literature layer)
- **What:** A `notes` table with kinds `daily`, `literature` (from a source: lecture, reading, URL), `evergreen` (a claim in his own words), `project`, and `course`. Markdown body (raise the 2,000-character task-notes limit to about 50k for notes). `[[wikilinks]]` resolve to notes **and** to tasks, projects and courses (`[[task:...]]`, `[[CS 61B]]`). A backlinks pane on every task, project and course page shows the notes that mention it.
- **Daily note:** auto-generated per date with that day's planned tasks, finished sessions and resume notes (read-only, computed), plus a free text area. This joins "plan" and "think" on one screen, which Obsidian users rebuild by hand with Dataview.
- **Search:** SQLite **FTS5** (BM25 ranking) first. It needs no model and is instant.
- **Data model:**
  ```sql
  CREATE TABLE notes (
    id TEXT PRIMARY KEY CHECK (length(id)=36),
    kind TEXT NOT NULL CHECK (kind IN ('daily','literature','evergreen','project','course')),
    title TEXT NOT NULL CHECK (length(trim(title))>0 AND length(title)<=200),
    body TEXT NOT NULL DEFAULT '' CHECK (length(body)<=50000),
    summary TEXT CHECK (summary IS NULL OR length(summary)<=1000),   -- "layer 4", written by Samuel
    source_url TEXT, source_title TEXT,
    note_date TEXT,                         -- for daily notes, YYYY-MM-DD, unique where kind='daily'
    project_id TEXT REFERENCES projects(id),
    course_id TEXT,                         -- source_courses id (bCourses)
    area_id TEXT,                           -- see Feature E
    archived_at TEXT,
    last_opened_at TEXT, open_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
  );
  CREATE UNIQUE INDEX notes_one_daily ON notes(note_date) WHERE kind='daily';
  CREATE TABLE note_links (
    from_note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    to_type TEXT NOT NULL CHECK (to_type IN ('note','task','project','course','session')),
    to_id TEXT NOT NULL,
    origin TEXT NOT NULL CHECK (origin IN ('wikilink','ai_suggested_accepted','capture')),
    created_at TEXT NOT NULL,
    PRIMARY KEY (from_note_id, to_type, to_id)
  );
  CREATE VIRTUAL TABLE notes_fts USING fts5(title, body, summary, content='notes', content_rowid='rowid');
  ```
- **Alternative with much less effort (strongly worth considering):** **"Bring your own vault."** Instead of building an editor, BearPlans points at a local folder of Markdown files (an Obsidian vault). It indexes titles and headings into FTS5, lets a task or project link to a file path, shows "notes for this task" with an *Open in Obsidian* (`obsidian://`) button, and writes daily-note summaries as Markdown files Obsidian can read. This avoids the archived-Reor trap of maintaining an editor, keeps data portable, and plays to BearPlans' strength (planning and time). Effort is about 1 week, versus 3-5 weeks for a native notes editor with links and backlinks.

### Feature D. Guided Weekly Review (built onto End Week)
- **What:** End Week becomes a 10-15 minute wizard that follows Allen's checklist, using data BearPlans already has:
  1. **Get Clear:** inbox to zero (Feature A), and "empty your head" with a 2-minute free capture.
  2. **Get Current:** last week's planned vs done (from the frozen snapshot), estimate vs actual, focus by project, upcoming bCourses deadlines and Google Calendar events for the next 14 days, the waiting-for list, and **projects with no next action** (an active project with no open, dated task, found by SQL).
  3. **Get Creative:** review someday/maybe, pick one or two things to promote, and write a three-line reflection ("What worked? What got in the way? One change for next week.").
  4. Carryover (existing feature), then plan the new week.
- **Qwen's role:** code builds a JSON fact sheet (numbers, lists). Qwen3-8B writes a short, neutral paragraph *from that JSON only* ("You planned 31 tasks and finished 22; the CogSci reading slipped three weeks in a row") and suggests one or two if-then plans. Limits: an 8B model can still misstate numbers, so render the numbers from code in the UI and show the model text as "assistant's read." Keep the prompt under about 4k tokens. On a laptop, expect tens of seconds for generation (my estimate).
- **Data:**
  ```sql
  CREATE TABLE weekly_reviews (
    week_start TEXT PRIMARY KEY REFERENCES closed_weeks(week_start),
    started_at TEXT NOT NULL, completed_at TEXT,
    inbox_start INTEGER, inbox_end INTEGER,
    projects_without_next_action INTEGER,
    planned_count INTEGER, done_count INTEGER,
    reflection_json TEXT CHECK (reflection_json IS NULL OR json_valid(reflection_json)),
    ai_summary TEXT, duration_seconds INTEGER
  );  -- immutable after completed_at, via triggers, like closed_weeks
  ```
- **Gamification:** no streak penalty. Possibly a once-per-week cosmetic (a "season" ring on the forest view) to mark that the review happened, plus the informational feedback "12 reviews this semester." Avoid scaling coins with the review, since a big reward for reflection invites rushing through it.
- **Effort:** about 1-2 weeks, since most queries already exist in Stats and Plan.

### Feature E. PARA-lite: Areas above Projects, plus Archive
- Add `areas` (Academics, Career/job search, Health, Side projects, Personal) with `projects.area_id` and `projects.status IN ('active','archived')`. Resources are notes without an active project. Archive means archived projects and notes, hidden by default but searchable. This also fills the gap "no goals/values layer above projects" at the lightest level. Each area can carry a one-line **standard** ("Health: sleep 7h, gym 3x/week") that the weekly review shows.
- **Effort:** 2-4 days. Qwen is not needed.

### Feature F. Local semantic recall ("related" and "ask my notes")
- **Related sidebar:** embed notes, task titles and notes, and session stop-notes with `qwen3-embedding:0.6b` (639 MB). Store vectors in SQLite (a BLOB column, or the `sqlite-vec` extension; I did not verify sqlite-vec in this research). Show the top 5 related items with **"Link"** buttons, so links become `origin='ai_suggested_accepted'` only after a tap. Re-embed on save, using `content_hash` to skip unchanged text.
- **Ask my notes:** extend the existing read-only assistant with a retrieval tool. Hybrid search (FTS5 BM25 plus vector) picks the top 6-8 chunks, Qwen3-8B answers **with citations to note ids**, and the UI shows the cited snippets. If retrieval finds nothing above a threshold, answer "I couldn't find that in your notes" instead of generating.
- **Realistic limits:** 4B and 8B models summarize retrieved text acceptably but can blend sources and make up connections. They should not be trusted for "what's the main argument across 40 notes." Laptop memory: an 8B chat model plus the 0.6B embedder is feasible on 16 GB but slow on battery (my estimate). Bergman et al. suggest Samuel will mostly *navigate* (by project or course) and use search as a fallback, so do the structure first and semantic search second.
- **Data:** `note_chunks(id, owner_type, owner_id, chunk_ix, text, content_hash, model, dim, vector BLOB, embedded_at)`.
- **Effort:** about 2-3 weeks including hybrid search, citations and tests.

### Feature G. From notes to retrieval practice (bridge to the study topic)
- In literature and course notes, Samuel marks a line with `?` or a "Make a question" button. Qwen3 proposes two or three question/answer pairs from the selected text, and Samuel edits and accepts each one (the edit is the generation step). Cards go to the spaced-repetition system that the study-focused topic proposes. The note shows "4 questions, last recalled 3 days ago."
- **Why:** this turns the weakly supported part (notes) into the strongly supported part (retrieval practice, d = 1.0-1.5 vs concept mapping in Karpicke & Blunt). It also answers Matuschak's suggestion that spaced repetition is the cheap way to keep key details from reading.
- **Qwen limits:** question generation from a paragraph is a good fit for 4B/8B with structured output. Answer accuracy must come from the source text, so show the source sentence beside each card.

### Feature H. Progressive summarization, done opportunistically
- On reopening a note for the third time (from `open_count`), show a gentle "Add a 1-2 line summary in your own words?" field. This is Layer 4, written by Samuel. Bold and highlight are just Markdown. Qwen can *critique* a summary ("this misses X from the note") rather than write it. Effort: 1-2 days on top of Feature C.

### Minimal first version vs fuller version
| | Minimal (about 2-3 weeks total) | Fuller (about 2-3 additional months, phased) |
|---|---|---|
| Capture | Hotkey and extension capture, Inbox count on Feed, Clarify screen with buttons | Qwen classification pre-fill, waiting-for follow-up reminders, voice capture via local Whisper (not researched here) |
| Timer link | Stop note and next step on sessions, resume card, optional daily shutdown with a mind-load rating | Next step becomes a proposed subtask; resume stats in Stats |
| Review | End Week wizard: Get Clear, Get Current (SQL facts), Get Creative, reflection | Qwen weekly paragraph from JSON facts; area standards; monthly review of Resources and Archive |
| Structure | Areas and archived projects (PARA-lite), task status someday/waiting | Note cloning across course and project (Trilium-style) |
| Knowledge | **Option 1:** "bring your own vault" index plus links from tasks to files. **Option 2:** native `notes` with FTS5 and wikilinks to tasks and projects | Daily notes, backlinks pane, related sidebar with Qwen3-Embedding, ask-my-notes with citations, notes-to-questions bridge, Markdown export |
| Gamification | Informational feedback only (resume rate, reviews done) | Cosmetic forest details for review and shutdown; never per-note coins |

---

## 6. How to measure it works inside BearPlans

### 6.1 Instrumentation (log once, use everywhere)
Add an append-only `pkm_events(id, event, entity_type, entity_id, at, meta_json)` table with events such as `capture_created`, `capture_clarified`, `resume_note_shown`, `resume_note_used`, `review_started`, `review_completed`, `note_opened`, `note_linked`, `search_run`, `search_result_opened`, `question_created`. Everything below can be computed from this table and existing tables.

### 6.2 Metrics
| Metric | Definition | Target / reading |
|---|---|---|
| **Inbox latency** | Median hours from `captured_at` to `clarified_at` | Under 48 h means the inbox is trusted. Rising latency is an early sign of abandonment. |
| **Inbox at week end** | Unclarified captures when End Week runs | Close to 0 |
| **Capture yield** | Share of captures becoming tasks that get completed within 30 days | Shows whether capture feeds action or only collection |
| **Weekly review completion** | Reviews completed divided by weeks, and median duration | At least 80% of weeks, 10-20 minutes |
| **Projects without next action** | Count per week (from the review) | Trending down |
| **Planned-vs-done ratio** | Done divided by planned per week (existing snapshot) | Compare before and after; expect a more *realistic* plan, not necessarily more tasks |
| **Carryover churn** | Tasks carried over three or more weeks in a row | Should fall (those tasks get clarified, delegated or dropped) |
| **Resume use rate** | Sessions started on a task with a resume note, divided by all such sessions where the note was shown and not dismissed | Higher means the cue is useful |
| **Note reuse (accretion vs collection)** | Share of notes opened, linked or turned into questions at least 7 days after creation | Under 20% suggests collector's fallacy; aim for 30% or more (thresholds are my judgment, not from research) |
| **Notes to output** | Share of notes linked to a completed task or project, or with at least 1 question | Measures "Express" |
| **Retrieval success** | `search_result_opened` within 30 s of `search_run`, plus an optional "Found it?" thumbs up or down | Over 70% found |
| **Mind load (self-report)** | Daily shutdown 0-10: "How much unfinished stuff is on your mind?" Weekly: PSS-4 perceived stress (4 items) | Lower in capture-and-review phases |

### 6.3 A self-experiment Samuel can run (single-case design)
**Experiment 1: does capture plus review reduce mental load and improve follow-through?** An **ABAB reversal design** over 8 weeks of a normal semester (not finals week), each phase 2 weeks.
- **A (baseline):** the current BearPlans. The capture hotkey is hidden (a feature flag), the review wizard is off, End Week works as today. Still log the daily mind-load rating (a one-question prompt at a fixed time).
- **B (intervention):** capture, clarify, resume notes, shutdown and weekly review all on.
- **Outcomes:** daily mind-load (primary), planned-vs-done ratio, carryover churn, focus minutes per day, and optionally sleep-onset self-report.
- **Analysis:** plot daily values by phase. Look for level changes at each A-to-B switch that reverse at B-to-A (the reversal is what makes a single-case design convincing). Report a simple effect: mean of B days minus mean of A days divided by the A-day standard deviation, plus a nonoverlap measure (the share of B days better than every A day). Write the plan and the hypotheses into a note *before* starting, to reduce motivated reading.
- **Confounds:** exam weeks, novelty and expectancy (he built it and wants it to work). Mitigations: avoid finals, keep the same week structure, and rely on behavioural metrics (carryover, planned-vs-done) more than the self-report.

**Experiment 2: notes vs notes plus retrieval** (a small replication of Karpicke & Blunt on himself). For two comparable lecture units in one course, unit X is studied by writing and linking notes (Feature C only). Unit Y is studied with notes plus five to ten self-generated questions (Feature G), with the same total minutes (timed with the BearPlans timer). One week later, take a closed-book quiz of about 10 questions per unit, written in advance or taken from course practice problems. Repeat with the conditions swapped for the next pair of units. Expectation from the literature: the retrieval units score higher. If they do not for Samuel, that is useful personal data.

**Experiment 3 (quick, 2 weeks): do resume notes help?** Alternate days: on odd days the resume card shows, on even days it is hidden. Compare the self-rated "how fast did I get back into it?" (1-5) asked 5 minutes into each session, and whether the session's task was completed by its deadline.

---

## 7. Risks and failure modes

1. **Collector's fallacy:** saving feels like learning. BearPlans could become a pile of captures and notes. *Mitigation:* reward clarifying and using, never saving. Track note reuse. Inbox items auto-surface for review after 14 days with a "still relevant?" prompt.
2. **Productivity procrastination / "attractive nuisance":** Matuschak warns note-taking feels productive even when it is not. Building the system can replace studying, both for Samuel as a user and as a developer during finals. *Mitigation:* time-box reviews (show elapsed time), keep notes one click from tasks, and measure outcomes (section 6), not note counts.
3. **Maintenance burden and abandonment:** PKM systems commonly fail when upkeep exceeds payoff. Ferreira et al. found ongoing reorganization and confusion after splitting vaults. *Mitigation:* few structures (areas, projects, inbox) and no mandatory tagging. The weekly review is the only ritual.
4. **Over-offloading and lower confidence:** people over-use reminders out of underconfidence (Gilbert et al.), and offloaded content is remembered less (Risko & Gilbert). For exams, offloading course knowledge is the wrong move. *Mitigation:* separate "logistics" (offload freely) from "knowledge I must hold" (retrieval practice). Show recall successes to build calibrated confidence.
5. **AI does the thinking:** auto-summaries and auto-notes skip the generation effect (d = 0.40) and invite automation complacency. *Mitigation:* AI suggests, Samuel writes. Use critique instead of draft.
6. **Hallucinated recall:** an 8B RAG answer can confidently misattribute. *Mitigation:* citations required, retrieved snippets shown, refuse when retrieval is empty, and numbers always from code.
7. **Scope creep for one developer:** a native editor with links, backlinks and embeddings is a second product (Reor, a whole app for this, is now archived). *Mitigation:* ship A, B, D and E first, choose "bring your own vault" before a native editor, and add semantic search only if section 6 shows retrieval problems.
8. **Gamification backfire:** coins for captures or notes cause spam and gaming. Streaks on reviews cause guilt. *Mitigation:* informational, cosmetic, non-scaling feedback, with no penalties (consistent with the existing no-penalty streak).
9. **Weak evidence oversold:** GTD, PARA and Zettelkasten have no RCTs, and Zeigarnik-memory and Google-effect claims failed. *Mitigation:* present features as tools to test (section 6), not as science-backed guarantees.
10. **Privacy edge cases:** everything stays local, which is good. But embedding the job-application profile or saved answers into a general index could surface them in unrelated answers. *Mitigation:* exclude those tables from the semantic index by default, and keep a per-source index toggle.
11. **Lock-in:** if notes live only in BearPlans' SQLite, they are harder to reuse. *Mitigation:* Markdown export and import, or the vault-first design.

---

## 8. Sources (all opened during this research)

1. https://discovery-pp.ucl.ac.uk/id/eprint/1508770/1/gilbert_TiCS_OFFLOADING_RPS.pdf — Risko & Gilbert (2016), "Cognitive Offloading," Trends in Cognitive Sciences (accepted manuscript): definition, metacognitive model, costs and benefits.
2. https://pmc.ncbi.nlm.nih.gov/articles/PMC9971128 — Gilbert et al. (2022), "Outsourcing Memory to External Tools: A Review of 'Intention Offloading'," Psychonomic Bulletin & Review: 45% vs 5% forgetting, over-reliance bias.
3. https://forrt.org/flora-replication-atlas/doi/10.1126/science.1207745/ — FLoRA atlas: Sparrow et al. (2011) Google effect, two failed replications (Camerer 2018, Hesselmann 2020).
4. https://www.mcgill.ca/oss/article/critical-thinking-technology/digital-amnesia-has-been-exaggerated — McGill Office for Science and Society: digital amnesia overstated, replication context, the 2021 saving replication needed a practice run.
5. https://web-archive.southampton.ac.uk/cogprints.org/6289/1/Heylighen-Vidal-GTD-Science.pdf — Heylighen & Vidal (2008), "Getting Things Done: The Science behind Stress-Free Productivity": theory, no empirical test.
6. https://link.springer.com/content/pdf/10.1007%2Fs10648-019-09468-2.pdf — Morehead, Dunlosky & Rawson (2019), replication of Mueller & Oppenheimer: no consistent longhand advantage.
7. https://forrt.org/flora-replication-atlas/doi/10.1177/0956797614524581/ — FLoRA atlas: Mueller & Oppenheimer (2014) replications (Morehead 2019 mixed, Urry 2021 failed).
8. https://mcdaniel97.github.io/Publications/Bertsch%20et%20al.%202007.pdf — Bertsch et al. (2007), generation effect meta-analysis: 86 studies, d = 0.40, larger at long delays.
9. https://www.kog.psy.unibe.ch/e48276/e1785865/s41599-025-05000-w1_ger.pdf — "Interruption, recall and resumption: a meta-analysis of the Zeigarnik and Ovsiankina effects" (Humanities & Social Sciences Communications, 2025; hosted by the University of Bern): no Zeigarnik memory advantage, about 67% resumption.
10. https://www.psychologytoday.com/us/blog/dont-delay/201111/the-power-of-a-plan — Psychology Today summary of Masicampo & Baumeister (2011): plan making frees cognitive resources (secondary source).
11. https://mentoring.opcd.wfu.edu/?p=2678 — Wake Forest blurb on Masicampo's JPSP "Consider it done" paper (secondary, minimal detail).
12. https://supp.apa.org/psycarticles/supplemental/a0024192/a0024192_supp.html — APA supplemental page for Masicampo & Baumeister (2011): confirms citation JPSP 101(4), 667-683, no study details.
13. https://www.bates.edu/research/files/2018/07/science.1199327.full_.pdf — Karpicke & Blunt (2011), Science: retrieval practice beats concept mapping (d = 1.0-1.5), students mispredict.
14. https://informahealthcare.com/doi/full/10.1080/01443410500342070 — Kobayashi (2005), note-taking and reviewing meta-analysis abstract: 33 studies, interventions help modestly.
15. https://cris.openu.ac.il/en/publications/improved-search-engines-and-navigation-preference-in-personal-inf-2/ — Bergman et al. (2008), ACM TOIS: people navigate folders (56-68%) far more than they search (4-15%).
16. https://cancercontrol.cancer.gov/brp/research/constructs/implementation-intentions — NCI summary of implementation intentions and Gollwitzer & Sheeran (2006): 94 studies, d = 0.65.
17. https://fortelabs.com/blog/progressive-summarization-a-practical-technique-for-designing-discoverable-notes/ — Forte: progressive summarization layers and guidelines.
18. https://every.to/praxis/para-an-introduction-827085 — Forte: PARA definitions, organizing by actionability.
19. https://notes.andymatuschak.org/zNUaiGAXp21eorsER1Jm9yU — Matuschak: "Evergreen notes should be atomic."
20. https://notes.andymatuschak.org/%C2%A7Note-writing%5Fsystems — Matuschak: index of note-writing claims (accretion, densely linked, tags ineffective).
21. https://notes.andymatuschak.org/zQm6XAB3XXrXLHzF7gahpJ2 — Matuschak: "Collecting material feels more useful than it usually is."
22. https://notes.andymatuschak.org/zDfV5GX8kKScLkE8Dq1rFUk — Matuschak: "Note-writing practices are generally ineffective" (weak feedback).
23. https://notes.andymatuschak.org/zAf4oNSV9qB38ncSvYEZGAb — Matuschak: "'Better note-taking' misses the point; what matters is 'better thinking'" (attractive nuisance).
24. https://www.zettelkasten.de/posts/collectors-fallacy — Christian Tietze: the collector's fallacy and remedies.
25. https://www.uni-bielefeld.de/fakultaeten/soziologie/forschung/luhmann-archiv/ — Bielefeld University Luhmann archive: about 90,000 slips (1951-1996), nearly 600 publications.
26. https://gettingthingsdone.com/five-steps/ — David Allen Company: the five steps of GTD.
27. https://gettingthingsdone.com/wp-content/uploads/2014/10/Weekly_Review_Checklist.pdf — Official GTD Weekly Review checklist (Get Clear, Get Current, Get Creative).
28. https://github.com/obsidian-tasks-group/obsidian-tasks — Obsidian Tasks plugin: 4.1k stars, MIT, recurrence, dates, queries.
29. https://github.com/blacksmithgu/obsidian-dataview — Dataview: 9.4k stars, MIT, metadata query language.
30. https://community.obsidian.md/plugins/periodic-notes — Periodic Notes plugin: 827k downloads, last updated about 5 years ago.
31. https://github.com/logseq/logseq — Logseq: 45.0k stars, AGPL-3.0, local-first, DB version in beta with data-loss warning.
32. https://github.com/laurent22/joplin — Joplin: 56.9k stars, Markdown, E2EE sync, web clipper.
33. https://github.com/TriliumNext/Trilium — Trilium: 38.6k stars, AGPL-3.0, note cloning, relation maps, scripting.
34. https://github.com/reorproject/reor — Reor: 8.5k stars, local AI notes via Ollama, archived 7 March 2026.
35. https://github.com/brianpetro/obsidian-smart-connections — Smart Connections: 5.5k stars, local embeddings, related-notes view.
36. https://github.com/khoj-ai/khoj — Khoj: 37.9k stars, AGPL-3.0, self-hosted AI second brain with local models.
37. https://arxiv.org/abs/2509.20187v1 — Ferreira et al. (2025), "How People Manage Knowledge in their 'Second Brains'" (abstract).
38. https://www.arxiv.org/pdf/2509.20187 — Same paper, full text: 7 Obsidian users; folders and search dominate; weekly inbox routine.
39. https://nemo.asee.org/public/conferences/327/papers/38464/download — Reck (2023), ASEE: single-author experience report on an academic PKM system (no empirical data).
40. https://ollama.com/library/qwen3-embedding — Ollama Qwen3-Embedding: 0.6B, 4B and 8B sizes, context lengths, MTEB claim, over 100 languages.

Also read (local, not web): `research/bearplans_summary.md`, `research/criteria.md`, and BearPlans migrations in `(repo root)/backend/storage/migrations/` (0001, 0002, 0005, 0014, 0024) to match the schema style (UUID text keys, revision columns, immutable receipt triggers, the existing default "Inbox" project).
