import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import { DailyStreak } from "./DailyStreak";
import { NO_DATA_RECORDED } from "./EmptyState";
import type { ChainState, StreakState } from "./api";
import { setRewardsHidden } from "./rewardVisibility";

const HOUR = 3_600_000_000;
const GOAL = 1_500_000_000;
const BANNED = /0-day|0 days|broke|lost your|failed|you must|missed/i;
const inStreak = (count: number) => (_text: string, element: Element | null) => element?.tagName === "P" && element.textContent === `${count} ${count === 1 ? "day" : "days"} in your streak`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const day = (date: string, active_microseconds: number, extra: Partial<ChainState["days"][number]> = {}) => ({
  date, active_microseconds, reviews: 0, active: active_microseconds >= GOAL, passed: false, ...extra,
});
const chain = (over: Partial<ChainState> = {}): ChainState => ({
  today: "2026-10-21", timezone: "America/Los_Angeles", focus_goal_microseconds: GOAL, free_passes_per_week: 2,
  chain_days: 4, chain_through: "2026-10-20", passes_left_this_week: 2, today_active: false, active_days_total: 5,
  days: [
    day("2026-10-15", 0),
    day("2026-10-16", HOUR),
    day("2026-10-17", 0, { reviews: 2, active: true }),
    day("2026-10-18", 0, { passed: true }),
    day("2026-10-19", HOUR),
    day("2026-10-20", HOUR),
    day("2026-10-21", HOUR / 6),
  ], ...over,
});
const streak = (over: Partial<StreakState> = {}): StreakState => ({
  today: "2026-10-21", timezone: "America/Los_Angeles", threshold_microseconds: HOUR, current_streak: 2, streak_through: "2026-10-20",
  days: [
    { date: "2026-10-15", active_microseconds: 0, qualified: false },
    { date: "2026-10-16", active_microseconds: HOUR, qualified: true },
    { date: "2026-10-17", active_microseconds: HOUR * 2, qualified: true },
    { date: "2026-10-18", active_microseconds: 0, qualified: false },
    { date: "2026-10-19", active_microseconds: HOUR, qualified: true },
    { date: "2026-10-20", active_microseconds: HOUR, qualified: true },
    { date: "2026-10-21", active_microseconds: HOUR / 2, qualified: false },
  ], ...over,
});

afterEach(() => vi.useRealTimers());

test("the streak counts focus or reviews, shows free passes and keeps an open today safe", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(chain()));
  render(<DailyStreak visible lastSessionId={null} />);
  const section = screen.getByRole("region", { name: "Daily streak" });
  expect(await within(section).findByText(inStreak(4))).toBeVisible();
  expect(within(section).getByText(/Today is still open/)).toHaveTextContent("Your streak through Oct 20 is safe. 2 free passes left this week.");
  const progress = within(section).getByRole("progressbar", { name: /Today · Oct 21: 10 min focused of 25 min/ });
  expect(progress).toHaveAttribute("value", String(HOUR / 6));
  expect(progress).toHaveAttribute("max", String(GOAL));
  const days = within(section).getByRole("list", { name: "Last seven days" });
  expect(within(days).getAllByRole("listitem")).toHaveLength(7);
  expect(within(days).getAllByText("✓ Counted")).toHaveLength(4);
  expect(within(days).getByText("Free pass")).toBeVisible();
  expect(within(days).getByText("Still open")).toBeVisible();
  expect(within(days).getByText("0 min · 2 reviews")).toBeVisible();
  expect(days.querySelector('[aria-current="date"] time')).toHaveAttribute("datetime", "2026-10-21");
  expect(within(section).getByText("5 active days so far. This total never resets.")).toBeVisible();
  expect(within(section).getByText(/Dates use America\/Los_Angeles/)).toBeVisible();
  expect(within(section).getByText(/A day counts with 25 saved focus minutes or one Study review/)).toHaveTextContent("Pauses and uncertain gaps never count");
  expect(section.textContent).not.toMatch(BANNED);
  expect(section.textContent).not.toMatch(/Below goal|of 60 min|60 active minutes/);
  expect(fetcher).toHaveBeenCalledWith("/api/chain", expect.objectContaining({ signal: expect.any(AbortSignal) }));
});

