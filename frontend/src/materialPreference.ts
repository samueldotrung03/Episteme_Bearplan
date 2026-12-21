import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-transparency: reduce)";

function query(): MediaQueryList | undefined {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(QUERY) : undefined;
}
function subscribe(notify: () => void): () => void {
  const media = query();
  media?.addEventListener("change", notify);
  return () => media?.removeEventListener("change", notify);
}

/** Follow the OS preference live; do not change the user's saved app preferences. */
export function useReducedTransparency(): boolean {
  return useSyncExternalStore(subscribe, () => query()?.matches ?? false, () => false);
}

/** Supported kit props only. Dark optics otherwise override the top-level tint. */
export const OPAQUE_GLASS = {
  tint: 1,
  blur: 0,
  optics: { refraction: 0, dispersion: 0, mirror: 0, dark: { tint: 1 } },
} as const;
