import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { vi } from "vitest";
import { Today, positionBeside, positionForTarget, todaySummary } from "./Today";
import type { Placement, Planning, Project, Task } from "./api";

const stamp = "2026-11-11T12:00:00Z";
const project: Project = { id: "p", name: "Seminar", is_default: false, completed_at: null, created_at: stamp, updated_at: stamp, revision: 1 };
const parent: Task = { id: "parent", project_id: "p", parent_id: null, title: "Discussion", notes: "", deadline: null, estimate_minutes: null, completed: false, completed_at: null, subtask_count: 2, completed_subtask_count: 1, created_at: stamp, updated_at: stamp, revision: 1 };
const child: Task = { ...parent, id: "child", parent_id: "parent", title: "Read source", subtask_count: 0, completed_subtask_count: 0 };
const done: Task = { ...child, id: "done", title: "Outline", completed: true, completed_at: stamp };
const plan: Planning = { today: "2026-11-11", timezone: "America/Los_Angeles", week_start: "2026-11-09", week_end: "2026-11-15", tasks: [parent, child, done], placements: [child, done].map((task) => ({ id: `placement-${task.id}`, task_id: task.id, planned_date: "2026-11-11", created_at: stamp, updated_at: stamp, revision: 1 })) };

function renderToday(onRun = vi.fn(async (work: () => Promise<unknown>) => { await work(); })) {
  const onTrack = vi.fn();
  render(<Today visible={false} lastSessionId={null} plan={plan} projects={[project]} loading={false} error={null} locked={false} onRun={onRun} onTrack={onTrack} onRetry={vi.fn()} />);
  return { onTrack };
}

test("shows service-today leaf work with project and parent, start and compact reopening", async () => {
  const user = userEvent.setup();
  const { onTrack } = renderToday();
  const section = screen.getByRole("region", { name: "Today" });
  expect(within(section).getByText("Seminar / Discussion")).toBeVisible();
  // The counts moved to the Plan › Today heading (App); todaySummary builds them.
  expect(todaySummary(plan)).toBe("1 to do · 1 done");
  await user.click(within(section).getByRole("button", { name: "More actions for Read source" }));
  expect(await screen.findByRole("menuitem", { name: "Start" })).toBeInTheDocument();
  expect(screen.queryByRole("menuitem", { name: /Move/ })).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(within(section).queryByRole("img", { name: /Reorder/ })).not.toBeInTheDocument();
  expect(within(section).queryByText("Outline")).not.toBeInTheDocument();
  await user.click(within(section).getByRole("button", { name: "Start Read source" }));
  expect(onTrack).toHaveBeenCalledWith("child");
  await user.click(within(section).getByRole("button", { name: "Completed · 1" }));
  const checkbox = within(section).getByRole("checkbox", { name: "Outline — Seminar / Discussion" });
  expect(checkbox).toBeChecked();
  expect(within(section).getByText("Outline")).toHaveClass("row-title");
  // A completed row has no menu.
  expect(within(section).queryByRole("button", { name: "More actions for Outline" })).not.toBeInTheDocument();
});

test("failed completion keeps the task and offers an actionable error", async () => {
  const user = userEvent.setup();
  renderToday(vi.fn(async () => { throw new Error("network"); }));
  await user.click(screen.getByRole("checkbox", { name: "Read source — Seminar / Discussion" }));
  expect(screen.getByRole("checkbox", { name: "Read source — Seminar / Discussion" })).not.toBeChecked();
  expect(screen.getByRole("alert")).toHaveTextContent("Could not save this task");
});

