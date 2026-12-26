import { act, renderHook, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { getClosedPlacements, useClosedDays, useClosedWeeks, type ClosedPlacement } from "./closedWeeksApi";

const row = (date: string): ClosedPlacement => ({ task_id: "t", date, title: "Take notes", project_id: "p", project_name: "Essay", done: false });
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** Answers each range with one day, its first. */
const serve = () => vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
  answer({ placements: [row(new URL(String(input), "http://x").searchParams.get("from")!)] }));

const january = { from: "2027-01-01", to: "2027-01-31" };
const february = { from: "2027-02-01", to: "2027-02-28" };
const hook = () => renderHook(({ range, count }) => {
  const closed = useClosedWeeks(count);
  return { closed, days: useClosedDays(closed, range) };
}, { initialProps: { range: january, count: 1 } });

test("a range is asked for by its first and last day", async () => {
  const fetched = serve();
  expect(await getClosedPlacements("2027-01-01", "2027-01-31")).toEqual([row("2027-01-01")]);
  expect(String(fetched.mock.calls[0][0])).toBe("/api/weeks/closed/placements?from=2027-01-01&to=2027-01-31");
});

test("nothing is read until it is on, and each range is read once until another week is closed", async () => {
  const fetched = serve();
  const { result, rerender } = hook();
  expect(result.current.closed.on).toBe(false);
  expect(fetched).not.toHaveBeenCalled();
  act(() => result.current.closed.onChange(true));
  await waitFor(() => expect(result.current.days.placements).toEqual([row("2027-01-01")]));
  rerender({ range: february, count: 1 });
  expect(result.current.days.placements).toEqual([]);
  await waitFor(() => expect(result.current.days.placements).toEqual([row("2027-02-01")]));
  rerender({ range: january, count: 1 });
  expect(result.current.days.placements).toEqual([row("2027-01-01")]);
  expect(fetched).toHaveBeenCalledTimes(2);
  rerender({ range: january, count: 2 });
  await waitFor(() => expect(fetched).toHaveBeenCalledTimes(3));
});

test("an answer for a range that has been left is dropped", async () => {
  const answers: Record<string, (response: Response) => void> = {};
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => new Promise((resolve) => { answers[String(input).includes("from=2027-01") ? "january" : "february"] = resolve; }));
  const { result, rerender } = hook();
  act(() => result.current.closed.onChange(true));
  rerender({ range: february, count: 1 });
  await act(async () => { answers.february(answer({ placements: [row("2027-02-03")] })); });
  await act(async () => { answers.january(answer({}, 500)); });
  expect(result.current.days).toMatchObject({ placements: [row("2027-02-03")], failed: false });
});

test("a failed read says so, a new try is only reading, and it is over once it is read", async () => {
  const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(answer({}, 500));
  const { result } = hook();
  act(() => result.current.closed.onChange(true));
  await waitFor(() => expect(result.current.days.failed).toBe(true));
  expect(result.current.closed.on).toBe(true);
  let reply!: (response: Response) => void;
  fetched.mockImplementationOnce(() => new Promise((resolve) => { reply = resolve; }));
  act(() => result.current.days.retry());
  expect(result.current.days).toMatchObject({ failed: false, reading: true });
  await act(async () => { reply(answer({ placements: [row("2027-01-05")] })); });
  expect(result.current.days).toMatchObject({ failed: false, reading: false, placements: [row("2027-01-05")] });
});

test.each(["another range and back", "off and on"])("after a failure, %s reads again and does not show the old failure meanwhile", async (way) => {
  const fetched = serve();
  const { result, rerender } = hook();
  rerender({ range: february, count: 1 });
  act(() => result.current.closed.onChange(true));
  await waitFor(() => expect(result.current.days.placements).toEqual([row("2027-02-01")]));
  fetched.mockResolvedValueOnce(answer({}, 500));
  rerender({ range: january, count: 1 });
  await waitFor(() => expect(result.current.days).toMatchObject({ failed: true, reading: false }));

  let reply!: (response: Response) => void;
  fetched.mockImplementationOnce(() => new Promise((resolve) => { reply = resolve; }));
  if (way === "off and on") {
    act(() => result.current.closed.onChange(false));
    expect(result.current.days).toMatchObject({ failed: false, reading: false });
    act(() => result.current.closed.onChange(true));
  } else {
    rerender({ range: february, count: 1 });
    expect(result.current.days).toMatchObject({ failed: false, reading: false });
    rerender({ range: january, count: 1 });
  }
  expect(result.current.days).toMatchObject({ failed: false, reading: true });
  await act(async () => { reply(answer({}, 500)); });
  expect(result.current.days).toMatchObject({ failed: true, reading: false });
  expect(fetched).toHaveBeenCalledTimes(3);
});
