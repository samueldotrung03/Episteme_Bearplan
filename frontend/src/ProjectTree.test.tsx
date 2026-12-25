import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { ApiError, type Project, type Task } from "./api";
import { ProjectTree } from "./ProjectTree";
import { chooseRowAction } from "./test-rowMenu";

const at = "2026-12-25T12:00:00Z";
const project: Project = { id: "p", name: "History essay", is_default: false, completed_at: null, created_at: at, updated_at: at, revision: 1 };

function task(id: string, title: string, parent_id: string | null = null, over: Partial<Task> = {}): Task {
  return {
    id, title, parent_id, project_id: "p", notes: "", deadline: null, estimate_minutes: null, completed: false, completed_at: null,
    subtask_count: 0, completed_subtask_count: 0, created_at: at, updated_at: at, revision: 1, ...over,
  };
}

const tasks = [
  task("research", "Research", null, { subtask_count: 2, completed_subtask_count: 1, deadline: "2026-12-30", estimate_minutes: 360 }),
  task("sources", "Find sources", "research", { subtask_count: 2, completed_subtask_count: 2, completed: true }),
  task("library", "Library search", "sources", { completed: true }),
  task("ask", "Ask the TA", "sources", { completed: true }),
  task("notes", "Take notes", "research", { deadline: "2026-12-29", estimate_minutes: 90 }),
  task("submit", "Submit"),
];

function view(over: Partial<Parameters<typeof ProjectTree>[0]> = {}) {
  const props = {
    project, tasks, progress: { completed: 2, total: 4 }, today: "2026-12-25", locked: false,
    onToggle: vi.fn(async () => {}), onMove: vi.fn(async () => null), onAddSubtask: vi.fn(), onEditTask: vi.fn(), onEditProject: vi.fn(), onAddTask: vi.fn(), ...over,
  };
  render(<ProjectTree {...props} />);
  return props;
}
/** The row's own line, without the rows nested under it. */
const row = (title: string) => screen.getByText(title, { selector: ".tree-title" }).closest(".tree-row") as HTMLElement;
const level = (title: string) => row(title).closest("li")!.getAttribute("aria-level");

test("shows the project and three levels of tasks, each at its level", () => {
  view();
  expect(["History essay", "Research", "Find sources", "Library search"].map(level)).toEqual(["1", "2", "3", "4"]);
  expect(within(screen.getByRole("list", { name: "Subtasks of Find sources" })).getAllByRole("listitem")).toHaveLength(2);
  for (const heading of ["Task", "Progress", "Due", "Time"]) expect(screen.getByText(heading, { selector: ".tree-head > span" })).toBeInTheDocument();
});

test("only lowest-level tasks have a checkbox", () => {
  view();
  expect(screen.getAllByRole("checkbox")).toHaveLength(4);
  for (const title of ["Library search", "Ask the TA", "Take notes", "Submit"]) expect(screen.getByRole("checkbox", { name: title })).toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Research" })).not.toBeInTheDocument();
});

test("parents count their own subtasks, the project counts its work, and finished tasks say Done", () => {
  view();
  expect(within(row("Research")).getByText("1 of 2")).toBeInTheDocument();
  expect(within(row("Find sources")).getByText("2 of 2")).toBeInTheDocument();
  expect(within(row("History essay")).getByText("2 of 4")).toBeInTheDocument();
  expect(within(row("Library search")).getByText("Done")).toBeInTheDocument();
  expect(within(row("Take notes")).queryByText("Done")).not.toBeInTheDocument();
});

test("rows show their own due date and the time under them; the project shows its last due date and total", () => {
  view();
  expect(row("Research")).toHaveTextContent(/Dec 30.*1 h 30 min/);
  expect(row("Take notes")).toHaveTextContent(/Dec 29.*1 h 30 min/);
  expect(row("History essay")).toHaveTextContent(/Dec 30.*1 h 30 min/);
});

const time = (title: string) => row(title).querySelector(".tree-time")?.textContent;

test("moving an estimated task under another keeps the project's total", () => {
  const flat = [task("draft", "Draft", null, { estimate_minutes: 360 }), task("outline", "Outline", "draft", { estimate_minutes: 360 }), task("submit", "Submit", null, { estimate_minutes: 360 })];
  view({ tasks: flat });
  expect(["History essay", "Draft", "Submit"].map(time)).toEqual(["Time 12 h", "Time 6 h", "Time 6 h"]);
  cleanup();
  view({ tasks: flat.map((item) => (item.id === "submit" ? { ...item, parent_id: "draft" } : item)) });
  expect(["History essay", "Draft", "Submit"].map(time)).toEqual(["Time 12 h", "Time 12 h", "Time 6 h"]);
});