test("planning errors can be retried from Today", async () => {
  const onRetry = vi.fn();
  render(<Today visible={false} lastSessionId={null} plan={plan} projects={[project]} loading={false} error="offline" locked onRun={vi.fn()} onTrack={vi.fn()} onRetry={onRetry} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
  expect(onRetry).toHaveBeenCalledOnce();
});

test("summarises planned time and shows start times, estimates and today's calendar events", () => {
  const timed = { ...child, estimate_minutes: 30 };
  const second = { ...child, id: "second", title: "Write notes", estimate_minutes: 50 };
  const event = { account_key: "a", calendar_id: "c", calendar_summary: "Personal", color: "", event_id: "e1", summary: "Gym", location: "", html_link: "", all_day: false, start_at: "2026-11-11T10:00:00", end_at: "2026-11-11T11:00:00", first_day: "2026-11-11", last_day: "2026-11-11", task_id: null };
  const other = { ...event, event_id: "e2", summary: "Tomorrow only", first_day: "2026-11-12", last_day: "2026-11-12" };
  const allDay = { ...event, event_id: "e3", summary: "Holiday", all_day: true, start_at: null, end_at: null };
  const timedPlan: Planning = { ...plan, tasks: [parent, timed, second], calendar_events: [event, other, allDay],
    placements: [{ ...plan.placements[0], start_time: "14:00" }, { ...plan.placements[0], id: "placement-second", task_id: "second" }] };
  render(<Today visible={false} lastSessionId={null} plan={timedPlan} projects={[project]} loading={false} error={null} locked={false} onRun={vi.fn()} onTrack={vi.fn()} onRetry={vi.fn()} />);
  expect(todaySummary(timedPlan)).toBe("2 to do · 0 done · 1h 20m planned");
  expect(screen.getByText("14:00")).toBeVisible();
  expect(screen.getByText("30 min")).toBeVisible();
  const events = screen.getByRole("list", { name: "Calendar events today" });
  expect(within(events).getByText("Gym")).toBeVisible();
  expect(within(events).getByText("All day")).toBeVisible();
  expect(within(events).queryByText("Tomorrow only")).not.toBeInTheDocument();
});

test("keyboard shortcuts move, start and complete the focused task and open other views", async () => {
  const user = userEvent.setup();
  const onTrack = vi.fn(); const onAddTask = vi.fn(); const onShowWeek = vi.fn(); const onShowProjects = vi.fn();
  const onRun = vi.fn(async (work: () => Promise<unknown>) => { await work(); });
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
  const second = { ...child, id: "second", title: "Write notes" };
  const twoPlan: Planning = { ...plan, tasks: [parent, child, second], placements: [plan.placements[0], { ...plan.placements[0], id: "placement-second", task_id: "second" }] };
  render(<Today visible lastSessionId={null} plan={twoPlan} projects={[project]} loading={false} error={null} locked={false} onRun={onRun} onTrack={onTrack} onRetry={vi.fn()}
    onAddTask={onAddTask} onShowWeek={onShowWeek} onShowProjects={onShowProjects} />);
  const rows = () => screen.getAllByRole("listitem").filter((item) => item.classList.contains("today-row"));
  expect(rows()[0]).toHaveClass("is-focused");
  await user.keyboard("{ArrowDown}");
  expect(rows()[1]).toHaveClass("is-focused");
  await user.keyboard("{Enter}");
  expect(onTrack).toHaveBeenCalledWith("second");
  await user.keyboard("x");
  expect(onRun).toHaveBeenCalledWith(expect.any(Function), "Task marked complete.");
  await user.keyboard("nwp");
  expect(onAddTask).toHaveBeenCalledOnce();
  expect(onShowWeek).toHaveBeenCalledOnce();
  expect(onShowProjects).toHaveBeenCalledOnce();
});

test("shortcuts are ignored while typing or when Today is hidden", async () => {
  const user = userEvent.setup();
  const onShowWeek = vi.fn();
  const { rerender } = render(<><input aria-label="Notes" /><Today visible lastSessionId={null} plan={plan} projects={[project]} loading={false} error={null} locked={false} onRun={vi.fn()} onTrack={vi.fn()} onRetry={vi.fn()} onShowWeek={onShowWeek} /></>);
  await user.click(screen.getByRole("textbox", { name: "Notes" }));
  await user.keyboard("w");
  expect(onShowWeek).not.toHaveBeenCalled();
  rerender(<><input aria-label="Notes" /><Today visible={false} lastSessionId={null} plan={plan} projects={[project]} loading={false} error={null} locked={false} onRun={vi.fn()} onTrack={vi.fn()} onRetry={vi.fn()} onShowWeek={onShowWeek} /></>);
  (document.activeElement as HTMLElement).blur();
  await user.keyboard("w");
  expect(onShowWeek).not.toHaveBeenCalled();
});

test("Earlier unfinished lists past-planned tasks, completes one and moves all to today", async () => {
  const user = userEvent.setup();
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } }));
  const onRun = vi.fn(async (work: () => Promise<unknown>, _done: string) => { await work(); });
  const earlier = [
    { id: "lab", title: "Finish the lab write-up", project_id: "p", project_name: "CS 61A", parent_id: "x", parent_title: "Lab 9", last_planned_date: "2026-11-05", deadline: null, estimate_minutes: 40 },
    { id: "mail", title: "Email the group", project_id: "p", project_name: "History seminar", parent_id: null, parent_title: null, last_planned_date: "2026-10-30", deadline: null, estimate_minutes: null },
  ];
  render(<Today visible={false} lastSessionId={null} plan={{ ...plan, earlier_unfinished: earlier }} projects={[project]} loading={false} error={null} locked={false} onRun={onRun} onTrack={vi.fn()} onRetry={vi.fn()} />);
  const toggle = screen.getByRole("button", { name: "Earlier unfinished · 2" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("Finish the lab write-up")).not.toBeInTheDocument();
  await user.click(toggle);
  const list = within(screen.getByRole("list", { name: "Earlier unfinished tasks" }));
  expect(list.getByText("CS 61A · Lab 9 · from Thursday")).toBeVisible();
  expect(list.getByText("History seminar · from Oct 30")).toBeVisible();
  expect(list.getByText("40 min")).toBeVisible();
  await user.click(list.getByRole("checkbox", { name: "Email the group — History seminar · from Oct 30" }));
  expect(fetch).toHaveBeenLastCalledWith("/api/tasks/mail/completion", expect.objectContaining({ method: "PUT", body: JSON.stringify({ complete: true }) }));
  await user.click(screen.getByRole("button", { name: "Move both to today" }));
  const assigned = fetch.mock.calls.filter(([url]) => url === "/api/placements").map(([, init]) => (init as RequestInit).body);
  expect(assigned).toEqual([JSON.stringify({ task_id: "lab", planned_date: "2026-11-11" }), JSON.stringify({ task_id: "mail", planned_date: "2026-11-11" })]);
  expect(onRun).toHaveBeenLastCalledWith(expect.any(Function), "Planned 2 earlier tasks for today.");
  fetch.mockRestore();
});

