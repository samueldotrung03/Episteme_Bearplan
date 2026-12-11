// Fictional sample data shaped like the live app's plan, events and streak. Nothing is saved.

export const TODAY = "2026-12-10"; // a Thursday
export const WEEK_START = "2026-12-07"; // Monday
export const WEEK_END = "2026-12-13";

export type Task = {
  id: string;
  title: string;
  course: string;
  plannedDate?: string;
  deadline?: string;
  done: boolean;
  /** Minutes the student expects it to take; Track counts down from this. */
  estimateMin?: number;
  /** A step of a larger task. */
  parentId?: string;
  /** A larger task made of steps: done when every step is done, never planned itself. */
  hasSteps?: boolean;
  /** The day it was checked off, kept so a late finish still counts as a missed deadline. Sample tasks have none and count as on time. */
  doneOn?: string;
};

export const DEFAULT_ESTIMATE_MIN = 25;

export type CalendarEvent = { id: string; time: string; title: string };

export type StreakDay = { date: string; qualified: boolean };

export const SAMPLE_TASKS: Task[] = [
  { id: "t1", title: "Problem set 6, questions 1 to 4", course: "Linear Algebra", plannedDate: TODAY, deadline: TODAY, done: false, estimateMin: 50 },
  { id: "t2", title: "Draft the essay outline", course: "Writing Seminar", plannedDate: TODAY, deadline: "2026-12-11", done: false, estimateMin: 40 },
  { id: "t3", title: "Read the chapter 6 notes", course: "Intro Psychology", plannedDate: TODAY, done: false, estimateMin: 30 },
  { id: "t4", title: "Email my lab partner", course: "Biology Lab", plannedDate: TODAY, done: false, estimateMin: 10 },
  { id: "t5", title: "Review the lecture slides", course: "Linear Algebra", plannedDate: TODAY, done: true, estimateMin: 25 },
  { id: "e1", title: "Lab report figures", course: "Biology Lab", plannedDate: "2026-12-08", deadline: "2026-12-12", done: false, estimateMin: 45 },
  { id: "e2", title: "Vocabulary review, unit 5", course: "Spanish 2", plannedDate: "2026-12-07", done: false, estimateMin: 20 },
  { id: "r1", title: "Reading response 4", course: "Intro Psychology", deadline: "2026-12-09", done: false, estimateMin: 30 },
  // The rest of the week, for the Week view.
  { id: "w1", title: "Lecture 21 notes", course: "Linear Algebra", plannedDate: "2026-12-07", done: true, estimateMin: 30 },
  { id: "w2", title: "Lab safety quiz", course: "Biology Lab", plannedDate: "2026-12-08", done: true, estimateMin: 15 },
  { id: "w3", title: "Peer review two drafts", course: "Writing Seminar", plannedDate: "2026-12-09", done: true, estimateMin: 40 },
  { id: "w4", title: "Study for the Spanish quiz", course: "Spanish 2", plannedDate: "2026-12-11", done: false, estimateMin: 45 },
  // Finished last week, for Done grouped by planned week.
  { id: "p1", title: "Problem set 5", course: "Linear Algebra", plannedDate: "2026-12-03", deadline: "2026-12-04", done: true, estimateMin: 50 },
  { id: "p2", title: "Essay topic proposal", course: "Writing Seminar", plannedDate: "2026-12-02", done: true, estimateMin: 30 },
  { id: "p3", title: "Lab 4 pre-lab questions", course: "Biology Lab", plannedDate: "2026-12-04", done: true, estimateMin: 20 },
  // Left unfinished last week, which is still open: End Week and carryover start from these.
  { id: "p4", title: "Reading response 3", course: "Intro Psychology", plannedDate: "2026-12-01", done: false, estimateMin: 30 },
  { id: "p5", title: "Conjugation drills, unit 4", course: "Spanish 2", plannedDate: "2026-12-05", done: false, estimateMin: 25 },
  // A larger task made of steps.
  { id: "f0", title: "Final project plan", course: "Intro Psychology", deadline: "2026-12-18", done: false, hasSteps: true },
  { id: "f1", title: "Pick a topic", course: "Intro Psychology", parentId: "f0", plannedDate: "2026-12-09", done: true, estimateMin: 20 },
  { id: "f2", title: "Find five sources", course: "Intro Psychology", parentId: "f0", plannedDate: "2026-12-11", done: false, estimateMin: 45 },
  {
    id: "w5",
    title: "Start the final project plan, with a list of sources, a timeline and questions for office hours",
    course: "Intro Psychology",
    parentId: "f0",
    plannedDate: "2026-12-12",
    done: false,
    estimateMin: 60,
  },
  { id: "f3", title: "Send questions before office hours", course: "Intro Psychology", parentId: "f0", done: false, estimateMin: 15 },
];

