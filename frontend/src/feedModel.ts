import type { Planning, Task } from "./api";

export type ReviewGroup = "overdue" | "due_today" | "later_this_week";

export interface ReviewItem {
  task: Task;
  group: ReviewGroup;
  deadline: string;
}

export const REVIEW_GROUP_LABEL: Record<ReviewGroup, string> = {
  overdue: "Overdue",
  due_today: "Due today",
  later_this_week: "Later this week",
};

const GROUP_RANK: Record<ReviewGroup, number> = {
  overdue: 0,
  due_today: 1,
  later_this_week: 2,
};

function isIncompleteLeaf(task: Task): boolean {
  return !task.completed && task.subtask_count === 0;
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

function reviewGroup(deadline: string, today: string, weekEnd: string): ReviewGroup | null {
  if (deadline < today) return "overdue";
  if (deadline === today) return "due_today";
  if (deadline <= weekEnd) return "later_this_week";
  return null;
}

/** Incomplete leaves with a deadline through the end of the current planning week. */
export function needsReview(plan: Planning): ReviewItem[] {
  const items: ReviewItem[] = [];
  for (const task of plan.tasks) {
    if (!isIncompleteLeaf(task) || !task.deadline) continue;
    const group = reviewGroup(task.deadline, plan.today, plan.week_end);
    if (!group) continue;
    items.push({ task, group, deadline: task.deadline });
  }
  items.sort((a, b) => {
    const rank = GROUP_RANK[a.group] - GROUP_RANK[b.group];
    if (rank !== 0) return rank;
    if (a.deadline !== b.deadline) return a.deadline.localeCompare(b.deadline);
    const title = a.task.title.localeCompare(b.task.title);
    return title !== 0 ? title : a.task.id.localeCompare(b.task.id);
  });
  return items;
}
