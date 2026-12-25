import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, vi } from "vitest";
import { useState } from "react";
import App from "./App";
import { formatActive, formatRemaining, TrackScreen, useCountdown } from "./Countdown";
import { setMini } from "./macWindow";

// Track's page title is the task (or "Focus"); the screen keeps one focus target for it.
const trackHeading = () => document.getElementById("track-heading") as HTMLElement;
import type { Planning, Project, ShopState, Task, TimerSession, TimerState, TreeSpecies } from "./api";

const NOW = "2026-10-16T16:00:00.000000Z";
const PROJECT = "00000000-0000-4000-8000-000000000001";
const LEAF = "00000000-0000-4000-8000-000000000002";
const PARENT = "00000000-0000-4000-8000-000000000003";
const project: Project = { id: PROJECT, name: "Seminar", is_default: true, completed_at: null, created_at: NOW, updated_at: NOW, revision: 1 };
const task: Task = {
  id: LEAF, title: "Unscheduled reading", project_id: PROJECT, parent_id: null, notes: "Keep these notes", deadline: "2026-11-01", estimate_minutes: null,
  completed: false, completed_at: null, subtask_count: 0, completed_subtask_count: 0, created_at: NOW, updated_at: NOW, revision: 1,
};
const plan: Planning = { today: "2026-10-16", timezone: "America/Los_Angeles", week_start: "2026-10-12", week_end: "2026-10-18", placements: [], tasks: [task, { ...task, id: PARENT, title: "Container", subtask_count: 1 }] };

function session(over: Partial<TimerSession> = {}): TimerSession {
  return {
    id: "00000000-0000-4000-8000-000000000004", start_operation_id: "00000000-0000-4000-8000-000000000005", task_id: LEAF, task_title: task.title,
    project_id: PROJECT, project_name: project.name, parent_title: null, state: "running", duration_minutes: 1, requested_seconds: 60,
    active_seconds: 0, remaining_seconds: 60, started_at: NOW, checkpoint_at: NOW, deadline_at: "2026-10-16T16:01:00.000000Z", finished_at: null,
    outcome: null, review_reason: null, revision: 1, tree: null, coin_award: null, ...over,
  };
}

const empty = (): TimerState => ({ server_now: NOW, active_session: null, last_session: null });
const running = (over: Partial<TimerSession> = {}): TimerState => ({ ...empty(), active_session: session(over) });
const interrupted = (): TimerState => running({
  state: "needs_review", active_seconds: 15, remaining_seconds: 45, deadline_at: null,
  review_reason: "The app restarted. The gap has not been counted.",
  recovery: {
    id: "00000000-0000-4000-8000-000000000010", kind: "service_restart", reason: "The app restarted. The gap has not been counted.",
    checkpoint_at: NOW, detected_at: "2026-10-16T16:05:00.000000Z", confirmed_active_seconds: 15,
    measured_sleep_seconds: null, resolved_at: null, resolution: null,
  },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type User = ReturnType<typeof userEvent.setup>;
const taskPicker = () => screen.getByRole("combobox", { name: "Task to track" });
/** Opens the task list and returns its options (the closed popover hides them from the accessibility tree). */
async function taskOptions(user: User) {
  await user.click(await screen.findByRole("combobox", { name: "Task to track" }));
  return within(await screen.findByRole("listbox", { hidden: true })).queryAllByRole("option", { hidden: true });
}
async function chooseTask(user: User, name: RegExp) {
  const option = (await taskOptions(user)).find((item) => name.test(item.textContent ?? ""));
  if (!option) throw new Error(`No task choice matches ${name}`);
  await user.click(option);
}
const optionNames = (options: HTMLElement[]) => options.map((option) => option.textContent ?? "");

interface Call { url: string; method: string; body: Record<string, unknown> }
function service(initial = empty(), initialPlan = plan) {
  const holder = { state: initial, plan: initialPlan, shop: { balance: 0, coins_per_minute: 1, species: [{ id: "pine", name: "Pine", price: 0, owned: true }], recent_entries: [] } as ShopState };
  const calls: Call[] = [];
  const recoveries = new Map<string, string>();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ url, method, body });
    if (url === "/api/timer" && method === "GET") return json(holder.state);
    if (url === "/api/forest" && method === "GET") return json({ trees: [] });
    if (url === "/api/streaks" && method === "GET") return json({ today: "2026-10-16", timezone: "America/Los_Angeles", threshold_microseconds: 3_600_000_000, current_streak: 0, streak_through: null, days: [{ date: "2026-10-16", active_microseconds: 0, qualified: false }] });
    if (url === "/api/shop" && method === "GET") return json(holder.shop);
    if (url === "/api/timer/start") {
      if (holder.state.active_session) return json({ error: { message: "Another session is active. Open Track to use it." } }, 409);
      holder.state = running({ duration_minutes: Number(body.duration_minutes), requested_seconds: Number(body.duration_minutes) * 60, remaining_seconds: Number(body.duration_minutes) * 60, start_operation_id: String(body.operation_id),
        tree: { id: "new-tree", species: (body.species ?? "pine") as TreeSpecies, stage: "seedling", progress: 0, outcome: null } });
      return json(holder.state);
    }
    if (url.endsWith("/recover")) {
      const operation = String(body.operation_id);
      const fingerprint = JSON.stringify(body);
      if (recoveries.has(operation)) return recoveries.get(operation) === fingerprint
        ? json(holder.state) : json({ error: { field: "operation_id", message: "This request ID was already used." } }, 409);
      const active = holder.state.active_session;
      if (!active || active.state !== "needs_review" || active.revision !== body.expected_revision) return json({ error: { field: "revision", message: "The countdown changed in another tab. Review its current state and try again." } }, 409);
      const recovered = { ...active, recovery: active.recovery ? { ...active.recovery, resolved_at: NOW, resolution: body.resolution as "resume" | "finish" } : null, revision: active.revision + 1 };
      holder.state = body.resolution === "resume"
        ? { ...holder.state, active_session: { ...recovered, state: "running", deadline_at: "2026-10-16T16:00:45.000000Z", review_reason: null } }
        : { ...holder.state, active_session: null, last_session: { ...recovered, state: "finished", outcome: "interrupted", finished_at: NOW, deadline_at: null } };
      recoveries.set(operation, fingerprint);
      return json(holder.state);
    }
    const active = holder.state.active_session;
    if (url.endsWith("/pause") && active) {
      holder.state = { ...holder.state, active_session: { ...active, state: "paused", remaining_seconds: 45, active_seconds: 15, deadline_at: null, revision: active.revision + 1 } };
      return json(holder.state);
    }
    if (url.endsWith("/resume") && active) {
      holder.state = { ...holder.state, active_session: { ...active, state: "running", deadline_at: "2026-10-16T16:00:45.000000Z", recovery: active.recovery ? { ...active.recovery, resolved_at: NOW, resolution: "resume" } : null, revision: active.revision + 1 } };
      return json(holder.state);
    }
    if (url.endsWith("/finish") && active) {
      holder.state = { ...holder.state, active_session: null, last_session: { ...active, state: "finished", outcome: body.discard_uncertain ? "interrupted" : "finished_early", active_seconds: 15, finished_at: NOW, deadline_at: null, revision: active.revision + 1 } };
      return json(holder.state);
    }
    if (url === "/api/projects") return json({ projects: [project] });
    if (url.startsWith("/api/planning")) return json(holder.plan);
    if (url.endsWith("/completion") && method === "PUT") {
      const id = url.split("/")[3];
      holder.plan = { ...holder.plan, tasks: holder.plan.tasks.map((item) => item.id === id ? { ...item, completed: Boolean(body.complete), completed_at: body.complete ? NOW : null } : item) };
      return json(holder.plan.tasks.find((item) => item.id === id));
    }
    if (url.startsWith("/api/tasks")) return json({ tasks: holder.plan.tasks, progress: { completed: 0, total: 1 } });
    throw new Error(`Unexpected ${method} ${url}`);
  });
  return { holder, calls };
}

