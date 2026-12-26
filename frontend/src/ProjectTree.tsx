import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref, type RefObject } from "react";
import { createPortal } from "react-dom";
import { GlassDialog, GlassDialogContent, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import type { Project, Task } from "./api";
import { OPAQUE_GLASS, useReducedTransparency } from "./materialPreference";
import { errorMessage, formatEstimate, settleFocus } from "./Projects";
import { canMoveTo, hasValidParent, indexTasks, lineage, MAX_TASK_LEVELS, validParents, type TaskIndex } from "./projectTreeMoves";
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
/** Between the last row and the message under it. */
const TOAST_GAP = 12;
const UNDO_WAITS = "Undo works again once the tasks are saved and up to date.";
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
  /** The tasks could not be read again, so a saved move may not show. */
  loadFailed?: boolean;
  onToggle: (task: Task, complete: boolean) => Promise<void>;
  /** Saves a new parent, or none for a main task, and announces `done`. Resolves to the parent the task had. */
  onMove: (task: Task, parentId: string | null, done: string) => Promise<string | null>;
  onAddSubtask: (parent: Task) => void;
  onEditTask: (task: Task) => void;
  onEditProject: () => void;
  onAddTask: (opener: HTMLElement | null) => void;
};

/** A project as nested lists: main tasks, their subtasks, and the subtasks under those. */
export function ProjectTree({ project, tasks, progress, today, locked, loadFailed = false, onToggle, onMove, onAddSubtask, onEditTask, onEditProject, onAddTask }: ProjectTreeProps) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const flip = (id: string) => setClosed((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const index = useMemo(() => indexTasks(tasks), [tasks]);
  const { under } = index;
  const treeId = useId();
  const rowId = (id: string) => `${treeId}-${id}`;
  const menuButton = (id: string) => document.getElementById(rowId(id))?.querySelector<HTMLElement>(".tree-more button") ?? null;
  const [choosing, setChoosing] = useState<Task | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ id: string; message: string } | null>(null);
  const [moved, setMoved] = useState<{ task: Task; previous: string | null } | null>(null);
  /** The task an Undo could not go back under, because it was ticked off since. */
  const [undoBlocked, setUndoBlocked] = useState<string | null>(null);
  /** A saved move whose task takes focus once the tasks show it in its new place. */
  const [landing, setLanding] = useState<{ id: string; parentId: string | null } | null>(null);
  const canMove = !locked && !saving;

  /** Opens everything above a task. */
  const uncover = (parentId: string | null) => setClosed((current) => {
    const next = new Set(current);
    next.delete(project.id);
    if (parentId) for (const task of lineage(index, parentId)) next.delete(task.id);
    return next;
  });

  async function move(task: Task, parentId: string | null, undoing = false) {
    if (!canMove) return;
    setSaving(true);
    setProblem(null);
    setUndoBlocked(null);
    try {
      const previous = await onMove(task, parentId, undoing ? `Moved ${task.title} back.` : "");
      setMoved(undoing ? null : { task, previous });
      uncover(parentId);
      setLanding({ id: task.id, parentId });
    } catch (caught) {
      setProblem({ id: task.id, message: errorMessage(caught) });
      uncover(index.byId.get(task.id)?.parent_id ?? null);
    } finally { setSaving(false); }
  }

  function undo({ task, previous }: { task: Task; previous: string | null }) {
    const parent = previous ? index.byId.get(previous) : undefined;
    // Ticked off by hand once nothing was under it: a subtask would take that tick away.
    // A parent that still has subtasks has no tick of its own to lose.
    if (parent?.completed && !under.has(parent.id)) {
      setMoved(null);
      setUndoBlocked(parent.title);
      settleFocus(() => menuButton(task.id)); // The Undo button that had focus is gone.
      return;
    }
    void move(task, previous, true);
  }

  const landed = landing !== null && tasks.some((task) => task.id === landing.id && task.parent_id === landing.parentId);
  useEffect(() => {
    if (!landing || !(landed || loadFailed)) return;
    const { id } = landing;
    setLanding(null);
    // After a failed read the row may show only much later, when focus should stay where it is.
    if (landed) settleFocus(() => menuButton(id));
  }); // Every render: the row must be there, and landing is cleared once it is.

  // The Undo message comes after the whole tree on the page, so Tab goes to it from the moved row's menu button,
  // and from there on to what follows that button. Entered any other way, Undo keeps the page's own order.
  const treeRef = useRef<HTMLElement | null>(null);
  const { undoRef, tabToUndo, tabFromUndo, leaveUndo } = useUndoTab(treeRef, () => (moved ? menuButton(moved.task.id) : null));

  const toast = moved && index.byId.has(moved.task.id) ? moved : null;
  const toastKey = toast ? `${toast.task.id}-${toast.previous}-${toast.task.revision}` : undoBlocked;
  const toastRegion = useRef<HTMLDivElement | null>(null);
  // The message must not lie over the last row: when that row is in view, scroll it clear, into the room .has-toast makes.
  useLayoutEffect(() => {
    const message = toastKey === null ? null : toastRegion.current?.firstElementChild;
    const last = [...treeRef.current?.querySelectorAll(".tree-row") ?? []].at(-1)?.getBoundingClientRect();
    if (!message || !last || last.top >= window.innerHeight) return;
    const covered = last.bottom - message.getBoundingClientRect().top;
    if (covered > 0) window.scrollBy({ top: covered + TOAST_GAP });
  }, [toastKey, landing]); // And again once the moved row is in its new place.

  const { drag, startDrag, cardRef } = useTreeDrag((id, over) => canMoveTo(index, id, over === project.id ? null : over),
    (id, over) => {
      const task = index.byId.get(id);
      if (task) void move(task, over === project.id ? null : over);
    });

  if (tasks.length === 0) return <section className="panel project-tree tree-empty">
    <p>No tasks yet</p>
    <TintedButton tone="surface" aria-haspopup="dialog" onClick={(event) => onAddTask(event.currentTarget)}>Add task</TintedButton>
  </section>;

  /** What the lowest-level tasks add up to, or null when none of them has an estimate. */
  const lowestMinutes = (task: Task): number | null => {
    const children = under.get(task.id);
    if (!children) return task.estimate_minutes;
    return children.map(lowestMinutes).reduce((sum, value) => (value === null ? sum : (sum ?? 0) + value), null);
  };
  /** The time a row shows. A parent's own estimate counts only while nothing under it has one. */
  const minutes = (task: Task): number | null => lowestMinutes(task) ?? task.estimate_minutes;
  const mainTasks = under.get(null) ?? [];
  const lastDue = tasks.reduce<string | null>((last, task) => task.deadline && (!last || task.deadline > last) ? task.deadline : last, null);

  function item(task: Task, level: number, place: number): ReactNode {
    const children = under.get(task.id) ?? [];
    const open = !closed.has(task.id);
    // The project is the tree's first level, so a main task is on its second.
    const actions = [
      { label: "Edit", onSelect: () => onEditTask(task) },
      ...(level - 1 < MAX_TASK_LEVELS ? [{ label: "Add subtask", onSelect: () => onAddSubtask(task) }] : []),
      ...(canMove && hasValidParent(index, task.id) ? [{ label: "Make subtask of…", onSelect: () => setChoosing(task) }] : []),
      ...(canMove && task.parent_id ? [{ label: "Make main task", onSelect: () => void move(task, null) }] : []),
    ];
    return <li key={task.id} aria-level={level}>
      <TreeRow
        id={rowId(task.id)} dropId={task.id} title={task.title} level={level} today={today} locked={locked}
        mark={level === 2 ? markAt(place) : undefined}
        due={task.deadline} estimate={minutes(task)}
        progress={children.length ? { completed: children.filter((child) => child.completed).length, total: children.length } : null}
        completed={task.completed}
        disclosure={children.length ? { open, label: `Subtasks of ${task.title}`, onFlip: () => flip(task.id) } : null}
        onToggle={(complete) => { setProblem(null); return onToggle(task, complete); }}
        problem={problem?.id === task.id ? problem.message : null}
        dragged={drag?.id === task.id} dropLabel={drag?.over === task.id ? `Make subtask of ${task.title}` : null} refused={drag?.refused === task.id}
        onPointerDown={canMove ? (event) => startDrag(event, task.id) : undefined}
        actions={actions}
      />
      {children.length && open ? <ul aria-label={`Subtasks of ${task.title}`}>{children.map((child, childPlace) => item(child, level + 1, childPlace))}</ul> : null}
    </li>;
  }

  const open = !closed.has(project.id);
  const draggedTask = drag ? index.byId.get(drag.id) : undefined;
  const className = ["panel project-tree", drag && "is-dragging", toastKey !== null && "has-toast"].filter(Boolean).join(" ");
  return <><section ref={treeRef} className={className} aria-label={`Tree of ${project.name}`} onKeyDown={tabToUndo}>
    {/* Each row says these words itself, so a screen reader does not need the headings. */}
    <div className="tree-head" aria-hidden="true"><span>Task</span><span>Progress</span><span>Due</span><span>Time</span></div>
    <ul aria-label={project.name}>
      <li aria-level={1}>
        <TreeRow
          id={rowId(project.id)} dropId={project.id} title={project.name} level={1} today={today} locked={locked} due={lastDue} dueLabel="Last due date"
          estimate={mainTasks.reduce((sum, task) => sum + (minutes(task) ?? 0), 0)} progress={progress} completed={false}
          disclosure={{ open, label: `Tasks in ${project.name}`, onFlip: () => flip(project.id) }}
          dropLabel={drag?.over === project.id ? "Make main task" : null} refused={drag?.refused === project.id}
          actions={[{ label: "Edit project", onSelect: onEditProject }]}
        />
        {open ? <ul aria-label={`Tasks in ${project.name}`}>{mainTasks.map((task, place) => item(task, 2, place))}</ul> : null}
      </li>
    </ul>
  </section>
    {/* Always here, so a screen reader hears the message arrive. */}
    <div ref={toastRegion} className="tree-toast-region" role="status">
      {toast ? <MoveToast key={toastKey} title={toast.task.title} disabled={!canMove} undoRef={undoRef}
        onUndo={() => undo(toast)} onExpire={() => setMoved(null)} onKeyDown={tabFromUndo} onLeave={leaveUndo} />
        : undoBlocked !== null ? <UndoBlockedToast title={undoBlocked} onExpire={() => setUndoBlocked(null)} /> : null}
    </div>
    <ParentDialog task={choosing} index={index} disabled={!canMove} onClose={() => setChoosing(null)} finalFocus={menuButton}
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
 * Drags a row with the pointer. `over` is the row under it when a drop there is allowed, `refused` when it is not.
 * The rows' ids are in data-drop-id, inside the element that `area` selects. The menu offers the same moves, so the keyboard needs none of this.
 */
export function useTreeDrag(allowed: (id: string, over: string) => boolean, onDrop: (id: string, over: string) => void, area = ".project-tree") {
  const [drag, setDrag] = useState<{ id: string; over: string | null; refused: string | null } | null>(null);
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
    const tree = event.currentTarget.closest(area);
    const from = { x: event.clientX, y: event.clientY };
    let dragging = false;

    const rowUnder = ({ target }: Event): { over: string | null; refused: string | null } => {
      const row = target instanceof Element && tree?.contains(target) ? target.closest<HTMLElement>("[data-drop-id]") : null;
      const under = row?.dataset.dropId ?? null;
      if (under && latest.current.allowed(id, under)) return { over: under, refused: null };
      return { over: null, refused: under === id ? null : under }; // Its own row is where it started.
    };
    const onMove = (moved: PointerEvent) => {
      point.current = { x: moved.clientX, y: moved.clientY };
      if (!dragging && Math.hypot(moved.clientX - from.x, moved.clientY - from.y) < DRAG_THRESHOLD) return;
      dragging = true;
      place();
      const { over, refused } = rowUnder(moved);
      setDrag((current) => (current?.id === id && current.over === over && current.refused === refused ? current : { id, over, refused }));
    };
    const onUp = (released: PointerEvent) => {
      const over = dragging ? rowUnder(released).over : null;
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

/** Tab from the moved task's button to the Undo message, which is after `area` on the page, and on from there to what follows that button. */
export function useUndoTab(area: RefObject<HTMLElement | null>, movedButton: () => HTMLElement | null) {
  const undoRef = useRef<HTMLButtonElement | null>(null);
  const undoAfter = useRef<HTMLElement | null>(null);
  function tabToUndo(event: ReactKeyboardEvent) {
    if (event.key !== "Tab" || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || !undoRef.current) return;
    const button = movedButton();
    if (!button || event.target !== button) return;
    event.preventDefault();
    undoRef.current.focus();
    undoAfter.current = button;
  }
  function tabFromUndo(event: ReactKeyboardEvent) {
    const button = undoAfter.current;
    if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey || !button?.isConnected) return;
    const stops = [...area.current?.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], input:not(:disabled), [tabindex]") ?? []].filter((stop) => stop.tabIndex >= 0);
    const next = event.shiftKey ? button : stops[stops.indexOf(button) + 1];
    if (!next) return; // The moved row is the last: go on to what follows the message.
    event.preventDefault();
    next.focus();
  }
  return { undoRef, tabToUndo, tabFromUndo, leaveUndo: () => { undoAfter.current = null; } };
}

/** Calls `onExpire` after a while, but not while `held`. */
export function useExpiry(held: boolean, onExpire: () => void) {
  const expire = useRef(onExpire);
  useEffect(() => { expire.current = onExpire; });
  useEffect(() => {
    if (held) return;
    const timeout = window.setTimeout(() => expire.current(), UNDO_MS);
    return () => window.clearTimeout(timeout);
  }, [held]);
}

export function UndoBlockedToast({ title, onExpire }: { title: string; onExpire: () => void }) {
  const [hovered, setHovered] = useState(false);
  useExpiry(hovered, onExpire);
  return <div className="tree-toast is-message" onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
    <span>Can’t undo: {title} is now done.</span>
  </div>;
}

/** Says what moved and offers to put it back. It waits while it is hovered or focused. */
export function MoveToast({ title, disabled, undoRef, onUndo, onExpire, onKeyDown, onLeave }: {
  title: string; disabled: boolean; undoRef: Ref<HTMLButtonElement>; onUndo: () => void; onExpire: () => void;
  onKeyDown: (event: ReactKeyboardEvent) => void; onLeave: () => void;
}) {
  const reasonId = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useExpiry(hovered || focused, onExpire);
  return <div className="tree-toast" onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); onLeave(); }}
    onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
    <span>Moved {title}.</span>
    {/* Not `disabled`, which would drop the focus it has. */}
    <button ref={undoRef} type="button" className="button-tertiary" aria-disabled={disabled || undefined} aria-describedby={disabled ? reasonId : undefined}
      title={disabled ? UNDO_WAITS : undefined} onKeyDown={onKeyDown} onClick={() => { if (!disabled) onUndo(); }}><span className="icon icon-undo" aria-hidden="true" />Undo</button>
    {disabled ? <span id={reasonId} hidden>{UNDO_WAITS}</span> : null}
  </div>;
}

