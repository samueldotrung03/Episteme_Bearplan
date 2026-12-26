import type { Placement, Project, Task } from "./api";
import type { ClosedPlacement } from "./closedWeeksApi";
import {
  addMonths, allClosedChips, allProjectChips, chipLimit, dayMark, daySummary, fitChips, groupsOn, markAt, monthGrid, monthsOfYear, monthSummary, PLANNER_MARKS, projectChips, projectClosedChips, shownRange, weeksIn, withClosed,
} from "./projectPlannerModel";

const at = "2027-01-01T12:00:00Z";
function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id, title: id, parent_id: null, project_id: "p1", notes: "", deadline: null, estimate_minutes: null, completed: false, completed_at: null,
    subtask_count: 0, completed_subtask_count: 0, created_at: at, updated_at: at, revision: 1, ...over,
  };
}
const placement = (id: string, task_id: string, planned_date: string, position: number | null = null): Placement =>
  ({ id, task_id, planned_date, position, created_at: at, updated_at: at, revision: 1 });
const project = (id: string, over: Partial<Project> = {}): Project =>
  ({ id, name: id, is_default: false, completed_at: null, created_at: at, updated_at: at, revision: 1, ...over });

describe("months", () => {
  test("a month's grid is whole weeks from Monday, with the neighbours' days", () => {
    const days = monthGrid("2027-01");
    expect(days).toHaveLength(35);
    expect(days[0]).toBe("2026-12-28");
    expect(days.at(-1)).toBe("2027-01-31");
  });

  test("a February of exactly four weeks has no other days", () => {
    const days = monthGrid("2027-02");
    expect(days).toHaveLength(28);
    expect([days[0], days.at(-1)]).toEqual(["2027-02-01", "2027-02-28"]);
  });

  test("a leap February has its 29th", () => {
    const days = monthGrid("2028-02");
    expect(days).toContain("2028-02-29");
    expect([days[0], days.at(-1)]).toEqual(["2028-01-31", "2028-03-05"]);
  });

  test("a month that starts on Sunday takes six weeks", () => {
    const days = monthGrid("2027-08");
    expect(days).toHaveLength(42);
    expect([days[0], days.at(-1)]).toEqual(["2027-07-26", "2027-09-05"]);
  });

  test("previous and next cross the year", () => {
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-05", -12)).toBe("2026-05");
    expect(addMonths("2027-05", 12)).toBe("2028-05");
    expect(monthsOfYear("2027").at(0)).toBe("2027-01");
    expect(monthsOfYear("2027").at(-1)).toBe("2027-12");
  });
});

describe("one project's chips", () => {
  const tasks = [
    task("research", { deadline: "2027-01-15", subtask_count: 1 }),
    task("sources", { parent_id: "research", deadline: "2027-01-09", subtask_count: 1 }),
    task("search", { parent_id: "sources", deadline: "2027-01-06", completed: true }),
    task("draft", { deadline: "2027-01-15", estimate_minutes: 60 }),
  ];

  test("each due date is on its day, and a task with subtasks is a parent", () => {
    const chips = projectChips(tasks, []);
    expect([...chips.keys()].sort()).toEqual(["2027-01-06", "2027-01-09", "2027-01-15"]);
    expect(chips.get("2027-01-09")![0].kind).toBe("parent");
    expect(chips.get("2027-01-15")!.map((chip) => [chip.task.id, chip.kind])).toEqual([["draft", "due"], ["research", "parent"]]);
  });

  test("every level carries its main task's mark", () => {
    const chips = projectChips(tasks, []);
    expect(chips.get("2027-01-06")![0].group).toEqual({ id: "research", name: "research", mark: "circle" });
    expect(chips.get("2027-01-15")![0].group.mark).toBe("square");
  });

  test("a task due and planned shows on all its days, and its time is claimed once", () => {
    const read = task("read", { deadline: "2027-01-14", estimate_minutes: 240 });
    const twice = projectChips([read], [placement("a", "read", "2027-01-12"), placement("b", "read", "2027-01-13")]);
    expect(["2027-01-12", "2027-01-13", "2027-01-14"].map((day) => [twice.get(day)![0].kind, twice.get(day)![0].minutes]))
      .toEqual([["planned", null], ["planned", null], ["due", 240]]);
    const once = projectChips([read], [placement("a", "read", "2027-01-12")]);
    expect(once.get("2027-01-12")![0].minutes).toBe(240);
    expect(once.get("2027-01-14")![0].minutes).toBeNull();
  });

  test("a task due and planned on one day has both chips", () => {
    const chips = projectChips([task("read", { deadline: "2027-01-14" })], [placement("a", "read", "2027-01-14")]);
    expect(chips.get("2027-01-14")!.map((chip) => chip.kind)).toEqual(["due", "planned"]);
  });

  test("placements of other projects' tasks are left out", () => {
    expect(projectChips(tasks, [placement("a", "elsewhere", "2027-01-12")]).has("2027-01-12")).toBe(false);
  });

  test("a day lists unfinished before finished, due before planned, and planned work in its own order", () => {
    const day = "2027-01-20";
    const chips = projectChips(
      [task("finished", { deadline: day, completed: true }), task("one"), task("two"), task("due", { deadline: day })],
      [placement("a", "one", day, 1), placement("b", "two", day, 0)],
    );
    expect(chips.get(day)!.map((chip) => chip.task.id)).toEqual(["due", "two", "one", "finished"]);
  });
});