test.each([
  { active: GOAL - 1, counted: false, label: "24 min" },
  { active: GOAL, counted: true, label: "25 min" },
  { active: HOUR, counted: true, label: "60 min" },
])("$active microseconds display without rounding across the 25 minute goal", async ({ active, counted, label }) => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json(chain({
    chain_days: counted ? 1 : 0, chain_through: counted ? "2026-10-21" : null, today_active: counted, active_days_total: counted ? 1 : 3,
    days: [day("2026-10-21", active)],
  })));
  render(<DailyStreak visible lastSessionId={null} />);
  const progress = await screen.findByRole("progressbar", { name: new RegExp(`Today · Oct 21: ${label} focused of 25 min`) });
  expect(progress).toHaveAttribute("value", String(Math.min(active, GOAL)));
  const section = screen.getByRole("region", { name: "Daily streak" });
  expect(section.textContent?.includes("Today counts.")).toBe(counted);
  expect(section.textContent?.includes("Start a new streak today: 25 minutes of focus or one review.")).toBe(!counted);
  expect(section.textContent).not.toMatch(BANNED);
});

test("used passes are described calmly", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json(chain({ passes_left_this_week: 0 })));
  render(<DailyStreak visible lastSessionId={null} />);
  expect(await screen.findByText(/This week’s free passes are used. Next week starts with two again./)).toBeVisible();
});

test("loading disables refresh and a keyboard retry keeps the last loaded progress", async () => {
  let finish!: (value: Response) => void;
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce(json({ error: { message: "Saved sessions could not be read." } }, 503))
    .mockResolvedValueOnce(json(chain({ chain_days: 5 })));
  const user = userEvent.setup();
  render(<DailyStreak visible lastSessionId={null} />);
  const refresh = screen.getByRole("button", { name: "Refresh streak" });
  expect(refresh).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Loading daily streak");
  await act(async () => finish(json(chain())));
  await user.tab();
  expect(refresh).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("Saved sessions could not be read. Showing the last loaded progress.");
  expect(screen.getByText(inStreak(4))).toBeVisible();
  await user.keyboard("{Enter}");
  expect(await screen.findByText(inStreak(5))).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

test("an earlier running service explains how to load the feature after restart", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ detail: "Not Found" }, 404));
  render(<DailyStreak visible lastSessionId={null} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Focus activity needs the updated local service. Restart BearPlans, then refresh.");
  expect(screen.getByRole("button", { name: "Refresh streak" })).toBeEnabled();
});

test("the service calendar replaces stale browser-day assumptions on refresh", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(chain()))
    .mockResolvedValueOnce(json(chain({ today: "2026-10-22", timezone: "Pacific/Auckland", chain_days: 0, chain_through: null, active_days_total: 0, days: [day("2026-10-22", 0)] })));
  render(<DailyStreak visible lastSessionId={null} />);
  await screen.findByRole("progressbar");
  fireEvent.focus(window);
  expect(await screen.findByText(NO_DATA_RECORDED)).toBeVisible();
  expect(screen.getByText("Start a streak today: 25 minutes of focus or one review.")).toBeVisible();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test("hidden Track does no reads; a newly finalized session refreshes without duplicating progress", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(chain()));
  const { rerender } = render(<DailyStreak visible={false} lastSessionId={null} />);
  expect(fetcher).not.toHaveBeenCalled();
  rerender(<DailyStreak visible lastSessionId={null} />);
  await screen.findByRole("progressbar");
  fetcher.mockResolvedValue(json(chain({ chain_days: 5 })));
  rerender(<DailyStreak visible lastSessionId="saved-session" />);
  expect(await screen.findByText(inStreak(5))).toBeVisible();
  rerender(<DailyStreak visible lastSessionId="saved-session" />);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test("superseded, hidden and aborted responses cannot replace fresh progress", async () => {
  let finishOld!: (value: Response) => void;
  let finishHidden!: (value: Response) => void;
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }))
    .mockResolvedValueOnce(json(chain({ chain_days: 5 })))
    .mockImplementationOnce(() => new Promise((resolve) => { finishHidden = resolve; }))
    .mockResolvedValue(json(chain({ chain_days: 6 })));
  const { rerender } = render(<DailyStreak visible lastSessionId={null} />);
  rerender(<DailyStreak visible lastSessionId="saved-session" />);
  await screen.findByText(inStreak(5));
  await act(async () => finishOld(json(chain())));
  expect(screen.getByText(inStreak(5))).toBeVisible();
  fireEvent.focus(window);
  rerender(<DailyStreak visible={false} lastSessionId="saved-session" />);
  await act(async () => finishHidden(json(chain({ chain_days: 90 }))));
  rerender(<DailyStreak visible lastSessionId="saved-session" />);
  expect(await screen.findByText(inStreak(6))).toBeVisible();
  expect(screen.queryByText(/90 days/)).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(4);
});

