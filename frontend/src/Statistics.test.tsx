import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, vi } from "vitest";
import { Statistics } from "./Statistics";
import type { Planning, StatisticsState, StreakState, Task } from "./api";
import { chartScale, compactMinutes, formatRange, plannedThisWeek, previousMonthAverage, weekOf } from "./statsModel";

const MIN = 60_000_000;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const report = (over: Partial<StatisticsState> = {}): StatisticsState => ({
  today: "2026-10-23", timezone: "America/Los_Angeles", completion: { completed: 1, total: 3, percent: 33.33 },
  active_microseconds: 3_600_000_001, session_count: 2,
  days: [{ date: "2026-10-23", active_microseconds: 3_600_000_001, completed: 1 }],
  projects: [
    { project_id: "math", name: "Math", completion: { completed: 1, total: 2, percent: 50 }, active_microseconds: 2_400_000_001 },
    { project_id: "inbox", name: "Inbox", completion: { completed: 0, total: 1, percent: 0 }, active_microseconds: 1_200_000_000 },
  ],
  tasks: [
    { task_id: "one", project_id: "math", title: "Exercises", parent_title: "Problem set", current_leaf: true, completed: true,
      estimate_minutes: 60, active_microseconds: 2_400_000_001, session_count: 1 },
    { task_id: "two", project_id: "inbox", title: "Essay", parent_title: null, current_leaf: true, completed: false,
      estimate_minutes: null, active_microseconds: 1_200_000_000, session_count: 1 },
    { task_id: "old", project_id: "math", title: "Removed child", parent_title: "Old parent", current_leaf: false, completed: null,
      estimate_minutes: null, active_microseconds: 0, session_count: 0 },
  ], ...over,
});
const streak = (over: Partial<StreakState> = {}): StreakState => ({
  today: "2026-10-23", timezone: "America/Los_Angeles", threshold_microseconds: 60 * MIN, current_streak: 3, streak_through: "2026-10-23",
  days: ["2026-10-17", "2026-10-18", "2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23"].map((date, index) => ({
    date, active_microseconds: index > 3 ? 60 * MIN : 0, qualified: index > 3 })), ...over,
});
const task = (id: string, over: Partial<Task> = {}): Task => ({ id, project_id: "math", parent_id: null, title: id, notes: "", deadline: null,
  estimate_minutes: null, completed: false, completed_at: null, subtask_count: 0, completed_subtask_count: 0,
  created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z", revision: 1, ...over });
const placement = (id: string, task_id: string, planned_date: string) => ({ id, task_id, planned_date, created_at: "", updated_at: "", revision: 1 });
const plan = (over: Partial<Planning> = {}): Planning => ({
  today: "2026-10-23", timezone: "America/Los_Angeles", week_start: "2026-10-19", week_end: "2026-10-25",
  tasks: [task("a", { completed: true }), task("b"), task("parent", { subtask_count: 2 }), task("c1", { parent_id: "parent", completed: true }), task("c2", { parent_id: "parent" })],
  placements: [placement("p1", "a", "2026-10-20"), placement("p2", "b", "2026-10-21"), placement("p3", "a", "2026-10-22"),
    placement("p4", "parent", "2026-10-24"), placement("p5", "b", "2026-10-27")], ...over,
});

type Routes = { stats?: () => Response | Promise<Response>; streaks?: () => Response; planning?: () => Response; sessions?: () => Response };
function serve(routes: Routes = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = String(input);
    if (path.startsWith("/api/streaks")) return routes.streaks?.() ?? json(streak());
    if (path.startsWith("/api/planning")) return routes.planning?.() ?? json(plan());
    if (path.startsWith("/api/sessions")) return routes.sessions?.() ?? json({ sessions: [] });
    return routes.stats ? routes.stats() : json(report());
  });
}
const statsCalls = (fetcher: ReturnType<typeof serve>) => fetcher.mock.calls.filter(([path]) => String(path) === "/api/statistics");
const tile = (label: string) => within(screen.getByText(label).parentElement!);
const open = (user: ReturnType<typeof userEvent.setup>, name: RegExp) => user.click(screen.getByRole("button", { name }));