function Harness({ requestedTaskId = LEAF }: { requestedTaskId?: string }) {
  const timer = useCountdown();
  return <>
    {timer.error ? <p role="alert">{timer.error}<button onClick={timer.refresh}>Refresh timer</button></p> : null}
    <TrackScreen timer={timer} plan={plan} projects={[project]} requestedTaskId={requestedTaskId} visible />
  </>;
}

beforeEach(() => { window.history.replaceState(null, "", "/"); sessionStorage.clear(); });
afterEach(() => { window.history.replaceState(null, "", "/"); sessionStorage.clear(); vi.useRealTimers(); });

test("direct Track navigation selects unscheduled leaves and enforces whole minutes 1–180", async () => {
  const { calls } = service();
  window.history.replaceState(null, "", "/#track");
  const user = userEvent.setup();
  render(<App />);
  expect((await screen.findByRole("region", { name: "Track" }), trackHeading())).toBeVisible();
  expect(optionNames(await taskOptions(user)).some((name) => /Container/.test(name))).toBe(false);
  await user.keyboard("{Escape}");
  await chooseTask(user, /Unscheduled reading/);
  const duration = screen.getByLabelText("Duration (minutes)");
  for (const value of ["0", "181", "1.5", ""]) {
    fireEvent.change(duration, { target: { value } });
    expect(screen.getByRole("button", { name: "Start focus" })).toBeDisabled();
  }
  fireEvent.change(duration, { target: { value: "180" } });
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  expect(await screen.findByRole("region", { name: "Current session" })).toHaveTextContent("180 minute countdown");
  expect(calls.find((call) => call.url === "/api/timer/start")?.body).toMatchObject({ task_id: LEAF, duration_minutes: 180, operation_id: expect.any(String) });
  expect(calls.some((call) => call.url.includes("/completion"))).toBe(false);
});

test("leaf Start tracking opens Track with that task and keeps the duration across navigation", async () => {
  service();
  window.history.replaceState(null, "", "/#plan");
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  const start = await screen.findByRole("button", { name: /^Start (Unscheduled|Review)/ });
  expect(screen.getAllByRole("button", { name: /^Start (Unscheduled|Review)/ })).toHaveLength(1);
  await user.click(start);
  expect(taskPicker()).toHaveTextContent("Seminar / Unscheduled reading");
  fireEvent.change(screen.getByLabelText("Duration (minutes)"), { target: { value: "12" } });
  await user.click(screen.getByRole("link", { name: "Plan" }));
  await user.click(screen.getByRole("link", { name: "Track" }));
  expect(screen.getByLabelText("Duration (minutes)")).toHaveValue(12);
});

test("new-session choices include scheduled and unscheduled incomplete leaves across projects", async () => {
  const scheduled = { ...task, id: "00000000-0000-4000-8000-000000000006", title: "Scheduled subtask", parent_id: PARENT };
  const otherProject = { ...task, id: "00000000-0000-4000-8000-000000000007", title: "Other project work", project_id: "another-project" };
  const completed = { ...task, id: "00000000-0000-4000-8000-000000000008", title: "Finished reading", completed: true };
  const completedChild = { ...completed, id: "00000000-0000-4000-8000-000000000009", title: "Finished subtask", parent_id: PARENT };
  service(empty(), { ...plan, tasks: [...plan.tasks, scheduled, otherProject, completed, completedChild], placements: [{ id: "placement", task_id: scheduled.id, planned_date: plan.today, created_at: NOW, updated_at: NOW, revision: 1 }] });
  window.history.replaceState(null, "", "/#track");
  const user = userEvent.setup();
  render(<App />);
  await waitFor(() => expect(taskPicker()).toBeEnabled());
  const names = optionNames(await taskOptions(user));
  expect(names).toContain("Choose a task or subtask");
  expect(names).toHaveLength(4);
  expect(names.some((name) => /Unscheduled reading/.test(name))).toBe(true);
  expect(names.some((name) => /Container \/ Scheduled subtask/.test(name))).toBe(true);
  expect(names.some((name) => /Other project work/.test(name))).toBe(true);
  expect(names.some((name) => /Finished/.test(name))).toBe(false);
  expect(names).not.toContain("Seminar / Container");
});

test("completed project leaves hide new-session entry", async () => {
  const { calls } = service(empty(), { ...plan, tasks: [{ ...task, completed: true }] });
  window.history.replaceState(null, "", "/#plan");
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  expect(await screen.findByLabelText(task.title)).toBeChecked();
  expect(screen.queryByRole("button", { name: /^Start (Unscheduled|Review)/ })).not.toBeInTheDocument();
  expect(calls.some((call) => call.url === "/api/timer/start")).toBe(false);
});

test("a weekly card opens Track by keyboard with the same task and existing duration flow", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  const { calls } = service(empty(), { ...plan, tasks: [task], placements: [{ id: "placement", task_id: LEAF, planned_date: plan.today, created_at: NOW, updated_at: NOW, revision: 1 }] });
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole("link", { name: "Track" }));
  fireEvent.change(screen.getByLabelText("Duration (minutes)"), { target: { value: "9" } });
  await user.click(screen.getByRole("link", { name: "Plan" }));
  fireEvent.click(within(screen.getByRole("navigation", { name: "Plan views" })).getByRole("radio", { name: "Week" }));
  const friday = await screen.findByRole("region", { name: /Friday,/ });
  within(friday).getByRole("button", { name: /^More actions for Unscheduled reading/ }).focus();
  await user.keyboard("{Enter}");
  await screen.findByRole("menuitem", { name: "Start tracking" });
  await user.keyboard("{Enter}");
  expect(taskPicker()).toHaveTextContent("Seminar / Unscheduled reading");
  expect(screen.getByLabelText("Duration (minutes)")).toHaveValue(9);
  expect(trackHeading()).toHaveFocus();
  expect(calls.some((call) => call.url === "/api/timer/start")).toBe(false);
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  expect(await screen.findByRole("region", { name: "Current session" })).toBeVisible();
  expect(calls.find((call) => call.url === "/api/timer/start")?.body).toMatchObject({ task_id: LEAF, duration_minutes: 9 });
});

