import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { Placement, Planning, Task } from "./api";
import { WeeklyPlanner, type usePlanning } from "./WeeklyPlanner";
import { chooseRowAction } from "./test-rowMenu";

const at = "2026-10-16T16:00:00.000000Z";
const task: Task = { id: "leaf", project_id: "project", parent_id: null, title: "Read chapter", notes: "Keep notes", deadline: "2026-10-25", estimate_minutes: 30, completed: false, completed_at: null, subtask_count: 0, completed_subtask_count: 0, created_at: at, updated_at: at, revision: 1 };
const source: Placement = { id: "p1", task_id: task.id, planned_date: "2026-10-15", created_at: at, updated_at: at, revision: 1 };
function setup(placements = [source], overrides: Partial<Planning> = {}) {
  const plan: Planning = { today: "2026-10-15", timezone: "America/Los_Angeles", week_start: "2026-10-12", week_end: "2026-10-18", tasks: [task], placements, ...overrides };
  const state: ReturnType<typeof usePlanning> = { plan, selectedDay: "2026-10-15", loading: false, error: null, setSelectedDay: vi.fn(), refresh: vi.fn(), navigate: vi.fn() };
  const run = vi.fn(async (work: () => Promise<unknown>) => { await work(); });
  const onTrack = vi.fn();
  const rendered = render(<WeeklyPlanner state={state} projects={[]} onRun={run} locked={false} onTrack={onTrack} />);
  return { ...rendered, state, run, onTrack };
}
function transfer() { return { setData: vi.fn(), effectAllowed: "none", dropEffect: "none" }; }
const handle = () => screen.getByRole("img", { name: "Move “Read chapter” from Oct 15, 2026" });
const friday = () => screen.getByRole("region", { name: "Friday, Oct 16, 2026" });
const thursday = () => screen.getByRole("region", { name: "Thursday, Oct 15, 2026" });
function drag(element: Element, type: string, dataTransfer: ReturnType<typeof transfer>, add = false) {
  // jsdom has no DragEvent constructor; MouseEvent supplies real modifier fields.
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, altKey: add });
  Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
  return fireEvent(element, event);
}
function start(add = false) {
  const dataTransfer = transfer();
  drag(handle(), "dragstart", dataTransfer, add);
  return dataTransfer;
}
function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status }); }

test("a handle moves the existing placement, highlights valid days and leaves source visible while saving", async () => {
  let finish!: (response: Response) => void;
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  setup();
  expect(screen.queryByText(/Option \(Mac\) \/ Alt \(Windows\)/)).not.toBeInTheDocument();
  expect(screen.queryByText("Add another planned day")).not.toBeInTheDocument();
  expect(handle().textContent?.trim()).toBe("");
  expect(handle().parentElement).toHaveClass("wk-task-head");
  expect(handle().parentElement?.firstElementChild).toBe(handle());
  expect(handle().nextElementSibling).toHaveClass("wk-task-context");
  expect(thursday().querySelector(".wk-task-title .placement-drag-handle")).toBeNull();
  expect(within(thursday()).queryByText("Planned Oct 15, 2026")).not.toBeInTheDocument();
  expect(within(thursday()).getByText("Due Oct 25, 2026")).toBeInTheDocument();
  const dataTransfer = start();
  expect(screen.getByRole("status")).toHaveTextContent("Move");
  expect(friday()).toHaveClass("is-drop-ok");
  expect(thursday()).toHaveClass("is-drop-source");
  fireEvent.dragOver(friday(), { dataTransfer });
  expect(friday()).toHaveClass("is-drop-over");
  fireEvent.drop(friday(), { dataTransfer });
  expect(fetch).toHaveBeenCalledWith("/api/placements/p1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ planned_date: "2026-10-16" }) }));
  expect(within(thursday()).getByLabelText("Read chapter, planned Oct 15, 2026")).toBeInTheDocument();
  expect(handle()).toHaveAttribute("draggable", "false");
  finish(json({ ...source, planned_date: "2026-10-16" }));
  await waitFor(() => expect(screen.queryByText("Saving planned date…")).not.toBeInTheDocument());
});

test("Option/Alt dragging still moves the existing placement and never adds one", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ ...source, planned_date: "2026-10-16" }));
  setup();
  const dataTransfer = start(true);
  expect(dataTransfer.effectAllowed).toBe("move");
  fireEvent.keyDown(window, { key: "Alt" });
  expect(screen.getByRole("status")).toHaveTextContent("Move");
  fireEvent.keyUp(window, { key: "Alt" });
  drag(friday(), "dragover", dataTransfer, true);
  expect(dataTransfer.dropEffect).toBe("move");
  expect(screen.getByRole("status")).toHaveTextContent("Move");
  drag(friday(), "drop", dataTransfer, true);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(fetch).toHaveBeenCalledWith("/api/placements/p1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ planned_date: "2026-10-16" }) }));
});