test("a parent shows its own estimate while nothing on the lowest level has one", () => {
  view({ tasks: [task("draft", "Draft", null, { estimate_minutes: 120 }), task("part", "Part", "draft", { estimate_minutes: 60 }), task("step", "Step", "part")] });
  expect(["History essay", "Draft", "Part", "Step"].map(time)).toEqual(["Time 2 h", "Time 2 h", "Time 1 h", ""]);
});

test("a lowest-level task's title is read once, as its checkbox's name", () => {
  view();
  expect(screen.getByText("Take notes", { selector: ".tree-title" })).toHaveAttribute("aria-hidden", "true");
  expect(screen.getByRole("checkbox", { name: "Take notes" })).toBeInTheDocument();
  expect(screen.getByText("Research", { selector: ".tree-title" })).not.toHaveAttribute("aria-hidden");
});

test("a parent closes and opens from the keyboard and stays closed when the tasks change", async () => {
  const user = userEvent.setup();
  const props = { project, tasks, progress: { completed: 2, total: 4 }, locked: false, onToggle: vi.fn(), onMove: vi.fn(), onAddSubtask: vi.fn(), onEditTask: vi.fn(), onEditProject: vi.fn(), onAddTask: vi.fn() };
  const { rerender } = render(<ProjectTree {...props} />);
  const toggle = screen.getByRole("button", { name: "Subtasks of Research" });
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  toggle.focus();
  await user.keyboard("{Enter}");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(toggle).toHaveFocus();
  expect(screen.queryByText("Take notes", { selector: ".tree-title" })).not.toBeInTheDocument();
  rerender(<ProjectTree {...props} tasks={[...tasks, task("print", "Print it")]} />);
  // The checkbox's own label holds the title too, so look at the row's title.
  expect(screen.getByText("Print it", { selector: ".tree-title" })).toBeInTheDocument();
  expect(screen.queryByText("Take notes", { selector: ".tree-title" })).not.toBeInTheDocument();
  await user.keyboard("{Enter}");
  expect(screen.getByText("Take notes", { selector: ".tree-title" })).toBeInTheDocument();
});

test("main tasks cycle three shapes; subtasks have none", () => {
  view({ tasks: ["One", "Two", "Three", "Four"].map((title) => task(title, title)) });
  const mark = (title: string) => row(title).querySelector(".tree-mark")?.getAttribute("data-mark");
  expect(["One", "Two", "Three", "Four"].map(mark)).toEqual(["circle", "square", "diamond", "circle"]);
  expect(mark("History essay")).toBeUndefined();
});

test("ticking a task asks for its completion, and a refusal is shown on its row", async () => {
  const user = userEvent.setup();
  const onToggle = vi.fn().mockRejectedValueOnce(new ApiError("Could not save."));
  view({ onToggle });
  await user.click(screen.getByRole("checkbox", { name: "Take notes" }));
  expect(onToggle).toHaveBeenCalledWith(tasks[4], true);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not save.");
  expect(row("Take notes")).toContainElement(screen.getByRole("alert"));
  onToggle.mockResolvedValue(undefined);
  await user.click(screen.getByRole("checkbox", { name: "Library search" }));
  await waitFor(() => expect(onToggle).toHaveBeenLastCalledWith(tasks[2], false));
});

test("checkboxes wait while another change is saving", () => {
  view({ locked: true });
  expect(screen.getByRole("checkbox", { name: "Submit" })).toBeDisabled();
});

test("each row's menu opens its editor", async () => {
  const user = userEvent.setup();
  const { onEditTask, onEditProject } = view();
  await chooseRowAction(user, "Find sources", "Edit");
  expect(onEditTask).toHaveBeenCalledWith(tasks[1]);
  await chooseRowAction(user, "History essay", "Edit project");
  expect(onEditProject).toHaveBeenCalled();
});

test("an empty project offers Add task", async () => {
  const user = userEvent.setup();
  const { onAddTask } = view({ tasks: [], progress: { completed: 0, total: 0 } });
  expect(screen.getByText("No tasks yet")).toBeInTheDocument();
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Add task" }));
  expect(onAddTask).toHaveBeenCalledWith(expect.any(HTMLElement));
});