test.each([{ label: "no tasks", tasks: [] }, { label: "all complete", tasks: [{ ...task, completed: true }] }])("Track explains how to get eligible work when no incomplete leaves exist: $label", async ({ tasks }) => {
  service(empty(), { ...plan, tasks });
  window.history.replaceState(null, "", "/#track");
  render(<App />);
  expect(await screen.findByText(/No incomplete tasks to track/)).toHaveTextContent("Add a task or reopen a completed task in Plan");
  expect(taskPicker()).toBeDisabled();
  expect(screen.getByRole("button", { name: "Start focus" })).toBeDisabled();
  expect(screen.getByLabelText("Duration (minutes)")).toBeEnabled();
});

test("a stale completed-task rejection refreshes choices and preserves duration", async () => {
  const { holder, calls } = service(empty(), { ...plan, tasks: [task] });
  const original = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input) === "/api/timer/start") {
      holder.plan = { ...holder.plan, tasks: [{ ...task, completed: true }] };
      return json({ error: { code: "invalid_input", field: "task_id", message: "This task is complete. Reopen it or choose an incomplete task." } }, 422);
    }
    return original(input, init);
  });
  window.history.replaceState(null, "", "/#track");
  const user = userEvent.setup();
  render(<App />);
  await waitFor(() => expect(taskPicker()).toBeEnabled());
  await chooseTask(user, /Unscheduled reading/);
  fireEvent.change(screen.getByLabelText("Duration (minutes)"), { target: { value: "17" } });
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This task is complete. Reopen it or choose an incomplete task.");
  expect(await screen.findByText(/No incomplete tasks to track/)).toBeVisible();
  expect(screen.getByLabelText("Duration (minutes)")).toHaveValue(17);
  expect(taskPicker()).toBeDisabled();
  expect(taskPicker()).not.toHaveTextContent(/Unscheduled reading/);
  expect(screen.getByRole("button", { name: "Start focus" })).toBeDisabled();
  expect(calls.filter((call) => call.url.startsWith("/api/planning"))).toHaveLength(2);
  expect(calls.some((call) => call.url.includes("/completion"))).toBe(false);
});

test.each(["running", "paused", "needs_review"] as const)("completing a task preserves its %s session and excludes it from later new-session choices", async (state) => {
  const active = running({ state, deadline_at: state === "running" ? "2026-10-16T16:01:00.000000Z" : null });
  const { holder, calls } = service(active, { ...plan, tasks: [task] });
  const user = userEvent.setup();
  window.history.replaceState(null, "", "/#plan");
  render(<App />);
  const compact = await screen.findByRole("complementary", { name: "Active countdown" });
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByLabelText(task.title));
  await waitFor(() => expect(screen.getByLabelText(task.title)).toBeChecked());
  expect(screen.queryByRole("button", { name: /^Start (Unscheduled|Review)/ })).not.toBeInTheDocument();
  expect(holder.state).toEqual(active);
  expect(compact).toHaveTextContent(task.title);
  await user.click(within(compact).getByRole("button", { name: "Open Track" }));
  expect(screen.getByRole("region", { name: "Current session" })).toHaveTextContent(task.title);
  expect(screen.queryByLabelText("Task to track")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Start focus" })).not.toBeInTheDocument();
  const finish = state === "needs_review" ? /^Save \d+ min$/ : "Finish early";
  await user.click(screen.getByRole("button", { name: finish }));
  expect(await screen.findByRole("region", { name: "Saved session outcome" })).toHaveTextContent(task.title);
  expect(screen.getByText(/No incomplete tasks to track/)).toBeVisible();
  expect(holder.plan.tasks[0].completed).toBe(true);
  expect(calls.filter((call) => call.url.includes("/completion"))).toHaveLength(1);
  expect(calls.filter((call) => call.url.endsWith(state === "needs_review" ? "/recover" : "/finish"))).toHaveLength(1);
  expect(calls.some((call) => call.url === "/api/timer/start")).toBe(false);
});

test("pause and resume use backend state and revisions; finish saves the outcome without completing the task", async () => {
  const { calls } = service(running());
  const user = userEvent.setup();
  render(<Harness />);
  await user.click(await screen.findByRole("button", { name: "Pause" }));
  expect(screen.getByRole("timer", { name: "Time remaining" })).toHaveTextContent("00:45");
  expect(screen.getByText(/paused time is excluded/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Resume" }));
  await user.click(screen.getByRole("button", { name: "Finish early" }));
  expect(await screen.findByRole("region", { name: "Saved session outcome" })).toHaveTextContent("Finished early · 0 min active time");
  expect(calls.filter((call) => call.method === "POST").map((call) => call.body.expected_revision)).toEqual([1, 2, 3]);
  expect(calls.some((call) => call.url.startsWith("/api/tasks") && call.method !== "GET")).toBe(false);
  expect(task.completed).toBe(false);
});

test("starting from the same task again reselects it after a different Track choice", async () => {
  service();
  const second = { ...task, id: "00000000-0000-4000-8000-000000000006", title: "Review notes" };
  const original = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input).startsWith("/api/planning")) return json({ ...plan, tasks: [...plan.tasks, second] });
    return original(input, init);
  });
  const user = userEvent.setup();
  window.history.replaceState(null, "", "/#plan");
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: /^Start (Unscheduled|Review)/ }));
  await chooseTask(user, /Review notes/);
  await user.click(screen.getByRole("link", { name: "Projects" }));
  await user.click(screen.getByRole("button", { name: /^Start (Unscheduled|Review)/ }));
  expect(taskPicker()).toHaveTextContent("Seminar / Unscheduled reading");
});

test("direct Track exposes a task-choice load failure and retries without changing duration", async () => {
  service();
  window.history.replaceState(null, "", "/#track");
  const original = vi.mocked(fetch).getMockImplementation()!;
  let attempt = 0;
  let answer!: () => void;
  const waiting = new Promise<void>((resolve) => { answer = resolve; });
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input).startsWith("/api/planning")) {
      attempt += 1;
      if (attempt < 3) throw new TypeError("Failed read");
      if (attempt === 3) await waiting;
    }
    return original(input, init);
  });
  const user = userEvent.setup();
  render(<App />);
  const failure = "Cannot reach the BearPlans service. Is it still running?";
  expect(await screen.findByRole("alert")).toHaveTextContent(failure);
  expect(taskPicker()).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Duration (minutes)"), { target: { value: "18" } });
  const retry = screen.getByRole("button", { name: "Retry" });
  await user.click(retry);
  // A second failure says so again; the button stays, with its focus.
  expect(await screen.findByRole("alert")).toHaveTextContent(failure);
  expect(retry).toHaveFocus();
  await user.click(retry);
  expect(screen.getByText("Loading task choices…")).toBeInTheDocument();
  expect(retry).toHaveFocus();
  await user.click(retry);
  expect(attempt).toBe(3);
  answer();
  await waitFor(() => expect(taskPicker()).toBeEnabled());
  await waitFor(() => expect(retry).not.toBeInTheDocument());
  expect(trackHeading()).toHaveFocus();
  expect(screen.getByLabelText("Duration (minutes)")).toHaveValue(18);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("opening Track refreshes the task choices once", async () => {
  const { calls } = service();
  window.history.replaceState(null, "", "/#plan");
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("navigation", { name: "Plan views" });
  await waitFor(() => expect(document.querySelector(".plan-headline .sub, .screen-head .sub")).not.toBeNull());
  const reads = () => calls.filter((call) => call.url.startsWith("/api/planning")).length;
  const before = reads();
  await user.click(screen.getByRole("link", { name: "Track" }));
  await waitFor(() => expect(taskPicker()).toBeEnabled());
  expect(reads()).toBe(before + 1);
});

