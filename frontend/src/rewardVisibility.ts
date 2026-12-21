import { useSyncExternalStore } from "react";

export const REWARD_VISIBILITY_KEY = "bearplans.hideRewards";
const CHANGE_EVENT = "bearplans:hideRewards";
let visitOnly: boolean | null = null;

export function rewardsAreHidden(): boolean {
  if (visitOnly !== null) return visitOnly;
  try { return window.localStorage.getItem(REWARD_VISIBILITY_KEY) === "true"; }
  catch { return false; }
}

/** Presentation only. Storage failure still allows a session-local choice. */
export function setRewardsHidden(hidden: boolean): boolean {
  let saved = true;
  try {
    if (hidden) window.localStorage.setItem(REWARD_VISIBILITY_KEY, "true");
    else window.localStorage.removeItem(REWARD_VISIBILITY_KEY);
    visitOnly = null;
  } catch {
    visitOnly = hidden;
    saved = false;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return saved;
}

function subscribe(onChange: () => void): () => void {
  const changedInAnotherWindow = (event: StorageEvent) => {
    if (event.key !== REWARD_VISIBILITY_KEY && event.key !== null) return;
    try { if (event.storageArea === window.localStorage) onChange(); }
    catch { /* A session-only choice takes precedence when storage is unavailable. */ }
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", changedInAnotherWindow);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", changedInAnotherWindow);
  };
}

export function useRewardsHidden(): boolean {
  return useSyncExternalStore(subscribe, rewardsAreHidden, () => false);
}