test("visible minute rechecks cross midnight while hidden documents stop reads and discard in-flight data", async () => {
  vi.useFakeTimers();
  let finishHidden!: (value: Response) => void;
  let visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility as DocumentVisibilityState);
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(chain()))
    .mockResolvedValueOnce(json(chain({ today: "2026-10-22", days: [day("2026-10-22", 0)] })))
    .mockImplementationOnce(() => new Promise((resolve) => { finishHidden = resolve; }))
    .mockResolvedValue(json(chain({ chain_days: 6 })));
  const { rerender } = render(<DailyStreak visible lastSessionId={null} />);
  await act(async () => {});
  expect(screen.getByRole("progressbar", { name: /Today · Oct 21/ })).toBeVisible();
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(screen.getByRole("progressbar", { name: /Today · Oct 22/ })).toBeVisible();
  fireEvent.focus(window);
  visibility = "hidden";
  fireEvent(document, new Event("visibilitychange"));
  await act(async () => finishHidden(json(chain({ chain_days: 90 }))));
  await act(async () => vi.advanceTimersByTimeAsync(120_000));
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(screen.queryByText(/90 days/)).not.toBeInTheDocument();
  visibility = "visible";
  fireEvent(document, new Event("visibilitychange"));
  await act(async () => {});
  expect(screen.getByText(inStreak(6))).toBeVisible();
  rerender(<DailyStreak visible={false} lastSessionId={null} />);
  await act(async () => vi.advanceTimersByTimeAsync(120_000));
  expect(fetcher).toHaveBeenCalledTimes(4);
});

test("loading and a failed read stay distinct from the empty streak", async () => {
  let finish!: (value: Response) => void;
  vi.spyOn(globalThis, "fetch").mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce(json({ error: { message: "Saved sessions could not be read." } }, 503));
  render(<DailyStreak visible lastSessionId={null} />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading daily streak");
  expect(screen.queryByText(NO_DATA_RECORDED)).not.toBeInTheDocument();
  await act(async () => finish(json({ error: { message: "Saved sessions could not be read." } }, 503)));
  expect(await screen.findByRole("alert")).toHaveTextContent("Saved sessions could not be read.");
  expect(screen.queryByText(NO_DATA_RECORDED)).not.toBeInTheDocument();
});

test("compact activity counts days with saved focus without requiring consecutive days", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json(streak()));
  render(<DailyStreak visible lastSessionId={null} compact />);
  const region = screen.getByRole("region", { name: "Saved focus activity" });
  expect(await within(region).findByText("5 days focused")).toBeVisible();
  expect(within(region).getByText("Last 7 days · 30 min today")).toBeVisible();
  expect(within(region).getByRole("list", { name: "Last seven days" })).toHaveTextContent("W");
  const dots = region.querySelectorAll(".today-streak-dot");
  expect(dots).toHaveLength(7);
  expect(dots[0]).not.toHaveClass("missed");
  expect(dots[0]).not.toHaveClass("qualified");
  expect(dots[1]).toHaveClass("qualified");
  expect(dots[1]).not.toHaveClass("missed");
  expect(dots[6]).toHaveClass("today");
  expect(dots[6]).not.toHaveClass("missed");
  expect(dots[6]).toHaveClass("qualified");
  expect(within(region).getByLabelText(/Oct 21: 30 min focused, today/)).toBeInTheDocument();
});

test("compact streak handles invalid service data and allows retry", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json({ invalid: true })).mockResolvedValueOnce(json(streak()));
  const user = userEvent.setup();
  render(<DailyStreak visible lastSessionId={null} compact />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your focus activity");
  await user.click(screen.getByRole("button", { name: "Refresh focus activity" }));
  expect(await screen.findByText("5 days focused")).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test("quiet Track activity keeps partial saved time and removes the legacy goal", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => String(input) === "/api/chain" ? json(chain()) : json(streak({
    current_streak: 0,
    days: [
      { date: "2026-10-19", active_microseconds: HOUR / 60, qualified: false },
      { date: "2026-10-20", active_microseconds: 0, qualified: false },
      { date: "2026-10-21", active_microseconds: 1, qualified: false },
    ],
  })));
  render(<DailyStreak visible lastSessionId={null} />);
  await screen.findByRole("progressbar");
  try {
    act(() => { setRewardsHidden(true); });
    const section = screen.getByRole("region", { name: "Saved focus activity" });
    expect(await within(section).findByText("2 days focused")).toBeVisible();
    expect(within(section).getByText("Last 7 days · Under 1 min today")).toBeVisible();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByText("Below goal")).not.toBeInTheDocument();
  } finally {
    act(() => { setRewardsHidden(false); });
  }
});