test("a session is titled with its task, whatever its length", async () => {
  const long = "Read ".repeat(24).trim();
  service(running({ task_title: long }));
  window.history.replaceState(null, "", "/#track");
  render(<App />);
  await screen.findByRole("region", { name: "Current session" });
  expect(screen.getByRole("heading", { level: 2, name: (name) => name.replace(/^Track:\s*/, "") === long })).toBe(trackHeading());
  expect(trackHeading()).toHaveAttribute("title", long);
});

test("the compact timer remains available while Plan operations are usable", async () => {
  service(running());
  window.history.replaceState(null, "", "/#plan");
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  const compact = await screen.findByRole("complementary", { name: "Active countdown" });
  expect(compact).toHaveTextContent(task.title);
  await user.click(within(compact).getByRole("button", { name: "Pause" }));
  expect(compact).toHaveTextContent("Paused");
  // The task dialog is modal, so the page waits behind it; the timer is usable again once it is put away.
  await user.click(await screen.findByRole("button", { name: "+ Add task" }));
  await user.type(await screen.findByLabelText("Title"), "Another task");
  expect(await screen.findByRole("button", { name: "Add task" })).toBeEnabled();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(compact).toHaveTextContent("Paused");
  await user.click(within(compact).getByRole("button", { name: "Open Track" }));
  expect(screen.getByRole("region", { name: "Current session" })).toBeVisible();
  expect(screen.queryByRole("complementary", { name: "Active countdown" })).not.toBeInTheDocument();
});

test("failed Start keeps inputs and uses the identical operation ID on retry", async () => {
  const { calls } = service();
  const original = vi.mocked(fetch).getMockImplementation()!;
  let fail = true;
  const attempts: Record<string, unknown>[] = [];
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input) === "/api/timer/start") {
      attempts.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (fail) { fail = false; throw new TypeError("Disconnected"); }
    }
    return original(input, init);
  });
  const user = userEvent.setup();
  render(<Harness />);
  const start = await screen.findByRole("button", { name: "Start focus" });
  await waitFor(() => expect(start).toBeEnabled());
  fireEvent.change(screen.getByLabelText("Duration (minutes)"), { target: { value: "7" } });
  await user.click(start);
  expect(await screen.findByRole("alert")).toHaveTextContent("Your inputs are kept");
  expect(screen.getByLabelText("Duration (minutes)")).toHaveValue(7);
  await user.click(start);
  expect(await screen.findByRole("region", { name: "Current session" })).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
  expect(calls.filter((call) => call.url === "/api/timer/start")).toHaveLength(1);
});

test("a lost successful Start response is acknowledged by poll and a later session gets a new ID", async () => {
  service();
  const original = vi.mocked(fetch).getMockImplementation()!;
  const attempts: Record<string, unknown>[] = [];
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const response = await original(input, init);
    if (String(input) === "/api/timer/start") {
      attempts.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (attempts.length === 1) throw new TypeError("Lost response");
    }
    return response;
  });
  const user = userEvent.setup();
  render(<Harness />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Start focus" })).toBeEnabled());
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  await user.click(await screen.findByRole("button", { name: "Finish early" }));
  // The saved card offers another session on the same unfinished task.
  await user.click(await screen.findByRole("button", { name: "Focus again" }));
  await user.click(await screen.findByRole("button", { name: "Start focus" }));
  await screen.findByRole("region", { name: "Current session" });
  expect(attempts).toHaveLength(2);
  expect(attempts[0].operation_id).not.toBe(attempts[1].operation_id);
});

