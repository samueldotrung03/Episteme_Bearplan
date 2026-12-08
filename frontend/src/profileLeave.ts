/** Leave guard for unsaved profile edits.

When the profile is clean, or no editor is mounted, the action runs immediately
so existing navigation stays synchronous. When it is dirty, the editor opens a
confirmation and runs the action only after the person chooses to leave.
*/

let dirty = false;
let handler: (() => void) | null = null;
let pending: (() => void) | null = null;

export function setProfileDirty(value: boolean): void {
  dirty = value;
}

export function isProfileDirty(): boolean {
  return dirty;
}

export function onProfileLeaveRequest(next: () => void): () => void {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

export function guardProfileLeave(action: () => void): void {
  if (!dirty || !handler) {
    action();
    return;
  }
  pending = action;
  handler();
}

export function allowProfileLeave(): void {
  const action = pending;
  pending = null;
  dirty = false;
  action?.();
}

export function cancelProfileLeave(): void {
  pending = null;
}
