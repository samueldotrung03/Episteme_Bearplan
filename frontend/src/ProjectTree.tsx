import { useId, useState, type CSSProperties, type ReactNode } from "react";
import type { Project, Task } from "./api";
import { errorMessage, formatEstimate } from "./Projects";
import { RowMenu, useRowMenu } from "./RowMenu";
import { TintedButton } from "./TintedButton";
import { PlanCheckbox } from "./Today";
import { shortDate } from "./WeeklyPlanner";

/** Main tasks take these in turn. Green stays with the forest's trees. */
const MARKS = ["circle", "square", "diamond"] as const;

export type ProjectTreeProps = {
  project: Project;
  /** Depth-first: each task is followed by everything under it. */
  tasks: Task[];
  progress: { completed: number; total: number };
  today?: string;
  /** Another change is being saved, or the tasks could not be read. */
  locked: boolean;
  onToggle: (task: Task, complete: boolean) => Promise<void>;
  onEditTask: (task: Task) => void;
  onEditProject: () => void;
  onAddTask: (opener: HTMLElement | null) => void;
};

/** A project as nested lists: main tasks, their subtasks, and the subtasks under those. */
export function ProjectTree({ project, tasks, progress, today, locked, onToggle, onEditTask, onEditProject, onAddTask }: ProjectTreeProps) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const flip = (id: string) => setClosed((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  if (tasks.length === 0) return <section className="panel project-tree tree-empty">
    <p>No tasks yet</p>
    <TintedButton tone="surface" aria-haspopup="dialog" onClick={(event) => onAddTask(event.currentTarget)}>Add task</TintedButton>
  </section>;

  const under = new Map<string | null, Task[]>();
  for (const task of tasks) under.set(task.parent_id, [...(under.get(task.parent_id) ?? []), task]);
  /** A task's own estimate, or what the tasks under it add up to. */
  const minutes = (task: Task): number => task.estimate_minutes ?? (under.get(task.id) ?? []).reduce((sum, child) => sum + minutes(child), 0);
  const mainTasks = under.get(null) ?? [];
  const lastDue = tasks.reduce<string | null>((last, task) => task.deadline && (!last || task.deadline > last) ? task.deadline : last, null);

  function item(task: Task, level: number, index: number): ReactNode {
    const children = under.get(task.id) ?? [];
    const open = !closed.has(task.id);
    return <li key={task.id} aria-level={level}>
      <TreeRow
        title={task.title} level={level} today={today} locked={locked}
        mark={level === 2 ? MARKS[index % MARKS.length] : undefined}
        due={task.deadline} estimate={task.estimate_minutes}
        progress={children.length ? { completed: children.filter((child) => child.completed).length, total: children.length } : null}
        completed={task.completed}
        disclosure={children.length ? { open, label: `Subtasks of ${task.title}`, onFlip: () => flip(task.id) } : null}
        onToggle={(complete) => onToggle(task, complete)}
        edit={{ label: "Edit", onSelect: () => onEditTask(task) }}
      />
      {children.length && open ? <ul aria-label={`Subtasks of ${task.title}`}>{children.map((child, place) => item(child, level + 1, place))}</ul> : null}
    </li>;
  }

  const open = !closed.has(project.id);
  return <section className="panel project-tree" aria-label={`Tree of ${project.name}`}>
    {/* Each row says these words itself, so a screen reader does not need the headings. */}
    <div className="tree-head" aria-hidden="true"><span>Task</span><span>Progress</span><span>Due</span><span>Time</span></div>
    <ul aria-label={project.name}>
      <li aria-level={1}>
        <TreeRow
          title={project.name} level={1} today={today} locked={locked} due={lastDue} dueLabel="Last due date"
          estimate={mainTasks.reduce((sum, task) => sum + minutes(task), 0)} progress={progress} completed={false}
          disclosure={{ open, label: `Tasks in ${project.name}`, onFlip: () => flip(project.id) }}
          edit={{ label: "Edit project", onSelect: onEditProject }}
        />
        {open ? <ul aria-label={`Tasks in ${project.name}`}>{mainTasks.map((task, index) => item(task, 2, index))}</ul> : null}
      </li>
    </ul>
  </section>;
}

function TreeRow({ title, level, mark, today, locked, due, dueLabel = "Due", estimate, progress, completed, disclosure, onToggle, edit }: {
  title: string; level: number; mark?: (typeof MARKS)[number]; today?: string; locked: boolean;
  due: string | null; dueLabel?: string; estimate: number | null;
  /** Only on a row with rows under it. */
  progress: { completed: number; total: number } | null;
  completed: boolean;
  disclosure: { open: boolean; label: string; onFlip: () => void } | null;
  onToggle?: (complete: boolean) => Promise<void>;
  edit: { label: string; onSelect: () => void };
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const menu = useRowMenu();

  async function toggle(complete: boolean) {
    if (busy || locked || !onToggle) return;
    setBusy(true);
    setError(null);
    try { await onToggle(complete); }
    catch (caught) { setError(errorMessage(caught)); }
    finally { setBusy(false); }
  }

  const done = completed && !progress;
  return <div className={done ? "tree-row is-done" : "tree-row"} data-level={level} style={{ "--tree-depth": level - 1 } as CSSProperties} onContextMenu={menu.onContextMenu}>
    <div className="tree-name">
      {disclosure ? <button type="button" className="tree-toggle" aria-expanded={disclosure.open} aria-label={disclosure.label} onClick={disclosure.onFlip}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
      </button> : <span className="tree-check"><PlanCheckbox label={title} checked={completed} disabled={locked && !busy} describedBy={error ? errorId : undefined} onChange={toggle} /></span>}
      {mark ? <span className="tree-mark" data-mark={mark} aria-hidden="true" /> : null}
      <span className="tree-title">{title}</span>
    </div>
    <div className="tree-progress">
      {progress ? <>
        <span className="tree-bar" aria-hidden="true"><span style={{ width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%` }} /></span>
        <span>{progress.completed} of {progress.total}<span className="visually-hidden"> done</span></span>
      </> : done ? <span className="tree-done">Done</span> : null}
    </div>
    <div className="tree-due">{due ? <><span className="visually-hidden">{dueLabel} </span>{shortDate(due, today)}</> : null}</div>
    <div className="tree-time">{estimate ? <><span className="visually-hidden">Time </span>{formatEstimate(estimate)}</> : null}</div>
    <div className="tree-more"><RowMenu label={`More actions for ${title}`} items={[edit]} open={menu.open} onOpenChange={menu.setOpen} /></div>
    {error ? <p id={errorId} className="error tree-error" role="alert">{error}</p> : null}
  </div>;
}
