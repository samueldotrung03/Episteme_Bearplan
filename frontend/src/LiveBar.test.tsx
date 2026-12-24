import { act, render } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, vi } from "vitest";
import type { Countdown } from "./Countdown";
import type { AppliedAssistantAction } from "./assistantActionPresentation";
vi.mock("@/components/liquid-glass", () => ({ GlassButton: ({ children }: PropsWithChildren) => <button>{children}</button> }));
vi.mock("./Countdown", () => ({ formatRemaining: (remaining: number) => String(remaining) }));
const startupMatchMedia = window.matchMedia;
const startupAnimate = Object.getOwnPropertyDescriptor(Element.prototype, "animate");
const active = { id: "s1", task_id: "t1", start_operation_id: "start1", task_title: "Read notes", project_name: "Class", state: "running" };
const timer = { active, state: { active_session: active, last_session: null }, remaining: 30, busy: false, control: vi.fn() } as unknown as Countdown;
const ended = { ...timer, active: null, state: { active_session: null, last_session: { ...active, state: "finished" } } } as Countdown;
const complete = { proposal: { kind: "complete_task", arguments: { task_id: "t1", complete: true }, expected: { session_id: "s1" } }, result: { kind: "complete_task", operation_id: "complete1" } } as unknown as AppliedAssistantAction;
let reduced = false;
let nativeQuery: MediaQueryList;
let animations: { frames: Keyframe[]; duration: number; value: Animation }[];
beforeEach(() => {
  vi.resetModules(); reduced = false; localStorage.clear(); animations = [];
  nativeQuery = Object.defineProperties(new EventTarget(), { matches: { get: () => reduced }, media: { value: "(prefers-reduced-motion: reduce)" } }) as MediaQueryList;
  window.matchMedia = () => nativeQuery;
  Object.defineProperty(Element.prototype, "animate", { configurable: true, value: vi.fn((frames: Keyframe[], { duration }: { duration: number }) => {
    const value = { cancel: vi.fn(), onfinish: null, finished: new Promise(() => {}) } as unknown as Animation;
    animations.push({ frames, duration, value }); return value;
  }) });
});
afterEach(() => {
  window.matchMedia = startupMatchMedia;
  if (startupAnimate) Object.defineProperty(Element.prototype, "animate", startupAnimate);
  else Reflect.deleteProperty(Element.prototype, "animate");
  document.querySelectorAll(".celebrate").forEach(node => node.remove());
});
function finishClose() { act(() => { [...animations].reverse().find(a => a.frames.some(f => f.clipPath))?.value.onfinish?.call({} as Animation, {} as AnimationPlaybackEvent); }); }
async function setup() { const { LiveSlot } = await import("./LiveBar"); return { LiveSlot, props: { timer, hidden: false, onOpen: vi.fn() } }; }

