import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, vi } from "vitest";
import { Statistics } from "./Statistics";
import { setRewardsHidden } from "./rewardVisibility";
import type { Planning, StatisticsState, StreakState, Task } from "./api";
import { chartScale, compactMinutes, eachDay, formatDay, formatLongDay, formatLongRange, formatRange, monthRange, plannedThisWeek, previousMonthAverage, serviceDay, weekOf, yearRange } from "./statsModel";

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

type Routes = {
  stats?: (path: string) => Response | Promise<Response>;
  streaks?: () => Response; planning?: () => Response; sessions?: () => Response; forest?: () => Response;
};
function serve(routes: Routes = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = String(input);
    if (path.startsWith("/api/streaks")) return routes.streaks?.() ?? json(streak());
    if (path.startsWith("/api/planning")) return routes.planning?.() ?? json(plan());
    if (path.startsWith("/api/sessions")) return routes.sessions?.() ?? json({ sessions: [] });
    if (path.startsWith("/api/forest")) return routes.forest?.() ?? json({ trees: [] });
    if (path.startsWith("/api/statistics")) return routes.stats ? routes.stats(path) : json(report());
    return json({ error: { message: `Unexpected ${path}` } }, 500);
  });
}
const statsCalls = (fetcher: ReturnType<typeof serve>) => fetcher.mock.calls.filter(([path]) => String(path).startsWith("/api/statistics"));
const scopeLine = () => document.querySelector(".ins-scope");
const tile = (label: string) => within(screen.getByText(label).parentElement!);
const open = (user: ReturnType<typeof userEvent.setup>, name: RegExp | string) => user.click(screen.getByRole("button", { name }));
const projectButton = () => screen.getByRole("button", { name: /^Projects,/ });
async function pickProject(user: ReturnType<typeof userEvent.setup>, name: string) {
  if (!screen.queryByRole("listbox", { name: "Projects" })) await user.click(projectButton());
  await user.click(screen.getByRole("option", { name }));
}

async function pickRange(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole("combobox", { name: "Time" }));
  await user.click(await screen.findByRole("option", { name }));
}

beforeEach(() => localStorage.clear());

test("week helpers follow Monday–Sunday weeks, previous-month averages and the chart scale", () => {
  expect(weekOf("2026-11-01")).toMatchObject({ start: "2026-10-26", end: "2026-11-01" });
  expect(weekOf("2026-10-26").start).toBe("2026-10-26");
  expect(formatRange("2026-10-26", "2026-11-01")).toBe("Oct 26 – Nov 1");
  expect(formatRange("2026-10-19", "2026-10-25")).toBe("Oct 19 – 25");
  expect(formatLongRange("2026-12-07", "2026-12-13")).toBe("December 7 – 13, 2026");
  expect(formatLongRange("2026-12-28", "2027-01-03")).toBe("December 28, 2026 – January 3, 2027");
  expect(formatLongRange("2026-10-26", "2026-11-01")).toBe("October 26 – November 1, 2026");
  expect(formatLongDay("2026-10-21")).toBe("October 21, 2026");
  expect(compactMinutes(45)).toBe("45 min");
  expect(compactMinutes(425)).toBe("7h 05m");
  // September has 30 days; zero days count toward the mean.
  const saved = new Map([["2026-09-02", 900 * MIN], ["2026-09-30", 660 * MIN], ["2026-10-01", 999 * MIN]]);
  expect(previousMonthAverage(saved, "2026-10-26")).toEqual({ month: "September", minutes: 52 });
  expect(previousMonthAverage(new Map(), "2026-10-26")).toEqual({ month: "September", minutes: null });
  expect(chartScale([30, 85, 60])).toEqual({ top: 90, step: 30 });
  expect(chartScale([200])).toEqual({ top: 240, step: 60 });
  expect(plannedThisWeek(plan())).toEqual({ planned: 4, done: 2 });  // a, b, c1, c2 once each; next week's b ignored
  expect(formatDay("2026-10-23")).toBe("Oct 23");
  expect(monthRange("2026-10-23")).toEqual({ start: "2026-10-01", end: "2026-10-31" });
  expect(yearRange("2026-10-23")).toEqual({ start: "2026-01-01", end: "2026-12-31" });
  expect(eachDay("2026-10-19", "2026-10-21")).toEqual(["2026-10-19", "2026-10-20", "2026-10-21"]);
  expect(serviceDay("2026-10-24T06:30:00Z", "America/Los_Angeles")).toBe("2026-10-23");
  expect(serviceDay("2026-10-24T07:30:00Z", "America/Los_Angeles")).toBe("2026-10-24");
});

