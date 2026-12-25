import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, vi } from "vitest";
import App from "./App";
import { Feed } from "./Feed";
import type { BCoursesState, EarlierUnfinishedTask, GoogleState, Placement, Planning, Project, Task } from "./api";
import * as api from "./api";

const at = "2026-10-14T16:00:00.000000Z";
const PROJECT = "00000000-0000-4000-8000-00000000aaaa";

function task(id: string, title: string, over: Partial<Task> = {}): Task {
  return {
    id, project_id: PROJECT, parent_id: null, title, notes: "", deadline: null, estimate_minutes: null,
    completed: false, completed_at: null, subtask_count: 0, completed_subtask_count: 0,
    created_at: at, updated_at: at, revision: 1, ...over,
  };
}

function placement(id: string, taskId: string, date: string): Placement {
  return { id, task_id: taskId, planned_date: date, created_at: at, updated_at: at, revision: 1 };
}

function plan(over: Partial<Planning> = {}): Planning {
  return {
    today: "2026-10-15", timezone: "America/Los_Angeles",
    week_start: "2026-10-12", week_end: "2026-10-18",
    tasks: [], placements: [], ...over,
  };
}

const project: Project = { id: PROJECT, name: "Math 55", is_default: true, completed_at: null, created_at: at, updated_at: at, revision: 1 };

function earlierTask(id: string, title: string, lastPlannedDate: string, over: Partial<EarlierUnfinishedTask> = {}): EarlierUnfinishedTask {
  return {
    id, title, project_id: PROJECT, project_name: "Math 55", parent_id: null, parent_title: null,
    last_planned_date: lastPlannedDate, deadline: null, estimate_minutes: null, ...over,
  };
}

const seeded = plan({
  tasks: [
    task("today-plan", "Today reading"),
    task("today-done", "Done today", { completed: true }),
    task("yesterday", "Yesterday reading"),
    task("lab", "Lab and essay", { deadline: "2026-10-17" }),
    task("overdue", "Overdue paper", { deadline: "2026-10-10" }),
    task("due-today", "Due today quiz", { deadline: "2026-10-15" }),
    task("later", "Later problem set", { deadline: "2026-10-17" }),
    task("next-week", "Next week essay", { deadline: "2026-10-22" }),
    task("no-due", "No due date"),
    task("last-week", "Last week leftover"),
  ],
  placements: [
    placement("p1", "today-plan", "2026-10-15"),
    placement("p2", "today-done", "2026-10-15"),
    placement("p3", "yesterday", "2026-10-14"),
    placement("p4", "lab", "2026-10-14"),
  ],
  earlier_unfinished: [
    earlierTask("yesterday", "Yesterday reading", "2026-10-14"),
    earlierTask("lab", "Lab and essay", "2026-10-14", { deadline: "2026-10-17" }),
    earlierTask("last-week", "Last week leftover", "2026-10-11"),
  ],
});

const disconnectedBCourses: BCoursesState = {
  configured: false, sync: { last_attempt_at: null, last_success_at: null, last_error: null },
  courses: [], assignments: [],
};

const disconnectedGoogle: GoogleState = {
  setup: "missing", activity: "idle", connection_changing: false, pausing: false,
  configured: false, connected: false, sign_in_pending: false, sign_in_attempt_id: null,
  sign_in_error: null, missing_permissions: [], status: "not_set_up", revoked: null,
  tasks: {
    last_attempt_at: null, last_success_at: null, last_error: null, paused_at: null, syncing: false,
    account_status: "unverified", account_review_key: null, other_account: false,
    synced_lists: 0, synced_tasks: 0, synced_events: 0,
  },
};

const connectedBCourses: BCoursesState = { ...disconnectedBCourses, configured: true };
const connectedGoogle: GoogleState = { ...disconnectedGoogle, setup: "configured", configured: true, connected: true, status: "working" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function fakeApp(planning = seeded) {
  const calls: { url: string; method: string }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method });
    if (url === "/api/timer") return json({ server_now: at, active_session: null, last_session: null });
    if (url === "/api/forest") return json({ trees: [] });
    if (url === "/api/streaks") return json({ today: "2026-10-15", timezone: "America/Los_Angeles", threshold_microseconds: 1, current_streak: 0, streak_through: null, days: [] });
    if (url === "/api/shop") return json({ balance: 0, coins_per_minute: 1, species: [{ id: "pine", name: "Pine", price: 0, owned: true }], recent_entries: [] });
    if (url.startsWith("/api/planning")) return json(planning);
    if (url === "/api/projects") return json({ projects: [project] });
    if (url.startsWith("/api/tasks")) return json({ tasks: planning.tasks, progress: { completed: 0, total: 1 } });
    if (url === "/api/google/changes") return json({ version: 0 });
    if (url === "/api/bcourses" && method === "GET") return json(disconnectedBCourses);
    if (url === "/api/google" && method === "GET") return json(disconnectedGoogle);
    if (url === "/api/bcourses/refresh") return json(disconnectedBCourses);
    if (url.startsWith("/api/google/calendars/refresh")) return json([]);
    throw new Error(`unexpected ${method} ${url}`);
  });
  return calls;
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  Element.prototype.scrollIntoView = vi.fn();
});

