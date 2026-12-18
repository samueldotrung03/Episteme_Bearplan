import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OPAQUE_GLASS, useReducedTransparency } from "./materialPreference";

afterEach(() => vi.restoreAllMocks());

it("follows Reduce Transparency without a reload and removes its listener", () => {
  const listeners = new Set<() => void>();
  const media = { matches: false, addEventListener: vi.fn((_event, cb) => listeners.add(cb)),
    removeEventListener: vi.fn((_event, cb) => listeners.delete(cb)) };
  vi.spyOn(window, "matchMedia").mockReturnValue(media as unknown as MediaQueryList);
  const { result, unmount } = renderHook(useReducedTransparency);
  expect(result.current).toBe(false);
  act(() => { media.matches = true; listeners.forEach(cb => cb()); });
  expect(result.current).toBe(true);
  act(() => { media.matches = false; listeners.forEach(cb => cb()); });
  expect(result.current).toBe(false);
  unmount();
  expect(listeners.size).toBe(0);
});

it("makes both theme tints opaque using supported kit props", () => {
  expect(OPAQUE_GLASS.tint).toBe(1);
  expect(OPAQUE_GLASS.optics.dark.tint).toBe(1);
  expect(OPAQUE_GLASS.optics.refraction).toBe(0);
});