/** The tasks a task fits under. Choosing one moves it. */
function ParentDialog({ task, index, disabled, onClose, onChoose, finalFocus }: {
  task: Task | null; index: TaskIndex; disabled: boolean; onClose: () => void;
  onChoose: (task: Task, parent: Task) => void; finalFocus: (id: string) => HTMLElement | null;
}) {
  const reduceTransparency = useReducedTransparency();
  // The pane sinks away over a moment; keep what it showed until it has gone.
  const last = useRef<{ task: Task; parents: Task[] } | null>(null);
  if (task) last.current = { task, parents: validParents(index, task.id) };
  const shown = last.current;
  return <GlassDialog open={Boolean(task)} onOpenChange={(next) => { if (!next) onClose(); }}>
    <GlassDialogContent {...(reduceTransparency ? OPAQUE_GLASS : {})} className="project-dialog" finalFocus={() => (shown ? finalFocus(shown.task.id) : null)}>
      <GlassDialogTitle>Make “{shown?.task.title}” a subtask of</GlassDialogTitle>
      {shown ? <div className="project-dialog-body tree-parents">
        <ul aria-label="Tasks">{shown.parents.map((parent) => {
          const above = parent.parent_id ? index.byId.get(parent.parent_id) : undefined;
          return <li key={parent.id}><button type="button" disabled={disabled} onClick={() => onChoose(shown.task, parent)}>
            <span>{parent.title}</span>{above ? <span className="tree-parent-above"> in {above.title}</span> : null}
          </button></li>;
        })}</ul>
        <TintedButton tone="surface" className={DIALOG_CANCEL} type="button" onClick={onClose}>Cancel</TintedButton>
      </div> : null}
    </GlassDialogContent>
  </GlassDialog>;
}

