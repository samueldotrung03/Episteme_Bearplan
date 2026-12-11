import type { DragEvent, KeyboardEvent } from "react";

/** Alt + ↑ / ↓ moves the task row holding focus one place earlier or later. */
export function onReorderKey(event: KeyboardEvent<HTMLElement>, id: string, onReorder: (id: string, direction: -1 | 1) => void) {
  if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
  event.preventDefault();
  onReorder(id, event.key === "ArrowUp" ? -1 : 1);
}


/** Where a dragged task lands: a day, and the task it goes before or after (none: the end of that day). */
export type Drop = { id: string; date: string; targetId: string | null; after: boolean };

// The task being dragged. Drag-over events can't read the drag data, so it is kept here.
let dragging: string | null = null;

function clearMarks() {
  document.querySelectorAll(".drop-before, .drop-after, .drop-into").forEach((el) => el.classList.remove("drop-before", "drop-after", "drop-into"));
}

/** Makes a task row draggable with the mouse. Buttons and the box inside it still work as before. */
export function dragSource(id: string) {
  return {
    draggable: true,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      dragging = id;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", id);
      event.currentTarget.classList.add("is-dragging");
    },
    onDragEnd: (event: DragEvent<HTMLElement>) => {
      dragging = null;
      event.currentTarget.classList.remove("is-dragging");
      clearMarks();
    },
  };
}

/** A task row others can be dropped on: above its middle goes before it, below goes after. */
export function dropOnTask(targetId: string, date: string, onDrop: (drop: Drop) => void) {
  const half = (event: DragEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY > box.top + box.height / 2;
  };
  return {
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!dragging || dragging === targetId) return;
      event.preventDefault();
      event.stopPropagation();
      clearMarks();
      event.currentTarget.classList.add(half(event) ? "drop-after" : "drop-before");
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (!dragging || dragging === targetId) return;
      event.preventDefault();
      event.stopPropagation();
      const id = dragging;
      clearMarks();
      onDrop({ id, date, targetId, after: half(event) });
    },
  };
}

/** A whole day: a task dropped on its empty space goes to the end of that day. */
export function dropOnDay(date: string, onDrop: (drop: Drop) => void) {
  return {
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!dragging) return;
      event.preventDefault();
      clearMarks();
      event.currentTarget.classList.add("drop-into");
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.classList.remove("drop-into");
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (!dragging) return;
      event.preventDefault();
      const id = dragging;
      clearMarks();
      onDrop({ id, date, targetId: null, after: true });
    },
  };
}