/** Steps of a larger task, in plan order. */
export const stepsOf = (tasks: Task[], id: string) => tasks.filter((task) => task.parentId === id);

/** A larger task is done exactly when all of its steps are. */
export function withParents(tasks: Task[]): Task[] {
  return tasks.map((task) => {
    if (!task.hasSteps) return task;
    const steps = stepsOf(tasks, task.id);
    return steps.length ? { ...task, done: steps.every((step) => step.done) } : task;
  });
}

/** What a sample sync brings in. */
export const SYNCED_TASK: Task = { id: "s1", title: "Quiz 7 practice", course: "Linear Algebra", deadline: "2026-12-13", done: false, estimateMin: 30 };

export const SAMPLE_EVENTS: CalendarEvent[] = [
  { id: "v1", time: "9:30", title: "Linear Algebra lecture" },
  { id: "v2", time: "13:00", title: "Study group at the library" },
  { id: "v3", time: "16:00", title: "Office hours, Writing Seminar" },
];

export const STREAK_DAYS: StreakDay[] = [
  { date: "2026-12-04", qualified: false },
  { date: "2026-12-05", qualified: false },
  { date: "2026-12-06", qualified: true },
  { date: "2026-12-07", qualified: true },
  { date: "2026-12-08", qualified: true },
  { date: "2026-12-09", qualified: true },
  { date: TODAY, qualified: false },
];
export const STREAK_BEFORE_TODAY = 4;
export const FOCUS_GOAL_MIN = 60;
export const FOCUS_SO_FAR_MIN = 38;

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });
const weekdayShort = new Intl.DateTimeFormat("en-US", { weekday: "narrow", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const utc = (date: string) => new Date(`${date}T00:00:00Z`);

const weekdayShort3 = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

export const addDays = (date: string, days: number) => {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
export const weekDates = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i));
export const dayShort = (date: string) => weekdayShort3.format(utc(date));
export const dayOfMonth = (date: string) => utc(date).getUTCDate();

/** "December 7 – 13, 2026", or "November 30 – December 6, 2026" across a month. */
export function weekRange(start: string) {
  const end = addDays(start, 6);
  const [a, b] = [utc(start), utc(end)];
  const year = b.getUTCFullYear();
  const startPart = `${monthName.format(a)} ${a.getUTCDate()}`;
  const endPart = a.getUTCMonth() === b.getUTCMonth() ? `${b.getUTCDate()}` : `${monthName.format(b)} ${b.getUTCDate()}`;
  return `${startPart} – ${endPart}, ${year}`;
}

export const estimateOf = (task: Task) => task.estimateMin ?? DEFAULT_ESTIMATE_MIN;

/** The Monday of the week a date falls in. */
export function weekStartOf(date: string) {
  const day = utc(date).getUTCDay(); // 0 = Sunday
  return addDays(date, day === 0 ? -6 : 1 - day);
}

/** Projects in a steady order: the order they first appear in the sample plan. */
export const PROJECTS = ["Linear Algebra", "Writing Seminar", "Intro Psychology", "Biology Lab", "Spanish 2"];
export const projectsOf = (tasks: Task[]) => {
  const extra = tasks.map((task) => task.course).filter((name) => !PROJECTS.includes(name));
  return [...PROJECTS, ...new Set(extra)];
};

export const dayName = (date: string) => weekday.format(utc(date));
export const dayLetter = (date: string) => weekdayShort.format(utc(date));
export const longDate = (date: string) => longDay.format(utc(date));

/** A sample sync. It stands in for the real network call, so it takes a moment. */
export function sampleSync(fail: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    window.setTimeout(() => (fail ? reject(new Error("Could not reach bCourses")) : resolve()), 1400);
  });
}