test("empty feed states are plain", () => {
  render(<Feed visible plan={plan()} projects={[]} loading={false} error={null} onRetry={vi.fn()} onOpenTask={vi.fn()} />);
  expect(screen.getByRole("heading", { name: "Feed" })).toBeVisible();
  expect(screen.getByText("No tasks planned for today")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Needs review" })).toBeVisible();
  expect(screen.getByText("Nothing due this week")).toBeVisible();
  expect(screen.getByRole("button", { name: "Sync" })).toBeEnabled();
});

test("counts today's unfinished plans and lists due work in importance order", () => {
  const open = vi.fn();
  render(<Feed visible plan={seeded} projects={[project]} loading={false} error={null} onRetry={vi.fn()} onOpenTask={open} />);
  expect(screen.getByText("1 task today")).toBeVisible();
  const list = screen.getByRole("list", { name: "Needs review" });
  const items = within(list).getAllByRole("button");
  expect(items.map((item) => item.textContent)).toEqual([
    "Overdue paperWas due Saturday · Math 55 · Not planned yet",
    "Due today quizDue today · Math 55 · Not planned yet",
    "Later problem setDue Saturday · Math 55 · Not planned yet",
  ]);
  expect(screen.queryByText("Next week essay")).not.toBeInTheDocument();
  expect(screen.queryByText("No due date")).not.toBeInTheDocument();
  fireEvent.click(items[0]);
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: "overdue", title: "Overdue paper" }), "2026-10-15");
});

test("lists unfinished earlier-this-week plans with their planned day", () => {
  const open = vi.fn();
  render(<Feed visible plan={seeded} projects={[project]} loading={false} error={null} onRetry={vi.fn()} onOpenTask={open} />);
  expect(screen.getByRole("heading", { name: "Earlier this week, not done" })).toBeVisible();
  const earlier = screen.getByRole("list", { name: "Earlier this week, not done" });
  const items = within(earlier).getAllByRole("button");
  expect(items.map((item) => item.textContent)).toEqual([
    "Lab and essayPlanned Wednesday · Math 55",
    "Yesterday readingPlanned Wednesday · Math 55",
  ]);
  expect(items[0]).toHaveAccessibleName("Lab and essay, Earlier this week, not done, Planned Wednesday · Math 55, Wednesday, October 14, 2026");
  expect(screen.queryByText("Last week leftover")).not.toBeInTheDocument();
  expect(screen.queryByText("Today reading")).not.toBeInTheDocument();
  expect(within(screen.getByRole("list", { name: "Needs review" })).queryByText("Lab and essay")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Yesterday reading/ }));
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: "yesterday" }), "2026-10-14");
});

test("the count matches the listed rows and is singular for one", () => {
  const props = { visible: true, projects: [project], loading: false, error: null, onRetry: vi.fn(), onOpenTask: vi.fn() };
  const { rerender } = render(<Feed {...props} plan={seeded} />);
  expect(screen.getByText("5 tasks to review")).toBeVisible();
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  rerender(<Feed {...props} plan={plan({ tasks: [task("one", "Only one", { deadline: "2026-10-15" })] })} />);
  expect(screen.getByText("1 task to review")).toBeVisible();
  rerender(<Feed {...props} plan={plan()} />);
  expect(screen.queryByText(/to review/)).not.toBeInTheDocument();
});

test("Enter on a feed item opens it", async () => {
  const open = vi.fn();
  const user = userEvent.setup();
  render(<Feed visible plan={seeded} projects={[project]} loading={false} error={null} onRetry={vi.fn()} onOpenTask={open} />);
  const item = screen.getByRole("button", { name: /Yesterday reading/ });
  item.focus();
  await user.keyboard("{Enter}");
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: "yesterday" }), "2026-10-14");
});

