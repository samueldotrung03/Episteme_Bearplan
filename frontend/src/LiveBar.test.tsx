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
    const value = { cancel: vi.fn(), play: vi.fn(), pause: vi.fn(), onfinish: null, finished: new Promise(() => {}) } as unknown as Animation;
    animations.push({ frames, duration, value }); return value;
  }) });
});
afterEach(() => {
  vi.restoreAllMocks();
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

test("the rise, the closing sides and the celebration each last half a second longer than on Dec 23", async () => {
  const { LiveSlot, props } = await setup(); const page = render(<LiveSlot {...props} />);
  const start = { ...complete, proposal: { ...complete.proposal, kind: "start_timer" }, result: { ...complete.result, kind: "start_timer", operation_id: "start1" } };
  page.rerender(<LiveSlot {...props} action={start} />);
  expect(animations.map(a => a.duration)).toEqual([450 + 500]);
  page.rerender(<LiveSlot {...props} timer={ended} action={complete} />);
  expect(animations.find(a => a.frames.some(f => f.clipPath))?.duration).toBe(660 + 500);
  const before = animations.length; finishClose();
  const [ring, ...bits] = animations.slice(before).map(a => a.duration);
  expect(ring).toBe(700 + 500);
  expect(Math.min(...bits)).toBeGreaterThanOrEqual(1025 + 500);
  expect(Math.max(...bits)).toBeLessThanOrEqual(1375 + 500);
});

/** Track beside the bar, as in the app: its clock disappears in the same update that shows the bar. */
async function besideTrack({ top = 200, state = "running" } = {}) {
  const { LiveSlot, props } = await setup();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.closest("[hidden]")) return new DOMRect();
    if (this.matches(".dial")) return new DOMRect(500, top, 220, 220);
    if (this.matches(".dial-time")) return new DOMRect(560, top + 100, 100, 44);
    if (this.matches(".live-time")) return new DOMRect(800, 20, 48, 24);
    return new DOMRect(400, 8, 640, 52);
  });
  const view = { ...timer, active: { ...timer.active!, state } } as Countdown;
  const App = ({ track, now = view }: { track: boolean; now?: Countdown }) => <><LiveSlot {...props} timer={now} hidden={track} />
    <section hidden={!track}><div className="dial"><svg /><p className="dial-time" role="timer">24:10</p></div></section></>;
  return { App, view, page: render(<App track />) };
}

test("leaving Track turns its clock into the bar once, then removes the copy", async () => {
  const { App, view, page } = await besideTrack();
  expect(animations).toHaveLength(0);
  page.rerender(<App track={false} />);
  const shape = animations.find(a => a.frames[0].width === "220px")!;
  expect(shape.frames[0]).toMatchObject({ left: "100px", top: "192px", height: "220px" });
  expect(shape.frames.at(-1)).toMatchObject({ left: "0px", top: "0px", width: "640px", height: "52px" });
  expect(shape.duration).toBe(950);
  const copy = page.container.querySelector(".clock-flight")!;
  expect(copy).toHaveAttribute("aria-hidden", "true"); expect(copy.querySelector(".clock-flight-time")).toHaveTextContent("30");
  expect(copy.querySelector("[role], [id]")).toBeNull();
  page.rerender(<App track={false} now={{ ...view, remaining: 29 }} />);
  expect(copy.querySelector(".clock-flight-time")).toHaveTextContent("29"); // It keeps counting on the way.
  act(() => { shape.value.onfinish?.call({} as Animation, {} as AnimationPlaybackEvent); });
  expect(page.container.querySelector(".clock-flight")).toBeNull();
  const count = animations.length; page.rerender(<App track={false} />); expect(animations).toHaveLength(count);
});

test("going back to Track mid-way removes the copy", async () => {
  const { App, page } = await besideTrack();
  page.rerender(<App track={false} />); page.rerender(<App track />);
  expect(page.container.querySelector(".clock-flight")).toBeNull();
  for (const { value } of animations) expect(value.cancel).toHaveBeenCalled();
});

test.each([["the clock is scrolled out of sight", { top: -400 }], ["the countdown needs review", { state: "needs_review" }]])("no clock flies when %s", async (_, given) => {
  const { App, page } = await besideTrack(given);
  page.rerender(<App track={false} />);
  expect(animations).toHaveLength(0); expect(page.container.querySelector("aside")).not.toBeNull();
});

test("no clock flies under Reduce Motion", async () => {
  reduced = true; const { App, page } = await besideTrack();
  page.rerender(<App track={false} />);
  expect(animations).toHaveLength(0); expect(page.container.querySelector(".clock-flight")).toBeNull();
});
