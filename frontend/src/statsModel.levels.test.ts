import type { Planning } from "./api";
import { plannedThisWeek } from "./statsModel";

const task = (id: string, parent_id: string | null = null, completed = false) => ({ id, parent_id, completed });
const plan = (tasks: ReturnType<typeof task>[], placed: string[]) => ({
  week_start: "2026-12-21", week_end: "2026-12-27", tasks,
  placements: placed.map((task_id) => ({ id: `on-${task_id}`, task_id, planned_date: "2026-12-23" })),
}) as unknown as Planning;

const tasks = [
  task("research"), task("sources", "research"), task("library", "sources", true), task("ask", "sources"), task("notes", "research", true),
];

test("a planned main task counts its lowest-level tasks, not the subtasks that hold them", () => {
  expect(plannedThisWeek(plan(tasks, ["research"]))).toEqual({ planned: 3, done: 2 });
});

test("a planned subtask counts its own subtasks, and nothing is counted twice", () => {
  expect(plannedThisWeek(plan(tasks, ["sources"]))).toEqual({ planned: 2, done: 1 });
  expect(plannedThisWeek(plan(tasks, ["research", "sources", "library"]))).toEqual({ planned: 3, done: 2 });
});
