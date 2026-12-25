import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { GlassDialog, GlassDialogContent, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import type { Project, Task } from "./api";
import { OPAQUE_GLASS, useReducedTransparency } from "./materialPreference";
import { errorMessage, formatEstimate, settleFocus } from "./Projects";
import { canMoveTo, lineage, MAX_TASK_LEVELS, validParents } from "./projectTreeMoves";
import { RowMenu, useRowMenu } from "./RowMenu";
import { DIALOG_CANCEL } from "./TaskCaptureForm";
import { TintedButton } from "./TintedButton";
import { PlanCheckbox } from "./Today";
import { shortDate } from "./WeeklyPlanner";

/** Main tasks take these in turn. Green stays with the forest's trees. */
const MARKS = ["circle", "square", "diamond"] as const;
type Mark = (typeof MARKS)[number];

/** A press that moves less than this many pixels is a click. */
const DRAG_THRESHOLD = 6;
const UNDO_MS = 10_000;
/** Pressing these uses them and never starts a drag. */
const ROW_CONTROLS = "button, a, input, label, .tree-check, .tree-more";

export type ProjectTreeProps = {
  project: Project;
  /** Depth-first: each task is followed by everything under it. */
  tasks: Task[];
  progress: { completed: number; total: number };
  today?: string;
  /** Another change is being saved, or the tasks could not be read. */
  locked: boolean;
  onToggle: (task: Task, complete: boolean) => Promise<void>;
  /** Saves a new parent, or none for a main task, and announces `done`. Resolves to the parent the task had. */
  onMove: (task: Task, parentId: string | null, done: string) => Promise<string | null>;
  onAddSubtask: (parent: Task) => void;
  onEditTask: (task: Task) => void;
  onEditProject: () => void;
  onAddTask: (opener: HTMLElement | null) => void;
};

/** A project as nested lists: main tasks, their subtasks, and the subtasks under those. */
export function ProjectTree({ project, tasks, progress, today, locked, onToggle, onMove, onAddSubtask, onEditTask, onEditProject, onAddTask }: ProjectTreeProps) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const flip = (id: string) => setClosed((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const treeId = useId();
  const rowId = (id: string) => `${treeId}-${id}`;
  const menuButton = (id: string) => document.getElementById(rowId(id))?.querySelector<HTMLElement>(".tree-more button") ?? null;
  const [choosing, setChoosing] = useState<Task | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ id: string; message: string } | null>(null);
  const [moved, setMoved] = useState<{ task: Task; previous: string | null } | null>(null);
  /** A saved move whose task takes focus once the tasks show it in its new place. */
  const [landing, setLanding] = useState<{ id: string; parentId: string | null } | null>(null);
  const canMove = !locked && !saving;

  /** Opens everything above a task. */
  const uncover = (parentId: string | null) => setClosed((current) => {
    const next = new Set(current);
    next.delete(project.id);
    if (parentId) for (const task of lineage(tasks, parentId)) next.delete(task.id);
    return next;
  });

  async function move(task: Task, parentId: string | null, undoing = false) {
    if (!canMove) return;
    setSaving(true);
    setProblem(null);
    try {
      const previous = await onMove(task, parentId, undoing ? `Moved ${task.title} back.` : "");
      setMoved(undoing ? null : { task, previous });
      uncover(parentId);
      setLanding({ id: task.id, parentId });
    } catch (caught) {
      setProblem({ id: task.id, message: errorMessage(caught) });
      uncover(tasks.find((item) => item.id === task.id)?.parent_id ?? null);
    } finally { setSaving(false); }
  }

  const landed = landing !== null && tasks.some((task) => task.id === landing.id && task.parent_id === landing.parentId);
  useEffect(() => {
    if (!landing || !landed) return;
    const { id } = landing;
    setLanding(null);
    settleFocus(() => menuButton(id));
  }); // Every render: the row must be there, and landing is cleared once it is.

  const { drag, startDrag, cardRef } = useTreeDrag((id, over) => canMoveTo(tasks, id, over === project.id ? null : over),
    (id, over) => {
      const task = tasks.find((item) => item.id === id);
      if (task) void move(task, over === project.id ? null : over);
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
    // The project is the tree's first level, so a main task is on its second.
    const actions = [
      { label: "Edit", onSelect: () => onEditTask(task) },
      ...(level - 1 < MAX_TASK_LEVELS ? [{ label: "Add subtask", onSelect: () => onAddSubtask(task) }] : []),
      ...(canMove && validParents(tasks, task.id).length ? [{ label: "Make subtask of…", onSelect: () => setChoosing(task) }] : []),
      ...(canMove && task.parent_id ? [{ label: "Make main task", onSelect: () => void move(task, null) }] : []),
    ];
    return <li key={task.id} aria-level={level}>
      <TreeRow
        id={rowId(task.id)} dropId={task.id} title={task.title} level={level} today={today} locked={locked}
        mark={level === 2 ? markAt(index) : undefined}
        due={task.deadline} estimate={task.estimate_minutes}
        progress={children.length ? { completed: children.filter((child) => child.completed).length, total: children.length } : null}
        completed={task.completed}
        disclosure={children.length ? { open, label: `Subtasks of ${task.title}`, onFlip: () => flip(task.id) } : null}
        onToggle={(complete) => { setProblem(null); return onToggle(task, complete); }}
        problem={problem?.id === task.id ? problem.message : null}
        dragged={drag?.id === task.id} dropLabel={drag?.over === task.id ? `Make subtask of ${task.title}` : null}
        onPointerDown={canMove ? (event) => startDrag(event, task.id) : undefined}
        actions={actions}
      />
      {children.length && open ? <ul aria-label={`Subtasks of ${task.title}`}>{children.map((child, place) => item(child, level + 1, place))}</ul> : null}
    </li>;
  }

  const open = !closed.has(project.id);
  const draggedTask = drag ? tasks.find((task) => task.id === drag.id) : undefined;
  return <><section className={drag ? "panel project-tree is-dragging" : "panel project-tree"} aria-label={`Tree of ${project.name}`}>
    {/* Each row says these words itself, so a screen reader does not need the headings. */}
    <div className="tree-head" aria-hidden="true"><span>Task</span><span>Progress</span><span>Due</span><span>Time</span></div>
    <ul aria-label={project.name}>
      <li aria-level={1}>
        <TreeRow
          id={rowId(project.id)} dropId={project.id} title={project.name} level={1} today={today} locked={locked} due={lastDue} dueLabel="Last due date"
          estimate={mainTasks.reduce((sum, task) => sum + minutes(task), 0)} progress={progress} completed={false}
          disclosure={{ open, label: `Tasks in ${project.name}`, onFlip: () => flip(project.id) }}
          dropLabel={drag?.over === project.id ? "Make main task" : null}
          actions={[{ label: "Edit project", onSelect: onEditProject }]}
        />
        {open ? <ul aria-label={`Tasks in ${project.name}`}>{mainTasks.map((task, index) => item(task, 2, index))}</ul> : null}
      </li>
    </ul>
  </section>
    {/* Always here, so a screen reader hears the message arrive. */}
    <div className="tree-toast-region" role="status">
      {moved && tasks.some((task) => task.id === moved.task.id) ? <MoveToast key={`${moved.task.id}-${moved.previous}-${moved.task.revision}`} title={moved.task.title}
        onUndo={() => void move(moved.task, moved.previous, true)} onExpire={() => setMoved(null)} /> : null}
    </div>
    <ParentDialog task={choosing} tasks={tasks} disabled={!canMove} onClose={() => setChoosing(null)} finalFocus={menuButton}
      onChoose={(task, parent) => { setChoosing(null); void move(task, parent.id); }} />
    {/* In the body, because the frosted panel would otherwise hold a fixed element inside itself. */}
    {draggedTask ? createPortal(<div ref={cardRef} className="tree-drag-card" aria-hidden="true">
      {under.has(draggedTask.id) ? null : <span className="tree-drag-box" data-checked={draggedTask.completed || undefined} />}
      {draggedTask.parent_id ? null : <span className="tree-mark" data-mark={markAt(mainTasks.indexOf(draggedTask))} />}
      <span className={draggedTask.parent_id ? undefined : "is-main"}>{draggedTask.title}</span>
    </div>, document.body) : null}
  </>;
}

const markAt = (index: number): Mark => MARKS[index % MARKS.length];

/**
 * Drags a row with the pointer. `over` is the row under it, when a drop there is allowed. The rows' ids are in
 * data-drop-id. The menu offers the same moves, so the keyboard needs none of this.
 */
function useTreeDrag(allowed: (id: string, over: string) => boolean, onDrop: (id: string, over: string) => void) {
  const [drag, setDrag] = useState<{ id: string; over: string | null } | null>(null);
  const card = useRef<HTMLDivElement | null>(null);
  const point = useRef({ x: 0, y: 0 });
  const stop = useRef<(() => void) | null>(null);
  // The listeners outlive a render, and the tasks can change during a drag.
  const latest = useRef({ allowed, onDrop });
  useEffect(() => { latest.current = { allowed, onDrop }; });
  useEffect(() => () => stop.current?.(), []);

  const place = () => { if (card.current) card.current.style.translate = `${point.current.x + 12}px ${point.current.y + 12}px`; };
  const cardRef = (node: HTMLDivElement | null) => { card.current = node; place(); };

  function startDrag(event: ReactPointerEvent<HTMLElement>, id: string) {
    const pressed = event.target as Element;
    // A menu's events reach the row through React although the menu is elsewhere on the page.
    if (event.button !== 0 || event.ctrlKey || !event.currentTarget.contains(pressed) || pressed.closest(ROW_CONTROLS)) return;
    stop.current?.();
    const tree = event.currentTarget.closest(".project-tree");
    const from = { x: event.clientX, y: event.clientY };
    let dragging = false;

    const rowUnder = ({ target }: Event): string | null => {
      const row = target instanceof Element && tree?.contains(target) ? target.closest<HTMLElement>("[data-drop-id]") : null;
      const over = row?.dataset.dropId;
      return over && latest.current.allowed(id, over) ? over : null;
    };
    const onMove = (moved: PointerEvent) => {
      point.current = { x: moved.clientX, y: moved.clientY };
      if (!dragging && Math.hypot(moved.clientX - from.x, moved.clientY - from.y) < DRAG_THRESHOLD) return;
      dragging = true;
      place();
      const over = rowUnder(moved);
      setDrag((current) => (current?.id === id && current.over === over ? current : { id, over }));
    };
    const onUp = (released: PointerEvent) => {
      const over = dragging ? rowUnder(released) : null;
      end();
      if (over) latest.current.onDrop(id, over);
    };
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      if (dragging) { key.preventDefault(); key.stopPropagation(); }
      end();
    };
    const end = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerover", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      window.removeEventListener("keydown", onKey, true);
      stop.current = null;
      setDrag(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerover", onMove); // Scrolling brings another row under a still pointer.
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
    window.addEventListener("keydown", onKey, true);
    stop.current = end;
  }
  return { drag, startDrag, cardRef };
}

/** Says what moved and offers to put it back. It waits while it is hovered or focused. */
function MoveToast({ title, onUndo, onExpire }: { title: string; onUndo: () => void; onExpire: () => void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;
  const expire = useRef(onExpire);
  useEffect(() => { expire.current = onExpire; });
  useEffect(() => {
    if (held) return;
    const timeout = window.setTimeout(() => expire.current(), UNDO_MS);
    return () => window.clearTimeout(timeout);
  }, [held]);
  return <div className="tree-toast" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
    <span>Moved {title}.</span>
    <button type="button" className="button-tertiary" onClick={onUndo}><span className="icon icon-undo" aria-hidden="true" />Undo</button>
  </div>;
}

/** The tasks a task fits under. Choosing one moves it. */
function ParentDialog({ task, tasks, disabled, onClose, onChoose, finalFocus }: {
  task: Task | null; tasks: Task[]; disabled: boolean; onClose: () => void;
  onChoose: (task: Task, parent: Task) => void; finalFocus: (id: string) => HTMLElement | null;
}) {
  const reduceTransparency = useReducedTransparency();
  // The pane sinks away over a moment; keep what it showed until it has gone.
  const last = useRef<{ task: Task; parents: Task[] } | null>(null);
  if (task) last.current = { task, parents: validParents(tasks, task.id) };
  const shown = last.current;
  return <GlassDialog open={Boolean(task)} onOpenChange={(next) => { if (!next) onClose(); }}>
    <GlassDialogContent {...(reduceTransparency ? OPAQUE_GLASS : {})} className="project-dialog" finalFocus={() => (shown ? finalFocus(shown.task.id) : null)}>
      <GlassDialogTitle>Make “{shown?.task.title}” a subtask of</GlassDialogTitle>
      {shown ? <div className="project-dialog-body tree-parents">
        <ul aria-label="Tasks">{shown.parents.map((parent) => {
          const above = tasks.find((item) => item.id === parent.parent_id);
          return <li key={parent.id}><button type="button" disabled={disabled} onClick={() => onChoose(shown.task, parent)}>
            <span>{parent.title}</span>{above ? <span className="tree-parent-above"> in {above.title}</span> : null}
          </button></li>;
        })}</ul>
        <TintedButton tone="surface" className={DIALOG_CANCEL} type="button" onClick={onClose}>Cancel</TintedButton>
      </div> : null}
    </GlassDialogContent>
  </GlassDialog>;
}

function TreeRow({ id, dropId, title, level, mark, today, locked, due, dueLabel = "Due", estimate, progress, completed, disclosure, onToggle, problem = null, dragged = false, dropLabel, onPointerDown, actions }: {
  id: string;
  /** What a drop on this row names: a task, or the project. */
  dropId: string;
  title: string; level: number; mark?: Mark; today?: string; locked: boolean;
  due: string | null; dueLabel?: string; estimate: number | null;
  /** Only on a row with rows under it. */
  progress: { completed: number; total: number } | null;
  completed: boolean;
  disclosure: { open: boolean; label: string; onFlip: () => void } | null;
  onToggle?: (complete: boolean) => Promise<void>;
  /** Why this task could not be moved. */
  problem?: string | null;
  dragged?: boolean;
  /** What letting go here does, while a task that can go here is over the row. */
  dropLabel: string | null;
  onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  actions: { label: string; onSelect: () => void }[];
}) {
  const [busy, setBusy] = useState(false);
  const [toggleError, setError] = useState<string | null>(null);
  const error = toggleError ?? problem;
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
  const className = ["tree-row", done && "is-done", onPointerDown && "is-draggable", dragged && "is-dragged", dropLabel && "is-drop-target"].filter(Boolean).join(" ");
  return <div id={id} data-drop-id={dropId} className={className} data-level={level} style={{ "--tree-depth": level - 1 } as CSSProperties}
    onContextMenu={menu.onContextMenu} onPointerDown={onPointerDown}>
    <div className="tree-name">
      {disclosure ? <button type="button" className="tree-toggle" aria-expanded={disclosure.open} aria-label={disclosure.label} onClick={disclosure.onFlip}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
      </button> : <span className="tree-check"><PlanCheckbox label={title} checked={completed} disabled={locked && !busy} describedBy={error ? errorId : undefined} onChange={toggle} /></span>}
      {mark ? <span className="tree-mark" data-mark={mark} aria-hidden="true" /> : null}
      <span className="tree-title">{title}</span>
      {dropLabel ? <span className="tree-drop-label" aria-hidden="true">{dropLabel}</span> : null}
    </div>
    <div className="tree-progress">
      {progress ? <>
        <span className="tree-bar" aria-hidden="true"><span style={{ width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%` }} /></span>
        <span>{progress.completed} of {progress.total}<span className="visually-hidden"> done</span></span>
      </> : done ? <span className="tree-done">Done</span> : null}
    </div>
    <div className="tree-due">{due ? <><span className="visually-hidden">{dueLabel} </span>{shortDate(due, today)}</> : null}</div>
    <div className="tree-time">{estimate ? <><span className="visually-hidden">Time </span>{formatEstimate(estimate)}</> : null}</div>
    <div className="tree-more"><RowMenu label={`More actions for ${title}`} items={actions} open={menu.open} onOpenChange={menu.setOpen} /></div>
    {error ? <p id={errorId} className="error tree-error" role="alert">{error}</p> : null}
  </div>;
}
