const KEY = "bearplans.window";

declare global {
  interface Window {
    /** Set by the desktop shell's preload script; absent in a browser. */
    bearplansShell?: {
      setMini(on: boolean): Promise<boolean>;
      // Absent in an app packaged before these existed: the page updates without repackaging it.
      getOpenAtLogin?(): Promise<OpenAtLogin>;
      setOpenAtLogin?(on: boolean): Promise<OpenAtLoginChange>;
      testNotification?(): Promise<TestNotification>;
    };
  }
}

export type OpenAtLogin = { supported: boolean; on: boolean; reason?: string };
export type OpenAtLoginChange = { ok: boolean; on: boolean; reason?: string };
export type TestNotification = { ok: boolean; reason?: string };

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

export const canOpenAtLogin = () => window.bearplansShell?.getOpenAtLogin !== undefined && window.bearplansShell.setOpenAtLogin !== undefined;

/** Whether the system opens BearPlans at login, read from the system each time. */
export async function getOpenAtLogin(): Promise<OpenAtLogin> {
  const unread = { supported: false, on: false, reason: "BearPlans couldn’t read this setting." };
  return await window.bearplansShell?.getOpenAtLogin?.().catch(() => unread) ?? unread;
}

/** Asks the system for the change. `on` in the answer is the state afterwards, whatever was asked. */
export async function setOpenAtLogin(on: boolean): Promise<OpenAtLoginChange> {
  const failed = { ok: false, on: !on, reason: "BearPlans couldn’t change this setting." };
  return await window.bearplansShell?.setOpenAtLogin?.(on).catch(() => failed) ?? failed;
}

/** Whether this page is in a Mac app that shows notifications. */
export const canNotify = () => window.bearplansShell?.testNotification !== undefined;

/** Asks the shell to show its sample notification now. */
export async function testNotification(): Promise<TestNotification> {
  const failed = { ok: false, reason: "BearPlans couldn’t send a notification." };
  return await window.bearplansShell?.testNotification?.().catch(() => failed) ?? failed;
}
