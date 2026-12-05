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

function detailsFor(label: string): HTMLDetailsElement {
  const node = screen.getByText(label).closest("details");
  if (!(node instanceof HTMLDetailsElement)) throw new Error(`No disclosure for ${label}`);
  return node;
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
  expect(screen.getByRole("heading", { name: "Done" })).toBeVisible();
  expect(screen.getByText(NO_DATA_RECORDED)).toBeVisible();
  expect(screen.getByText("Complete a task to see it here.")).toBeVisible();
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

test("the overall total counts each leaf once, including a task that sits in two planned weeks", () => {
  const shared = task({ id: "shared", title: "Shared essay" });
  const older = week({
    week_start: "2026-10-26",
    week_end: "2026-11-01",
    month: 10,
    completed: 4,
    tasks: [shared],
  });
  const newer = week({ completed: 9, tasks: [task({ id: "shared", title: "Shared essay" })] });
  const loose = task({ id: "loose", title: "Unplanned reading", planned_dates: [] });
  view({ doneWeeks: [older, newer], doneCompleted: 1, doneUnplanned: [loose] });

  expect(screen.getByText("2 completed")).toBeVisible();
  expect(screen.queryByText("13 completed")).not.toBeInTheDocument();
  expect(screen.queryByText("14 completed")).not.toBeInTheDocument();
  expect(screen.getByText("Nov 2 - Nov 8 · 9 done")).toBeVisible();
  expect(screen.getByText("Oct 26 - Nov 1 · 4 done")).toBeVisible();
  expect(screen.getAllByRole("checkbox", { name: "Shared essay, Philosophy" })).toHaveLength(2);
});

test("weeks file under the Monday's year and month, newest disclosure open, with the full cross-month range", async () => {
  const user = userEvent.setup();
  view({
    today: "2026-11-04",
    doneCompleted: 3,
    doneWeeks: [
      week({ week_start: "2025-12-28", week_end: "2026-01-03", year: 2025, month: 12, completed: 1, tasks: [task({ id: "old", title: "December notes" })] }),
      week({ week_start: "2026-10-26", week_end: "2026-11-01", year: 2026, month: 10, completed: 1, tasks: [task({ id: "cross", title: "Cross month" })] }),
      week({ completed: 1, tasks: [task({ id: "current", title: "Current week" })] }),
    ],
  });

  expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
    "Done", "2026", "November", "October", "2025", "December",
  ]);
  const current = detailsFor("Nov 2 - Nov 8 · 1 done");
  const cross = detailsFor("Oct 26 - Nov 1 · 1 done");
  const december = detailsFor("Dec 28 - Jan 3 · 1 done");
  expect(current.open).toBe(true);
  expect(cross.open).toBe(false);
  expect(december.open).toBe(false);
  expect(current).toHaveTextContent("This week");
  expect(cross).not.toHaveTextContent("This week");
  expect(screen.getByRole("heading", { name: "October" }).closest(".done-month")).toContainElement(screen.getByText("Oct 26 - Nov 1 · 1 done"));
  expect(screen.getByRole("heading", { name: "November" }).closest(".done-month")).not.toContainElement(screen.getByText("Oct 26 - Nov 1 · 1 done"));

  await user.click(screen.getByText("Oct 26 - Nov 1 · 1 done"));
  expect(cross.open).toBe(true);
  expect(current.open).toBe(true);
  cross.querySelector("summary")?.focus();
  await user.keyboard("{Enter}");
  expect(cross.open).toBe(false);
});

