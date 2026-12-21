// Glass motion: "system" follows the device's Reduce Motion setting (the default, and the
// Liquid Glass kit's own rule: it freezes every spring when Reduce Motion is on). "always"
// lets the glass slide and swell even then, for someone who turned Reduce Motion on for
// other reasons and still wants the lens to travel between tabs.
//
// The kit reads `matchMedia('(prefers-reduced-motion: reduce)')` directly (its files are
// copied verbatim and never edited), so "always" answers that one query with "no
// preference". This module must load before the kit: main.tsx imports it first. CSS
// `@media (prefers-reduced-motion)` rules are unaffected. A change takes effect on reload,
// because the kit keeps the query object it got at start-up.

export const GLASS_MOTION_KEY = "bearplans.glassMotion";
export type GlassMotion = "system" | "always";

export function readGlassMotion(): GlassMotion {
  try {
    return localStorage.getItem(GLASS_MOTION_KEY) === "always" ? "always" : "system";
  } catch {
    return "system";
  }
}

export function saveGlassMotion(choice: GlassMotion): void {
  try {
    if (choice === "always") localStorage.setItem(GLASS_MOTION_KEY, "always");
    else localStorage.removeItem(GLASS_MOTION_KEY);
  } catch {
    // Storage refused (private browsing): the choice lasts until reload.
  }
}

// Capture the real query before installing the glass-only override. MediaQueryList
// stays live, so non-glass effects see OS preference changes without a reload.
const systemMotionQuery = typeof window !== "undefined" && typeof window.matchMedia === "function"
  ? window.matchMedia("(prefers-reduced-motion: reduce)")
  : undefined;

export function prefersReducedMotion(): boolean {
  return systemMotionQuery?.matches ?? false;
}

/** Non-glass effects subscribe to the real device preference, not the glass override. */
export function subscribeSystemMotion(listener: () => void): () => void {
  systemMotionQuery?.addEventListener("change", listener);
  return () => systemMotionQuery?.removeEventListener("change", listener);
}

export const systemReducesMotion = prefersReducedMotion();

function noPreference(media: string): MediaQueryList {
  const target = new EventTarget();
  return Object.assign(target, {
    matches: false,
    media,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
  }) as unknown as MediaQueryList;
}

export function installGlassMotion(): void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
  if (readGlassMotion() !== "always") return;
  const original = window.matchMedia.bind(window);
  window.matchMedia = (query: string) =>
    /prefers-reduced-motion\s*:\s*reduce/.test(query) ? noPreference(query) : original(query);
}

installGlassMotion();