export type ReviewGroup = "earlier" | "was_due" | "due_today" | "later";
export const GROUP_LABEL: Record<ReviewGroup, string> = {
  earlier: "Earlier this week, not done",
  was_due: "Was due",
  due_today: "Due today",
  later: "Later this week",
};

export type ReviewItem = { task: Task; group: ReviewGroup };

/** The Feed's two lists, worked out from the plan the same way for every state. */
export function reviewItems(tasks: Task[]): { earlier: ReviewItem[]; review: ReviewItem[] } {
  const open = tasks.filter((task) => !task.done);
  const earlier = open.filter((task) => task.plannedDate && task.plannedDate >= WEEK_START && task.plannedDate < TODAY).map((task) => ({ task, group: "earlier" as const }));
  const order: ReviewGroup[] = ["was_due", "due_today", "later"];
  const review = open
    .filter((task) => !earlier.some((item) => item.task.id === task.id) && task.deadline && task.deadline <= WEEK_END)
    .map((task): ReviewItem => ({
      task,
      group: task.deadline! < TODAY ? "was_due" : task.deadline === TODAY ? "due_today" : "later",
    }))
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  return { earlier, review };
}

/** One saved focus session, as Track saves it. */
export type FocusSession = {
  id: string;
  title: string;
  course: string;
  date: string;
  /** Time focused. */
  seconds: number;
  /** The timer's planned length; when missing, the session ran to its end. */
  planned?: number;
  /** As the live app saves it: a session that reached its planned time grows a mature tree. */
  outcome?: "mature" | "unfinished";
  /** The tree picked for it; the sample picks one from the task. */
  treeKey?: string;
  /** After a correction: the time the timer saved, which is also the most a correction can bring back. */
  original?: number;
  /** Why the time was corrected. */
  reason?: string;
};

export type Correction = { seconds: number; reason: string };

/**
 * A session with its correction applied. Time can only go down from what the timer saved, or back up to it.
 * The tree follows the corrected time: below the planned length it is unfinished.
 */
export function corrected(session: FocusSession, fix?: Correction): FocusSession {
  if (!fix) return session;
  const planned = session.planned ?? session.seconds;
  return {
    ...session,
    original: session.seconds,
    seconds: fix.seconds,
    reason: fix.reason,
    planned,
    outcome: fix.seconds >= planned ? "mature" : "unfinished",
  };
}