test("completed rows stay compact: checked, enabled, and without per-row metadata or actions", () => {
  const child = task({
    id: "child",
    title: "Outline the argument",
    parent_id: "parent-1",
    parent_title: "Essay",
    deadline: "2026-11-20",
    estimate_minutes: 45,
    planned_dates: ["2026-11-03"],
  });
  view({ doneWeeks: [week({ tasks: [child], completed: 1 })], doneCompleted: 1 });
  const checkbox = screen.getByRole("checkbox", { name: "Outline the argument, Philosophy, Essay" });
  const row = checkbox.closest("li") as HTMLElement;
  expect(checkbox).toBeChecked();
  expect(checkbox).toBeEnabled();
  expect(row.querySelector(".done-title")).toHaveTextContent("Outline the argument");
  expect(row.querySelector(".done-title")).not.toHaveTextContent("Philosophy");
  expect(within(row).getByText("Philosophy, Essay")).toHaveClass("atelier-sr-only");
  expect(row).not.toHaveTextContent("2026-11-20");
  expect(row).not.toHaveTextContent("45");
  expect(row).not.toHaveTextContent("Start");
  expect(within(row).queryByRole("button")).not.toBeInTheDocument();
  expect(row).toHaveClass("done-row");
});

test("unchecking reopens that task, and a rejection keeps it checked with a retry that can succeed", async () => {
  const user = userEvent.setup();
  reopen.mockRejectedValueOnce(new Error("The service could not save this change."));
  view();
  const checkbox = screen.getByRole("checkbox", { name: "Read notes, Philosophy" });
  checkbox.focus();
  await user.keyboard(" ");
  expect(reopen).toHaveBeenCalledTimes(1);
  expect(reopen).toHaveBeenCalledWith("task-1");
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Couldn't reopen 'Read notes'. The service could not save this change.");
  expect(checkbox).toBeChecked();
  expect(checkbox).toBeEnabled();
  expect(checkbox).toHaveFocus();
  await user.tab();
  const retry = screen.getByRole("button", { name: "Try again" });
  expect(retry).toHaveFocus();
  await user.click(retry);
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(reopen).toHaveBeenCalledTimes(2);
  expect(checkbox).toBeChecked();
  await waitFor(() => expect(checkbox).toHaveFocus());
});

test("a non-error rejection still names the task and keeps the checkbox checked", async () => {
  const user = userEvent.setup();
  reopen.mockRejectedValueOnce("offline").mockRejectedValueOnce(null);
  view();
  const checkbox = screen.getByRole("checkbox", { name: "Read notes, Philosophy" });
  await user.click(checkbox);
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't reopen 'Read notes'. offline");
  expect(checkbox).toBeChecked();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't reopen 'Read notes'. Try again in a moment.");
  expect(checkbox).toBeChecked();
  expect(reopen).toHaveBeenCalledTimes(2);
});

test("tasks with no planned week get their own group, open when it is the only group", async () => {
  const user = userEvent.setup();
  const loose = [
    task({ id: "loose-1", title: "Loose one", planned_dates: [] }),
    task({ id: "loose-2", title: "Loose two", planned_dates: [] }),
  ];
  const { rerender } = view({ doneCompleted: 1, doneUnplanned: loose });
  const group = detailsFor("No planned week · 2 done");
  expect(group.open).toBe(false);
  expect(screen.getByText("3 completed")).toBeVisible();
  await user.click(screen.getByText("No planned week · 2 done"));
  expect(group.open).toBe(true);
  expect(screen.getByRole("checkbox", { name: "Loose one, Philosophy" })).toBeChecked();

  rerender(<DoneView doneWeeks={[]} doneCompleted={0} doneUnplanned={loose} today="2026-11-04" onReopenTask={reopen} />);
  expect(screen.getByText("2 completed")).toBeVisible();
  expect(screen.queryByRole("heading", { name: "2026" })).not.toBeInTheDocument();

  render(<DoneView doneWeeks={[]} doneCompleted={0} doneUnplanned={[loose[0]]} today="2026-11-04" onReopenTask={reopen} />);
  expect(detailsFor("No planned week · 1 done").open).toBe(true);
});

test("a long title stays in the compact row while a refresh keeps the tasks on screen", () => {
  const title = "A very long completed leaf title that has to wrap inside the drawer instead of widening the page";
  view({
    loading: true,
    doneWeeks: [week({ tasks: [task({ title })], completed: 1 })],
  });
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
  await user.click(screen.getByRole("checkbox", { name: "Read notes, Philosophy" }));
  expect(await screen.findByText(NO_DATA_RECORDED)).toBeVisible();
});