test("header, figures and chart show the open week from saved time, the streak and the plan", async () => {
  const fetcher = serve({ stats: () => json(report({
    days: [{ date: "2026-09-10", active_microseconds: 1560 * MIN, completed: 0 },
      { date: "2026-10-19", active_microseconds: 30 * MIN, completed: 0 },
      { date: "2026-10-22", active_microseconds: 85 * MIN + 1, completed: 0 },
      { date: "2026-10-23", active_microseconds: 45 * MIN, completed: 1 }],
  })) });
  render(<Statistics visible />);
  const stats = await screen.findByRole("region", { name: "Statistics" });
  expect(within(stats).getByRole("heading", { level: 2, name: "Stats" })).toBeVisible();
  expect(within(stats).getByRole("radio", { name: "Dashboard" })).toHaveAttribute("aria-checked", "true");
  expect(await tile("Streak").findByText("3 days")).toBeVisible();
  expect(screen.queryByRole("region", { name: "Saved focus streak" })).not.toBeInTheDocument();
  expect(scopeLine()).toHaveTextContent(/^All$/);
  expect(scopeLine()?.closest(".ins-filters")).not.toBeNull();
  const focused = screen.getByText("Focused this week").parentElement!;
  expect(within(focused).getByText("2h 40m")).toHaveAttribute("title", "160 min 0.000001 s");
  expect(within(screen.getByText("Tasks done").parentElement!).getByText("1 of 3 planned")).toBeVisible();
  expect(screen.queryByText("Missed tasks")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "By closed week" })).toBeVisible();
  expect(screen.getByText("0 weeks")).toBeVisible();
  // A tile never shows a goal it cannot edit: there is no goal storage yet.
  expect(screen.queryByRole("button", { name: /Edit|Set goal/ })).not.toBeInTheDocument();
  expect(screen.getByText("Today 45 min")).toBeVisible();
  expect(screen.getByText("September average 52 min a day")).toBeInTheDocument();
  const bars = within(screen.getByRole("list", { name: "Focus per day" })).getAllByRole("listitem");
  expect(bars.map((bar) => bar.getAttribute("aria-label"))).toEqual([
    "Mon 19: 30 min", "Tue 20: 0 min", "Wed 21: 0 min", "Thu 22: 1h 25m", "Fri 23: 45 min, today", "Sat 24: not yet", "Sun 25: not yet"]);
  expect(bars[4]).toHaveClass("is-today");
  expect(bars[5].querySelector(".ins-bar")).toBeNull();
  expect(screen.getByText("the line marks the 60 min daily goal")).toBeVisible();
  expect(within(bars[0]).getByText("Mon")).toBeInTheDocument();
  expect(within(bars[4]).getByText("45")).toBeInTheDocument();
  expect(statsCalls(fetcher).map(([path]) => String(path))).toEqual([
    "/api/statistics", "/api/statistics?start=2026-10-19&end=2026-10-25"]);
  expect(screen.queryByRole("button", { name: "Recent sessions" })).not.toBeInTheDocument();
});

test("the closed-week table starts open; the old project, closed-week and estimate tables with exact totals", async () => {
  serve({ stats: () => json(report({
    missed: 3,
    weeks: [{ week_start: "2026-10-12", week_end: "2026-10-18", completed: 4, total: 6, missed: 2 },
            { week_start: "2026-10-05", week_end: "2026-10-11", completed: 2, total: 3, missed: 1 }],
    tasks: report().tasks.map((row) => row.task_id === "two" ? { ...row, missed_count: 2 } : { ...row, missed_count: 0 }),
  })) });
  const user = userEvent.setup();
  render(<Statistics visible />);
  expect(screen.queryByRole("button", { name: /^By project/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Estimates vs actual/ })).not.toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "By closed week" })).toHaveAttribute("aria-expanded", "true");
  const weeks = within(screen.getByRole("table", { name: "Weekly statistics" }));
  expect(weeks.getByRole("rowheader", { name: "Oct 12 – 18" })).toBeVisible();
  expect(weeks.getByText("4 of 6")).toBeVisible();
  expect(within(weeks.getByRole("rowheader", { name: "All closed weeks" }).closest("tr")!).getByText("3")).toBeVisible();
  const missed = screen.getByText(/^Missed counts planned work still unfinished when its week closed/);
  expect(missed).not.toBeVisible();
  await user.click(screen.getByText("How missed is counted"));
  expect(missed).toBeVisible();
  await open(user, "By closed week");
  expect(screen.queryByRole("table", { name: "Weekly statistics" })).not.toBeInTheDocument();
});