test("a competing tab conflict refreshes the active session instead of creating local timer state", async () => {
  const { holder } = service();
  const user = userEvent.setup();
  render(<Harness />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Start focus" })).toBeEnabled());
  holder.state = running({ task_title: "Other tab's task" });
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Another session is active");
  expect(await screen.findByRole("region", { name: "Current session" })).toHaveTextContent("Other tab's task");
  expect(screen.queryByRole("button", { name: "Start focus" })).not.toBeInTheDocument();
});

test("refresh reconstructs paused state and interrupted sessions explicitly save confirmed time", async () => {
  const { calls, holder } = service(running({ state: "paused", active_seconds: 15, remaining_seconds: 45, deadline_at: null }));
  const user = userEvent.setup();
  const first = render(<Harness />);
  expect(await screen.findByRole("button", { name: "Resume" })).toBeEnabled();
  first.unmount();
  holder.state = running({ state: "needs_review", active_seconds: 15, remaining_seconds: 45, deadline_at: null, review_reason: "The service restarted. Uncertain time is excluded." });
  render(<Harness />);
  expect(await screen.findByRole("status", { name: "Session recovery" })).toHaveTextContent("The service restarted");
  expect(screen.queryByRole("button", { name: "Resume" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Finish early" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /^Save \d+ min$/ }));
  expect(await screen.findByRole("region", { name: "Saved session outcome" })).toHaveTextContent("Interrupted · uncertain time excluded");
  expect(calls.find((call) => call.url.endsWith("/recover"))?.body).toMatchObject({ resolution: "finish", discard_uncertain: true, expected_revision: 1 });
});

test("interruption review explains confirmed time and continues the same session by keyboard without crediting the gap", async () => {
  const { calls, holder } = service(interrupted());
  const user = userEvent.setup();
  render(<Harness />);
  const review = await screen.findByRole("status", { name: "Session recovery" });
  expect(review).toHaveTextContent("0 min focused");
  expect(review).toHaveTextContent("Only confirmed active time counts");
  expect(review).toHaveTextContent("Last confirmed:");
  // Recovery reads as confirmed focus; Resume names the remaining countdown, rounded up.
  expect(screen.getByLabelText("Confirmed focus")).toHaveTextContent("0 min");
  expect(screen.queryByRole("timer", { name: "Time remaining" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Resume · 1 min left" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Save 0 min" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Resume" })).not.toBeInTheDocument();
  const resume = screen.getByRole("button", { name: /^Resume · \d+ min left$/ });
  resume.focus();
  await user.keyboard("{Enter}");
  expect(await screen.findByRole("button", { name: "Pause" })).toBeEnabled();
  expect(holder.state.active_session).toMatchObject({ id: session().id, state: "running", active_seconds: 15, remaining_seconds: 45 });
  expect(calls.find((call) => call.url.endsWith("/recover"))?.body).toMatchObject({ resolution: "resume", discard_uncertain: true, expected_revision: 1, operation_id: expect.any(String) });
  expect(calls.some((call) => call.url.includes("/completion"))).toBe(false);
  expect(screen.queryByRole("status", { name: "Session recovery" })).not.toBeInTheDocument();
});

test("measured sleep stays paused with an explanation until ordinary Resume", async () => {
  const state = interrupted();
  state.active_session = { ...state.active_session!, state: "paused", recovery: { ...state.active_session!.recovery!, kind: "sleep", measured_sleep_seconds: 120 } };
  const { calls, holder } = service(state);
  const user = userEvent.setup();
  render(<Harness />);
  expect(await screen.findByText("Paused after sleep. Sleep time is excluded. Resume when you are ready.")).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Resume · \d+ min left$/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Resume" }));
  expect(await screen.findByRole("button", { name: "Pause" })).toBeEnabled();
  expect(holder.state.active_session?.active_seconds).toBe(15);
  expect(calls.filter((call) => call.url.endsWith("/resume"))).toHaveLength(1);
  expect(calls.some((call) => call.url.endsWith("/recover"))).toBe(false);
  expect(screen.queryByText(/Paused after sleep/)).not.toBeInTheDocument();
});

test("a lost recovery response replays the identical request once without adding time or a second resolution", async () => {
  const { holder } = service(interrupted());
  const original = vi.mocked(fetch).getMockImplementation()!;
  const attempts: Record<string, unknown>[] = [];
  let readsUnavailable = false;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input) === "/api/timer" && readsUnavailable) throw new TypeError("Disconnected");
    const response = await original(input, init);
    if (String(input).endsWith("/recover")) {
      attempts.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (attempts.length === 1) { readsUnavailable = true; throw new TypeError("Lost response"); }
      readsUnavailable = false;
    }
    return response;
  });
  const user = userEvent.setup();
  render(<Harness />);
  const resume = await screen.findByRole("button", { name: /^Resume · \d+ min left$/ });
  await user.click(resume);
  expect(await screen.findByRole("alert")).toHaveTextContent("Your inputs are kept");
  expect(screen.getByLabelText("Confirmed focus")).toHaveTextContent("0 min");
  await user.click(resume);
  expect(await screen.findByRole("button", { name: "Pause" })).toBeEnabled();
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  expect(holder.state.active_session).toMatchObject({ revision: 2, active_seconds: 15, remaining_seconds: 45 });
});

test("an uncommitted recovery choice survives a page reload and retries its original operation", async () => {
  service(interrupted());
  const original = vi.mocked(fetch).getMockImplementation()!;
  const attempts: Record<string, unknown>[] = [];
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input).endsWith("/recover")) {
      attempts.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (attempts.length === 1) throw new TypeError("Disconnected");
    }
    return original(input, init);
  });
  const user = userEvent.setup();
  const first = render(<Harness />);
  await user.click(await screen.findByRole("button", { name: /^Save \d+ min$/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your inputs are kept");
  first.unmount();
  render(<Harness />);
  await user.click(await screen.findByRole("button", { name: /^Save \d+ min$/ }));
  expect(await screen.findByRole("region", { name: "Saved session outcome" })).toHaveTextContent("0 min active time");
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
});

test("a stale recovery choice refreshes the state resolved in another tab", async () => {
  const { holder, calls } = service(interrupted());
  const user = userEvent.setup();
  render(<Harness />);
  const resume = await screen.findByRole("button", { name: /^Resume · \d+ min left$/ });
  holder.state = running({ active_seconds: 15, remaining_seconds: 45, revision: 2 });
  await user.click(resume);
  expect(await screen.findByRole("alert")).toHaveTextContent("The countdown changed in another tab");
  expect(await screen.findByRole("button", { name: "Pause" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: /^Resume · \d+ min left$/ })).not.toBeInTheDocument();
  expect(calls.filter((call) => call.url.endsWith("/recover"))).toHaveLength(1);
  expect(sessionStorage.getItem("bearplans.timer.pending")).toBeNull();
});

test("recovery disables both choices while saving and keeps the review if saving fails", async () => {
  service(interrupted());
  const original = vi.mocked(fetch).getMockImplementation()!;
  let rejectRequest!: (error: unknown) => void;
  vi.mocked(fetch).mockImplementation(async (input, init) => String(input).endsWith("/recover")
    ? new Promise<Response>((_resolve, reject) => { rejectRequest = reject; }) : original(input, init));
  const user = userEvent.setup();
  render(<Harness />);
  const resume = await screen.findByRole("button", { name: /^Resume · \d+ min left$/ });
  const finish = screen.getByRole("button", { name: /^Save \d+ min$/ });
  await user.click(resume);
  expect(resume).toBeDisabled();
  expect(finish).toBeDisabled();
  expect(screen.getByRole("region", { name: "Current session" })).toHaveAttribute("aria-busy", "true");
  await act(async () => rejectRequest(new TypeError("Disconnected")));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your inputs are kept");
  expect(resume).toBeEnabled();
  expect(finish).toBeEnabled();
  expect(screen.getByRole("status", { name: "Session recovery" })).toHaveTextContent("0 min focused");
});

test("display ticks interpolate service remaining time, stop while paused, and never save expiry locally", async () => {
  vi.useFakeTimers();
  let monotonic = 0;
  vi.spyOn(performance, "now").mockImplementation(() => monotonic);
  const { holder, calls } = service(running({ remaining_seconds: 1.5 }));
  render(<Harness />);
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole("timer")).toHaveTextContent("00:02");
  holder.state = running({ state: "paused", remaining_seconds: 45, deadline_at: null });
  monotonic = 1000;
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(screen.getByRole("timer")).toHaveTextContent("00:01");
  monotonic = 2000;
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(screen.getByRole("timer")).toHaveTextContent("00:45");
  monotonic = 9000;
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(screen.getByRole("timer")).toHaveTextContent("00:45");
  holder.state = { ...empty(), last_session: session({ state: "finished", outcome: "completed", active_seconds: 60, remaining_seconds: 0, finished_at: NOW }) };
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(screen.getByRole("region", { name: "Saved session outcome" })).toHaveTextContent("Countdown completed");
  expect(calls.every((call) => call.method === "GET")).toBe(true);
});

test("hiding the tab refreshes authoritative state without sending pause or finish", async () => {
  const { calls } = service(running());
  render(<Harness />);
  await screen.findByRole("button", { name: "Pause" });
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expect(calls.filter((call) => call.url === "/api/timer")).toHaveLength(2));
  expect(calls.every((call) => call.method === "GET")).toBe(true);
});

/** Runs a test as the desktop app's Mac window, and always returns to the full-size page. */
async function inMacWindow(run: (shell: { setMini: ReturnType<typeof vi.fn<(on: boolean) => Promise<boolean>>> }) => Promise<void>) {
  const shell = { setMini: vi.fn<(on: boolean) => Promise<boolean>>().mockResolvedValue(true) };
  document.documentElement.dataset.window = "mac";
  window.bearplansShell = shell;
  try {
    await run(shell);
  } finally {
    await act(() => setMini(false));
    delete window.bearplansShell;
    delete document.documentElement.dataset.window;
  }
}
async function openMini(user: User) {
  await user.click(await screen.findByRole("button", { name: "Mini window" }));
  return screen.findByRole("main", { name: "Mini timer" });
}

