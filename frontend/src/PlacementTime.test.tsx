import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { TaskPlanning, WeeklyPlanner, type usePlanning } from "./WeeklyPlanner";
import type { Placement, Planning, Task } from "./api";
import { chooseRowAction } from "./test-rowMenu";

const task: Task = {
  id: "t1", project_id: "p1", parent_id: null, title: "Problem set", notes: "", deadline: null, estimate_minutes: null,
  completed: false, completed_at: null, subtask_count: 0, completed_subtask_count: 0,
  created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", revision: 1,
};
const placement = (start_time: string | null): Placement => ({
  id: "pl1", task_id: "t1", planned_date: "2026-11-05", start_time,
  created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", revision: 1,
});
const plan = (start_time: string | null): Planning => ({
  today: "2026-11-03", timezone: "America/Los_Angeles", week_start: "2026-11-02", week_end: "2026-11-08",
  tasks: [task], placements: [placement(start_time)],
});

afterEach(() => vi.restoreAllMocks());

it("saves a start time and says Google will remind 30 minutes before", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(placement("14:30")), { status: 200, headers: { "Content-Type": "application/json" } }));
  const onRun = vi.fn(async (work: () => Promise<unknown>, _done: string) => { await work(); });
  render(<TaskPlanning task={task} plan={plan(null)} selectedDay="2026-11-05" onRun={onRun} />);
  await userEvent.click(screen.getByText("Move or remove plan"));
  // The start time is the kit's time reel: a labelled group of spinbuttons, minutes in steps of five.
  const reel = within(screen.getByRole("group", { name: /Start time on/ }));
  reel.getByRole("spinbutton", { name: "hour" }).focus();
  await userEvent.keyboard("2");
  reel.getByRole("spinbutton", { name: "minute" }).focus();
  await userEvent.keyboard("{ArrowUp}".repeat(7)); // 00, then six five-minute steps
  reel.getByRole("spinbutton", { name: "AM/PM" }).focus();
  await userEvent.keyboard("p");
  await userEvent.click(screen.getByRole("button", { name: "Save time" }));
  expect(fetch).toHaveBeenCalledWith("/api/placements/pl1/time", expect.objectContaining({ method: "PUT", body: JSON.stringify({ start_time: "14:30" }) }));
  expect(onRun.mock.calls[0][1]).toMatch(/remind you 30 minutes before/);
});

it("shows the saved time and can clear it", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(placement(null)), { status: 200, headers: { "Content-Type": "application/json" } }));
  const onRun = vi.fn(async (work: () => Promise<unknown>, _done: string) => { await work(); });
  render(<TaskPlanning task={task} plan={plan("09:00")} selectedDay="2026-11-05" onRun={onRun} />);
  expect(screen.getByText(/Planned: .* at 9:00/)).toBeTruthy();
  await userEvent.click(screen.getByText("Move or remove plan"));
  await userEvent.click(screen.getByRole("button", { name: "Clear time" }));
  expect(fetch).toHaveBeenCalledWith("/api/placements/pl1/time", expect.objectContaining({ body: JSON.stringify({ start_time: null }) }));
});

it("keeps a start time when the placement moves to another day or changes order", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
  const secondTask: Task = { ...task, id: "t2", title: "Reading" };
  const first = placement("09:00");
  const second: Placement = { ...placement("14:30"), id: "pl2", task_id: "t2" };
  const week: Planning = { ...plan(null), tasks: [task, secondTask], placements: [first, second] };
  const state: ReturnType<typeof usePlanning> = {
    plan: week, selectedDay: "2026-11-05", loading: false, error: null, setSelectedDay: vi.fn(), refresh: vi.fn(), navigate: vi.fn(),
  };
  render(<WeeklyPlanner state={state} projects={[]} onRun={async (work) => { await work(); }} locked={false} />);
  expect(screen.getByText(/9:00/)).toBeTruthy();
  expect(screen.getByText(/2:30/)).toBeTruthy();
  const dataTransfer = { setData: vi.fn(), effectAllowed: "none", dropEffect: "none" };
  const start = new MouseEvent("dragstart", { bubbles: true, cancelable: true });
  Object.defineProperty(start, "dataTransfer", { value: dataTransfer });
  fireEvent(screen.getByRole("img", { name: "Move “Problem set” from Nov 5, 2026" }), start);
  const drop = new MouseEvent("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(drop, "dataTransfer", { value: dataTransfer });
  fireEvent(screen.getByRole("region", { name: "Friday, Nov 6, 2026" }), drop);
  expect(fetch).toHaveBeenCalledWith("/api/placements/pl1", expect.objectContaining({
    method: "PATCH", body: JSON.stringify({ planned_date: "2026-11-06" }),
  }));
  expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ planned_date: "2026-11-06" });
  expect(screen.getByText(/9:00/)).toBeTruthy();
  fetch.mockClear();
  await chooseRowAction(userEvent.setup(), "Problem set", "Move later");
  const body = JSON.parse(String(fetch.mock.calls[0][1]?.body));
  expect(String(fetch.mock.calls[0][0])).toBe("/api/placements/pl1/order");
  expect(body).toEqual({
    planned_date: "2026-11-05",
    position: 1,
    source_order: [{ id: "pl1", revision: 1 }, { id: "pl2", revision: 1 }],
    destination_order: [{ id: "pl1", revision: 1 }, { id: "pl2", revision: 1 }],
  });
  expect(body).not.toHaveProperty("start_time");
  expect(screen.getByText(/9:00/)).toBeTruthy();
  expect(screen.getByText(/2:30/)).toBeTruthy();
});
