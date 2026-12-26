import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { vi } from "vitest";
import { ApiError, type Project, type Task } from "./api";
import { ProjectTree } from "./ProjectTree";
import { canMoveTo, hasValidParent, indexTasks, validParents } from "./projectTreeMoves";
import { chooseRowAction } from "./test-rowMenu";

const at = "2026-12-25T12:00:00Z";
const project: Project = { id: "p", name: "History essay", is_default: false, completed_at: null, created_at: at, updated_at: at, revision: 1 };

function task(id: string, title: string, parent_id: string | null = null): Task {
  return {
    id, title, parent_id, project_id: "p", notes: "", deadline: null, estimate_minutes: null, completed: false, completed_at: null,
    subtask_count: 0, completed_subtask_count: 0, created_at: at, updated_at: at, revision: 1,
  };
}
/** Research > Find sources > Library search; Research > Take notes; Draft > Outline; Submit. */
const start = [
  task("research", "Research"), task("sources", "Find sources", "research"), task("library", "Library search", "sources"),
  task("notes", "Take notes", "research"), task("draft", "Draft"), task("outline", "Outline", "draft"), task("submit", "Submit"),
];
const ids = (tasks: Task[]) => tasks.map((item) => item.id);

describe("where a task can go", () => {
  const placed = indexTasks(start);

  test("levels and heights", () => {
    expect(["research", "sources", "library"].map((id) => placed.level.get(id))).toEqual([1, 2, 3]);
    expect(["research", "sources", "library"].map((id) => placed.height.get(id))).toEqual([3, 2, 1]);
  });

  test("a task alone fits under every other task on the first two levels", () => {
    expect(ids(validParents(placed, "submit"))).toEqual(["research", "sources", "notes", "draft", "outline"]);
  });

  test("a task's own parent, itself and what is under it are left out", () => {
    expect(ids(validParents(placed, "sources"))).toEqual(["draft", "submit"]);
    expect(canMoveTo(placed, "sources", "sources")).toBe(false);
    expect(canMoveTo(placed, "sources", "library")).toBe(false);
    expect(canMoveTo(placed, "sources", "research")).toBe(false);
  });

  test("subtasks count toward the three levels", () => {
    expect(ids(validParents(placed, "draft"))).toEqual(["research", "submit"]);
    expect(validParents(placed, "research")).toEqual([]);
  });

  test("only a subtask can become a main task", () => {
    expect(canMoveTo(placed, "library", null)).toBe(true);
    expect(canMoveTo(placed, "submit", null)).toBe(false);
  });

  test("another project's task and an unknown task are not places to go", () => {
    expect(canMoveTo(indexTasks([...start, { ...task("other", "Other"), project_id: "q" }]), "submit", "other")).toBe(false);
    expect(canMoveTo(placed, "submit", "gone")).toBe(false);
  });

  test("a completed task is not a place to go", () => {
    const done = indexTasks(start.map((item) => (item.id === "draft" ? { ...item, completed: true } : item)));
    expect(canMoveTo(done, "submit", "draft")).toBe(false);
    expect(ids(validParents(done, "submit"))).toEqual(["research", "sources", "notes", "outline"]);
    const allDone = indexTasks(start.map((item) => ({ ...item, completed: item.id !== "submit" })));
    expect(hasValidParent(allDone, "submit")).toBe(false);
  });

  /** `mains` main tasks, each with two subtasks, the first of which has one more under it. */
  const many = (mains: number) => Array.from({ length: mains }, (_, n) => [
    task(`m${n}`, `Main ${n}`), task(`a${n}`, `First ${n}`, `m${n}`), task(`x${n}`, `Deep ${n}`, `a${n}`), task(`b${n}`, `Second ${n}`, `m${n}`),
  ]).flat();

  test("the answers match the rules worked out the long way", () => {
    const tasks = many(6).map((item, n) => (n % 7 === 3 ? { ...item, completed: true } : item));
    const line = (id: string | null): string[] => {
      const found = tasks.find((item) => item.id === id);
      return found ? [found.id, ...line(found.parent_id)] : [];
    };
    const index = indexTasks(tasks);
    for (const moving of tasks) {
      const height = Math.max(...tasks.map((item) => line(item.id).indexOf(moving.id) + 1));
      const expected = tasks.filter((parent) => !parent.completed && parent.id !== moving.parent_id
        && !line(parent.id).includes(moving.id) && line(parent.id).length + height <= 3);
      expect(ids(validParents(index, moving.id))).toEqual(ids(expected));
      expect(hasValidParent(index, moving.id)).toBe(expected.length > 0);
    }
  });

  test("600 tasks are read a bounded number of times", () => {
    let reads = 0;
    const tasks = many(150).map((item) => {
      const { parent_id: parentId } = item;
      return Object.defineProperty({ ...item }, "parent_id", { enumerable: true, get: () => { reads += 1; return parentId; } });
    });
    const index = indexTasks(tasks);
    // Every other main task and its two subtasks.
    expect(validParents(index, "b0")).toHaveLength(150 * 3 - 2);
    expect(reads).toBeLessThan(600 * 20);
  });
});