test("stop / unrelated disappearance closes quietly, never celebrates", async () => {
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  page.rerender(<LiveSlot {...props} timer={ended} />);
  expect(page.container.querySelector('[data-exit="quiet"]')).not.toBeNull(); finishClose();
  expect(document.querySelector(".celebrate")).toBeNull(); expect(page.container.querySelector("aside")).toBeNull();
});
test("exact completion receipt + closed session closes both sides then celebrates once", async () => {
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  page.rerender(<LiveSlot {...props} timer={ended} action={complete} />);
  expect(document.querySelector(".celebrate")).toBeNull();
  expect(page.container.querySelector('[data-exit="complete"]')).not.toBeNull(); finishClose();
  expect(document.querySelectorAll(".celebrate")).toHaveLength(1);
  page.rerender(<LiveSlot {...props} timer={ended} action={complete} />);
  expect(document.querySelectorAll(".celebrate")).toHaveLength(1);
});
test("poll-before-receipt may upgrade only the still-visible matching exit", async () => {
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  page.rerender(<LiveSlot {...props} timer={ended} />);
  page.rerender(<LiveSlot {...props} timer={ended} action={complete} />);
  expect(page.container.querySelector('[data-exit="complete"]')).not.toBeNull(); finishClose();
  expect(document.querySelectorAll(".celebrate")).toHaveLength(1);
});
test("wrong task / stale session / unresolved current state never celebrates", async () => {
  const { LiveSlot, props } = await setup();
  for (const changed of [
    { ...complete, proposal: { ...complete.proposal, arguments: { task_id: "other", complete: true } } },
    { ...complete, proposal: { ...complete.proposal, expected: { ...complete.proposal.expected, session_id: "old" } } },
    { ...complete, result: { ...complete.result, kind: "finish_timer" } },
  ]) {
    const page = render(<LiveSlot {...props} />); page.rerender(<LiveSlot {...props} timer={ended} action={changed} />);
    finishClose(); expect(document.querySelector(".celebrate")).toBeNull(); page.unmount();
  }
});
test("new session wins over an old completion exit and cannot inherit its burst", async () => {
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  page.rerender(<LiveSlot {...props} timer={ended} action={complete} />);
  const closing = [...animations].reverse().find(a => a.frames.some(f => f.clipPath))!.value;
  page.rerender(<LiveSlot {...props} timer={{ ...timer, active: { ...timer.active!, id: "s2" } }} action={complete} />);
  expect(closing.cancel).toHaveBeenCalled(); expect(closing.onfinish).toBeNull();
  expect(page.container.querySelector('[aria-label="Active countdown"]')).not.toBeNull();
  expect(document.querySelector(".celebrate")).toBeNull();
});
test.each(["system", "always"])("device reduced motion immediately removes exit even under %s glass", async glass => {
  reduced = true; localStorage.setItem("bearplans.glassMotion", glass);
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  page.rerender(<LiveSlot {...props} timer={ended} action={complete} />);
  expect(animations).toHaveLength(0); expect(page.container.querySelector("aside")).toBeNull();
});
test("enabling Reduce Motion cancels in-flight close and prevents late burst", async () => {
  localStorage.setItem("bearplans.glassMotion", "always");
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  page.rerender(<LiveSlot {...props} timer={ended} action={complete} />);
  const closing = [...animations].reverse().find(a => a.frames.some(f => f.clipPath))!.value;
  act(() => { reduced = true; nativeQuery.dispatchEvent(new Event("change")); });
  expect(closing.cancel).toHaveBeenCalled(); expect(closing.onfinish).toBeNull();
  expect(page.container.querySelector("aside")).toBeNull(); expect(document.querySelector(".celebrate")).toBeNull();
});
test("successful matching start rises once; mere existing countdown does not fly", async () => {
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  expect(animations).toHaveLength(0);
  const start = { ...complete, proposal: { ...complete.proposal, kind: "start_timer" }, result: { ...complete.result, kind: "start_timer", operation_id: "start1" } };
  page.rerender(<LiveSlot {...props} action={start} />);
  expect(animations.flatMap(a => a.frames)).toContainEqual({ transform: "translateY(40px)", opacity: 0 });
  const count = animations.length; page.rerender(<LiveSlot {...props} action={start} />); expect(animations).toHaveLength(count);
});

test("pending exact-session completion waits past the entire exit duration for its receipt", async () => {
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  const pending = [{ operationId: complete.result.operation_id, proposal: complete.proposal }];
  page.rerender(<LiveSlot {...props} timer={ended} pending={pending} />);
  expect(page.container.querySelector('[data-exit="pending"]')).not.toBeNull();
  expect(animations).toHaveLength(0); // No exit timer can run ahead of the response.
  expect(page.getByRole("complementary", { name: "Countdown confirmation" })).toHaveTextContent("Checking saved result");
  expect(page.queryByRole("complementary", { name: "Active countdown" })).toBeNull();
  page.rerender(<LiveSlot {...props} timer={ended} action={complete} pending={[]} />);
  expect(page.container.querySelector('[data-exit="complete"]')).not.toBeNull(); finishClose();
  expect(document.querySelectorAll(".celebrate")).toHaveLength(1);
});

test("a rejected pending change closes quietly and does not fake success", async () => {
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  page.rerender(<LiveSlot {...props} timer={ended} pending={[{ operationId: "pending", proposal: complete.proposal }]} />);
  page.rerender(<LiveSlot {...props} timer={ended} pending={[]} />); finishClose();
  expect(document.querySelector(".celebrate")).toBeNull();
});

test("leaving Track and returning never replays an old start flight", async () => {
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  const start = { ...complete, proposal: { ...complete.proposal, kind: "start_timer" }, result: { ...complete.result, kind: "start_timer", operation_id: "start1" } };
  page.rerender(<LiveSlot {...props} action={start} />); const count = animations.length;
  page.rerender(<LiveSlot {...props} action={start} hidden />);
  page.rerender(<LiveSlot {...props} action={start} hidden={false} />);
  expect(animations).toHaveLength(count);
});

test("the rise and celebration run 1.25 times, and the closing sides 1.5 times, their first lengths", async () => {
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  const start = { ...complete, proposal: { ...complete.proposal, kind: "start_timer" }, result: { ...complete.result, kind: "start_timer", operation_id: "start1" } };
  page.rerender(<LiveSlot {...props} action={start} />);
  expect(animations.map(a => a.duration)).toEqual([360 * 1.25]);
  page.rerender(<LiveSlot {...props} timer={ended} action={complete} />);
  expect(animations.find(a => a.frames.some(f => f.clipPath))?.duration).toBe(440 * 1.5);
  const before = animations.length; finishClose();
  const [ring, ...bits] = animations.slice(before).map(a => a.duration);
  expect(ring).toBe(560 * 1.25);
  expect(Math.min(...bits)).toBeGreaterThanOrEqual(820 * 1.25);
  expect(Math.max(...bits)).toBeLessThanOrEqual(1100 * 1.25);
});