test("Earlier unfinished is absent when the list is empty or missing", () => {
  renderToday();
  expect(screen.queryByRole("button", { name: /Earlier unfinished/ })).not.toBeInTheDocument();
});

test("plain shortcuts still work after a button was clicked, but not Enter on that button", async () => {
  const user = userEvent.setup();
  const onShowWeek = vi.fn(); const onTrack = vi.fn();
  render(<Today visible lastSessionId={null} plan={plan} projects={[project]} loading={false} error={null} locked={false} onRun={vi.fn()} onTrack={onTrack} onRetry={vi.fn()} onShowWeek={onShowWeek} />);
  const completed = screen.getByRole("button", { name: "Completed · 1" });
  completed.focus();
  await user.keyboard("w");
  expect(onShowWeek).toHaveBeenCalledTimes(1);
  await user.keyboard("{Enter}");
  expect(onTrack).not.toHaveBeenCalled();
  expect(completed).toHaveAttribute("aria-expanded", "true");
});

const placed = (id: string, taskId: string, revision = 1, start_time: string | null = null): Placement => ({
  id, task_id: taskId, planned_date: "2026-11-11", start_time, created_at: stamp, updated_at: stamp, revision,
});

test("position takes the target's current slot, including a completed row between visible tasks", () => {
  const day = [placed("a", "a"), placed("b", "b"), placed("c", "c")];
  expect(positionForTarget(day, "a", "c")).toBe(2);
  expect(positionForTarget(day, "c", "a")).toBe(0);
  expect(positionForTarget(day, "a", "a")).toBeNull();
  expect(positionBeside(day, "a", 1, ["a", "c"])).toBe(2);
  expect(positionBeside(day, "a", -1, ["a", "c"])).toBeNull();
});

function transfer() { return { setData: vi.fn(), effectAllowed: "none", dropEffect: "none" }; }
function drag(element: Element, type: string, dataTransfer: ReturnType<typeof transfer>) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
  return fireEvent(element, event);
}

function twoToday(tasks: Task[], placements: Placement[], onRun = vi.fn(async (work: () => Promise<unknown>) => { await work(); }), onRetry = vi.fn()) {
  const two: Planning = { ...plan, tasks, placements };
  render(<Today visible={false} lastSessionId={null} plan={two} projects={[project]} loading={false} error={null} locked={false} onRun={onRun} onTrack={vi.fn()} onRetry={onRetry} />);
  return { onRun, onRetry };
}