test("the scale has a top at or above the tallest bar and the goal", async () => {
  serve({ stats: () => json(report({ days: [{ date: "2026-10-22", active_microseconds: 45 * MIN, completed: 0 }, { date: "2026-10-23", active_microseconds: 200 * MIN, completed: 1 }] })),
    streaks: () => json(streak({ threshold_microseconds: 90 * MIN })) });
  render(<Statistics visible />);
  await screen.findByRole("list", { name: "Focus per day" });
  const ticks = [...document.querySelectorAll(".ins-tick")].map((tick) => tick.textContent);
  expect(ticks).toEqual(["0", "1h", "2h", "3h", "4h"]);
  const heights = [...document.querySelectorAll<HTMLElement>(".ins-bar")].map((bar) => parseFloat(bar.style.height));
  expect(heights).toEqual([(45 / 240) * 100, (200 / 240) * 100].map((value) => expect.closeTo(value, 3)));
  expect(document.querySelector<HTMLElement>(".ins-goal")!.style.getPropertyValue("--share")).toBe("0.3750");
});

test("the name line and Focused follow the chosen projects immediately", async () => {
  const fetcher = serve({ stats: (path) => json(path.includes("project_id=inbox") && !path.includes("project_id=math") ? report({
    days: [{ date: "2026-10-23", active_microseconds: 45 * MIN, completed: 1 }],
    completion: { completed: 1, total: 1, percent: 100 }, active_microseconds: 45 * MIN,
  }) : report()) });
  const user = userEvent.setup();
  render(<Statistics visible />);
  expect(await screen.findByText("1 of 3 planned")).toBeVisible();
  expect(scopeLine()).toHaveTextContent(/^All$/);
  expect(projectButton()).toHaveTextContent(/^All projects$/);
  await pickProject(user, "Inbox");
  expect(scopeLine()).toHaveTextContent(/^Inbox$/);
  await user.keyboard("{Escape}");
  expect(projectButton()).toHaveTextContent(/^Inbox$/);
  expect(tile("Focused this week").getByText("45 min")).toBeVisible();
  expect(fetcher.mock.calls.some(([path]) => String(path).includes("project_id=inbox"))).toBe(true);
  await pickProject(user, "Math");
  expect(scopeLine()).toHaveTextContent(/^Math, Inbox$/);
  await user.keyboard("{Escape}");
  expect(projectButton()).toHaveTextContent(/^Math, Inbox$/);
  await pickProject(user, "Inbox");
  expect(scopeLine()).toHaveTextContent(/^Math$/);
  await pickProject(user, "Math");
  expect(scopeLine()).toHaveTextContent(/^All$/);
  expect(screen.getByRole("option", { name: "All projects" })).toHaveAttribute("aria-selected", "true");
  await pickProject(user, "Inbox");
  await pickProject(user, "All projects");
  expect(scopeLine()).toHaveTextContent(/^All$/);
});

test("the only project can be chosen on its own", async () => {
  const inbox = report().projects[1];
  serve({ stats: () => json(report({ projects: [inbox] })) });
  const user = userEvent.setup();
  render(<Statistics visible />);
  await screen.findByText("1 of 3 planned");
  await pickProject(user, "Inbox");
  expect(scopeLine()).toHaveTextContent(/^Inbox$/);
  expect(screen.getByRole("option", { name: "All projects" })).toHaveAttribute("aria-selected", "false");
  await user.keyboard("{Escape}");
  expect(projectButton()).toHaveTextContent(/^Inbox$/);
  await pickProject(user, "All projects");
  expect(scopeLine()).toHaveTextContent(/^All$/);
});

