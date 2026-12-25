import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { DoneView, type DoneTask, type DoneWeek } from "./DoneView";
import { NO_DATA_RECORDED } from "./EmptyState";

function task(over: Partial<DoneTask> = {}): DoneTask {
  return {
    id: "task-1",
    title: "Read notes",
    project_id: "project-1",
    project_name: "Philosophy",
    parent_id: null,
    parent_title: null,
    completed_at: "2026-11-04T18:00:00.000000Z",
    deadline: "2026-11-06",
    estimate_minutes: 30,
    planned_dates: ["2026-11-03", "2026-11-04"],
    ...over,
  };
}

function week(over: Partial<DoneWeek> = {}): DoneWeek {
  return {
    week_start: "2026-11-02",
    week_end: "2026-11-08",
    year: 2026,
    month: 11,
    completed: 1,
    tasks: [task()],
    ...over,
  };
}

const reopen = vi.fn(async () => {});

function view(over: Partial<Parameters<typeof DoneView>[0]> = {}) {
  return render(<DoneView
    doneWeeks={[week()]}
    doneCompleted={1}
    doneUnplanned={[]}
    today="2026-11-04"
    onReopenTask={reopen}
    {...over}
  />);
}

beforeEach(() => reopen.mockReset().mockResolvedValue(undefined));

test("an empty done list explains that nothing is completed yet", () => {
  view({ doneWeeks: [], doneCompleted: 0, doneUnplanned: [] });
  expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
  expect(screen.getByText(NO_DATA_RECORDED)).toBeVisible();
  expect(screen.getByText("Complete a task or finish a project to see it here.")).toBeVisible();
  expect(screen.queryByText(/^\d+ completed$/)).not.toBeInTheDocument();
  expect(screen.queryByText("No planned week")).not.toBeInTheDocument();
});