async function moveLater(title: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: `More actions for ${title}` }));
  await user.click(await screen.findByRole("menuitem", { name: "Move later" }));
}

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("later today sends the full day order and keeps the shown start time", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse({}));
  const second = { ...child, id: "second", title: "Write notes" };
  const { onRun } = twoToday(
    [parent, child, done, second],
    [placed("placement-child", "child", 1, "14:00"), placed("placement-done", "done", 2), placed("placement-second", "second", 3)],
  );
  expect(screen.getByText("14:00")).toBeVisible();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "More actions for Read source" }));
  expect(await screen.findByRole("menuitem", { name: "Move earlier" })).toHaveAttribute("aria-disabled", "true");
  await user.click(screen.getByRole("menuitem", { name: "Move later" }));
  const order = [
    { id: "placement-child", revision: 1 },
    { id: "placement-done", revision: 2 },
    { id: "placement-second", revision: 3 },
  ];
  expect(fetch).toHaveBeenCalledWith("/api/placements/placement-child/order", expect.objectContaining({
    method: "PUT",
    body: JSON.stringify({ planned_date: "2026-11-11", position: 2, source_order: order, destination_order: order }),
  }));
  const orderCall = fetch.mock.calls.find(([url]) => String(url).endsWith("/order"));
  expect(JSON.parse(String(orderCall?.[1]?.body))).not.toHaveProperty("start_time");
  expect(screen.getByText("14:00")).toBeVisible();
  expect(onRun).toHaveBeenCalledWith(expect.any(Function), "Reordered “Read source” in today.");
});

test("dropping one today task on another reorders that day", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse({}));
  const second = { ...child, id: "second", title: "Write notes" };
  twoToday([parent, child, second], [placed("placement-child", "child"), placed("placement-second", "second", 4)]);
  const grip = screen.getByRole("img", { name: "Reorder “Read source” in today" });
  const rows = screen.getAllByRole("listitem").filter((item) => item.classList.contains("today-row"));
  const data = transfer();
  drag(grip, "dragstart", data);
  drag(rows[1], "drop", data);
  const order = [{ id: "placement-child", revision: 1 }, { id: "placement-second", revision: 4 }];
  await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/placements/placement-child/order", expect.objectContaining({
    method: "PUT",
    body: JSON.stringify({ planned_date: "2026-11-11", position: 1, source_order: order, destination_order: order }),
  })));
});

test("cancel, outside and unchanged drops do not reorder today", () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const second = { ...child, id: "second", title: "Write notes" };
  twoToday([parent, child, second], [placed("placement-child", "child"), placed("placement-second", "second")]);
  const grip = screen.getByRole("img", { name: "Reorder “Read source” in today" });
  const rows = () => screen.getAllByRole("listitem").filter((item) => item.classList.contains("today-row"));
  let data = transfer();
  drag(grip, "dragstart", data);
  drag(rows()[0], "drop", data);
  data = transfer();
  drag(grip, "dragstart", data);
  fireEvent.keyDown(window, { key: "Escape" });
  drag(rows()[1], "drop", data);
  data = transfer();
  drag(grip, "dragstart", data);
  fireEvent.drop(document.body, { dataTransfer: data });
  drag(grip, "dragend", data);
  expect(fetch.mock.calls.some(([url]) => String(url).includes("/order"))).toBe(false);
});

test("an order conflict refreshes today and tells the person to try again", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse({
    error: { code: "placement_order_conflict", message: "This day's plan changed. Refresh the plan and try again; nothing was changed.", field: "order" },
  }, 409));
  const second = { ...child, id: "second", title: "Write notes" };
  const { onRetry } = twoToday([parent, child, second], [placed("placement-child", "child"), placed("placement-second", "second")]);
  await moveLater("Read source");
  expect(onRetry).toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("The plan was refreshed");
  expect(screen.getByRole("alert")).toHaveTextContent("Try the move again");
  expect(screen.getByRole("button", { name: "Refresh today's plan" })).toBeEnabled();
});

test("other order failures stay on screen until refresh is chosen", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse({ error: { message: "Could not save." } }, 500));
  const second = { ...child, id: "second", title: "Write notes" };
  const { onRetry } = twoToday([parent, child, second], [placed("placement-child", "child"), placed("placement-second", "second")]);
  await moveLater("Read source");
  expect(onRetry).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("Could not save. Try the move again.");
});