describe("all projects", () => {
  test("open projects each take a mark, and finished ones are left out", () => {
    const projects = [project("p1"), project("old", { completed_at: at }), project("p2")];
    const chips = allProjectChips(projects, {
      p1: { tasks: [task("a", { deadline: "2027-01-05" })] },
      old: { tasks: [task("b", { project_id: "old", deadline: "2027-01-05" })] },
      p2: { tasks: [task("c", { project_id: "p2", deadline: "2027-01-05" })] },
    }, []);
    expect(chips.get("2027-01-05")!.map((chip) => [chip.group.name, chip.group.mark])).toEqual([["p1", "circle"], ["p2", "square"]]);
  });

  test("a project whose tasks are not read yet adds nothing", () => {
    expect(allProjectChips([project("p1")], {}, []).size).toBe(0);
  });

  test("the first three marks are the Tree's, and no shape repeats until all are used", () => {
    expect([markAt(0), markAt(1), markAt(2)]).toEqual(["circle", "square", "diamond"]);
    expect(new Set(PLANNER_MARKS).size).toBe(PLANNER_MARKS.length);
    expect(markAt(PLANNER_MARKS.length)).toBe("circle");
  });

  test("the legend names the groups on the days shown, in mark order", () => {
    const chips = projectChips([task("a", { deadline: "2027-01-09" }), task("b", { deadline: "2027-01-02" }), task("c", { deadline: "2027-03-01" })], []);
    expect(groupsOn(chips, monthGrid("2027-01"), ["a", "b", "c"]).map((group) => group.id)).toEqual(["a", "b"]);
  });
});

describe("what fits and what is counted", () => {
  const day = "2027-01-20";
  const four = projectChips(["a", "b", "c", "d"].map((id) => task(id, { deadline: day })), []).get(day)!;

  test("as many as fit show whole; one more gives a place to the rest", () => {
    expect(fitChips(four.slice(0, 3), 3)).toMatchObject({ more: 0, shown: { length: 3 } });
    expect(fitChips(four, 3)).toMatchObject({ more: 2, shown: { length: 2 } });
  });

  test("a six-week month has fewer places in a day, and one chip still shows before the rest", () => {
    expect(["2027-02", "2027-01", "2027-05"].map((month) => chipLimit(weeksIn(monthGrid(month))))).toEqual([3, 3, 1]);
    expect(fitChips(four.slice(0, 1), 1)).toMatchObject({ more: 0, shown: { length: 1 } });
    expect(fitChips(four, 1)).toMatchObject({ more: 3, shown: { length: 1 } });
  });

  test("a day's mark is its due task, then a parent, then planned work", () => {
    const chips = projectChips(
      [task("plan"), task("parent", { deadline: day, subtask_count: 1 }), task("due", { deadline: day })], [placement("a", "plan", day)]).get(day)!;
    expect(dayMark(chips)).toMatchObject({ task: { id: "due" } });
    expect(dayMark(chips.filter((chip) => chip.kind !== "due"))).toMatchObject({ task: { id: "parent" } });
    expect(dayMark([])).toBeNull();
    expect(daySummary(chips)).toBe("2 due, 1 planned");
  });

  test("finished work gives way to what is left, and a day of only finished work is done", () => {
    const chips = projectChips([task("plan"), task("over", { deadline: day, completed: true })], [placement("a", "plan", day), placement("b", "over", day)]).get(day)!;
    expect(dayMark(chips)).toMatchObject({ task: { id: "plan" } });
    expect(daySummary(chips)).toBe("1 planned");
    const finished = chips.filter((chip) => chip.task.completed);
    expect(dayMark(finished)).toBe("done");
    expect(daySummary(finished)).toBe("all done");
  });

  test("a month counts only unfinished work", () => {
    const chips = projectChips(
      [task("a", { deadline: "2027-01-05" }), task("b", { deadline: "2027-01-06", completed: true }), task("c", { deadline: "2027-02-05", subtask_count: 1, completed: true })],
      [placement("x", "b", "2027-02-04")],
    );
    expect(monthSummary(chips, "2027-01")).toBe("1 task due");
    expect(monthSummary(chips, "2027-02")).toBe("All done");
  });

  test("a month is summed up in words", () => {
    const chips = projectChips(
      [task("a", { deadline: "2027-01-05" }), task("b", { deadline: "2027-01-06", subtask_count: 2 }), task("c", { deadline: "2027-02-05" })],
      [placement("x", "a", "2027-01-04"), placement("y", "a", "2027-03-04")],
    );
    expect(monthSummary(chips, "2027-01")).toBe("1 task, 1 parent due");
    expect(monthSummary(chips, "2027-02")).toBe("1 task due");
    expect(monthSummary(chips, "2027-03")).toBe("1 planned day");
    expect(monthSummary(chips, "2027-04")).toBe("No tasks");
  });
});

