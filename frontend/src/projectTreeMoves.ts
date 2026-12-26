import type { Task } from "./api";

/** Main task, subtask, and the subtask under it. */
export const MAX_TASK_LEVELS = 3;

/** Tasks looked up by id and by parent. Build it once each time the tasks change; every question below is then cheap. */
export type TaskIndex = {
  tasks: readonly Task[];
  byId: ReadonlyMap<string, Task>;
  /** The tasks directly under each task, in the order given. Main tasks are under null. */
  under: ReadonlyMap<string | null, readonly Task[]>;
  /** 1 for a main task. */
  level: ReadonlyMap<string, number>;
  /** How many levels a task takes up, itself included. */
  height: ReadonlyMap<string, number>;
};

export function indexTasks(tasks: readonly Task[]): TaskIndex {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const under = new Map<string | null, Task[]>();
  const level = new Map<string, number>();
  const height = new Map<string, number>();
  for (const task of tasks) {
    const siblings = under.get(task.parent_id);
    if (siblings) siblings.push(task);
    else under.set(task.parent_id, [task]);
    const line = lineage({ byId }, task.id);
    level.set(task.id, line.length);
    line.forEach((above, distance) => height.set(above.id, Math.max(height.get(above.id) ?? 1, distance + 1)));
  }
  return { tasks, byId, under, level, height };
}

/** The task itself, then its parent, up to its main task. */
export function lineage({ byId }: Pick<TaskIndex, "byId">, id: string): Task[] {
  const line: Task[] = [];
  for (let at = byId.get(id); at && !line.includes(at); at = at.parent_id === null ? undefined : byId.get(at.parent_id)) line.push(at);
  return line;
}

/**
 * Whether a task can go under a parent, or become a main task when the parent is null. Staying in place is not a move.
 * A completed task takes no subtasks: becoming a parent would clear its completion, and Undo could not bring that back.
 */
export function canMoveTo(index: TaskIndex, id: string, parentId: string | null): boolean {
  const task = index.byId.get(id);
  if (!task || task.parent_id === parentId) return false;
  if (parentId === null) return true;
  const parent = index.byId.get(parentId);
  return parent !== undefined && !parent.completed && parent.project_id === task.project_id
    && (index.level.get(parentId) ?? 1) + (index.height.get(id) ?? 1) <= MAX_TASK_LEVELS
    && !lineage(index, parentId).includes(task);
}

/** Every task that can become this task's parent, in the order given. */
export const validParents = (index: TaskIndex, id: string): Task[] => index.tasks.filter((parent) => canMoveTo(index, id, parent.id));

/** Whether there is any such task. It stops at the first one, so each row can ask. */
export const hasValidParent = (index: TaskIndex, id: string): boolean =>
  (index.height.get(id) ?? 1) < MAX_TASK_LEVELS && index.tasks.some((parent) => canMoveTo(index, id, parent.id));