/** Keeps the tasks as the server would, so a move shows where it landed. With `show` false, reading them after a move fails. */
function setup(save: (id: string, parentId: string | null) => Promise<void> = async () => {}, initial = start, show = true) {
  const onMove = vi.fn(async (moved: Task, parentId: string | null, _done: string) => {
    await save(moved.id, parentId);
    const place = () => setTasks((current) => current.map((item) => (item.id === moved.id ? { ...item, parent_id: parentId } : item)));
    if (show) place();
    else { setLoadFailed(true); later = place; }
    return moved.parent_id;
  });
  let later = () => {};
  let setLoadFailed!: (failed: boolean) => void;
  let setTasks!: (change: (current: Task[]) => Task[]) => void;
  const onAddSubtask = vi.fn();
  function Harness() {
    const [tasks, set] = useState(initial);
    const [loadFailed, setFailed] = useState(false);
    setTasks = set;
    setLoadFailed = setFailed;
    return <ProjectTree project={project} tasks={tasks} progress={{ completed: 0, total: 4 }} locked={loadFailed} loadFailed={loadFailed}
      onToggle={async () => {}} onMove={onMove} onAddSubtask={onAddSubtask} onEditTask={() => {}} onEditProject={() => {}} onAddTask={() => {}} />;
  }
  render(<Harness />);
  /** The tasks are read again after a failed read. */
  const retry = () => act(() => { setLoadFailed(false); later(); });
  return { onMove, onAddSubtask, retry };
}
const title = (text: string) => screen.getByText(text, { selector: ".tree-row .tree-title" });
const row = (text: string) => title(text).closest(".tree-row") as HTMLElement;
const parentList = (text: string) => row(text).closest("ul")!.getAttribute("aria-label");
const menuButton = (text: string) => within(row(text)).getByRole("button", { name: `More actions for ${text}` });
const moved = (onMove: ReturnType<typeof setup>["onMove"]) => onMove.mock.calls.map(([item, parentId]) => [item.id, parentId]);

async function openMenu(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(menuButton(text));
  return (await screen.findAllByRole("menuitem", { hidden: true })).map((item) => item.textContent);
}
async function pickParent(user: ReturnType<typeof userEvent.setup>, text: string, parent: string) {
  await chooseRowAction(user, text, "Make subtask of…");
  await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: new RegExp(`^${parent}`) }));
}