test("the project menu searches by name and closes on Escape or an outside click", async () => {
  serve();
  const user = userEvent.setup();
  render(<Statistics visible />);
  await screen.findByText("1 of 3 planned");
  const projects = projectButton();
  expect(projects).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("option", { name: "Inbox" })).not.toBeInTheDocument();
  await user.click(projects);
  expect(screen.queryByRole("button", { name: /^Projects,/ })).not.toBeInTheDocument();
  const search = screen.getByRole("searchbox", { name: "Find a project" });
  expect(search.closest(".ins-projects-menu")).toBeNull();
  expect(search.closest(".ins-projects")).toBe(screen.getByRole("listbox", { name: "Projects" }).parentElement);
  expect(search).toHaveFocus();
  expect(screen.getByRole("option", { name: "All projects" })).toBeVisible();
  expect(screen.getByRole("option", { name: "Math" })).toBeVisible();
  await user.type(search, "inb");
  expect(screen.queryByRole("option", { name: "Math" })).not.toBeInTheDocument();
  expect(screen.getByRole("option", { name: "Inbox" })).toBeVisible();
  await user.clear(search);
  expect(screen.getByRole("option", { name: "Math" })).toBeVisible();
  search.focus();
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("option", { name: "All projects" })).toHaveFocus();
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("option", { name: "Math" })).toHaveFocus();
  await user.keyboard("{ArrowUp}");
  expect(screen.getByRole("option", { name: "All projects" })).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("listbox", { name: "Projects" })).not.toBeInTheDocument();
  expect(projectButton()).toHaveFocus();
  await user.click(projects);
  await user.click(scopeLine()!);
  expect(screen.queryByRole("listbox", { name: "Projects" })).not.toBeInTheDocument();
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
  await act(async () => release());
  expect(await screen.findByText("1 of 3 planned")).toBeVisible();
  fail = true;
  await act(async () => fireEvent(window, new Event("focus")));
  expect(await screen.findByRole("alert")).toHaveTextContent("Saved data unavailable. Your saved sessions are safe. Showing the last loaded statistics.");
  expect(screen.getByText("1 of 3 planned")).toBeVisible();
  fail = false;
  const retry = screen.getByRole("button", { name: "Retry" });
  retry.focus();
  await user.keyboard("{Enter}");
  await act(async () => release());
  await act(async () => release());
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(statsCalls(fetcher)).toHaveLength(5);
});

