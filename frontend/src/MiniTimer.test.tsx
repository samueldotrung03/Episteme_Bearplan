import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { TimerSession } from "./api";
import type { Countdown } from "./Countdown";
import { isMini, setMini } from "./macWindow";
import { MiniTimer } from "./MiniTimer";

const session = { id: "s1", task_id: "t1", task_title: "Read chapter four", project_name: "Seminar", state: "running", outcome: null } as TimerSession;
const control = vi.fn();
function timer(over: Partial<Countdown> = {}): Countdown {
  const active = over.active === undefined ? session : over.active;
  return { active, state: { server_now: "", active_session: active, last_session: null }, remaining: 754, busy: false, error: null, control, ...over } as Countdown;
}
const ended = (outcome: TimerSession["outcome"], id = "s1") => timer({
  active: null, remaining: 0, state: { server_now: "", active_session: null, last_session: { ...session, id, state: "finished", outcome } },
});
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(async () => {
  control.mockReset();
  window.bearplansShell = { setMini: vi.fn().mockResolvedValue(true) };
  await setMini(true);
});
afterEach(async () => { await act(() => setMini(false)); delete window.bearplansShell; });

test("shows the time, the task and Pause", async () => {
  render(<MiniTimer timer={timer()} />);
  expect(screen.getByText("12:34")).toBeInTheDocument();
  expect(screen.getByText("Read chapter four")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Focusing");
  await userEvent.setup().click(button("Pause"));
  expect(control).toHaveBeenCalledTimes(1);
  expect(control).toHaveBeenCalledWith("pause");
});

test("a paused countdown offers Resume", async () => {
  render(<MiniTimer timer={timer({ active: { ...session, state: "paused" } })} />);
  expect(screen.getByRole("status")).toHaveTextContent("Paused");
  await userEvent.setup().click(button("Resume"));
  expect(control).toHaveBeenCalledTimes(1);
  expect(control).toHaveBeenCalledWith("resume");
});

test("Pause waits while a request runs and once the time is up", () => {
  const page = render(<MiniTimer timer={timer({ busy: true })} />);
  expect(button("Pause")).toBeDisabled();
  page.rerender(<MiniTimer timer={timer({ remaining: 0 })} />);
  expect(button("Pause")).toBeDisabled();
});

test("Expand returns to the full window", async () => {
  render(<MiniTimer timer={timer()} />);
  await userEvent.setup().click(button("Expand"));
  expect(window.bearplansShell!.setMini).toHaveBeenLastCalledWith(false);
  expect(isMini()).toBe(false);
});

test("without a countdown it says so, even when an older session was saved", () => {
  render(<MiniTimer timer={ended("completed", "older")} />);
  expect(screen.getByText("No countdown running")).toBeInTheDocument();
  expect(screen.getAllByRole("button")).toEqual([button("Expand")]);
});

test("a session that needs review is named in words, without review controls", () => {
  render(<MiniTimer timer={timer({ active: { ...session, state: "needs_review" } })} />);
  expect(screen.getByText("Needs review")).toBeInTheDocument();
  expect(screen.queryByText("12:34")).not.toBeInTheDocument();
  expect(screen.getAllByRole("button")).toEqual([button("Expand")]);
});

test.each([["completed", "Countdown finished"], ["finished_early", "Finished early"], ["interrupted", "Session interrupted"]] as const)(
  "a countdown that ends as %s here says %s", (outcome, words) => {
    const page = render(<MiniTimer timer={timer()} />);
    page.rerender(<MiniTimer timer={ended(outcome)} />);
    expect(screen.getByText(words)).toBeInTheDocument();
    expect(screen.getByText("Read chapter four")).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toEqual([button("Expand")]);
  });

test("before the timer loads it does not claim there is no countdown", () => {
  render(<MiniTimer timer={timer({ active: null, state: null })} />);
  expect(screen.getByText("Loading timer…")).toBeInTheDocument();
});

test("a failed action is announced as a new line, not a changed task name", () => {
  const page = render(<MiniTimer timer={timer()} />);
  const name = screen.getByText("Read chapter four");
  expect(name).not.toHaveAttribute("title");
  page.rerender(<MiniTimer timer={timer({ error: "The service did not answer." })} />);
  expect(screen.getByRole("alert")).not.toBe(name);
  expect(screen.getByRole("alert")).toHaveTextContent("Timer problem. Expand for details");
});
