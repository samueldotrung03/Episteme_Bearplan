import type { OpenTask } from "./api";

/** The open tasks that finishing a project marks done. */
export function OpenTasks({ items }: { items: unknown }) {
  if (!Array.isArray(items) || !items.length) return null;
  return <ul className="open-tasks" aria-label="Tasks to mark done" tabIndex={0}>{(items as OpenTask[]).map((task) => <li key={task.id}>
    <span>{task.title}</span>
    {task.parent_title ? <span className="muted">Subtask of {task.parent_title}</span> : null}
  </li>)}</ul>;
}
