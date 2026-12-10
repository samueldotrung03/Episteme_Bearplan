import type { EarlierUnfinishedTask, Placement, Planning, Task } from "./api";
import { feedTargetDay, needsReview, todaySummary, todayTaskCount } from "./feedModel";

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

function earlier(id: string, title: string, lastPlannedDate: string, over: Partial<EarlierUnfinishedTask> = {}): EarlierUnfinishedTask {
  return {
    id, title, project_id: "p", project_name: "Math 55", parent_id: null, parent_title: null,
    last_planned_date: lastPlannedDate, deadline: null, estimate_minutes: null, ...over,
  };
}

function plan(tasks: Task[], placements: Placement[] = [], over: Partial<Planning> = {}): Planning {
  return {
    today: "2026-10-15", timezone: "America/Los_Angeles",
    week_start: "2026-10-12", week_end: "2026-10-18",
    tasks, placements, ...over,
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

test("earlier this week lists unfinished plans before today and drops them once complete", () => {
  const snapshot = plan(
    [
      task("yesterday", "Yesterday reading"),
      task("monday", "Monday lab"),
      task("done", "Done yesterday", { completed: true }),
      task("today", "Today reading"),
      task("friday", "Friday plan"),
      task("parent", "Parent", { subtask_count: 1 }),
    ],
    [
      placement("a", "yesterday", "2026-10-14"),
      placement("b", "monday", "2026-10-12"),
      placement("c", "done", "2026-10-14"),
      placement("d", "today", "2026-10-15"),
      placement("e", "friday", "2026-10-17"),
    ],
  );
  expect(needsReview(snapshot).map((item) => [item.group, item.task.title, item.plannedDate, item.highlightEarlier])).toEqual([
    ["earlier_this_week", "Yesterday reading", "2026-10-14", true],
    ["earlier_this_week", "Monday lab", "2026-10-12", true],
  ]);
});

test("a missed plan with a later-this-week deadline appears once, highlighted", () => {
  const snapshot = plan(
    [task("lab", "Lab and essay", { deadline: "2026-10-17" })],
    [placement("a", "lab", "2026-10-14")],
  );
  expect(needsReview(snapshot).map((item) => [item.group, item.task.title, item.highlightEarlier, item.plannedDate])).toEqual([
    ["earlier_this_week", "Lab and essay", true, "2026-10-14"],
  ]);
});

test("an overdue deadline with an earlier-this-week plan stays in overdue, highlighted", () => {
  const snapshot = plan(
    [task("paper", "Overdue paper", { deadline: "2026-10-10" })],
    [placement("a", "paper", "2026-10-14")],
  );
  expect(needsReview(snapshot).map((item) => [item.group, item.highlightEarlier])).toEqual([
    ["overdue", true],
  ]);
});

test("plans for today or later, and last week's leftover, stay out of the earlier group", () => {
  const leftover = task("last", "Last week leftover");
  const snapshot = plan(
    [
      leftover,
      task("today", "Today reading"),
      task("friday", "Friday plan"),
      task("split", "Yesterday and Friday"),
    ],
    [
      placement("a", "today", "2026-10-15"),
      placement("b", "friday", "2026-10-17"),
      placement("c", "split", "2026-10-14"),
      placement("d", "split", "2026-10-17"),
    ],
    { earlier_unfinished: [earlier("last", "Last week leftover", "2026-10-11")] },
  );
  expect(needsReview(snapshot)).toEqual([]);
});

test("feed target day prefers this-week planned day, then deadline, then today", () => {
  const yesterday = task("y", "Yesterday reading");
  const dueOnly = task("d", "Due today quiz", { deadline: "2026-10-15" });
  const overdue = task("o", "Overdue paper", { deadline: "2026-10-10" });
  const snapshot = plan(
    [yesterday, dueOnly, overdue],
    [placement("a", "y", "2026-10-14")],
  );
  expect(feedTargetDay(snapshot, yesterday)).toBe("2026-10-14");
  expect(feedTargetDay(snapshot, dueOnly)).toBe("2026-10-15");
  expect(feedTargetDay(snapshot, overdue)).toBe("2026-10-15");
});

test("earlier this week stays the current calendar week when the planner is on the previous week", () => {
  const leftover = task("last", "Last week leftover");
  const yesterday = task("y", "Yesterday reading");
  const later = task("later", "Due Sunday only", { deadline: "2026-10-18" });
  const snapshot = plan(
    [leftover, yesterday, later],
    [
      placement("a", "last", "2026-10-11"),
      placement("b", "y", "2026-10-14"),
    ],
    {
      week_start: "2026-10-05",
      week_end: "2026-10-11",
      earlier_unfinished: [
        earlier("last", "Last week leftover", "2026-10-11"),
        earlier("y", "Yesterday reading", "2026-10-14"),
      ],
    },
  );
  expect(needsReview(snapshot).map((item) => [item.group, item.task.title, item.plannedDate])).toEqual([
    ["earlier_this_week", "Yesterday reading", "2026-10-14"],
    ["later_this_week", "Due Sunday only", null],
  ]);
  expect(feedTargetDay(snapshot, yesterday, "2026-10-14")).toBe("2026-10-14");
});

test("earlier this week stays the current calendar week when the planner is on the next week", () => {
  const leftover = task("last", "Last week leftover");
  const yesterday = task("y", "Yesterday reading");
  const next = task("n", "Next week leftover");
  const snapshot = plan(
    [leftover, yesterday, next],
    [
      placement("a", "last", "2026-10-11"),
      placement("b", "y", "2026-10-14"),
      placement("c", "n", "2026-10-19"),
    ],
    {
      week_start: "2026-10-19",
      week_end: "2026-10-25",
      earlier_unfinished: [
        earlier("last", "Last week leftover", "2026-10-11"),
        earlier("y", "Yesterday reading", "2026-10-14"),
      ],
    },
  );
  expect(needsReview(snapshot).map((item) => [item.group, item.task.title, item.plannedDate])).toEqual([
    ["earlier_this_week", "Yesterday reading", "2026-10-14"],
  ]);
});