function TreeRow({ id, dropId, title, level, mark, today, locked, due, dueLabel = "Due", estimate, progress, completed, disclosure, onToggle, problem = null, dragged = false, dropLabel, refused, onPointerDown, actions }: {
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
  /** A task that cannot go here is over the row. */
  refused: boolean;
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

  // Named here rather than by the kit's label, whose hidden text a screen reader would read after the checkbox.
  // PlanCheckbox calls this on every render, so a box it rebuilds after a failed save is named too.
  const nameBox = (node: HTMLSpanElement | null) => node?.querySelector("[role=checkbox]")?.setAttribute("aria-label", title);

  const done = completed && !progress;
  const className = ["tree-row", onPointerDown && "is-draggable", dragged && "is-dragged", dropLabel && "is-drop-target", refused && "is-refused"].filter(Boolean).join(" ");
  return <div id={id} data-drop-id={dropId} className={className} data-level={level} style={{ "--tree-depth": level - 1 } as CSSProperties}
    onContextMenu={menu.onContextMenu} onPointerDown={onPointerDown}>
    <div className="tree-name">
      {disclosure ? <button type="button" className="tree-toggle" aria-expanded={disclosure.open} aria-label={disclosure.label} onClick={disclosure.onFlip}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
      </button> : <span className="tree-check"><PlanCheckbox label="" boxRef={nameBox} checked={completed} disabled={locked && !busy} describedBy={error ? errorId : undefined} onChange={toggle} /></span>}
      {mark ? <span className="tree-mark" data-mark={mark} aria-hidden="true" /> : null}
      {/* The checkbox is already named by the title, so a screen reader would hear it twice. */}
      <span className="tree-title" aria-hidden={disclosure ? undefined : true}>{title}</span>
      {dropLabel ? <span className="tree-drop-label" aria-hidden="true">{dropLabel}</span> : null}
      {refused ? <span className="tree-drop-label is-refusal" aria-hidden="true">Can’t move here</span> : null}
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