test("narrow-layout day buttons accept drops without changing selected day or week", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(source));
  const { state } = setup();
  const target = within(screen.getByRole("tablist", { name: "Selected day" })).getByRole("tab", { name: /Friday, Oct 16/ });
  const dataTransfer = start();
  expect(target).toHaveClass("is-drop-ok");
  fireEvent.dragOver(target, { dataTransfer });
  fireEvent.drop(target, { dataTransfer });
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(state.setSelectedDay).not.toHaveBeenCalled();
  expect(state.navigate).not.toHaveBeenCalled();
});

test.each([false, true])("duplicate destination rejects with Alt held %s and keeps both placements", async (add) => {
  const fetch = vi.spyOn(globalThis, "fetch");
  setup([source, { ...source, id: "p2", planned_date: "2026-10-16" }]);
  const dataTransfer = start(add);
  expect(friday()).toHaveClass("is-drop-conflict");
  expect(friday()).not.toHaveClass("is-drop-ok");
  drag(friday(), "dragover", dataTransfer, add);
  expect(screen.getByRole("status")).toHaveTextContent("already planned here");
  drag(friday(), "drop", dataTransfer, add);
  expect(screen.getByRole("alert")).toHaveTextContent("Both existing placements are kept");
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  // A new native drag must not remove in-flow feedback and shift the source.
  start(add);
  expect(screen.getByRole("alert")).toHaveTextContent("Both existing placements are kept");
  expect(fetch).not.toHaveBeenCalled();
});

test("same day, outside drop, Escape and drag cancellation never write", () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  setup();
  let dataTransfer = start(true);
  drag(thursday(), "drop", dataTransfer, true);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  dataTransfer = start();
  fireEvent.drop(document.body, { dataTransfer });
  fireEvent.dragEnd(handle(), { dataTransfer });
  expect(friday()).not.toHaveClass("is-drop-ok");
  dataTransfer = start();
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.drop(friday(), { dataTransfer });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});

test("failed saves retain displayed placements and offer refresh for stale state", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ error: { message: "This week is now closed. No placements were changed." } }, 409));
  const { state } = setup();
  const dataTransfer = start();
  fireEvent.drop(friday(), { dataTransfer });
  expect(await screen.findByRole("alert")).toHaveTextContent("This week is now closed");
  expect(screen.getByRole("alert")).toHaveTextContent("Refresh the weekly plan to check its saved state");
  expect(within(thursday()).getByLabelText("Read chapter, planned Oct 15, 2026")).toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole("button", { name: "Refresh weekly plan" }));
  expect(state.refresh).toHaveBeenCalledTimes(1);
});

test("closed history has no drag handles or scheduling forms and ignores drops", () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  setup([], { closed_week: { snapshot_version: 1, week_start: "2026-10-12", week_end: "2026-10-18", closed_at: at, timezone: "America/Los_Angeles", tasks: [{ ...task, project_name: "Project", parent_title: null }], placements: [source], completed: 0, total: 1 } });
  expect(screen.queryByRole("img", { name: /Move/ })).not.toBeInTheDocument();
  expect(screen.queryByText("Add another planned day")).not.toBeInTheDocument();
  fireEvent.drop(friday(), { dataTransfer: transfer() });
  expect(fetch).not.toHaveBeenCalled();
});

