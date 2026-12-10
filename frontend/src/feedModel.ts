import type { Planning, Task } from "./api";

export type ReviewGroup = "earlier_this_week" | "overdue" | "due_today" | "later_this_week";

export interface ReviewItem {
  task: Task;
  group: ReviewGroup;
  deadline: string | null;
  /** Latest planned date this week before today, when one exists. */
  plannedDate: string | null;
  /** Planned on an earlier day of this week and still unfinished. */
  highlightEarlier: boolean;
}

export const REVIEW_GROUP_LABEL: Record<ReviewGroup, string> = {
  earlier_this_week: "Earlier this week, not done",
  overdue: "Overdue",
  due_today: "Due today",
  later_this_week: "Later this week",
};

/** Display order: earlier group first, then deadline groups. */
const DISPLAY_RANK: Record<ReviewGroup, number> = {
  earlier_this_week: 0,
  overdue: 1,
  due_today: 2,
  later_this_week: 3,
};

/** Dedup: a deadline that already passed beats a missed plan; a missed plan beats a later deadline. */
const URGENCY_RANK: Record<ReviewGroup, number> = {
  overdue: 0,
  due_today: 1,
  earlier_this_week: 2,
  later_this_week: 3,
};

function isIncompleteLeaf(task: Task): boolean {
  return !task.completed && task.subtask_count === 0;
}

function utcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function addUtcDays(date: string, amount: number): string {
  const next = utcDate(date);
  next.setUTCDate(next.getUTCDate() + amount);
  return next.toISOString().slice(0, 10);
}

/** Monday–Sunday bounds of the calendar week that contains `today`, not the planner's browsing week. */
export function currentWeekBounds(today: string): { start: string; end: string } {
  const start = addUtcDays(today, -((utcDate(today).getUTCDay() + 6) % 7));
  return { start, end: addUtcDays(start, 6) };
}

function inCurrentWeek(today: string, date: string): boolean {
  const { start, end } = currentWeekBounds(today);
  return date >= start && date <= end;
}

/** Incomplete leaves planned for the service's today. Each leaf counts once. */
export function todayTaskCount(plan: Planning): number {
  const todayIds = new Set(
    plan.placements.filter((placement) => placement.planned_date === plan.today).map((placement) => placement.task_id),
  );
  return plan.tasks.filter((task) => todayIds.has(task.id) && isIncompleteLeaf(task)).length;
}

export function todaySummary(count: number): string {
  if (count === 0) return "No tasks planned for today";
  return count === 1 ? "1 task today" : `${count} tasks today`;
}

function deadlineGroup(deadline: string, today: string, weekEnd: string): ReviewGroup | null {
  if (deadline < today) return "overdue";
  if (deadline === today) return "due_today";
  if (deadline <= weekEnd) return "later_this_week";
  return null;
}

/**
 * Latest planned date in the current calendar week before today, per task.
 * Uses open placements, B1 `earlier_unfinished` (scoped to this week),
 * and closed-week placements when that snapshot is the current week.
 * Independent of which week the planner is browsing. Last week's unfinished
 * work stays on Today's Earlier unfinished / carryover.
 */
export function earlierThisWeekDates(plan: Planning): Map<string, string> {
  const { start, end } = currentWeekBounds(plan.today);
  const dates = new Map<string, string>();
  const consider = (taskId: string, date: string) => {
    if (date < start || date > end || date >= plan.today) return;
    const current = dates.get(taskId);
    if (!current || date > current) dates.set(taskId, date);
  };
  for (const placement of plan.placements) consider(placement.task_id, placement.planned_date);
  if (plan.closed_week) {
    for (const placement of plan.closed_week.placements) consider(placement.task_id, placement.planned_date);
  }
  for (const item of plan.earlier_unfinished ?? []) consider(item.id, item.last_planned_date);
  return dates;
}

function hasPlanOnOrAfterToday(plan: Planning, taskId: string): boolean {
  if (plan.placements.some((placement) => placement.task_id === taskId && placement.planned_date >= plan.today)) {
    return true;
  }
  return Boolean(plan.closed_week?.placements.some((placement) => placement.task_id === taskId && placement.planned_date >= plan.today));
}

function pickGroup(candidates: ReviewGroup[]): ReviewGroup | null {
  let chosen: ReviewGroup | null = null;
  for (const group of candidates) {
    if (chosen === null || URGENCY_RANK[group] < URGENCY_RANK[chosen]) chosen = group;
  }
  return chosen;
}

function sortDate(item: ReviewItem): string {
  if (item.group === "earlier_this_week") return item.plannedDate ?? "";
  return item.deadline ?? item.plannedDate ?? "";
}

/** Incomplete leaves that need attention this week: missed plans and deadlines. Each task once. */
export function needsReview(plan: Planning): ReviewItem[] {
  const earlierDates = earlierThisWeekDates(plan);
  const { end: weekEnd } = currentWeekBounds(plan.today);
  const items: ReviewItem[] = [];
  for (const task of plan.tasks) {
    if (!isIncompleteLeaf(task)) continue;
    const plannedDate = earlierDates.get(task.id) ?? null;
    const highlightEarlier = plannedDate !== null;
    const candidates: ReviewGroup[] = [];
    if (task.deadline) {
      const group = deadlineGroup(task.deadline, plan.today, weekEnd);
      if (group) candidates.push(group);
    }
    if (plannedDate && !hasPlanOnOrAfterToday(plan, task.id)) candidates.push("earlier_this_week");
    const group = pickGroup(candidates);
    if (!group) continue;
    items.push({ task, group, deadline: task.deadline, plannedDate, highlightEarlier });
  }
  items.sort((a, b) => {
    const rank = DISPLAY_RANK[a.group] - DISPLAY_RANK[b.group];
    if (rank !== 0) return rank;
    const aDate = sortDate(a);
    const bDate = sortDate(b);
    if (a.group === "earlier_this_week" && aDate !== bDate) return bDate.localeCompare(aDate);
    if (aDate !== bDate) return aDate.localeCompare(bDate);
    const title = a.task.title.localeCompare(b.task.title);
    return title !== 0 ? title : a.task.id.localeCompare(b.task.id);
  });
  return items;
}

/** Week-board day to open for a Feed row: planned day this week, else deadline this week, else today. */
export function feedTargetDay(plan: Planning, task: Task, preferredDate?: string | null): string {
  const inWeek = (date: string) => inCurrentWeek(plan.today, date);
  if (preferredDate && inWeek(preferredDate)) return preferredDate;
  const dates = plan.placements
    .filter((placement) => placement.task_id === task.id && inWeek(placement.planned_date))
    .map((placement) => placement.planned_date)
    .sort();
  if (plan.closed_week) {
    for (const placement of plan.closed_week.placements) {
      if (placement.task_id === task.id && inWeek(placement.planned_date) && !dates.includes(placement.planned_date)) {
        dates.push(placement.planned_date);
      }
    }
    dates.sort();
  }
  if (dates.length) {
    const earlier = dates.filter((date) => date < plan.today);
    if (earlier.length) return earlier[earlier.length - 1];
    if (dates.includes(plan.today)) return plan.today;
    return dates[0];
  }
  if (task.deadline && inWeek(task.deadline)) return task.deadline;
  return plan.today;
}