beforeEach(() => localStorage.clear());

test("week helpers follow Monday–Sunday weeks, previous-month averages and the chart scale", () => {
  expect(weekOf("2026-11-01")).toMatchObject({ start: "2026-10-26", end: "2026-11-01" });
  expect(weekOf("2026-10-26").start).toBe("2026-10-26");
  expect(formatRange("2026-10-26", "2026-11-01")).toBe("Oct 26 – Nov 1");
  expect(formatRange("2026-10-19", "2026-10-25")).toBe("Oct 19 – 25");
  expect(compactMinutes(45)).toBe("45 min");
  expect(compactMinutes(425)).toBe("7h 05m");
  // September has 30 days; zero days count toward the mean.
  const saved = new Map([["2026-09-02", 900 * MIN], ["2026-09-30", 660 * MIN], ["2026-10-01", 999 * MIN]]);
  expect(previousMonthAverage(saved, "2026-10-26")).toEqual({ month: "September", minutes: 52 });
  expect(previousMonthAverage(new Map(), "2026-10-26")).toEqual({ month: "September", minutes: null });
  expect(chartScale([30, 85, 60])).toEqual({ top: 90, step: 30 });
  expect(chartScale([200])).toEqual({ top: 240, step: 60 });
  expect(plannedThisWeek(plan())).toEqual({ planned: 4, done: 2 });  // a, b, c1, c2 once each; next week's b ignored
});

test("header, figures and chart show the open week from saved time, the streak and the plan", async () => {
  const fetcher = serve({ stats: () => json(report({
    days: [{ date: "2026-09-10", active_microseconds: 1560 * MIN, completed: 0 },
      { date: "2026-10-19", active_microseconds: 30 * MIN, completed: 0 },
      { date: "2026-10-22", active_microseconds: 85 * MIN + 1, completed: 0 },
      { date: "2026-10-23", active_microseconds: 45 * MIN, completed: 1 }],
    weeks: [{ week_start: "2026-10-12", week_end: "2026-10-18", completed: 4, total: 6, missed: 2 }],
  })) });
  render(<Statistics visible />);
  const stats = await screen.findByRole("region", { name: "Statistics" });
  expect(within(stats).getByRole("heading", { level: 2 })).toHaveTextContent("StatsOct 19 – 25");
  expect(await screen.findByText("3-day streak")).toBeVisible();
  expect(screen.getByText("60 of 60 min focused today")).toBeVisible();
  const focused = screen.getByText("Focused this week").parentElement!;
  expect(within(focused).getByText("2h 40m")).toHaveAttribute("title", "160 min 0.000001 s");
  expect(within(screen.getByText("Tasks done").parentElement!).getByText("2")).toBeVisible();
  expect(screen.getByText("of 4 planned")).toBeVisible();
  expect(screen.getByText("last closed week, Oct 12 – 18")).toBeVisible();
  // A tile never shows a goal it cannot edit: there is no goal storage yet.
  expect(screen.queryByRole("button", { name: /Edit|Set goal/ })).not.toBeInTheDocument();
  expect(screen.getByText("Today 45 min · September average 52 min a day")).toBeVisible();
  const bars = within(screen.getByRole("list", { name: "Focus per day" })).getAllByRole("listitem");
  expect(bars.map((bar) => bar.getAttribute("aria-label"))).toEqual([
    "Mon 19: 30 min", "Tue 20: 0 min", "Wed 21: 0 min", "Thu 22: 1h 25m", "Fri 23: 45 min, today", "Sat 24: not yet", "Sun 25: not yet"]);
  expect(bars[4]).toHaveClass("is-today");
  expect(bars[5].querySelector(".atelier-stats-bar")).toBeNull();
  expect(screen.getByText("goal 60")).toBeVisible();
  expect(screen.getByText("avg 52")).toBeVisible();
  expect(screen.getByText("90 min")).toBeVisible();
  expect(fetcher).toHaveBeenCalledWith("/api/statistics", expect.objectContaining({ signal: expect.any(AbortSignal) }));
});

