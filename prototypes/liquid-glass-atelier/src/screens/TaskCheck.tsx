import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import type { Task } from "../data";

const LAPIS = "#1F4FB8";

/**
 * A planned task: the box checks it, the title opens it in the editor.
 * The kit Checkbox keeps its label for screen readers, hidden on screen, so clicking the title
 * does not tick the box.
 */
export function TaskCheck({
  task,
  meta,
  size,
  onComplete,
  onOpen,
}: {
  task: Task;
  meta: string;
  size?: "sm" | "md";
  onComplete: (id: string, done: boolean) => void;
  onOpen: (task: Task) => void;
}) {
  return (
    <div className={`task-check${size === "sm" ? " is-small" : ""}`}>
      <Checkbox size={size} label={task.title} checked={task.done} color={LAPIS} onChange={(checked) => onComplete(task.id, checked)} />
      <button type="button" className="task-open" aria-haspopup="dialog" onClick={() => onOpen(task)}>
        <span className="task-open-title">{task.title}</span>
        <span className="task-open-meta">{meta}</span>
      </button>
    </div>
  );
}