test("Sync with nothing connected reports both services and does not call refresh", async () => {
  const getBCourses = vi.spyOn(api, "getBCourses").mockResolvedValue(disconnectedBCourses);
  const getGoogle = vi.spyOn(api, "getGoogle").mockResolvedValue(disconnectedGoogle);
  const refreshBCourses = vi.spyOn(api, "refreshBCourses").mockResolvedValue(disconnectedBCourses);
  const refreshCalendars = vi.spyOn(api, "refreshGoogleCalendars").mockResolvedValue([]);
  const onRetry = vi.fn();
  const user = userEvent.setup();
  render(<Feed visible plan={plan()} projects={[]} loading={false} error={null} onRetry={onRetry} onOpenTask={vi.fn()} />);
  expect(getBCourses).not.toHaveBeenCalled();
  expect(getGoogle).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Sync" }));
  const live = screen.getByRole("status", { name: "Sync results" });
  expect(live).toHaveTextContent("bCoursesNot connected");
  expect(within(live).getAllByRole("link", { name: /^Open Settings/ })[0]).toHaveAttribute("href", "#settings/bcourses");
  expect(live).toHaveTextContent("Google CalendarNot connected");
  expect(within(live).getAllByRole("link", { name: /^Open Settings/ })[1]).toHaveAttribute("href", "#google");
  expect(refreshBCourses).not.toHaveBeenCalled();
  expect(refreshCalendars).not.toHaveBeenCalled();
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test("Sync refreshes connected services and reports success or failure per service", async () => {
  vi.spyOn(api, "getBCourses").mockResolvedValue(connectedBCourses);
  vi.spyOn(api, "getGoogle").mockResolvedValue(connectedGoogle);
  let finishBCourses!: (value: BCoursesState) => void;
  const refreshBCourses = vi.spyOn(api, "refreshBCourses").mockImplementation(
    () => new Promise((resolve) => { finishBCourses = resolve; }),
  );
  const refreshCalendars = vi.spyOn(api, "refreshGoogleCalendars").mockRejectedValue(new api.ApiError("Cannot reach Google."));
  const user = userEvent.setup();
  render(<Feed visible plan={plan()} projects={[]} loading={false} error={null} onRetry={vi.fn()} onOpenTask={vi.fn()} />);
  const run = screen.getByRole("button", { name: "Sync" });
  const pending = user.click(run);
  await waitFor(() => expect(run).toHaveAttribute("aria-disabled", "true"));
  expect(run).toHaveAttribute("aria-busy", "true");
  expect(screen.getByRole("status", { name: "Sync results" })).toHaveTextContent("Syncing connected services");
  finishBCourses(connectedBCourses);
  await pending;
  expect(refreshBCourses).toHaveBeenCalledTimes(1);
  expect(refreshCalendars).toHaveBeenCalledTimes(1);
  const live = screen.getByRole("status", { name: "Sync results" });
  expect(live).toHaveTextContent(/bCoursesSynced at \d/);
  expect(live).toHaveTextContent("Google CalendarCannot reach Google.");
  // The button shows success for resetAfter (1.6 s), then is ready again.
  await waitFor(() => expect(run).not.toHaveAttribute("aria-disabled"), { timeout: 3000 });
});

test("opening the app with no hash shows Feed first; #plan still opens Plan", async () => {
  fakeApp();
  const user = userEvent.setup();
  render(<App />);
  const nav = screen.getByRole("navigation", { name: "Main navigation" });
  const links = within(nav).getAllByRole("link").map((link) => link.getAttribute("href"));
  expect(links).toEqual(["#feed", "#inbox", "#plan", "#track", "#projects", "#study", "#stats", "#assistant", "#more", "#settings"]);
  expect(within(nav).getByRole("link", { name: "Feed" })).toHaveAttribute("aria-current", "page");
  expect(await screen.findByRole("heading", { name: "Feed" })).toBeVisible();
  expect(screen.getByText("1 task today")).toBeVisible();
  await user.click(within(nav).getByRole("link", { name: "Plan" }));
  expect(within(nav).getByRole("link", { name: "Plan" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("navigation", { name: "Plan views" })).toBeVisible();
  expect(screen.queryByRole("region", { name: "Feed" })).not.toBeInTheDocument();
});

test("Feed Sync does not fire refresh endpoints until it is pressed", async () => {
  const calls = fakeApp();
  render(<App />);
  await screen.findByRole("heading", { name: "Feed" });
  expect(calls.some((call) => call.url.includes("/refresh") || call.url.includes("/tasks/sync"))).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Sync" }));
  await screen.findByRole("link", { name: "Open Settings to connect bCourses" });
  expect(calls.filter((call) => call.url === "/api/bcourses/refresh")).toHaveLength(0);
  expect(calls.filter((call) => call.url.includes("/calendars/refresh"))).toHaveLength(0);
  expect(calls.filter((call) => call.url.includes("/tasks/sync"))).toHaveLength(0);
});

test("a review item opens that task in Plan", async () => {
  fakeApp();
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: /Yesterday reading/ }));
  expect(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Plan" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("radio", { name: "Week" })).toHaveAttribute("aria-checked", "true");
  expect(screen.queryByRole("heading", { name: "Projects" })).not.toBeInTheDocument();
  const wednesdayButtons = await screen.findAllByRole("button", { name: /Wednesday, Oct 14, 2026/ });
  expect(wednesdayButtons.some((button) => button.getAttribute("aria-pressed") === "true")).toBe(true);
  const selectedDay = document.querySelector(".wk-board .wk-day.is-selected");
  expect(selectedDay).toHaveAttribute("aria-label", "Wednesday, Oct 14, 2026");
  const card = await screen.findByRole("checkbox", { name: /Yesterday reading, planned/ });
  expect(card).toBeVisible();
  expect(card).toHaveFocus();
  expect(card.closest(".wk-task")).toHaveClass("is-feed-focus");
});
