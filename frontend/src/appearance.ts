import { useSyncExternalStore } from "react";
import { PRIMARY_BRAND_LOGOS, TAB_ICONS } from "./assets/logos";

export const APPEARANCE_KEY = "bearplans.appearance";
export const APPEARANCE_EVENT = "bearplans:appearance";
export type Appearance = "system" | "light" | "dark";
export type ResolvedAppearance = "light" | "dark";

const listeners = new Set<() => void>();

export function readAppearance(): Appearance {
  try {
    const value = localStorage.getItem(APPEARANCE_KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch {
    // Private browsing can reject storage. System stays the default.
  }
  return "system";
}

export function systemPrefersDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** In-app Light/Dark win; System follows the device. */
export function resolvedAppearance(choice: Appearance = readAppearance()): ResolvedAppearance {
  if (choice === "light" || choice === "dark") return choice;
  return systemPrefersDark() ? "dark" : "light";
}

export function brandLogoUrl(theme: ResolvedAppearance = resolvedAppearance()): string {
  return PRIMARY_BRAND_LOGOS[theme];
}

function faviconHref(link: HTMLLinkElement): string {
  return link.getAttribute("href") ?? "";
}

/** Keep one icon link pointed at the tab icon for the effective theme. */
export function syncFavicon(theme: ResolvedAppearance = resolvedAppearance()): void {
  if (typeof document === "undefined") return;
  const href = TAB_ICONS[theme];
  const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]')];
  const keep = links[0];
  if (!keep) {
    const link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/svg+xml";
    link.setAttribute("href", href);
    document.head.appendChild(link);
    return;
  }
  keep.removeAttribute("media");
  keep.type = "image/svg+xml";
  if (faviconHref(keep) !== href) keep.setAttribute("href", href);
  for (const extra of links.slice(1)) extra.remove();
}

function emitAppearance(): void {
  syncFavicon();
  for (const listener of listeners) listener();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(APPEARANCE_EVENT));
}

let stopWatching: (() => void) | null = null;

function watchSystem(): void {
  stopWatching?.();
  stopWatching = null;
  if (typeof window.matchMedia !== "function") return;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  if (typeof media.addEventListener !== "function") return;
  const onChange = () => {
    if (readAppearance() === "system") document.documentElement.removeAttribute("data-theme");
    emitAppearance();
  };
  media.addEventListener("change", onChange);
  stopWatching = () => media.removeEventListener("change", onChange);
}

/** Apply a saved choice. System removes the attribute and listens for the device theme. */
export function applyAppearance(choice: Appearance): void {
  const root = document.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
  try { localStorage.setItem(APPEARANCE_KEY, choice); } catch { /* the attribute still applies for this visit */ }
  watchSystem();
  emitAppearance();
}

function onStoredAppearance(event: StorageEvent) {
  if (event.storageArea === localStorage && (event.key === APPEARANCE_KEY || event.key === null)) installAppearance();
}

/** Apply the persisted preference on launch and when another window changes it. */
export function installAppearance(): void {
  window.addEventListener("storage", onStoredAppearance);
  const choice = readAppearance();
  const root = document.documentElement;
  if (choice === "light" || choice === "dark") root.setAttribute("data-theme", choice);
  else root.removeAttribute("data-theme");
  watchSystem();
  emitAppearance();
}

export function subscribeAppearance(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  watchSystem();
  return () => { listeners.delete(onStoreChange); };
}

/** Live Light/Dark result of the saved choice, including System following the device. */
export function useResolvedAppearance(): ResolvedAppearance {
  return useSyncExternalStore(subscribeAppearance, resolvedAppearance, () => "light");
}