test("loading and a failed read do not pretend the list is empty", async () => {
  const user = userEvent.setup();
  const onRetry = vi.fn();
  const { rerender } = view({ doneWeeks: [], doneCompleted: 0, loading: true });
  expect(screen.getByRole("status")).toHaveTextContent("Loading completed tasks…");
  expect(screen.queryByText(NO_DATA_RECORDED)).not.toBeInTheDocument();

  rerender(<DoneView doneWeeks={[]} doneCompleted={0} doneUnplanned={[]} today="2026-11-04" onReopenTask={reopen} error="Completed tasks could not be loaded." />);
  expect(screen.getByRole("alert")).toHaveTextContent("Completed tasks could not be loaded.");
  expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  expect(screen.queryByText(NO_DATA_RECORDED)).not.toBeInTheDocument();

  rerender(<DoneView doneWeeks={[]} doneCompleted={0} doneUnplanned={[]} today="2026-11-04" onReopenTask={reopen} error="Completed tasks could not be loaded." onRetry={onRetry} />);
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test("the total counts each leaf once and a task in two planned weeks shows under both weeks", () => {
  const older = week({ week_start: "2026-10-26", week_end: "2026-11-01", month: 10, completed: 4, tasks: [task({ id: "shared", title: "Shared essay" })] });
  const newer = week({ completed: 9, tasks: [task({ id: "shared", title: "Shared essay" })] });
  const loose = task({ id: "loose", title: "Unplanned reading", planned_dates: [] });
  view({ doneWeeks: [older, newer], doneCompleted: 1, doneUnplanned: [loose] });
  expect(screen.getByText("2 completed")).toBeInTheDocument();
  const panel = screen.getByRole("region", { name: "Philosophy" });
  expect(within(panel).getByText("2")).toHaveClass("count");
  expect(within(panel).getAllByRole("button", { name: "Reopen Shared essay, Philosophy" })).toHaveLength(2);
});

test("a panel per project, in the Projects order, with its weeks newest first and the current week named", () => {
  view({
    today: "2026-11-04",
    doneCompleted: 3,
    projectOrder: ["project-2", "project-1"],
    doneWeeks: [
      week({ week_start: "2026-10-26", week_end: "2026-11-01", tasks: [task({ id: "old", title: "Old notes" })] }),
      week({ tasks: [task({ id: "current", title: "Current week" }), task({ id: "other", title: "Other project", project_id: "project-2", project_name: "Biology" })] }),
    ],
  });
  expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"))).toEqual(["Biology", "Philosophy"]);
  const philosophy = screen.getByRole("region", { name: "Philosophy" });
  expect(within(philosophy).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
    "This week · November 2 – 8, 2026", "October 26 – November 1, 2026",
  ]);
});

test("a row shows the task struck through with its step, plan, deadline and estimate, and a Reopen button", () => {
  const child = task({ id: "child", title: "Outline the argument", parent_id: "parent-1", parent_title: "Essay", deadline: "2026-11-20", estimate_minutes: 45, planned_dates: ["2026-11-03"] });
  view({ doneWeeks: [week({ tasks: [child], completed: 1 })], doneCompleted: 1 });
  const row = screen.getByRole("button", { name: "Reopen Outline the argument, Philosophy, Essay" }).closest("li") as HTMLElement;
  expect(row).toHaveClass("row", "is-done", "done-row");
  expect(row.querySelector(".done-title")).toHaveTextContent("Outline the argument");
  expect(row).toHaveTextContent("Step of Essay · Planned Tue 3 · Due Fri 20 · 45 min");
});

test("Reopen reopens that task, and a rejection keeps it listed with a retry that can succeed", async () => {
  const user = userEvent.setup();
  reopen.mockRejectedValueOnce(new Error("The service could not save this change."));
  view();
  await user.click(screen.getByRole("button", { name: "Reopen Read notes, Philosophy" }));
  expect(reopen).toHaveBeenCalledWith("task-1");
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't reopen 'Read notes'. The service could not save this change.");
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(reopen).toHaveBeenCalledTimes(2);
});

test("a non-error rejection still names the task", async () => {
  const user = userEvent.setup();
  reopen.mockRejectedValueOnce("offline").mockRejectedValueOnce(null);
  view();
  await user.click(screen.getByRole("button", { name: "Reopen Read notes, Philosophy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't reopen 'Read notes'. offline");
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't reopen 'Read notes'. Try again in a moment.");
  expect(reopen).toHaveBeenCalledTimes(2);
});

test("tasks with no planned week sit under Not planned", () => {
  const loose = [task({ id: "loose-1", title: "Loose one", planned_dates: [] }), task({ id: "loose-2", title: "Loose two", planned_dates: [] })];
  view({ doneWeeks: [], doneCompleted: 0, doneUnplanned: loose });
  expect(screen.getByRole("heading", { name: "Not planned" })).toBeInTheDocument();
  expect(screen.getByText("2 completed")).toBeInTheDocument();
  expect(screen.getByText("Loose one")).toBeVisible();
});

test("a refresh keeps the tasks on screen", () => {
  const title = "A very long completed leaf title that has to wrap inside the panel instead of widening the page";
  view({ loading: true, doneWeeks: [week({ tasks: [task({ title })], completed: 1 })] });
  expect(screen.getByRole("status")).toHaveTextContent("Loading completed tasks…");
  expect(screen.getByText(title)).toHaveClass("done-title");
  expect(screen.getByText("Service today is November 4, 2026.")).toBeInTheDocument();
});

test("reopening removes the leaf after the save is confirmed", async () => {
  const user = userEvent.setup();
  function Host() {
    const [tasks, setTasks] = useState([task()]);
    return <DoneView
      doneWeeks={tasks.length ? [week({ tasks, completed: tasks.length })] : []}
      doneCompleted={tasks.length}
      doneUnplanned={[]}
      today="2026-11-04"
      onReopenTask={async (id) => { setTasks((current) => current.filter((item) => item.id !== id)); }}
    />;
  }
  render(<Host />);
  await user.click(screen.getByRole("button", { name: "Reopen Read notes, Philosophy" }));
  expect(await screen.findByText(NO_DATA_RECORDED)).toBeVisible();
});

describe("finished projects", () => {
  const finished = (id: string, name: string, at: string, completed = 1, hasDraft = false) => ({
    project: { id, name, is_default: false, completed_at: at, created_at: at, updated_at: at, revision: 2 },
    progress: { completed, total: completed }, hasDraft,
  });

  test("come first, newest first, with their tasks closed and no Reopen per task", async () => {
    const user = userEvent.setup();
    const shared = task({ id: "shared", title: "Outline", project_id: "essay", project_name: "Essay" });
    view({
      doneWeeks: [week({ tasks: [shared, task()] }), week({ week_start: "2026-10-26", week_end: "2026-11-01", tasks: [shared] })],
      finished: [finished("old", "Old lab", "2025-05-01T19:00:00.000000Z", 0), finished("essay", "Essay", "2026-11-04T19:00:00.000000Z")],
      onReopenProject: vi.fn(async () => {}),
    });
    expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"))).toEqual(["Essay", "Old lab", "Philosophy"]);
    const essay = within(screen.getByRole("region", { name: "Essay" }));
    expect(essay.getByText("Finished Nov 4")).toBeVisible();
    expect(essay.getByText("1 of 1 done")).toBeVisible();
    expect(essay.getByText("Outline")).not.toBeVisible();
    await user.click(essay.getByRole("button", { name: /^Completed tasks\s?in Essay$/ }));
    expect(essay.getAllByText("Outline")).toHaveLength(1);
    expect(essay.getByText("Outline")).toBeVisible();
    expect(essay.getAllByRole("button", { name: /Reopen/ })).toHaveLength(1);
    const old = within(screen.getByRole("region", { name: "Old lab" }));
    expect(old.getByText("Finished May 1, 2025")).toBeVisible();
    expect(old.getByText("No tasks")).toBeVisible();
    expect(old.queryByRole("button", { name: /Completed tasks/ })).not.toBeInTheDocument();
  });

  test("a task names the month of its latest planned day and of its deadline", async () => {
    const user = userEvent.setup();
    const twice = task({ project_id: "essay", project_name: "Essay", planned_dates: ["2026-10-28", "2026-11-03"], deadline: "2027-01-08" });
    view({
      doneWeeks: [week({ tasks: [twice] }), week({ week_start: "2026-10-26", week_end: "2026-11-01", tasks: [twice] })],
      finished: [finished("essay", "Essay", "2026-11-04T19:00:00.000000Z")], onReopenProject: vi.fn(async () => {}),
    });
    await user.click(screen.getByRole("button", { name: /^Completed tasks\s?in Essay$/ }));
    expect(screen.getByText(/Planned Nov 3 · Due .*Jan 8, 2027 · 30 min/)).toBeVisible();
  });

  test("Reopen sends the project once; a refusal is shown in its panel", async () => {
    const user = userEvent.setup();
    const onReopenProject = vi.fn(async () => {}).mockRejectedValueOnce(new Error("The service could not save this change."));
    const entry = finished("essay", "Essay", "2026-11-04T19:00:00.000000Z", 1, true);
    view({ doneWeeks: [], doneCompleted: 0, finished: [entry], onReopenProject });
    expect(screen.queryByText(NO_DATA_RECORDED)).not.toBeInTheDocument();
    expect(screen.getByText("A task draft is kept here. Reopen the project to continue it.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: /^Reopen\s?“Essay”$/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The service could not save this change.");
    expect(onReopenProject).toHaveBeenCalledExactlyOnceWith(entry.project);
  });
});
