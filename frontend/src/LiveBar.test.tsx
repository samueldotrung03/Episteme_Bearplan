import { render } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, vi } from "vitest";
import type { Countdown } from "./Countdown";

vi.mock("@/components/liquid-glass", () => ({
  GlassButton: ({ children }: PropsWithChildren) => <button type="button">{children}</button>,
}));
vi.mock("./Countdown", () => ({ formatRemaining: (remaining: number) => String(remaining) }));

const REDUCED = "(prefers-reduced-motion: reduce)";
const MOTION_KEY = "bearplans.glassMotion";
const startupMatchMedia = window.matchMedia;
const startupAnimate = Object.getOwnPropertyDescriptor(Element.prototype, "animate");
const timer = {
  active: { task_title: "Read notes", project_name: "Class", state: "running" },
  remaining: 30,
  busy: false,
} as unknown as Countdown;

beforeEach(() => {
  vi.resetModules();
  localStorage.removeItem(MOTION_KEY);
});

afterEach(() => {
  window.matchMedia = startupMatchMedia;
  if (startupAnimate) Object.defineProperty(Element.prototype, "animate", startupAnimate);
  else Reflect.deleteProperty(Element.prototype, "animate");
  localStorage.removeItem(MOTION_KEY);
});

async function finishSession(initiallyReduced: boolean, glass: "system" | "always", reducedAtFinish = initiallyReduced) {
  let nativeReduced = initiallyReduced;
  window.matchMedia = (query) => Object.defineProperties(new EventTarget(), {
    media: { value: query },
    matches: { get: () => query === REDUCED && nativeReduced },
  }) as unknown as MediaQueryList;
  if (glass === "always") localStorage.setItem(MOTION_KEY, glass);
  const { LiveSlot } = await import("./LiveBar");
  const onOpen = vi.fn();
  const animate = vi.fn((_frames: Keyframe[]) => ({ cancel() {} }) as Animation);
  Object.defineProperty(Element.prototype, "animate", { configurable: true, value: animate });
  const view = render(<LiveSlot timer={timer} hidden={false} onOpen={onOpen} />);
  try {
    nativeReduced = reducedAtFinish;
    expect(window.matchMedia(REDUCED).matches).toBe(glass === "system" && reducedAtFinish);
    view.rerender(<LiveSlot timer={{ ...timer, active: null }} hidden={false} onOpen={onOpen} />);
    return animate.mock.calls.flatMap(([frames]) => frames);
  } finally {
    view.unmount();
  }
}

test.each([
  [true, "system"], [true, "always"], [false, "system"], [false, "always"],
] as const)("uses device Reduce Motion=%s for the timer exit with %s glass", async (reduced, glass) => {
  const frames = await finishSession(reduced, glass);
  if (reduced) expect(frames).toEqual([{ opacity: 1 }, { opacity: 0 }]);
  else expect(frames).toContainEqual(expect.objectContaining({ transform: "scale(1.45)" }));
});

test("uses a device preference enabled after startup with always-moving glass", async () => {
  expect(await finishSession(false, "always", true)).toEqual([{ opacity: 1 }, { opacity: 0 }]);
});

test("uses a device preference disabled after startup with always-moving glass", async () => {
  expect(await finishSession(true, "always", false))
    .toContainEqual(expect.objectContaining({ transform: "scale(1.45)" }));
});