const m = (minutes: number) => minutes * 60;
/** Sample sessions for this week and last; each day's sum matches the streak (60 min or more qualifies). */
export const SAMPLE_SESSIONS: FocusSession[] = [
  // Last week, Nov 30 – Dec 6
  { id: "x1", title: "Problem set 5", course: "Linear Algebra", date: "2026-11-30", seconds: m(45) },
  { id: "x2", title: "Essay topic proposal", course: "Writing Seminar", date: "2026-12-01", seconds: m(40) },
  { id: "x3", title: "Lecture 20 notes", course: "Linear Algebra", date: "2026-12-01", seconds: m(30) },
  { id: "x4", title: "Vocabulary review, unit 4", course: "Spanish 2", date: "2026-12-02", seconds: m(30) },
  { id: "x5", title: "Problem set 5", course: "Linear Algebra", date: "2026-12-03", seconds: m(55) },
  { id: "x6", title: "Lab 4 pre-lab questions", course: "Biology Lab", date: "2026-12-04", seconds: m(20), planned: m(45), outcome: "unfinished" },
  { id: "x7", title: "Reading response 3", course: "Intro Psychology", date: "2026-12-06", seconds: m(35) },
  { id: "x8", title: "Weekly review", course: "Writing Seminar", date: "2026-12-06", seconds: m(30) },
  // This week, Dec 7 – 13
  { id: "s1", title: "Lecture 21 notes", course: "Linear Algebra", date: "2026-12-07", seconds: m(30) },
  { id: "s2", title: "Vocabulary review, unit 5", course: "Spanish 2", date: "2026-12-07", seconds: m(45) },
  { id: "s3", title: "Lab report figures", course: "Biology Lab", date: "2026-12-08", seconds: m(40) },
  { id: "s4", title: "Lab safety quiz", course: "Biology Lab", date: "2026-12-08", seconds: m(22), planned: m(30), outcome: "unfinished" },
  { id: "s5", title: "Peer review two drafts", course: "Writing Seminar", date: "2026-12-09", seconds: m(50) },
  { id: "s6", title: "Pick a topic", course: "Intro Psychology", date: "2026-12-09", seconds: m(40) },
  { id: "s7", title: "Review the lecture slides", course: "Linear Algebra", date: TODAY, seconds: m(25) },
  { id: "s8", title: "Problem set 6, questions 1 to 4", course: "Linear Algebra", date: TODAY, seconds: m(13), planned: m(25), outcome: "unfinished" },
];

/** Earlier in the year: made up the same way every time, so the prototype always shows the same history. */
const EARLY_WORK: Record<string, string[]> = {
  "Linear Algebra": ["Problem set", "Lecture notes", "Quiz practice"],
  "Writing Seminar": ["Essay draft", "Reading notes", "Peer review"],
  "Intro Psychology": ["Chapter reading", "Reading response", "Study guide"],
  "Biology Lab": ["Lab report", "Pre-lab questions", "Data tables"],
  "Spanish 2": ["Vocabulary review", "Listening practice", "Grammar drills"],
};
const COURSES = Object.keys(EARLY_WORK);
/** A small, steady pseudo-random number from a seed (0 to 1). */
const noise = (seed: number) => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};
function earlierSessions(): FocusSession[] {
  const list: FocusSession[] = [];
  for (let date = "2026-01-05", i = 0; date < "2026-11-30"; date = addDays(date, 1), i++) {
    const weekday = utc(date).getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    // Breaks in March and late June to August are quieter, as a term would be.
    const month = Number(date.slice(5, 7));
    const quiet = month === 7 || (month === 6 && Number(date.slice(8)) > 15) || (month === 3 && Number(date.slice(8)) > 22);
    const day = noise(i + 1);
    if ((weekend && day < 0.45) || (quiet && day < 0.75) || day < 0.12) continue;
    const parts = day > 0.6 ? 2 : 1;
    for (let k = 0; k < parts; k++) {
      const course = COURSES[Math.floor(noise(i * 7 + k * 3 + 2) * COURSES.length)];
      const kinds = EARLY_WORK[course];
      const title = kinds[Math.floor(noise(i * 5 + k + 9) * kinds.length)];
      const minutes = 15 + Math.round(noise(i * 11 + k * 13 + 4) * (quiet ? 30 : 55));
      // About one session in ten stopped before its planned time.
      const early = noise(i * 17 + k * 5 + 6) < 0.1;
      const planned = early ? Math.max(minutes + 5, Math.round(minutes / (0.2 + noise(i * 3 + k + 8) * 0.75) / 5) * 5) : minutes;
      list.push({ id: `h${i}-${k}`, title, course, date, seconds: m(minutes), ...(early ? { planned: m(planned), outcome: "unfinished" as const } : {}) });
    }
  }
  return list;
}
export const HISTORY_SESSIONS: FocusSession[] = [...earlierSessions(), ...SAMPLE_SESSIONS];