describe("closed weeks", () => {
  const day = "2027-01-06";
  const recorded = (task_id: string, over: Partial<ClosedPlacement> = {}): ClosedPlacement =>
    ({ task_id, date: day, title: `${task_id} then`, project_id: "p1", project_name: "Essay then", done: false, ...over });

  test("a month is asked for with its neighbours' days, and a year whole", () => {
    expect(shownRange("month", "2027-01")).toEqual({ from: "2026-12-28", to: "2027-01-31" });
    expect(shownRange("year", "2027-01")).toEqual({ from: "2027-01-01", to: "2027-12-31" });
  });

  test("a day lists due, then planned, then closed days in the order they were recorded, even after finished work", () => {
    const open = projectChips(
      [task("over", { deadline: day, completed: true }), task("plan"), task("due", { deadline: day })], [placement("a", "plan", day)]);
    const days = withClosed(open, projectClosedChips([recorded("z"), recorded("a", { done: true })], "p1", []));
    expect(days.get(day)!.map((chip) => chip.id)).toEqual(["due-due", "planned-a", "due-over", `closed-z-${day}`, `closed-a-${day}`]);
    expect(open.get(day)).toHaveLength(3);
  });

  test("one project has only what was recorded for it, in the words recorded, with its main task's mark while the task is still there", () => {
    const tasks = [task("other"), task("main"), task("sub", { parent_id: "main", title: "sub now" })];
    const chips = projectClosedChips([recorded("sub"), recorded("removed"), recorded("main", { project_id: "p2" })], "p1", tasks);
    expect(chips.map((chip) => [chip.title, chip.group?.id, chip.group?.mark])).toEqual([["sub then", "main", "square"], ["removed then", undefined, undefined]]);
  });

  test("all projects have everything recorded, and a finished or removed project has no mark", () => {
    const chips = allClosedChips([recorded("a", { project_id: "old" }), recorded("b", { project_id: "p2" }), recorded("c", { project_id: "gone" })],
      [project("p1"), project("old", { completed_at: at }), project("p2")]);
    expect(chips.map((chip) => chip.group?.mark)).toEqual([undefined, "square", undefined]);
    expect(groupsOn(withClosed(new Map(), chips), [day], ["p1", "p2"]).map((group) => group.id)).toEqual(["p2"]);
  });

  test("a closed day is never work to do", () => {
    const closed = projectClosedChips([recorded("a"), recorded("b", { date: "2027-01-07" })], "p1", []);
    const only = withClosed(new Map(), closed);
    expect(dayMark(only.get(day)!)).toBe("closed");
    expect(daySummary(only.get(day)!)).toBe("1 closed");
    expect(monthSummary(only, "2027-01")).toBe("2 closed days");
    const mixed = withClosed(projectChips([task("over", { deadline: day, completed: true }), task("due", { deadline: "2027-01-07" })], []), closed);
    expect(dayMark(mixed.get(day)!)).toBe("done");
    expect(daySummary(mixed.get(day)!)).toBe("all done, 1 closed");
    expect(daySummary(mixed.get("2027-01-07")!)).toBe("1 due, 1 closed");
    expect(monthSummary(mixed, "2027-01")).toBe("1 task due");
  });
});