test("Alt+ArrowDown on a focused today card reorders like Later", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse({}));
  const second = { ...child, id: "second", title: "Write notes" };
  twoToday([parent, child, second], [placed("placement-child", "child"), placed("placement-second", "second", 4)]);
  const checkbox = screen.getByRole("checkbox", { name: "Read source — Seminar / Discussion" });
  checkbox.focus();
  fireEvent.keyDown(checkbox, { key: "ArrowUp", altKey: true });
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.keyDown(checkbox, { key: "ArrowDown", altKey: true });
  });
  const order = [{ id: "placement-child", revision: 1 }, { id: "placement-second", revision: 4 }];
  await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/placements/placement-child/order", expect.objectContaining({
    method: "PUT",
    body: JSON.stringify({ planned_date: "2026-11-11", position: 1, source_order: order, destination_order: order }),
  })));
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("a bCourses marker on a today card opens the bCourses review", async () => {
  const marked: Planning = { ...plan, source_markers: { child: { source: "bcourses", label: "bCourses", due_changed: true } } };
  render(<Today visible={false} lastSessionId={null} plan={marked} projects={[project]} loading={false} error={null} locked={false} onRun={vi.fn()} onTrack={vi.fn()} onRetry={vi.fn()} />);
  expect(screen.getByText("bCourses")).toBeVisible();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Changed in bCourses for Read source" }));
  await user.click(screen.getByRole("button", { name: "Review in bCourses" }));
  expect(window.location.hash).toBe("#bcourses");
  window.location.hash = "";
});

test("Start is reachable by keyboard on every row, and keys pressed in an open menu are not shortcuts", async () => {
  const user = userEvent.setup();
  const onAddTask = vi.fn();
  const second = { ...child, id: "second", title: "Write notes" };
  render(<Today visible lastSessionId={null} plan={{ ...plan, tasks: [parent, child, second], placements: [placed("placement-child", "child"), placed("placement-second", "second", 4)] }}
    projects={[project]} loading={false} error={null} locked={false} onRun={vi.fn()} onTrack={vi.fn()} onRetry={vi.fn()} onAddTask={onAddTask} />);
  const reached: string[] = [];
  for (let step = 0; step < 12; step += 1) { await user.tab(); reached.push(document.activeElement?.getAttribute("aria-label") ?? ""); }
  expect(reached).toEqual(expect.arrayContaining(["Start Read source", "More actions for Read source", "Start Write notes", "More actions for Write notes"]));
  await user.click(screen.getByRole("button", { name: "More actions for Write notes" }));
  await screen.findByRole("menuitem", { name: "Start" });
  await user.keyboard("n");
  expect(onAddTask).not.toHaveBeenCalled();
});

test.each([["Move earlier", "Write notes"], ["Move later", "Read source"]])("%s keeps focus on the same task's menu button while it saves and after", async (item, title) => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse({}));
  const user = userEvent.setup();
  const second = { ...child, id: "second", title: "Write notes" };
  const before = [placed("placement-child", "child"), placed("placement-second", "second", 4)];
  let saved!: () => void;
  const saving = new Promise<void>((resolve) => { saved = resolve; });
  function Board() {
    const [placements, setPlacements] = useState(before);
    const [locked, setLocked] = useState(false);
    const onRun = async (work: () => Promise<unknown>) => { setLocked(true); await work(); await saving; setPlacements([...before].reverse()); setLocked(false); };
    return <Today visible lastSessionId={null} plan={{ ...plan, tasks: [parent, child, second], placements }} projects={[project]} loading={false} error={null} locked={locked} onRun={onRun} onTrack={vi.fn()} onRetry={vi.fn()} />;
  }
  render(<Board />);
  const button = () => screen.getByRole("button", { name: `More actions for ${title}` });
  button().focus();
  await user.keyboard("{Enter}");
  (await screen.findByRole("menuitem", { name: item })).focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(button()).toHaveAttribute("aria-disabled", "true"));
  await waitFor(() => expect(button()).toHaveFocus());
  await act(async () => { saved(); await saving; });
  await waitFor(() => expect(document.querySelector(".today-row .row-title")).toHaveTextContent("Write notes"));
  expect(button()).not.toHaveAttribute("aria-disabled");
  expect(button()).toHaveFocus();
});

test("Alt+arrows in an open row menu do not reorder the task", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse({}));
  const user = userEvent.setup();
  const second = { ...child, id: "second", title: "Write notes" };
  twoToday([parent, child, second], [placed("placement-child", "child"), placed("placement-second", "second", 4)]);
  await user.click(screen.getByRole("button", { name: "More actions for Read source" }));
  await screen.findByRole("menuitem", { name: "Move later" });
  const orders = () => fetch.mock.calls.filter(([url]) => String(url).includes("/order"));
  await user.keyboard("{Alt>}{ArrowDown}{ArrowUp}{/Alt}");
  expect(orders()).toHaveLength(0);
});