test("Mini window is offered only in the Mac window, and switches between the two sizes", async () => {
  service(running());
  window.history.replaceState(null, "", "/#track");
  const user = userEvent.setup();
  const browser = render(<App />);
  await screen.findByRole("button", { name: "Pause" });
  expect(screen.queryByRole("button", { name: "Mini window" })).not.toBeInTheDocument();
  browser.unmount();

  await inMacWindow(async (shell) => {
    render(<App />);
    const mini = await openMini(user);
    expect(shell.setMini).toHaveBeenLastCalledWith(true);
    expect(within(mini).getByText(task.title)).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main navigation" })).not.toBeInTheDocument();
    await user.click(within(mini).getByRole("button", { name: "Expand" }));
    expect(shell.setMini).toHaveBeenLastCalledWith(false);
    expect(await screen.findByRole("navigation", { name: "Main navigation" })).toBeInTheDocument();
    await waitFor(() => expect(trackHeading()).toHaveFocus());
  });
});

test("the picked task and duration survive the mini window", async () => {
  service();
  window.history.replaceState(null, "", "/#track");
  const user = userEvent.setup();
  await inMacWindow(async () => {
    render(<App />);
    await chooseTask(user, /Unscheduled reading/);
    fireEvent.change(screen.getByDisplayValue("25"), { target: { value: "50" } });
    const mini = await openMini(user);
    expect(screen.queryByDisplayValue("50")).not.toBeInTheDocument();
    await user.click(within(mini).getByRole("button", { name: "Expand" }));
    expect(await screen.findByDisplayValue("50")).toBeInTheDocument();
    expect(taskPicker()).toHaveTextContent(task.title);
  });
});

// Starting from Plan leaves a tracking request behind. If the page were unmounted while mini, Expand
// would replay that request, which dismisses the finished card.
test("a countdown started from Plan that ends in the mini window still offers Mark task done after Expand", async () => {
  const { holder } = service(empty(), { ...plan, tasks: [task], placements: [{ id: "placement", task_id: LEAF, planned_date: plan.today, created_at: NOW, updated_at: NOW, revision: 1 }] });
  window.history.replaceState(null, "", "/#plan");
  const user = userEvent.setup();
  await inMacWindow(async () => {
    render(<App />);
    await user.click(await screen.findByRole("button", { name: `Start ${task.title}` }));
    await user.click(await screen.findByRole("button", { name: "Start focus" }));
    await screen.findByRole("region", { name: "Current session" });
    const mini = await openMini(user);
    holder.state = { ...empty(), last_session: session({ state: "finished", outcome: "completed", active_seconds: 60, remaining_seconds: 0, finished_at: NOW }) };
    fireEvent(document, new Event("visibilitychange"));
    expect(await within(mini).findByText("Countdown finished")).toBeInTheDocument();
    await user.click(within(mini).getByRole("button", { name: "Expand" }));
    const outcome = await screen.findByRole("region", { name: "Saved session outcome" });
    expect(within(outcome).getByRole("button", { name: /Mark task done/ })).toBeInTheDocument();
  });
});

test("the app-wide Ctrl shortcuts do nothing in the mini window", async () => {
  service(running());
  window.history.replaceState(null, "", "/#track");
  const user = userEvent.setup();
  await inMacWindow(async () => {
    render(<App />);
    const mini = await openMini(user);
    for (const key of ["n", "t", "w", "p"]) {
      // fireEvent returns false when the app took the key.
      expect(fireEvent.keyDown(document.body, { key, ctrlKey: true })).toBe(true);
    }
    expect(window.location.hash).toBe("#track");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(within(mini).getByRole("button", { name: "Expand" }));
    expect(await screen.findByRole("region", { name: "Track" })).toBeInTheDocument();
  });
});

test("remaining display handles the three-hour cap and never goes negative", () => {
  expect(formatRemaining(10800)).toBe("3:00:00");
  expect(formatRemaining(60.1)).toBe("01:01");
  expect(formatRemaining(-5)).toBe("00:00");
});

test("saved active time shows hours and minutes, and 59m 59s does not round up to an hour", () => {
  expect(formatActive(0)).toBe("0 min");
  expect(formatActive(25 * 60)).toBe("25 min");
  expect(formatActive(59 * 60 + 59)).toBe("59 min");
  expect(formatActive(3599.9)).toBe("59 min");
  expect(formatActive(60 * 60)).toBe("1 h 0 min");
  expect(formatActive(65 * 60)).toBe("1 h 5 min");
  expect(formatRemaining(59)).toBe("00:59");
});

test("choosing a task sets the duration to its estimate, clamped from 1 to 180", async () => {
  service();
  const estimated = { ...task, estimate_minutes: 30 };
  const huge = { ...task, id: "00000000-0000-4000-8000-000000000091", title: "Very long reading", estimate_minutes: 500 };
  const bare = { ...task, id: "00000000-0000-4000-8000-000000000092", title: "No estimate reading", estimate_minutes: null };
  const custom: Planning = { ...plan, tasks: [estimated, huge, bare] };
  function Picker() {
    const timer = useCountdown();
    return <TrackScreen timer={timer} plan={custom} projects={[project]} requestedTaskId={null} visible />;
  }
  const user = userEvent.setup();
  render(<Picker />);
  const duration = await screen.findByLabelText("Duration (minutes)");
  expect(duration).toHaveValue(25);
  await chooseTask(user, /Unscheduled reading/);
  expect(duration).toHaveValue(30);
  await chooseTask(user, /Very long reading/);
  expect(duration).toHaveValue(180);
  fireEvent.change(duration, { target: { value: "12" } });
  await chooseTask(user, /No estimate reading/);
  expect(duration).toHaveValue(12);
});

test("browser countdown ticks never advance the confirmed tree stage, including pause and review", async () => {
  vi.useFakeTimers();
  let monotonic = 0;
  vi.spyOn(performance, "now").mockImplementation(() => monotonic);
  const tree = { id: "pine-1", species: "pine", stage: "seedling", progress: 0.49, outcome: null } as const;
  const { holder } = service(running({ tree, active_seconds: 29.4, remaining_seconds: 30.6 }));
  render(<Harness />);
  await act(async () => { await Promise.resolve(); });
  const growth = screen.getByRole("progressbar", { name: "Confirmed tree growth" });
  expect(screen.getByRole("img", { name: "Pine seedling" })).toBeVisible();
  monotonic = 1200;
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(screen.getByRole("timer")).toHaveTextContent("00:30");
  expect(growth).toHaveAttribute("value", "0.49");
  expect(screen.getByRole("img", { name: "Pine seedling" })).toBeVisible();
  holder.state = running({ tree, state: "paused", active_seconds: 29.4, remaining_seconds: 30.6 });
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(screen.getByText("Growth is preserved while paused.")).toBeVisible();
  holder.state = { ...interrupted(), active_session: { ...interrupted().active_session!, tree } };
  monotonic = 90000;
  await act(async () => { vi.advanceTimersByTime(2000); });
  expect(screen.getByText(/Growth is frozen at confirmed time/)).toBeVisible();
  expect(growth).toHaveAttribute("value", "0.49");
  expect(screen.queryByRole("img", { name: "Pine mature" })).not.toBeInTheDocument();
});