test("card controls cannot initiate drag and still work independently", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ ...task, completed: true }));
  const { onTrack } = setup();
  const checkbox = screen.getByRole("checkbox");
  const menu = screen.getByRole("button", { name: /^More actions for Read chapter/ });
  for (const control of [checkbox, menu, screen.getByText("Read chapter")]) {
    expect(fireEvent.dragStart(control, { dataTransfer: transfer() })).toBe(false);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  }
  await chooseRowAction(userEvent.setup(), "Read chapter", "Start tracking");
  expect(onTrack).toHaveBeenCalledWith(task.id);
  await userEvent.setup().click(checkbox);
  await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith("/api/tasks/leaf/completion", expect.objectContaining({ method: "PUT" })));
});

test("keyboard date form moves a card without dragging or adding another date", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(source));
  setup();
  const user = userEvent.setup();
  expect(screen.queryByText("Add another planned day")).not.toBeInTheDocument();
  await chooseRowAction(user, "Read chapter", "Move or remove…");
  const date = screen.getByLabelText("Move “Read chapter” from Oct 15, 2026 to");
  expect(date).toHaveValue("2026-10-15");
  fireEvent.change(date, { target: { value: "2026-10-16" } });
  date.focus();
  expect(date).toHaveFocus();
  await user.tab();
  expect(screen.getByRole("button", { name: "Move placement" })).toHaveFocus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/placements/p1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ planned_date: "2026-10-16" }) })));
});

test("within-day reorder uses the order route and leaves start times in place", async () => {
  let finish!: (response: Response) => void;
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const other: Task = { ...task, id: "other", title: "Write notes" };
  const timed = { ...source, start_time: "09:15" };
  const second: Placement = { ...source, id: "p2", task_id: "other", start_time: "14:30", revision: 2 };
  setup([timed, second], { tasks: [task, other] });
  expect(screen.getByText(/9:15|09:15/)).toBeInTheDocument();
  expect(screen.getByText(/2:30|14:30/)).toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole("button", { name: /^More actions for Read chapter/ }));
  expect(await screen.findByRole("menuitem", { name: "Move earlier" })).toHaveAttribute("aria-disabled", "true");
  await userEvent.setup().keyboard("{Escape}");
  await chooseRowAction(userEvent.setup(), "Read chapter", "Move later");
  expect(screen.getByText("Saving order…")).toBeInTheDocument();
  const order = [{ id: "p1", revision: 1 }, { id: "p2", revision: 2 }];
  expect(fetch).toHaveBeenCalledWith("/api/placements/p1/order", expect.objectContaining({
    method: "PUT",
    body: JSON.stringify({ planned_date: "2026-10-15", position: 1, source_order: order, destination_order: order }),
  }));
  expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).not.toHaveProperty("start_time");
  finish(json(timed));
  await waitFor(() => expect(screen.queryByText("Saving order…")).not.toBeInTheDocument());
  fetch.mockResolvedValue(json(timed));
  const unchanged = start();
  drag(thursday().querySelectorAll(".wk-task")[0], "drop", unchanged);
  expect(fetch).toHaveBeenCalledTimes(1);
  const data = start();
  const target = thursday().querySelectorAll(".wk-task")[1];
  drag(target, "dragover", data);
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent("Reorder");
  expect(status).toHaveTextContent("new position");
  expect(status).not.toHaveTextContent("same day: no change");
  drag(target, "drop", data);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  const dropped = JSON.parse(String(fetch.mock.calls[1][1]?.body));
  expect(dropped.position).toBe(1);
  expect(dropped).not.toHaveProperty("start_time");
  expect(screen.getByText(/9:15|09:15/)).toBeInTheDocument();
  expect(screen.getByText(/2:30|14:30/)).toBeInTheDocument();
});

test("an order conflict refreshes the week and tells the person to try again", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({
    error: { code: "placement_order_conflict", message: "This day's plan changed. Refresh the plan and try again; nothing was changed.", field: "order" },
  }, 409));
  const other: Task = { ...task, id: "other", title: "Write notes" };
  const { state } = setup([source, { ...source, id: "p2", task_id: "other" }], { tasks: [task, other] });
  await chooseRowAction(userEvent.setup(), "Read chapter", "Move later");
  expect(await screen.findByRole("alert")).toHaveTextContent("The plan was refreshed");
  expect(screen.getByRole("alert")).toHaveTextContent("Try the move again");
  expect(state.refresh).toHaveBeenCalledTimes(1);
});

