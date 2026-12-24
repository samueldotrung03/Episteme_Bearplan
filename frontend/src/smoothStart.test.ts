import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { playSmoothly } from "./smoothStart";

let now = 0;
let next: FrameRequestCallback | null = null;
/** Draws one frame after a gap; a playing animation's own clock runs on by the same time. */
function frame(gap: number, part?: Animation) {
  now += gap;
  if (part?.playState === "running") part.currentTime = Number(part.currentTime) + gap;
  const run = next; next = null; run?.(now);
}
function animation() {
  const part = { playState: "running", currentTime: 0,
    pause: vi.fn(() => { part.playState = "paused"; }), play: vi.fn(() => { part.playState = "running"; }) };
  return part as unknown as Animation & { playState: AnimationPlayState };
}
beforeEach(() => {
  vi.useFakeTimers(); now = 0; next = null;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => { next = run; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { next = null; });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

test("holds the first frame through a freeze, then plays", () => {
  const part = animation();
  playSmoothly([part]);
  frame(8); frame(8); frame(8); frame(220);
  expect(part.playState).toBe("paused"); expect(part.currentTime).toBe(1);
  frame(8); frame(8); frame(8);
  expect(part.play).not.toHaveBeenCalled();
  frame(8);
  expect(part.play).toHaveBeenCalledOnce();
});

test("a freeze while moving continues from the same place, and a slow frame changes nothing", () => {
  const part = animation();
  playSmoothly([part]);
  for (let i = 0; i < 4; i += 1) frame(8);
  frame(8, part); frame(30, part);
  expect(part.currentTime).toBe(39);
  frame(200, part);
  expect(part.currentTime).toBe(39);
  part.playState = "finished"; frame(8);
  expect(next).toBeNull();
});

test("plays without any frames after a limit, and never after it was stopped", () => {
  const hidden = animation();
  playSmoothly([hidden]);
  vi.advanceTimersByTime(1200);
  expect(hidden.play).toHaveBeenCalledOnce();
  const stopped = animation();
  playSmoothly([stopped])();
  vi.advanceTimersByTime(5000);
  expect(stopped.play).not.toHaveBeenCalled(); expect(next).toBeNull();
});
