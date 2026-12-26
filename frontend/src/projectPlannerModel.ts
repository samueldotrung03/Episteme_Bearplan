import type { Placement, Project, Task } from "./api";
import type { ClosedPlacement } from "./closedWeeksApi";
import { addDays } from "./WeeklyPlanner";

/** Main tasks, or projects, take these in turn. The first three are the Tree's. Green stays with the forest's trees. */
export const PLANNER_MARKS = ["circle", "square", "diamond", "hexagon", "cross", "house", "shield", "tag", "pointer"] as const;
export type PlannerMark = (typeof PLANNER_MARKS)[number];
export const markAt = (index: number): PlannerMark => PLANNER_MARKS[index % PLANNER_MARKS.length];

/** What a mark stands for: a main task of one project, or a project. */
export type PlannerGroup = { id: string; name: string; mark: PlannerMark };
/** `parent` is the due date of a task with subtasks. */
export type ChipKind = "due" | "parent" | "planned";
export type PlannerChip = {
  id: string; kind: ChipKind; date: string; task: Task; group: PlannerGroup;
  /** The task's whole estimate, on one of its chips at most, so that several planned days do not each claim it. */
  minutes: number | null;
};
export type ChipsByDay = ReadonlyMap<string, PlannerChip[]>;
/** A planned day of a closed week: a record, with no task to open. Without a group when its task or project is no longer among those shown. */
export type ClosedChip = { id: string; kind: "closed"; date: string; title: string; projectName: string; done: boolean; group: PlannerGroup | null };
export type DayChip = PlannerChip | ClosedChip;
export type DayChips = ReadonlyMap<string, readonly DayChip[]>;

/** Months are "YYYY-MM", days "YYYY-MM-DD". */
export const monthOf = (day: string) => day.slice(0, 7);

export function addMonths(month: string, amount: number): string {
  const [year, number] = month.split("-").map(Number);
  const months = year * 12 + number - 1 + amount;
  return `${String(Math.floor(months / 12)).padStart(4, "0")}-${String((months % 12) + 1).padStart(2, "0")}`;
}

/** Whole weeks, Monday first, from the one holding the 1st to the one holding the last day. */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const afterMonday = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const days: string[] = [];
  for (let day = addDays(first, -afterMonday); day <= last || days.length % 7; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The first and last day drawn: a month with its neighbours' days, or a whole year. */
export function shownRange(span: "month" | "year", month: string): { from: string; to: string } {
  if (span === "year") return { from: `${month.slice(0, 4)}-01-01`, to: `${month.slice(0, 4)}-12-31` };
  const days = monthGrid(month);
  return { from: days[0], to: days[days.length - 1] };
}

export const monthsOfYear = (year: string) => Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);

const KIND_ORDER: Record<ChipKind, number> = { due: 0, parent: 1, planned: 2 };

function chipsOf(task: Task, group: PlannerGroup, placements: Placement[]): PlannerChip[] {
  const chips: PlannerChip[] = [];
  const onPlannedDay = placements.length === 1;
  if (task.deadline) {
    const parent = task.subtask_count > 0;
    chips.push({ id: `due-${task.id}`, kind: parent ? "parent" : "due", date: task.deadline, task, group, minutes: parent || onPlannedDay ? null : task.estimate_minutes });
  }
  for (const placement of placements) {
    chips.push({ id: `planned-${placement.id}`, kind: "planned", date: placement.planned_date, task, group, minutes: onPlannedDay ? task.estimate_minutes : null });
  }
  return chips;
}