test("navigation aborts and ignores stale results, re-entry and focus request fresh statistics", async () => {
  let resolve!: (response: Response) => void;
  let first = true;
  const fetcher = serve({ stats: () => {
    if (!first) return json(report({ completion: { completed: 7, total: 9, percent: 77.78 } }));
    first = false;
    return new Promise((done) => { resolve = done; });
  } });
  const view = render(<Statistics visible />);
  const signal = (statsCalls(fetcher)[0][1] as RequestInit).signal;
  view.rerender(<Statistics visible={false} />);
  expect(signal?.aborted).toBe(true);
  await act(async () => resolve(json(report({ projects: [] }))));
  view.rerender(<Statistics visible />);
  expect(await screen.findByText(/ of 9 planned/)).toBeVisible();
  await act(async () => fireEvent(window, new Event("focus")));
  expect(statsCalls(fetcher)).toHaveLength(5);
  expect(screen.getByText(/ of 9 planned/)).toBeVisible();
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
  expect(await screen.findByRole("heading", { name: "Focus per day" })).toBeVisible();
  expect(screen.getAllByText("No data recorded").length).toBeGreaterThan(0);
  expect(screen.getByText("Start a timer on Today and each day’s minutes appear here.")).toBeVisible();
  expect(screen.queryByRole("list", { name: "Focus per day" })).not.toBeInTheDocument();
  expect(tile("Focused this week").getByText("0 min")).toBeVisible();
  expect(screen.getByText("None planned")).toBeVisible();
  expect(screen.getByRole("button", { name: "By closed week" })).toBeVisible();
  expect(screen.getByText("0 weeks")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Sessions" })).toBeVisible();
  expect(await screen.findByText("Saved sessions in this range will appear here.")).toBeVisible();
  expect(statsCalls(fetcher)).toHaveLength(3);
});

test("plan or streak failures leave the saved figures readable", async () => {
  serve({ planning: () => json({ error: { message: "Plan locked." } }, 503), streaks: () => json({ error: { message: "No." } }, 503) });
  render(<Statistics visible />);
  expect(screen.queryByText("Planned tasks unavailable")).not.toBeInTheDocument();
  expect(await screen.findByText("Unavailable")).toBeVisible();
  expect(tile("Streak").getByText("Unavailable")).toBeVisible();
  expect(screen.queryByText("the line marks the 60 min daily goal")).not.toBeInTheDocument();
  expect(tile("Focused this week").getByText("1h 00m")).toBeVisible();
});

const session = (over: Record<string, unknown>) => ({
  id: "session-1", task_title: "Problem set", project_name: "Math", parent_title: null,
  finished_at: "2026-10-23T20:00:00Z", duration_minutes: 30, active_microseconds: 30 * MIN,
  outcome: "completed", revision: 1, blocked_reason: null, coin_contribution: null, intervals: [], history: [],
  ...over,
});

const forestTree = (over: Record<string, unknown>) => ({
  id: "tree-1", species: "pine", stage: "mature", progress: 1, outcome: "mature", session_id: "session-1",
  task_title: "Forest art", project_name: "Math", parent_title: null,
  started_at: "2026-10-23T17:00:00Z", finished_at: "2026-10-23T18:00:00Z", duration_minutes: 60, active_seconds: 3600,
  ...over,
});

test("Dashboard and Forest keep one filter, and Forest hides trees outside it", async () => {
  serve({
    sessions: () => json({ sessions: [] }),
    forest: () => json({ trees: [
      forestTree({}),
      forestTree({ id: "tree-2", session_id: "session-2", task_title: "Inbox art", project_name: "Inbox" }),
      forestTree({ id: "tree-3", session_id: "session-3", task_title: "September art", finished_at: "2026-09-01T18:00:00Z" }),
    ] }),
  });
  const user = userEvent.setup();
  render(<Statistics visible />);
  await screen.findByText("1 of 3 planned");
  await user.click(screen.getByRole("radio", { name: "Forest" }));
  expect(screen.getByRole("radio", { name: "Forest" })).toHaveAttribute("aria-checked", "true");
  expect(await screen.findByRole("button", { name: "Forest art, Pine mature" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Inbox art, Pine mature" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "September art, Pine mature" })).not.toBeInTheDocument();
  await pickProject(user, "Inbox");
  expect(screen.getByRole("button", { name: "Inbox art, Pine mature" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Forest art, Pine mature" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("radio", { name: "Dashboard" }));
  expect(screen.getByRole("combobox", { name: "Time" })).toHaveTextContent("This week");
  expect(scopeLine()).toHaveTextContent(/^Inbox$/);
});

test("a manual range names the span, moves by arrow keys, and Escape returns focus", async () => {
  const fetcher = serve();
  const user = userEvent.setup();
  render(<Statistics visible />);
  await screen.findByText("1 of 3 planned");
  const range = screen.getByRole("combobox", { name: "Time" });
  await pickRange(user, "Manual");
  const dialog = await screen.findByRole("dialog", { name: "Choose dates" });
  await user.click(within(dialog).getByRole("button", { name: "19" }));
  expect(screen.getByRole("button", { name: "October 19 – 23, 2026" })).toBeVisible();
  await vi.waitFor(() => expect(statsCalls(fetcher).some(([path]) => String(path).includes("start=2026-10-19&end=2026-10-23"))).toBe(true));
  await user.click(within(dialog).getByRole("button", { name: "21" }));
  expect(screen.getByRole("button", { name: "October 21, 2026" })).toBeVisible();
  const before = statsCalls(fetcher).length;
  await user.click(within(dialog).getByRole("button", { name: "21" }));
  expect(screen.getByRole("button", { name: "October 21, 2026" })).toBeVisible();
  expect(statsCalls(fetcher)).toHaveLength(before);
  within(dialog).getByRole("button", { name: "21" }).focus();
  await user.keyboard("{ArrowRight}");
  expect(within(dialog).getByRole("button", { name: "22" })).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Choose dates" })).not.toBeInTheDocument();
  expect(range).toHaveFocus();
});

test("Sessions lists saved sessions in the shared range and projects", async () => {
  serve({ sessions: () => json({ sessions: [
    session({ id: "in", task_title: "Problem set" }),
    session({ id: "other", task_title: "Essay draft", project_name: "Inbox", finished_at: "2026-10-23T21:00:00Z" }),
    session({ id: "old", task_title: "Old notes", finished_at: "2026-09-01T20:00:00Z" }),
  ] }) });
  const user = userEvent.setup();
  render(<Statistics visible />);
  expect(await screen.findByText("Problem set")).toBeVisible();
  expect(screen.getByText("Essay draft")).toBeVisible();
  expect(screen.queryByText("Old notes")).not.toBeInTheDocument();
  await pickProject(user, "Inbox");
  expect(screen.getByText("Essay draft")).toBeVisible();
  expect(screen.queryByText("Problem set")).not.toBeInTheDocument();
  await pickRange(user, "Manual");
  const dialog = await screen.findByRole("dialog", { name: "Choose dates" });
  await user.click(within(dialog).getByRole("button", { name: "20" }));
  await user.click(within(dialog).getByRole("button", { name: "20" }));
  expect(await screen.findByText("Saved sessions in this range will appear here.")).toBeVisible();
  expect(screen.queryByText("Problem set")).not.toBeInTheDocument();
});

test("hidden rewards shows no Forest or Streak", async () => {
  serve();
  act(() => { setRewardsHidden(true); });
  try {
    render(<Statistics visible />);
    expect(await screen.findByText("Days with saved focus")).toBeVisible();
    expect(screen.queryByText("Streak")).not.toBeInTheDocument();
    expect(screen.queryByText("Goal met")).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Forest" })).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Time" })).toBeVisible();
  } finally { act(() => { setRewardsHidden(false); }); }
});