test.each(["mature", "unfinished"] as const)("saved %s tree displays its server outcome beside the associated session", async (outcome) => {
  const mature = outcome === "mature";
  service({ ...empty(), last_session: session({ state: "finished", outcome: mature ? "completed" : "finished_early", active_seconds: mature ? 60 : 59.99,
    finished_at: NOW, tree: { id: "pine-1", species: "pine", stage: mature ? "mature" : "sapling", progress: mature ? 1 : 0.9998, outcome } }) });
  render(<Harness />);
  const saved = await screen.findByRole("region", { name: "Saved session outcome" });
  expect(within(saved).getByRole("heading", { name: mature ? "Mature Pine" : "Unfinished Pine" })).toBeVisible();
  expect(within(saved).getByText(mature ? "100% of your countdown confirmed" : "99% of your countdown confirmed")).toBeVisible();
  expect(within(saved).getByText(task.title, { exact: false })).toBeVisible();
  if (!mature) expect(screen.queryByRole("img", { name: "Pine mature" })).not.toBeInTheDocument();
});

test("old active sessions explain eligibility without creating a tree from display time", async () => {
  service(running({ tree: null, active_seconds: 59, remaining_seconds: 1 }));
  render(<Harness />);
  expect(await screen.findByText(/This session began before trees were available/)).toBeVisible();
  expect(screen.queryByRole("region", { name: "Session tree" })).not.toBeInTheDocument();
});

test("only owned species are selectable, Start retains the chosen species on failure, and an active tree cannot be changed", async () => {
  const { holder } = service();
  holder.shop.species.push({ id: "birch", name: "Birch", price: 30, owned: true }, { id: "cherry", name: "Cherry", price: 120, owned: false });
  const original = vi.mocked(fetch).getMockImplementation()!;
  const attempts: Record<string, unknown>[] = [];
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input) === "/api/timer/start") {
      attempts.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (attempts.length === 1) throw new TypeError("Disconnected before save");
    }
    return original(input, init);
  });
  const user = userEvent.setup();
  render(<Harness />);
  const species = screen.getByLabelText("Tree species");
  await waitFor(() => expect(species).toBeEnabled());
  expect(within(species).queryByRole("option", { name: "Cherry" })).not.toBeInTheDocument();
  await user.selectOptions(species, "birch");
  fireEvent.change(screen.getByLabelText("Duration (minutes)"), { target: { value: "7" } });
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your inputs are kept");
  expect(taskPicker()).toHaveTextContent("Seminar / Unscheduled reading");
  expect(screen.getByLabelText("Duration (minutes)")).toHaveValue(7);
  expect(species).toHaveValue("birch");
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  expect(await screen.findByRole("img", { name: "Birch seedling" })).toBeVisible();
  expect(screen.queryByLabelText("Tree species")).not.toBeInTheDocument();
  expect(screen.getByText(/This countdown keeps its chosen species/)).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
  expect(attempts[0]).toMatchObject({ task_id: LEAF, duration_minutes: 7, species: "birch" });
});

test.each([0, 1, 7])("saved outcome shows its confirmed %i coin award and refreshes the wallet", async (coin_award) => {
  const { calls } = service({ ...empty(), last_session: session({ state: "finished", finished_at: NOW, outcome: "finished_early", coin_award }) });
  render(<Harness />);
  const saved = await screen.findByRole("region", { name: "Saved session outcome" });
  expect(within(saved).getByText(`Earned ${coin_award} ${coin_award === 1 ? "coin" : "coins"} from confirmed active time.`)).toBeVisible();
  await waitFor(() => expect(calls.some((call) => call.url === "/api/shop")).toBe(true));
});

