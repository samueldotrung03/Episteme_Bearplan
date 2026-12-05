import type { Placement, Planning, Task } from "./api";
import { needsReview, todaySummary, todayTaskCount } from "./feedModel";

const at = "2026-10-14T16:00:00.000000Z";

function task(id: string, title: string, over: Partial<Task> = {}): Task {
  return {
    id, project_id: "p", parent_id: null, title, notes: "", deadline: null, estimate_minutes: null,
    completed: false, completed_at: null, subtask_count: 0, completed_subtask_count: 0,
    created_at: at, updated_at: at, revision: 1, ...over,
  };
}

function placement(id: string, taskId: string, date: string): Placement {
  return { id, task_id: taskId, planned_date: date, created_at: at, updated_at: at, revision: 1 };
}

function plan(tasks: Task[], placements: Placement[] = []): Planning {
  return {
    today: "2026-10-15", timezone: "America/Los_Angeles",
    week_start: "2026-10-12", week_end: "2026-10-18",
    tasks, placements,
  };
}

test("today count is incomplete leaves planned for today", () => {
  const snapshot = plan(
    [
      task("today", "Today work"),
      task("done", "Done today", { completed: true }),
      task("parent", "Parent", { subtask_count: 2 }),
      task("later", "Later plan"),
    ],
    [
      placement("a", "today", "2026-10-15"),
      placement("b", "done", "2026-10-15"),
      placement("c", "later", "2026-10-16"),
    ],
  );
  expect(todayTaskCount(snapshot)).toBe(1);
  expect(todaySummary(1)).toBe("1 task today");
  expect(todaySummary(0)).toBe("No tasks planned for today");
  expect(todaySummary(3)).toBe("3 tasks today");
});

test("needs review groups unfinished deadlines through this week and excludes the rest", () => {
  const snapshot = plan([
    task("next", "Next week essay", { deadline: "2026-10-22" }),
    task("later", "Later problem set", { deadline: "2026-10-17" }),
    task("none", "No due date"),
    task("today", "Due today quiz", { deadline: "2026-10-15" }),
    task("done", "Finished overdue", { deadline: "2026-10-01", completed: true }),
    task("old-b", "Older overdue B", { deadline: "2026-10-10" }),
    task("old-a", "Older overdue A", { deadline: "2026-10-09" }),
    task("parent", "Parent with deadline", { deadline: "2026-10-14", subtask_count: 1 }),
  ]);
  expect(needsReview(snapshot).map((item) => [item.group, item.task.title, item.deadline])).toEqual([
    ["overdue", "Older overdue A", "2026-10-09"],
    ["overdue", "Older overdue B", "2026-10-10"],
    ["due_today", "Due today quiz", "2026-10-15"],
    ["later_this_week", "Later problem set", "2026-10-17"],
  ]);
});