test("collapsed breakdowns open to project, closed-week and estimate tables with exact totals", async () => {
  serve({ stats: () => json(report({
    missed: 3,
    weeks: [{ week_start: "2026-10-12", week_end: "2026-10-18", completed: 4, total: 6, missed: 2 },
            { week_start: "2026-10-05", week_end: "2026-10-11", completed: 2, total: 3, missed: 1 }],
    tasks: report().tasks.map((row) => row.task_id === "two" ? { ...row, missed_count: 2 } : { ...row, missed_count: 0 }),
  })) });
  const user = userEvent.setup();
  render(<Statistics visible />);
  const byProject = await screen.findByRole("button", { name: "By project · 2" });
  expect(byProject).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("table", { name: "Project statistics" })).not.toBeInTheDocument();
  await user.click(byProject);
  const projects = within(screen.getByRole("table", { name: "Project statistics" }));
  expect(projects.getByRole("rowheader", { name: "Math" })).toBeVisible();
  expect(projects.getByText("1 of 3 (33.33%)")).toBeVisible();
  expect(projects.getByText("1h 00m", { selector: "tfoot td" })).toHaveAttribute("title", "60 min 0.000001 s");

  await open(user, /^By closed week · 2$/);
  const weeks = within(screen.getByRole("table", { name: "Weekly statistics" }));
  expect(weeks.getByRole("rowheader", { name: "Oct 12 – 18" })).toBeVisible();
  expect(weeks.getByText("4 of 6")).toBeVisible();
  expect(within(weeks.getByRole("rowheader", { name: "All closed weeks" }).closest("tr")!).getByText("3")).toBeVisible();

  await open(user, /^Estimates vs actual · 3$/);
  const tasks = within(screen.getByRole("table", { name: "Task statistics" }));
  expect(tasks.getByText("Math / Problem set · Complete")).toBeVisible();
  expect(tasks.getByText("1h 00m", { selector: "td" })).toBeVisible();
  expect(tasks.getAllByText("Not set")).toHaveLength(2);
  expect(tasks.getByText(/Historical work · no current leaf/)).toBeVisible();
  expect(tasks.getByText(/Missed 2×/)).toBeVisible();
  expect(tasks.getAllByText(/Missed \d/)).toHaveLength(1);  // Zero misses are not listed.
});

test("project filter affects task details and leaves overall totals explicit", async () => {
  serve();
  const user = userEvent.setup();
  render(<Statistics visible />);
  await user.click(await screen.findByRole("button", { name: /^Estimates vs actual/ }));
  const filter = screen.getByRole("combobox", { name: "Filter task details by project" });
  await user.selectOptions(filter, "inbox");
  expect(screen.queryByText("Exercises")).not.toBeInTheDocument();
  expect(screen.getByText("Essay")).toBeVisible();
  await user.click(screen.getByRole("button", { name: /^By project/ }));
  expect(screen.getByText("1 of 3 (33.33%)")).toBeVisible();
  await user.selectOptions(filter, "");
  expect(screen.getByText("Exercises")).toBeVisible();
});

