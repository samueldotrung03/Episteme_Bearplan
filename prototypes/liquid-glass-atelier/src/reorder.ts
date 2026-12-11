import type { KeyboardEvent } from "react";

/** Alt + ↑ / ↓ moves the task row holding focus one place earlier or later. */
export function onReorderKey(event: KeyboardEvent<HTMLElement>, id: string, onReorder: (id: string, direction: -1 | 1) => void) {
  if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
  event.preventDefault();
  onReorder(id, event.key === "ArrowUp" ? -1 : 1);
}
