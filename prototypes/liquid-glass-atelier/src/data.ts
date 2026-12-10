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
  const earlier = open.filter((task) => task.plannedDate && task.plannedDate < TODAY).map((task) => ({ task, group: "earlier" as const }));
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