test("a failed refresh keeps the last loaded report and Retry recovers by keyboard", async () => {
  let fail = false;
  let release!: () => void;
  const fetcher = serve({ stats: () => fail ? json({ error: { message: "Saved data unavailable." } }, 503)
    : new Promise<Response>((done) => { release = () => done(json(report({ session_count: 3 }))); }) });
  const user = userEvent.setup();
  render(<Statistics visible />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading statistics…");
  await act(async () => release());
  expect(await screen.findByText("of 4 planned")).toBeVisible();
  fail = true;
  await act(async () => fireEvent(window, new Event("focus")));
  expect(await screen.findByRole("alert")).toHaveTextContent("Saved data unavailable. Your saved sessions are safe. Showing the last loaded statistics.");
  expect(screen.getByText("of 4 planned")).toBeVisible();
  fail = false;
  const retry = screen.getByRole("button", { name: "Retry" });
  retry.focus();
  await user.keyboard("{Enter}");
  await act(async () => release());
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(statsCalls(fetcher)).toHaveLength(3);
});

test("navigation aborts and ignores stale results, re-entry and focus request fresh statistics", async () => {
  let resolve!: (response: Response) => void;
  let first = true;
  const fetcher = serve({ stats: () => {
    if (!first) return json(report({ projects: [report().projects[0]] }));
    first = false;
    return new Promise((done) => { resolve = done; });
  } });
  const view = render(<Statistics visible />);
  const signal = (statsCalls(fetcher)[0][1] as RequestInit).signal;
  view.rerender(<Statistics visible={false} />);
  expect(signal?.aborted).toBe(true);
  await act(async () => resolve(json(report({ projects: [] }))));
  view.rerender(<Statistics visible />);
  expect(await screen.findByRole("button", { name: "By project · 1" })).toBeVisible();
  await act(async () => fireEvent(window, new Event("focus")));
  expect(statsCalls(fetcher)).toHaveLength(3);
});

test("unreadable data, older service and an empty week have usable recovery and empty states", async () => {
  let calls = 0;
  const fetcher = serve({ stats: () => ++calls === 1 ? json({}, 404) : json(report({
    completion: { completed: 0, total: 0, percent: 0 }, active_microseconds: 0, session_count: 0, days: [], tasks: [], projects: [], weeks: [],
  })), planning: () => json(plan({ placements: [] })) });
  render(<Statistics visible />);
  const failure = await screen.findByRole("alert");
  expect(failure).toHaveTextContent("Stats can’t be read right now");
  expect(failure).toHaveTextContent("Restart BearPlans, then use Retry");
  fireEvent.click(within(failure).getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("No focus yet this week")).toBeVisible();
  expect(screen.getByText("Start a timer on Today and each day’s minutes appear here.")).toBeVisible();
  expect(tile("Focused this week").getByText("0 min")).toBeVisible();
  expect(screen.getByText("of 0 planned")).toBeVisible();
  expect(screen.getByText("No closed week yet")).toBeVisible();
  expect(screen.queryByRole("button", { name: /^By / })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Recent sessions" })).toBeDisabled();
  expect(statsCalls(fetcher)).toHaveLength(2);
});

test("plan or streak failures leave the saved figures readable", async () => {
  serve({ planning: () => json({ error: { message: "Plan locked." } }, 503), streaks: () => json({ error: { message: "No." } }, 503) });
  render(<Statistics visible />);
  expect(await screen.findByText("Planned tasks unavailable")).toBeVisible();
  expect(screen.getByText("Streak unavailable")).toBeVisible();
  expect(screen.queryByText("goal 60")).not.toBeInTheDocument();
  expect(tile("Focused this week").getByText("1h 00m")).toBeVisible();
});

test("Recent sessions opens the corrections popover, Escape closes it and restores focus", async () => {
  serve();
  const user = userEvent.setup();
  render(<Statistics visible />);
  const button = await screen.findByRole("button", { name: "Recent sessions" });
  await vi.waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
  const dialog = screen.getByRole("dialog", { name: "Recent sessions" });
  expect(within(dialog).getByRole("region", { name: "Saved session corrections" })).toBeVisible();
  expect(await within(dialog).findByText("No saved sessions yet.")).toBeVisible();
  await user.keyboard("{Escape}");
  expect(dialog).not.toBeVisible();
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute("aria-expanded", "false");
});