/** "December 1 – 10, 2026", "November 30 – December 6, 2026", "2026" spans. */
export function rangeLabel(from: string, to: string) {
  const a = utc(from);
  const b = utc(to);
  const month = (d: Date) => d.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  if (from === to) return longDate(from) + `, ${a.getUTCFullYear()}`;
  if (a.getUTCFullYear() !== b.getUTCFullYear())
    return `${month(a)} ${a.getUTCDate()}, ${a.getUTCFullYear()} – ${month(b)} ${b.getUTCDate()}, ${b.getUTCFullYear()}`;
  if (a.getUTCMonth() === b.getUTCMonth()) return `${month(a)} ${a.getUTCDate()} – ${b.getUTCDate()}, ${a.getUTCFullYear()}`;
  return `${month(a)} ${a.getUTCDate()} – ${month(b)} ${b.getUTCDate()}, ${a.getUTCFullYear()}`;
}

/** Every date from `from` to `to`, both included. */
export function datesBetween(from: string, to: string) {
  const list: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) list.push(date);
  return list;
}

/** "1 h 05 min", "45 min", "under 1 min". */
export function duration(seconds: number) {
  const total = Math.floor(seconds / 60);
  if (total < 1) return seconds > 0 ? "under 1 min" : "0 min";
  const h = Math.floor(total / 60);
  const min = total % 60;
  return h ? `${h} h ${String(min).padStart(2, "0")} min` : `${min} min`;
}

/** A closed week: its plan and completion as they stood when it closed. Later changes to the tasks leave it alone. */
export type ClosedWeek = {
  start: string;
  items: { taskId: string; title: string; course: string; planned: string; done: boolean; deadline?: string }[];
};

export const LAST_WEEK_START = addDays(WEEK_START, -7);

/** Freezes a week's planned work, as End Week does. */
export function snapshotWeek(tasks: Task[], start: string): ClosedWeek {
  const end = addDays(start, 6);
  const items = tasks
    .filter((task) => !task.hasSteps && task.plannedDate && task.plannedDate >= start && task.plannedDate <= end)
    .map((task) => ({ taskId: task.id, title: task.title, course: task.course, planned: task.plannedDate!, done: task.done, deadline: task.deadline }))
    .sort((a, b) => a.planned.localeCompare(b.planned));
  return { start, items };
}

/** Sample history: every week from January up to the one before last is already closed. */
function earlierClosedWeeks(): ClosedWeek[] {
  const weeks: ClosedWeek[] = [];
  for (let start = "2026-01-05", w = 0; start < LAST_WEEK_START; start = addDays(start, 7), w++) {
    const month = Number(start.slice(5, 7));
    const quiet = month === 7 || month === 8 || (month === 6 && Number(start.slice(8)) > 15);
    const count = quiet ? 2 + Math.floor(noise(w + 31) * 3) : 4 + Math.floor(noise(w + 41) * 5);
    const items = Array.from({ length: count }, (_, k) => {
      const course = COURSES[Math.floor(noise(w * 7 + k * 3 + 51) * COURSES.length)];
      const kinds = EARLY_WORK[course];
      return {
        taskId: `c${w}-${k}`,
        title: `${kinds[Math.floor(noise(w * 5 + k + 61) * kinds.length)]} ${1 + ((w + k) % 9)}`,
        course,
        planned: addDays(start, Math.floor(noise(w * 3 + k * 11 + 71) * 5)),
        done: noise(w * 13 + k * 17 + 81) < 0.82,
      };
    });
    // About half the work had a deadline, on its planned day or up to two days after.
    items.forEach((item, k) => {
      if (noise(w * 19 + k * 7 + 91) < 0.5) (item as { deadline?: string }).deadline = addDays(item.planned, Math.floor(noise(w + k * 23 + 97) * 3));
    });
    items.sort((a, b) => a.planned.localeCompare(b.planned));
    weeks.push({ start, items });
  }
  return weeks;
}
export const SAMPLE_CLOSED_WEEKS: ClosedWeek[] = earlierClosedWeeks();
