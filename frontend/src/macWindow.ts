const KEY = "bearplans.window";

declare global {
  interface Window {
    /** Set by the desktop shell's preload script; absent in a browser. */
    bearplansShell?: { setMini(on: boolean): Promise<boolean> };
  }
}

/** The desktop shell opens the app with `?window=mac`. Remember it for this window only (a link or a
 * reload may drop the query) and mark the page, so the top bar makes room for the traffic lights. */
export function installMacWindow(search = window.location.search): void {
  let mac = new URLSearchParams(search).get("window") === "mac";
  try {
    if (mac) sessionStorage.setItem(KEY, "mac");
    else mac = sessionStorage.getItem(KEY) === "mac";
  } catch {
    // Storage can be blocked. The query alone still marks this load.
  }
  if (mac) document.documentElement.dataset.window = "mac";
  else delete document.documentElement.dataset.window;
  // The mini size is not remembered: a reload returns to the full window.
  if (window.bearplansShell) void setMini(false);
}

const listeners = new Set<() => void>();

export function subscribeMini(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const isMini = () => document.documentElement.dataset.mini === "on";

export const canMini = () => document.documentElement.dataset.window === "mac" && window.bearplansShell !== undefined;

/** Asks the shell to resize the window, then switches the page. The page can always return to full. */
export async function setMini(on: boolean): Promise<void> {
  const done = await window.bearplansShell?.setMini(on).catch(() => false);
  const next = on && done === true;
  if (next === isMini()) return;
  if (next) document.documentElement.dataset.mini = "on";
  else delete document.documentElement.dataset.mini;
  listeners.forEach((listener) => listener());
}