function byDay(tasks: readonly Task[], groupOf: (task: Task) => PlannerGroup | undefined, placements: readonly Placement[]): ChipsByDay {
  const placementsOf = new Map<string, Placement[]>();
  const position = new Map<string, number>();
  for (const placement of placements) {
    placementsOf.set(placement.task_id, [...(placementsOf.get(placement.task_id) ?? []), placement]);
    position.set(`planned-${placement.id}`, placement.position ?? Number.MAX_SAFE_INTEGER);
  }
  const days = new Map<string, PlannerChip[]>();
  for (const task of tasks) {
    const group = groupOf(task);
    if (!group) continue;
    for (const chip of chipsOf(task, group, placementsOf.get(task.id) ?? [])) days.set(chip.date, [...(days.get(chip.date) ?? []), chip]);
  }
  // Unfinished first, then due dates before planned work, and planned work in the day's own order.
  for (const chips of days.values()) {
    chips.sort((a, b) => Number(a.task.completed) - Number(b.task.completed) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
      || (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
  }
  return days;
}

/** Finds a task's main task, marked as in the Tree. */
function mainTaskGroups(tasks: readonly Task[]): (task: Task) => PlannerGroup | undefined {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const mainTasks = tasks.filter((task) => !task.parent_id || !byId.has(task.parent_id));
  const groups = new Map(mainTasks.map((task, index) => [task.id, { id: task.id, name: task.title, mark: markAt(index) }]));
  return (task) => {
    let main = task;
    while (!groups.has(main.id)) main = byId.get(main.parent_id!)!;
    return groups.get(main.id);
  };
}

/** One project's dates, marked by main task as in the Tree. */
export function projectChips(tasks: readonly Task[], placements: readonly Placement[]): ChipsByDay {
  return byDay(tasks, mainTaskGroups(tasks), placements);
}

function projectGroups(open: readonly Project[]): Map<string, PlannerGroup> {
  return new Map(open.map((project, index) => [project.id, { id: project.id, name: project.name, mark: markAt(index) }]));
}

/** Every open project's dates, marked by project. */
export function allProjectChips(projects: readonly Project[], tasksByProject: Readonly<Record<string, { tasks: Task[] }>>, placements: readonly Placement[]): ChipsByDay {
  const open = projects.filter((project) => !project.completed_at);
  const groups = projectGroups(open);
  return byDay(open.flatMap((project) => tasksByProject[project.id]?.tasks ?? []), (task) => groups.get(task.project_id), placements);
}

const closedChip = ({ task_id, date, title, project_name, done }: ClosedPlacement, group: PlannerGroup | undefined): ClosedChip =>
  ({ id: `closed-${task_id}-${date}`, kind: "closed", date, title, projectName: project_name, done, group: group ?? null });

/** What closed weeks recorded for one project, marked by main task while the task is still in it. */
export function projectClosedChips(placements: readonly ClosedPlacement[], projectId: string, tasks: readonly Task[]): ClosedChip[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const groupOf = mainTaskGroups(tasks);
  return placements.filter((placement) => placement.project_id === projectId).map((placement) => {
    const task = byId.get(placement.task_id);
    return closedChip(placement, task && groupOf(task));
  });
}

/** What closed weeks recorded for every project, finished ones too, marked by project while it is open. */
export function allClosedChips(placements: readonly ClosedPlacement[], projects: readonly Project[]): ClosedChip[] {
  const groups = projectGroups(projects.filter((project) => !project.completed_at));
  return placements.map((placement) => closedChip(placement, groups.get(placement.project_id)));
}

/** Each day's own chips, and after them its closed weeks' in the order they were recorded. */
export function withClosed(chips: ChipsByDay, closed: readonly ClosedChip[]): DayChips {
  if (!closed.length) return chips;
  const days = new Map<string, DayChip[]>([...chips].map(([day, items]) => [day, [...items]]));
  for (const chip of closed) days.set(chip.date, [...(days.get(chip.date) ?? []), chip]);
  return days;
}

/** The groups with something on these days, in the order their marks were given. */
export function groupsOn(chips: DayChips, days: readonly string[], order: readonly string[]): PlannerGroup[] {
  const found = new Map<string, PlannerGroup>();
  for (const day of days) for (const { group } of chips.get(day) ?? []) if (group) found.set(group.id, group);
  return [...found.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

/** Whole weeks in a month's grid: four, five or six. */
export const weeksIn = (days: readonly string[]) => days.length / 7;
/** Places in a day. A six-week month has low rows, with room for one chip and "+N more" beside the date. */
export const chipLimit = (weeks: number) => (weeks > 5 ? 1 : 3);

/** Up to `limit` chips show whole. With more, one place goes to "+N more", but at least one chip always shows. */
export function fitChips<T extends DayChip>(chips: readonly T[], limit: number): { shown: readonly T[]; more: number } {
  if (chips.length <= limit) return { shown: chips, more: 0 };
  const shown = chips.slice(0, Math.max(1, limit - 1));
  return { shown, more: chips.length - shown.length };
}

const isClosed = (chip: DayChip): chip is ClosedChip => chip.kind === "closed";
/** What is still to do. A closed week's day is a record, whatever became of its task. */
export const unfinished = (chips: readonly DayChip[]) => chips.filter((chip): chip is PlannerChip => !isClosed(chip) && !chip.task.completed);

/** The one mark a day carries in the year: a due task before a parent's due date, before planned work. "done" when all of it is finished, "closed" when it has only closed weeks' days. */
export function dayMark(chips: readonly DayChip[]): PlannerChip | "done" | "closed" | null {
  const first = unfinished(chips).reduce<PlannerChip | null>((best, chip) => (!best || KIND_ORDER[chip.kind] < KIND_ORDER[best.kind] ? chip : best), null);
  if (first || !chips.length) return first;
  return chips.every(isClosed) ? "closed" : "done";
}

const count = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`;

/** What is still to do: "7 tasks, 3 parents due" or "2 planned days". Otherwise "All done", "2 closed days" or "No tasks". */
export function monthSummary(chips: DayChips, month: string): string {
  let due = 0, parents = 0, planned = 0, closed = 0, any = false;
  for (const [day, all] of chips) {
    if (monthOf(day) !== month) continue;
    if (all.some(isClosed)) closed += 1;
    if (!all.every(isClosed)) any = true;
    const items = unfinished(all);
    due += items.filter((chip) => chip.kind === "due").length;
    parents += items.filter((chip) => chip.kind === "parent").length;
    if (items.some((chip) => chip.kind === "planned")) planned += 1;
  }
  const parts = [due ? count(due, "task", "tasks") : "", parents ? count(parents, "parent", "parents") : ""].filter(Boolean);
  if (parts.length) return `${parts.join(", ")} due`;
  if (planned) return count(planned, "planned day", "planned days");
  if (any) return "All done";
  return closed ? count(closed, "closed day", "closed days") : "No tasks";
}

/** What is still to do, "2 due, 1 planned", or "all done", and then "1 closed", for a screen reader. */
export function daySummary(chips: readonly DayChip[]): string {
  const left = unfinished(chips);
  const closed = chips.filter(isClosed).length;
  const past = closed ? `${closed} closed` : "";
  if (!left.length) return [closed < chips.length ? "all done" : "", past].filter(Boolean).join(", ");
  const planned = left.filter((chip) => chip.kind === "planned").length;
  const due = left.length - planned;
  return [due ? `${due} due` : "", planned ? `${planned} planned` : "", past].filter(Boolean).join(", ");
}