describe("from the row menu", () => {
  test.each([
    ["a main task offers no Make main task", "Submit", ["Edit", "Add subtask", "Make subtask of…"]],
    ["a third-level task offers no Add subtask", "Library search", ["Edit", "Make subtask of…", "Make main task"]],
    ["a task with no place to go offers no move", "Research", ["Edit", "Add subtask"]],
  ])("%s", async (_what, text, items) => {
    const user = userEvent.setup();
    setup();
    expect(await openMenu(user, text)).toEqual(items);
  });

  test("the list holds only the parents a task fits under", async () => {
    const user = userEvent.setup();
    setup();
    await chooseRowAction(user, "Draft", "Make subtask of…");
    const list = within(await screen.findByRole("dialog", { name: "Make “Draft” a subtask of" })).getByRole("list");
    expect(within(list).getAllByRole("button").map((item) => item.textContent)).toEqual(["Research", "Submit"]);
  });

  test("the list leaves out completed tasks", async () => {
    const user = userEvent.setup();
    setup(undefined, start.map((item) => (item.id === "submit" ? { ...item, completed: true } : item)));
    await chooseRowAction(user, "Draft", "Make subtask of…");
    const list = within(await screen.findByRole("dialog")).getByRole("list");
    expect(within(list).getAllByRole("button").map((item) => item.textContent)).toEqual(["Research"]);
  });

  test("Add subtask asks for the form with this task as the parent", async () => {
    const user = userEvent.setup();
    const { onAddSubtask } = setup();
    await chooseRowAction(user, "Find sources", "Add subtask");
    expect(onAddSubtask).toHaveBeenCalledWith(expect.objectContaining({ id: "sources" }));
  });

  test("picking a parent moves the task, opens that parent and focuses the task", async () => {
    const user = userEvent.setup();
    const { onMove } = setup();
    await user.click(screen.getByRole("button", { name: "Subtasks of Draft" }));
    expect(screen.queryByText("Outline", { selector: ".tree-title" })).not.toBeInTheDocument();
    await pickParent(user, "Submit", "Draft");
    await waitFor(() => expect(parentList("Submit")).toBe("Subtasks of Draft"));
    expect(moved(onMove)).toEqual([["submit", "draft"]]);
    await waitFor(() => expect(menuButton("Submit")).toHaveFocus());
  });

  test("Make main task moves it to the top level", async () => {
    const user = userEvent.setup();
    const { onMove } = setup();
    await chooseRowAction(user, "Library search", "Make main task");
    await waitFor(() => expect(parentList("Library search")).toBe("Tasks in History essay"));
    expect(moved(onMove)).toEqual([["library", null]]);
  });

  test("a refusal shows its message on the row and changes nothing", async () => {
    const user = userEvent.setup();
    setup(async () => { throw new ApiError("Draft has planned dates."); });
    await pickParent(user, "Submit", "Draft");
    expect(await within(row("Submit")).findByRole("alert")).toHaveTextContent("Draft has planned dates.");
    expect(parentList("Submit")).toBe("Tasks in History essay");
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  test("Undo moves the task back to the parent it had", async () => {
    const user = userEvent.setup();
    const { onMove } = setup();
    await chooseRowAction(user, "Library search", "Make main task");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Moved Library search."));
    await user.click(within(screen.getByRole("status")).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(parentList("Library search")).toBe("Subtasks of Find sources"));
    expect(moved(onMove)).toEqual([["library", null], ["library", "sources"]]);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await waitFor(() => expect(menuButton("Library search")).toHaveFocus());
  });

  test("Tab goes from the moved row's menu button to Undo and on to the next row", async () => {
    const user = userEvent.setup();
    setup();
    await chooseRowAction(user, "Outline", "Make main task");
    await screen.findByRole("button", { name: "Undo" });
    await waitFor(() => expect(menuButton("Outline")).toHaveFocus());
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    await user.tab();
    expect(screen.getByRole("button", { name: "Undo" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(menuButton("Outline")).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(within(row("Submit")).getByRole("checkbox")).toHaveFocus();
  });

  test("Undo says why it waits while another move is saving", async () => {
    const user = userEvent.setup();
    let finish = () => {};
    let saves = 0;
    const { onMove } = setup(() => (saves++ === 0 ? Promise.resolve() : new Promise((resolve) => { finish = resolve; })));
    await chooseRowAction(user, "Library search", "Make main task");
    const undo = await screen.findByRole("button", { name: "Undo" });
    await waitFor(() => expect(undo).not.toHaveAttribute("aria-disabled"));
    await chooseRowAction(user, "Outline", "Make main task");
    await waitFor(() => expect(undo).toHaveAttribute("aria-disabled", "true"));
    expect(undo).toHaveAccessibleDescription("Undo works again once the tasks are saved and up to date.");
    await user.click(undo);
    expect(onMove).toHaveBeenCalledTimes(2);
    await act(async () => finish());
    await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).not.toHaveAttribute("aria-disabled"));
  });

  test("when reading the tasks fails after a move, focus does not jump once they are read again", async () => {
    const user = userEvent.setup();
    const { retry } = setup(undefined, start, false);
    await chooseRowAction(user, "Library search", "Make main task");
    await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).toHaveAttribute("aria-disabled", "true"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    const elsewhere = screen.getByRole("button", { name: "Subtasks of Draft" });
    act(() => elsewhere.focus());
    retry();
    expect(parentList("Library search")).toBe("Tasks in History essay");
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(elsewhere).toHaveFocus();
  });

  test("the Undo message leaves after a while, but waits while it is focused", async () => {
    const user = userEvent.setup();
    setup();
    await chooseRowAction(user, "Library search", "Make main task");
    const undo = await screen.findByRole("button", { name: "Undo" });
    // Let the row take focus first, as it does after every move.
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    vi.useFakeTimers();
    try {
      act(() => undo.focus());
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(undo).toBeInTheDocument();
      act(() => undo.blur());
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(undo).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });
});

/** jsdom has no PointerEvent; a MouseEvent carries the button and position. */
function pointer(target: Element, type: string, x = 0, y = 0) {
  fireEvent(target, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }));
}
function dragOver(from: string, to: Element) {
  pointer(title(from), "pointerdown");
  pointer(title(from), "pointermove", 10, 10);
  pointer(to, "pointermove", 40, 40);
}
const card = () => document.querySelector(".tree-drag-card");

describe("by dragging", () => {
  test("a valid row is marked, and a drop there makes a subtask", async () => {
    const { onMove } = setup();
    dragOver("Submit", title("Draft"));
    expect(row("Draft")).toHaveClass("is-drop-target");
    expect(row("Draft")).toHaveTextContent("Make subtask of Draft");
    expect(row("Submit")).toHaveClass("is-dragged");
    expect(card()).toHaveTextContent("Submit");
    pointer(title("Draft"), "pointerup", 40, 40);
    expect(card()).toBeNull();
    await waitFor(() => expect(parentList("Submit")).toBe("Subtasks of Draft"));
    expect(moved(onMove)).toEqual([["submit", "draft"]]);
  });

  test("the project row makes a main task", async () => {
    const { onMove } = setup();
    dragOver("Outline", title("History essay"));
    expect(row("History essay")).toHaveTextContent("Make main task");
    pointer(title("History essay"), "pointerup", 40, 40);
    await waitFor(() => expect(moved(onMove)).toEqual([["outline", null]]));
  });

  test.each([
    ["itself", "Draft", "Draft"], ["a task under it", "Research", "Take notes"], ["a third-level task", "Submit", "Library search"],
    ["a row that would make it too deep", "Draft", "Find sources"], ["the project, for a main task", "Submit", "History essay"],
  ])("%s is not marked, and a drop there does nothing", (_what, from, to) => {
    const { onMove } = setup();
    dragOver(from, title(to));
    expect(document.querySelector(".is-drop-target")).toBeNull();
    // Its own row is where it started, so that one says nothing.
    if (from === to) expect(screen.queryByText("Can’t move here")).not.toBeInTheDocument();
    else expect(within(row(to)).getByText("Can’t move here")).toBeInTheDocument();
    pointer(title(to), "pointerup", 40, 40);
    expect(card()).toBeNull();
    expect(screen.queryByText("Can’t move here")).not.toBeInTheDocument();
    expect(onMove).not.toHaveBeenCalled();
  });

  test("a completed task is not marked, and a drop there does nothing", () => {
    const { onMove } = setup(undefined, start.map((item) => (item.id === "submit" ? { ...item, completed: true } : item)));
    dragOver("Outline", title("Submit"));
    expect(document.querySelector(".is-drop-target")).toBeNull();
    pointer(title("Submit"), "pointerup", 40, 40);
    expect(onMove).not.toHaveBeenCalled();
  });

  test("Escape, or a drop outside the tree, cancels", () => {
    const { onMove } = setup();
    dragOver("Submit", title("Draft"));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(card()).toBeNull();
    pointer(title("Draft"), "pointerup", 40, 40);
    dragOver("Submit", title("Draft"));
    pointer(document.body, "pointermove", 900, 900);
    expect(document.querySelector(".is-drop-target")).toBeNull();
    pointer(document.body, "pointerup", 900, 900);
    expect(onMove).not.toHaveBeenCalled();
  });

  test("a click, or a press on a row's controls, is not a drag", () => {
    const { onMove } = setup();
    pointer(title("Submit"), "pointerdown");
    pointer(title("Draft"), "pointermove", 3, 3);
    expect(card()).toBeNull();
    pointer(title("Draft"), "pointerup", 3, 3);
    for (const control of [within(row("Submit")).getByRole("checkbox"), screen.getByRole("button", { name: "Subtasks of Draft" }), menuButton("Submit")]) {
      pointer(control, "pointerdown");
      pointer(title("Research"), "pointermove", 40, 40);
      expect(card()).toBeNull();
      pointer(title("Research"), "pointerup", 40, 40);
    }
    expect(onMove).not.toHaveBeenCalled();
  });

  test("a second move waits for the first to be saved", async () => {
    let finish!: () => void;
    const { onMove } = setup(() => new Promise((resolve) => { finish = resolve; }));
    dragOver("Submit", title("Draft"));
    pointer(title("Draft"), "pointerup", 40, 40);
    dragOver("Outline", title("Research"));
    expect(card()).toBeNull();
    pointer(title("Research"), "pointerup", 40, 40);
    expect(onMove).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(parentList("Submit")).toBe("Subtasks of Draft"));
  });
});
