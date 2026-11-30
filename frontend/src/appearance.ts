export const APPEARANCE_KEY = "bearplans.appearance";
export type Appearance = "system" | "light" | "dark";

export function readAppearance(): Appearance {
  try {
    const value = localStorage.getItem(APPEARANCE_KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch {
    // Private browsing can reject storage. System stays the default.
  }
  return "system";
}

let stopWatching: (() => void) | null = null;

function watchSystem(): void {
  stopWatching?.();
  stopWatching = null;
  if (readAppearance() !== "system" || typeof window.matchMedia !== "function") return;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  if (typeof media.addEventListener !== "function") return;
  const onChange = () => {
    if (readAppearance() === "system") document.documentElement.removeAttribute("data-theme");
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
}

/** Paint the saved choice as soon as the module loads. The index.html script runs even earlier. */
export function installAppearance(): void {
  const choice = readAppearance();
  const root = document.documentElement;
  if (choice === "light" || choice === "dark") root.setAttribute("data-theme", choice);
  else root.removeAttribute("data-theme");
  watchSystem();
}
