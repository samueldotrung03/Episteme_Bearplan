import type { Task } from "./api";

/** Main task, subtask, and the subtask under it. */
export const MAX_TASK_LEVELS = 3;

/** The task itself, then its parent, up to its main task. */
export function lineage(tasks: readonly Task[], id: string): Task[] {
  const line: Task[] = [];
  for (let at = tasks.find((task) => task.id === id); at && !line.includes(at);) {
    line.push(at);
    const { parent_id: parentId } = at;
    at = tasks.find((task) => task.id === parentId);
  }
  return line;
}

/** 1 for a main task. */
export const taskLevel = (tasks: readonly Task[], id: string): number => lineage(tasks, id).length;

/** How many levels a task takes up, itself included. */
export function subtreeHeight(tasks: readonly Task[], id: string): number {
  const level = taskLevel(tasks, id);
  return Math.max(1, ...tasks.map((task) => lineage(tasks, task.id))
    .filter((line) => line.some((task) => task.id === id)).map((line) => line.length - level + 1));
}

/** Whether a task can go under a parent, or become a main task when the parent is null. Staying in place is not a move. */
export function canMoveTo(tasks: readonly Task[], id: string, parentId: string | null): boolean {
  const task = tasks.find((item) => item.id === id);
  if (!task || task.parent_id === parentId) return false;
  if (parentId === null) return true;
  const line = lineage(tasks, parentId);
  return line.length > 0 && line[0].project_id === task.project_id && !line.some((item) => item.id === id)
    && line.length + subtreeHeight(tasks, id) <= MAX_TASK_LEVELS;
}

/** Every task that can become this task's parent, in the order given. */
export const validParents = (tasks: readonly Task[], id: string): Task[] => tasks.filter((parent) => canMoveTo(tasks, id, parent.id));