test("a closed week with two tasks on one day has no reorder controls", () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const other: Task = { ...task, id: "other", title: "Write notes" };
  setup([], {
    tasks: [task, other],
    closed_week: {
      snapshot_version: 1, week_start: "2026-10-12", week_end: "2026-10-18", closed_at: at, timezone: "America/Los_Angeles",
      tasks: [{ ...task, project_name: "Project", parent_title: null }, { ...other, project_name: "Project", parent_title: null }],
      placements: [source, { ...source, id: "p2", task_id: "other" }], completed: 0, total: 2,
    },
  });
  expect(screen.queryByRole("img", { name: /Move|Reorder/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^More actions/ })).not.toBeInTheDocument();
  fireEvent.drop(thursday(), { dataTransfer: transfer() });
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.keyDown(thursday(), { key: "ArrowDown", altKey: true });
  expect(fetch).not.toHaveBeenCalled();
});

test("Alt+ArrowDown on a focused open-week card reorders like Later", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ id: "p1" }));
  const other: Task = { ...task, id: "other", title: "Write notes" };
  setup([source, { ...source, id: "p2", task_id: "other", revision: 2 }], { tasks: [task, other] });
  const checkbox = screen.getByRole("checkbox", { name: "Read chapter, planned Oct 15, 2026" });
  checkbox.focus();
  await act(async () => {
    fireEvent.keyDown(checkbox, { key: "ArrowDown", altKey: true });
  });
  const order = [{ id: "p1", revision: 1 }, { id: "p2", revision: 2 }];
  await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/placements/p1/order", expect.objectContaining({
    method: "PUT",
    body: JSON.stringify({ planned_date: "2026-10-15", position: 1, source_order: order, destination_order: order }),
  })));
  fireEvent.keyDown(checkbox, { key: "ArrowDown" });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("Alt+arrows in an open card menu do not reorder the task", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ id: "p1" }));
  const user = userEvent.setup();
  const other: Task = { ...task, id: "other", title: "Write notes" };
  setup([source, { ...source, id: "p2", task_id: "other" }], { tasks: [task, other] });
  await user.click(screen.getByRole("button", { name: /^More actions for Read chapter/ }));
  await screen.findByRole("menuitem", { name: "Move later" });
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
  expect(fetch).not.toHaveBeenCalled();
});

test("Alt+arrows on the button of an open card menu do not reorder the task", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ id: "p1" }));
  const other: Task = { ...task, id: "other", title: "Write notes" };
  setup([source, { ...source, id: "p2", task_id: "other" }], { tasks: [task, other] });
  const more = screen.getByRole("button", { name: /^More actions for Read chapter/ });
  await userEvent.setup().click(more);
  await screen.findByRole("menuitem", { name: "Move later" });
  // Focus is still on the button for a moment after the menu opens; the key must not reach the card then.
  await act(async () => { fireEvent.keyDown(more, { key: "ArrowDown", altKey: true }); });
  expect(more).toHaveAttribute("aria-expanded", "true");
  expect(fetch).not.toHaveBeenCalled();
});

test("Move or remove takes focus when it opens, and gives it back to the card's menu button on Close", async () => {
  const user = userEvent.setup();
  setup();
  await chooseRowAction(user, "Read chapter", "Move or remove…");
  const form = screen.getByRole("group", { name: "Move or remove “Read chapter”" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(form).toHaveFocus();
  within(form).getByRole("button", { name: "Close" }).focus();
  await user.keyboard("{Enter}");
  expect(form).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^More actions for Read chapter/ })).toHaveFocus();
});

test("completing a task closes its Move or remove form for good", async () => {
  const { rerender, state } = setup();
  await chooseRowAction(userEvent.setup(), "Read chapter", "Move or remove…");
  expect(screen.getByRole("group", { name: "Move or remove “Read chapter”" })).toBeInTheDocument();
  const show = (completed: boolean) => rerender(<WeeklyPlanner state={{ ...state, plan: { ...state.plan!, tasks: [{ ...task, completed }] } }} projects={[]} onRun={vi.fn()} locked={false} onTrack={vi.fn()} />);
  show(true);
  show(false);
  expect(screen.getByRole("button", { name: /^More actions for Read chapter/ })).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "Move or remove “Read chapter”" })).not.toBeInTheDocument();
});