test("an older running service explains how to enable the shop while Pine tracking stays available", async () => {
  service();
  const original = vi.mocked(fetch).getMockImplementation()!;
  const starts: Record<string, unknown>[] = [];
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input) === "/api/shop") return json({ detail: "Not Found" }, 404);
    if (String(input) === "/api/timer/start") {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      starts.push(body);
      // The previous service rejects fields that were not part of its API.
      if ("species" in body) return json({ error: { message: "Extra inputs are not permitted." } }, 422);
    }
    return original(input, init);
  });
  const user = userEvent.setup();
  render(<Harness />);
  // The shop opens on demand inside Track.
  await user.click(screen.getByRole("button", { name: "Tree shop" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Restart BearPlans, then use Refresh shop");
  expect(screen.getByRole("alert")).toHaveTextContent("Pine countdowns are still available");
  expect(screen.getByLabelText("Tree species")).toHaveValue("pine");
  expect(screen.getByRole("button", { name: "Start focus" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Start focus" }));
  expect(await screen.findByRole("region", { name: "Current session" })).toBeVisible();
  expect(starts).toHaveLength(1);
  expect(starts[0]).toEqual({ operation_id: expect.any(String), task_id: LEAF, duration_minutes: 25 });
});

test("Start from Plan sets the countdown to the task's estimate", async () => {
  const estimated = { ...task, estimate_minutes: 40 };
  service(empty(), { ...plan, tasks: [estimated], placements: [{ id: "placement", task_id: LEAF, planned_date: plan.today, created_at: NOW, updated_at: NOW, revision: 1 }] });
  window.history.replaceState(null, "", "/#plan");
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: `Start ${estimated.title}` }));
  expect(taskPicker()).toHaveTextContent("Seminar / Unscheduled reading");
  expect(screen.getByLabelText("Duration (minutes)")).toHaveValue(40);
});

test("Ctrl+W, Ctrl+T and Ctrl+P open plan views from another screen", async () => {
  service(empty(), plan);
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole("link", { name: "Track" }));
  await user.keyboard("{Control>}w{/Control}");
  expect(screen.getByRole("link", { name: "Plan" })).toHaveAttribute("aria-current", "page");
  expect(within(screen.getByRole("navigation", { name: "Plan views" })).getByRole("radio", { name: "Week" })).toHaveAttribute("aria-checked", "true");
  await user.keyboard("{Control>}p{/Control}");
  expect(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" })).toHaveAttribute("aria-current", "page");
  await user.keyboard("{Control>}t{/Control}");
  expect(within(screen.getByRole("navigation", { name: "Plan views" })).getByRole("radio", { name: "Today" })).toHaveAttribute("aria-checked", "true");
});

// ---- Atelier S6 Track rebuild: saved card, Up next, keyboard and finish failure ----
const NEXT = "00000000-0000-4000-8000-000000000011";
const todayPlan: Planning = {
  ...plan,
  tasks: [{ ...task, title: "Read the primary source" }, { ...task, id: NEXT, title: "Outline the discussion", estimate_minutes: 20 }],
  placements: [LEAF, NEXT].map((id, position) => ({ id: `placement-${position}`, task_id: id, planned_date: plan.today, position, created_at: NOW, updated_at: NOW, revision: 1 })),
};

function LiveHarness({ holder, onBack = () => undefined }: { holder: { plan: Planning }; onBack?: () => void }) {
  const timer = useCountdown();
  const [current, setCurrent] = useState(holder.plan);
  return <>
    {timer.error ? <p role="alert">{timer.error}</p> : null}
    <TrackScreen timer={timer} plan={current} projects={[project]} requestedTaskId={null} visible
      onTaskChanged={() => setCurrent(holder.plan)} onBackToToday={onBack} />
  </>;
}

test("a saved session marks its task done with Undo, then Next readies the next task on Today", async () => {
  const { holder, calls } = service({ ...empty(), last_session: session({ task_title: "Read the primary source", state: "finished", outcome: "completed", active_seconds: 60, remaining_seconds: 0, finished_at: NOW }) }, todayPlan);
  const user = userEvent.setup();
  render(<LiveHarness holder={holder} />);
  const saved = await screen.findByRole("region", { name: "Saved session outcome" });
  expect(saved).toHaveTextContent("Saved");
  expect(within(saved).getByLabelText("Saved focus")).toHaveTextContent("1 min");
  await user.click(within(saved).getByRole("button", { name: "Mark task done" }));
  expect(await within(saved).findByRole("button", { name: "Marked done" })).toBeDisabled();
  expect(screen.getByText("“Read the primary source” marked done")).toBeVisible();
  expect(calls.filter((call) => call.url.endsWith("/completion")).map((call) => call.body)).toEqual([{ complete: true }]);
  // Ctrl+Z reopens it from the toast.
  await user.keyboard("{Control>}z{/Control}");
  expect(await within(saved).findByRole("button", { name: "Mark task done" })).toBeEnabled();
  expect(holder.plan.tasks[0].completed).toBe(false);
  await user.click(within(saved).getByRole("button", { name: "Mark task done" }));
  await user.click(await within(saved).findByRole("button", { name: "Next: Outline the discussion" }));
  const form = screen.getByRole("form", { name: "New focus session" });
  expect(form).toHaveTextContent("Outline the discussion");
  expect(form).toHaveTextContent("Ready");
  expect(screen.getByLabelText("Duration (minutes)")).toHaveValue(20);
  expect(screen.getByRole("button", { name: "Start focus" })).toHaveFocus();
  expect(calls.some((call) => call.url === "/api/timer/start")).toBe(false);
});

test("no task: Up next on Today lists today's tasks, arrows move between them, and Start uses the estimate", async () => {
  const { holder, calls } = service(empty(), todayPlan);
  const user = userEvent.setup();
  render(<LiveHarness holder={holder} />);
  const form = await screen.findByRole("form", { name: "New focus session" });
  expect(form).toHaveTextContent("Nothing selected");
  expect(form).toHaveTextContent("Pick a task to start");
  expect(form).toHaveTextContent("No task");
  expect(screen.getByRole("button", { name: "Start focus" })).toBeDisabled();
  const rows = screen.getAllByRole("button", { name: /Read the primary source|Outline the discussion/ }).filter((button) => button.classList.contains("track-next-choose"));
  expect(rows).toHaveLength(2);
  rows[0].focus();
  await user.keyboard("{ArrowDown}");
  expect(rows[1]).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Start focus on Outline the discussion" }));
  expect(await screen.findByRole("region", { name: "Current session" })).toBeVisible();
  expect(calls.find((call) => call.url === "/api/timer/start")?.body).toMatchObject({ task_id: NEXT, duration_minutes: 20 });
});

test("keys inside the task picker stay with the picker, not the Track shortcuts", async () => {
  const { holder, calls } = service(empty(), todayPlan);
  const onBack = vi.fn();
  const user = userEvent.setup();
  render(<LiveHarness holder={holder} onBack={onBack} />);
  await waitFor(() => expect(taskPicker()).toBeEnabled());
  await taskOptions(user);
  await user.keyboard("t{Escape}");
  taskPicker().focus();
  await user.keyboard("t{Escape}{Enter}");
  expect(onBack).not.toHaveBeenCalled();
  expect(calls.some((call) => call.url === "/api/timer/start")).toBe(false);
  await chooseTask(user, /Outline the discussion/);
  expect(taskPicker()).toHaveTextContent("Seminar / Outline the discussion");
  expect(screen.getByLabelText("Duration (minutes)")).toHaveValue(20);
});

test("Track keys: Enter starts, Space pauses and resumes, Esc goes back to Today", async () => {
  const { holder, calls } = service(empty(), todayPlan);
  const onBack = vi.fn();
  const user = userEvent.setup();
  render(<LiveHarness holder={holder} onBack={onBack} />);
  await chooseTask(user, /Read the primary source/);
  trackHeading().focus();
  expect(screen.getByRole("form", { name: "New focus session" })).toHaveTextContent("Ready");
  await user.keyboard("{Enter}");
  expect(await screen.findByRole("button", { name: "Pause" })).toBeEnabled();
  expect(screen.getByRole("region", { name: "Current session" })).toHaveTextContent("Focusing");
  document.body.focus();
  (document.activeElement as HTMLElement | null)?.blur();
  await user.keyboard(" ");
  expect(await screen.findByRole("button", { name: "Resume" })).toBeEnabled();
  expect(screen.getByRole("region", { name: "Current session" })).toHaveTextContent("Paused");
  (document.activeElement as HTMLElement | null)?.blur();
  await user.keyboard(" ");
  expect(await screen.findByRole("button", { name: "Pause" })).toBeEnabled();
  expect(calls.filter((call) => call.url.endsWith("/pause"))).toHaveLength(1);
  expect(calls.filter((call) => call.url.endsWith("/resume"))).toHaveLength(1);
  await user.keyboard("{Escape}");
  expect(onBack).toHaveBeenCalledTimes(1);
});

test("a failed finish shows Not saved yet and Try again replays the same finish", async () => {
  const { holder, calls } = service(running(), todayPlan);
  const original = vi.mocked(fetch).getMockImplementation()!;
  let finishes = 0;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input).endsWith("/finish") && ++finishes === 1) throw new TypeError("Disconnected");
    return original(input, init);
  });
  const onBack = vi.fn();
  const user = userEvent.setup();
  render(<LiveHarness holder={holder} onBack={onBack} />);
  await user.click(await screen.findByRole("button", { name: "Finish early" }));
  const current = await screen.findByRole("region", { name: "Current session" });
  await waitFor(() => expect(current).toHaveTextContent("Not saved yet"));
  expect(current).toHaveTextContent("no confirmed time is lost");
  await user.click(within(current).getByRole("button", { name: "Back to Today" }));
  expect(onBack).toHaveBeenCalledTimes(1);
  await user.click(within(current).getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("region", { name: "Saved session outcome" })).toHaveTextContent("Finished early");
  const sent = calls.filter((call) => call.url.endsWith("/finish"));
  expect(sent).toHaveLength(1);
  expect(finishes).toBe(2);
});
