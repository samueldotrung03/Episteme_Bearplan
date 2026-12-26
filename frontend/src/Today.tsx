import { useCallback, useEffect, useLayoutEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type Ref } from "react";
import { ApiError, assignTask, orderPlacement, setTaskCompletion, type EarlierUnfinishedTask, type GoogleEvent, type Placement, type Planning, type Project, type SourceMarker, type Task } from "./api";
import { openBCoursesReview, TaskSourceBadges } from "./BCoursesBadges";
import { DailyStreak } from "./DailyStreak";
import "./atelier-plan-order.css";
import { OPEN_DIALOG } from "./openDialog";
import { RowMenu, useRowMenu } from "./RowMenu";
import { GlassButton } from "@/components/liquid-glass";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { GLASS_ACCENT, GLASS_ACCENT_PALE } from "./glassTheme";

const weekdayLabel = new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: "UTC" });
const monthDayLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const eventClock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

type Props = {
  plan: Planning | null;
  projects: Project[];
  loading: boolean;
  error: string | null;
  locked: boolean;
  visible: boolean;
  lastSessionId: string | null;
  /** The task with a running or paused countdown, and its time left ("12:04"). */
  activeSession?: { taskId: string; remaining: string; paused: boolean } | null;
  onRun: (work: () => Promise<unknown>, done: string) => Promise<void>;
  onTrack: (taskId: string) => void;
  onRetry: () => void;
  /** Keyboard shortcuts N, W and P. Omitted handlers leave the key unused. */
  onAddTask?: () => void;
  onShowWeek?: () => void;
  onShowProjects?: () => void;
};

export function formatPlanned(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}h${rest ? ` ${rest}m` : ""}` : `${rest}m`;
}

/** "3 to do · 1 done · 1h 20m planned" under the Plan › Today heading. */
export function todaySummary(plan: Planning): string {
  const tasks = new Map(plan.tasks.map((task) => [task.id, task]));
  const rows = orderedDay(plan.placements, plan.today).map((placement) => tasks.get(placement.task_id)).filter((task): task is Task => Boolean(task && task.subtask_count === 0));
  const open = rows.filter((task) => !task.completed);
  const planned = open.reduce((sum, task) => sum + (task.estimate_minutes ?? 0), 0);
  return `${open.length} to do · ${rows.length - open.length} done${planned ? ` · ${formatPlanned(planned)} planned` : ""}`;
}

/** Planning already returns each day in saved position order. */
export function orderedDay(placements: Placement[], date: string): Placement[] {
  return placements.filter((placement) => placement.planned_date === date);
}

export function placementOrder(day: Placement[]): { id: string; revision: number }[] {
  return day.map((placement) => ({ id: placement.id, revision: placement.revision }));
}

/** Insertion index after the moved row is removed. It takes the target row's current slot. */
export function positionForTarget(day: Placement[], movedId: string, targetId: string): number | null {
  const ids = day.map((placement) => placement.id);
  const source = ids.indexOf(movedId);
  const target = ids.indexOf(targetId);
  if (source < 0 || target < 0 || source === target) return null;
  return target;
}

/** "Project · 14:00 · 30 min", each part its own text so it can be found and read on its own. */
function MetaLine({ parts }: { parts: (string | null | undefined)[] }) {
  const shown = parts.filter((part): part is string => Boolean(part));
  if (!shown.length) return null;
  return <div className="row-meta">{shown.map((part, index) => <span key={index}>{index ? <span aria-hidden="true"> · </span> : null}<span>{part}</span></span>)}</div>;
}

/** The prototype's glass checkbox. The kit keeps its label for screen readers (hidden on screen), and
 * the id is the kit's own, so callers find the control by role inside their row. The kit box flips as
 * soon as it is pressed; when the save fails and `checked` stays as it was, the box is rebuilt to match. */
export function PlanCheckbox({ label, checked, disabled, size = "md", onChange, boxRef, describedBy }: { label: string; checked: boolean; disabled?: boolean; size?: "sm" | "md"; onChange: (checked: boolean) => void | Promise<unknown>; boxRef?: Ref<HTMLSpanElement>; describedBy?: string }) {
  const [rebuilt, setRebuilt] = useState(0);
  const current = useRef(checked);
  current.current = checked;
  const wrapper = useRef<HTMLSpanElement | null>(null);
  const refocus = useRef(false);
  // The kit checkbox has no description prop that stays out of sight, so the accessible description
  // (a failure message, a task's context) is attached to its box here, and again whenever it is rebuilt.
  useLayoutEffect(() => {
    const box = wrapper.current?.querySelector<HTMLElement>("[role=checkbox]");
    if (!box) return;
    if (refocus.current) { refocus.current = false; box.focus(); }
    if (describedBy) box.setAttribute("aria-describedby", describedBy);
    else box.removeAttribute("aria-describedby");
  }, [describedBy, rebuilt]);
  return <span ref={(node) => {
    wrapper.current = node;
    if (typeof boxRef === "function") boxRef(node);
    else if (boxRef) (boxRef as { current: HTMLSpanElement | null }).current = node;
  }} className={`plan-check${size === "sm" ? " is-small" : ""}`}>
    <Checkbox key={rebuilt} label={label} checked={checked} disabled={disabled} size={size} color="#1F4FB8" onChange={(next) => {
      void Promise.resolve(onChange(next)).finally(() => window.setTimeout(() => {
        if (current.current === next) return;
        // Rebuilding the box (it kept the unsaved state) must not drop the focus it had.
        refocus.current = !document.activeElement || document.activeElement === document.body || Boolean(wrapper.current?.contains(document.activeElement));
        setRebuilt((value) => value + 1);
      }, 0));
    }} />
  </span>;
}

type NeighborOrder = { earlier: boolean; later: boolean; onEarlier: () => void; onLater: () => void };

function reorderField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "SELECT") return true;
  if (target instanceof HTMLInputElement) return !["checkbox", "radio", "button", "submit", "reset"].includes(target.type);
  return false;
}

/** Alt+ArrowUp / Alt+ArrowDown steps a focused open card the same way Earlier / Later do. */
export function onNeighborReorderKey(event: ReactKeyboardEvent<HTMLElement>, order: NeighborOrder | null) {
  if (!order || event.repeat || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
  if (reorderField(event.target)) return;
  // The row's open menu is drawn elsewhere on the page, but its keys still reach the row through React.
  // Focus stays on the "…" button for a moment after its menu opens, so an open menu's button counts as the menu.
  if (event.target instanceof Element && event.target.closest("[role='menu'], [aria-haspopup='menu'][aria-expanded='true']")) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === "ArrowUp") {
    if (order.earlier) order.onEarlier();
  } else if (order.later) order.onLater();
}

/** Move one step among the visible rows, measured in the full day order. */
export function positionBeside(day: Placement[], movedId: string, direction: -1 | 1, visibleIds: string[]): number | null {
  const visible = day.map((placement) => placement.id).filter((id) => visibleIds.includes(id));
  const index = visible.indexOf(movedId);
  const targetId = visible[index + direction];
  if (index < 0 || !targetId) return null;
  return positionForTarget(day, movedId, targetId);
}

export const ORDER_CONFLICT_MESSAGE = "This day's plan changed, so nothing was moved. The plan was refreshed. Try the move again.";

function Grip() {
  return <svg width="12" height="18" viewBox="0 0 12 18" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.5" /><circle cx="9" cy="3" r="1.5" /><circle cx="3" cy="9" r="1.5" /><circle cx="9" cy="9" r="1.5" /><circle cx="3" cy="15" r="1.5" /><circle cx="9" cy="15" r="1.5" /></svg>;
}

function eventTime(event: GoogleEvent): string {
  if (event.all_day || !event.start_at) return "All day";
  return `${eventClock.format(new Date(event.start_at))} – ${eventClock.format(new Date(event.end_at ?? event.start_at))}`;
}

type RowOrder = {
  canEarlier: boolean;
  canLater: boolean;
  busy: boolean;
  over: boolean;
  onEarlier: () => void;
  onLater: () => void;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
};

type RowProps = {
  task: Task;
  context: string;
  startTime: string | null;
  focused: boolean;
  locked: boolean;
  order: RowOrder | null;
  marker: SourceMarker | null;
  onFocusRow: () => void;
  onRun: Props["onRun"];
  onTrack: Props["onTrack"];
  onSaved: (id: string, complete: boolean) => void;
  session: { remaining: string; paused: boolean } | null;
};

function TodayRow({ task, context, startTime, focused, locked, order, marker, session, onFocusRow, onRun, onTrack, onSaved }: RowProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const menu = useRowMenu();
  const errorId = useId();
  const complete = async (value: boolean) => {
    setBusy(true); setError("");
    try { await onRun(() => setTaskCompletion(task.id, value), value ? "Task marked complete." : "Task reopened."); onSaved(task.id, value); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "Could not save this task. Try again."); }
    finally { setBusy(false); }
  };
  const className = ["row today-row", task.completed ? "is-done" : "has-row-reveal", focused ? "is-focused" : "", order?.over ? "reorder-over" : ""].filter(Boolean).join(" ");
  return <li className={className} data-task-id={task.id} onFocus={onFocusRow} onContextMenu={task.completed || busy || locked ? undefined : menu.onContextMenu}
    onKeyDown={(event) => onNeighborReorderKey(event, order ? { earlier: order.canEarlier, later: order.canLater, onEarlier: order.onEarlier, onLater: order.onLater } : null)}
    onDragStart={(event) => { if (!(event.target instanceof Element) || !event.target.closest(".placement-drag-handle")) event.preventDefault(); }}
    onDragOver={order ? (event) => order.onDragOver(event) : undefined}
    onDrop={order ? (event) => order.onDrop(event) : undefined}>
    {order ? <span className="placement-drag-handle row-reveal" draggable={!order.busy && !locked} role="img" aria-label={`Reorder “${task.title}” in today`} title="Drag to reorder. Move earlier and Move later are in the row’s menu." onDragStart={order.onDragStart} onDragEnd={order.onDragEnd}><Grip /></span> : null}
    <div className="row-main task-check">
      <PlanCheckbox label={`${task.title} — ${context}`} checked={task.completed} disabled={busy || locked} describedBy={error ? errorId : undefined} onChange={(checked) => void complete(checked)} />
      <div className="row-text">
        <div className="row-title">{task.title}</div>
        {marker ? <TaskSourceBadges marker={marker} taskTitle={task.title} onReviewChanges={openBCoursesReview} /> : null}
        {!task.completed ? <MetaLine parts={[context, startTime, task.estimate_minutes ? `${task.estimate_minutes} min` : null]} /> : null}
        {error ? <p id={errorId} role="alert" className="error">{error}</p> : null}
      </div>
    </div>
    {!task.completed ? <div className="row-actions">
      <span className="row-reveal"><RowMenu label={`More actions for ${task.title}`} disabled={busy || locked} open={menu.open} onOpenChange={menu.setOpen} items={[
        { label: session ? "Open timer" : "Start", onSelect: () => onTrack(task.id) },
        ...(order ? [
          { label: "Move earlier", onSelect: order.onEarlier, disabled: order.busy || !order.canEarlier, separatorBefore: true },
          { label: "Move later", onSelect: order.onLater, disabled: order.busy || !order.canLater },
        ] : []),
      ]} /></span>
      {session ? <>
        <span className="row-timer" aria-label={`${session.remaining} left${session.paused ? ", paused" : ""}`}>{session.paused ? "Paused · " : ""}{session.remaining}</span>
        <GlassButton material="tinted" className={`row-start ${GLASS_ACCENT}`} aria-label={`Open the timer for ${task.title}`} onClick={() => onTrack(task.id)}>Open timer</GlassButton>
      </> : <span className={focused ? "row-start-slot" : "row-start-slot row-reveal"}>
        <GlassButton material="tinted" className={`row-start ${focused ? GLASS_ACCENT : GLASS_ACCENT_PALE}`} aria-label={`Start ${task.title}`} disabled={busy || locked} onClick={() => onTrack(task.id)}
          icon={<span className="icon icon-play" aria-hidden="true" />} iconPosition="start"><span className="row-start-label">Start</span></GlassButton>
      </span>}
    </div> : null}
  </li>;
}

/** "from Thursday" within the last six days, otherwise "from Nov 3". */
export function earlierFrom(date: string, today: string): string {
  const days = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000;
  const when = new Date(`${date}T00:00:00Z`);
  return `from ${days >= 1 && days <= 6 ? weekdayLabel.format(when) : monthDayLabel.format(when)}`;
}

function EarlierRow({ task, today, locked, onRun, marker }: { task: EarlierUnfinishedTask; today: string; locked: boolean; onRun: Props["onRun"]; marker: SourceMarker | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const errorId = useId();
  const context = [task.project_name, task.parent_title, earlierFrom(task.last_planned_date, today)].filter(Boolean).join(" · ");
  return <li className="row today-row" data-task-id={task.id}>
    <div className="row-main task-check">
      <PlanCheckbox label={`${task.title} — ${context}`} checked={false} disabled={busy || locked} describedBy={error ? errorId : undefined} onChange={async () => {
        setBusy(true); setError("");
        try { await onRun(() => setTaskCompletion(task.id, true), "Task marked complete."); }
        catch (caught) { setError(caught instanceof ApiError ? caught.message : "Could not save this task. Try again."); }
        finally { setBusy(false); }
      }} />
      <div className="row-text">
        <div className="row-title">{task.title}</div>
        {marker ? <TaskSourceBadges marker={marker} taskTitle={task.title} onReviewChanges={openBCoursesReview} /> : null}
        <MetaLine parts={[context, task.estimate_minutes ? `${task.estimate_minutes} min` : null]} />
        {error ? <p id={errorId} role="alert" className="error">{error}</p> : null}
      </div>
    </div>
  </li>;
}

function EarlierUnfinished({ items, today, locked, onRun, markerFor }: { items: EarlierUnfinishedTask[]; today: string; locked: boolean; onRun: Props["onRun"]; markerFor: (taskId: string) => SourceMarker | null }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const listId = useId();
  if (!items.length) return null;
  const label = items.length === 1 ? "Move to today" : items.length === 2 ? "Move both to today" : `Move all ${items.length} to today`;
  // Adds a placement for today to each task; earlier placements stay as history.
  const moveAll = async () => {
    setBusy(true); setError("");
    try {
      await onRun(async () => { for (const task of items) await assignTask(task.id, today); },
        items.length === 1 ? `Planned “${items[0].title}” for today.` : `Planned ${items.length} earlier tasks for today.`);
    } catch (caught) {
      setError(`${caught instanceof ApiError ? caught.message : "Could not plan these tasks."} Any that were planned now show in today's list.`);
    } finally { setBusy(false); }
  };
  return <section className="panel today-earlier" aria-label="Earlier this week, not done">
    <div className="panel-head">
      <h2><button type="button" className="panel-disclosure" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((value) => !value)}>
        <span className="icon icon-chevron" aria-hidden="true" />Earlier unfinished · {items.length}
      </button></h2>
      <GlassButton material="tinted" className={GLASS_ACCENT_PALE} disabled={busy || locked} onClick={() => void moveAll()}>{busy ? "Planning…" : label}</GlassButton>
    </div>
    {open ? <div id={listId}>
      <ul className="list" aria-label="Earlier unfinished tasks">{items.map((task) => <EarlierRow key={task.id} task={task} today={today} locked={locked} onRun={onRun} marker={markerFor(task.id)} />)}</ul>
    </div> : null}
    {error ? <p role="alert" className="error">{error}</p> : null}
  </section>;
}

/** Text entry keeps every key. A focused checkbox, button or link still lets
 * shortcuts through, except keys it uses itself (Enter, Space). */
function isTyping(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || ["TEXTAREA", "SELECT"].includes(target.tagName)) return true;
  if (target instanceof HTMLInputElement) return !["checkbox", "radio", "button", "submit", "reset"].includes(target.type) || key === " " || key === "Enter";
  if (["BUTTON", "A", "SUMMARY"].includes(target.tagName)) return key === "Enter" || key === " ";
  return false;
}

/** A projection of existing active placements, never a copy of task state. */
export function Today({ plan, projects, loading, error, onRun, onTrack, locked, visible, lastSessionId, activeSession = null, onRetry, onAddTask, onShowWeek, onShowProjects }: Props) {
  const [showCompleted, setShowCompleted] = useState(false);
  const [pendingFocus, setPendingFocus] = useState<{ id: string; complete: boolean } | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [orderBusy, setOrderBusy] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const orderBusyRef = useRef(false);
  const draggedRef = useRef<{ placement: Placement; title: string } | null>(null);
  const disclosureId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const endDrag = useCallback(() => {
    draggedRef.current = null;
    setOverId(null);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") endDrag(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [endDrag]);
  useEffect(endDrag, [plan?.today, endDrag]);
  useEffect(() => {
    if (!pendingFocus || !plan) return;
    const task = plan.tasks.find((item) => item.id === pendingFocus.id);
    if (!task || task.completed !== pendingFocus.complete) return;
    const target = pendingFocus.complete ? document.getElementById(disclosureId) : listRef.current?.querySelector<HTMLElement>(`[data-task-id="${task.id}"] [role="checkbox"]`);
    if (target?.hasAttribute("disabled") || target?.getAttribute("aria-disabled") === "true") return;
    if (target) { target.focus(); setPendingFocus(null); }
  }, [plan, pendingFocus, disclosureId, locked]);

  const tasks = new Map((plan?.tasks ?? []).map((task) => [task.id, task]));
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const todays = orderedDay(plan?.placements ?? [], plan?.today ?? "");
  const startTimes = new Map(todays.map((placement) => [placement.task_id, placement.start_time ?? null]));
  const placementByTask = new Map(todays.map((placement) => [placement.task_id, placement]));
  const rows = todays.map((placement) => tasks.get(placement.task_id)).filter((task): task is Task => Boolean(task && task.subtask_count === 0));
  const incomplete = rows.filter((task) => !task.completed);
  const completed = rows.filter((task) => task.completed);
  const events = (plan?.calendar_events ?? []).filter((event) => plan && event.first_day <= plan.today && event.last_day >= plan.today);
  // The running task leads, as in the prototype; otherwise the chosen row, else the first.
  const focused = incomplete.find((task) => task.id === focusedId) ?? incomplete.find((task) => task.id === activeSession?.taskId) ?? incomplete[0] ?? null;
  const incompletePlacements = incomplete.map((task) => placementByTask.get(task.id)).filter((placement): placement is Placement => Boolean(placement));
  const canReorder = incompletePlacements.length > 1 && !locked;

  async function commitOrder(placement: Placement, title: string, position: number | null) {
    if (!plan || position === null || orderBusyRef.current || locked) return;
    const day = orderedDay(plan.placements, placement.planned_date);
    if (!day.some((item) => item.id === placement.id && item.revision === placement.revision)) {
      setOrderError(ORDER_CONFLICT_MESSAGE);
      onRetry();
      return;
    }
    const order = placementOrder(day);
    orderBusyRef.current = true;
    setOrderBusy(true);
    setOrderError(null);
    try {
      await onRun(() => orderPlacement(placement.id, placement.planned_date, position, order, order), `Reordered “${title}” in today.`);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "placement_order_conflict") {
        setOrderError(ORDER_CONFLICT_MESSAGE);
        onRetry();
      } else {
        setOrderError(`${caught instanceof ApiError ? caught.message : "Could not save this order."} Try the move again.`);
      }
    } finally {
      orderBusyRef.current = false;
      setOrderBusy(false);
    }
  }

  function orderFor(task: Task): RowOrder | null {
    const placement = placementByTask.get(task.id);
    if (!placement || task.completed || incompletePlacements.length < 2) return null;
    const visibleIds = incompletePlacements.map((item) => item.id);
    const index = visibleIds.indexOf(placement.id);
    return {
      canEarlier: index > 0,
      canLater: index >= 0 && index < visibleIds.length - 1,
      busy: orderBusy,
      over: overId === placement.id && overId !== draggedRef.current?.placement.id,
      onEarlier: () => void commitOrder(placement, task.title, positionBeside(todays, placement.id, -1, visibleIds)),
      onLater: () => void commitOrder(placement, task.title, positionBeside(todays, placement.id, 1, visibleIds)),
      onDragStart: (event) => {
        if (!canReorder || orderBusyRef.current) { event.preventDefault(); return; }
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", task.title);
        draggedRef.current = { placement, title: task.title };
        setOverId(null);
      },
      onDragEnd: endDrag,
      onDragOver: (event) => {
        const item = draggedRef.current;
        if (!item || !canReorder || item.placement.planned_date !== placement.planned_date) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOverId(placement.id);
      },
      onDrop: (event) => {
        const item = draggedRef.current;
        event.preventDefault();
        endDrag();
        if (!item || !canReorder || orderBusyRef.current) return;
        void commitOrder(item.placement, item.title, positionForTarget(todays, item.placement.id, placement.id));
      },
    };
  }

  const markerFor = (taskId: string) => plan?.source_markers?.[taskId] ?? null;
  const reorderSelection = (direction: -1 | 1) => {
    if (!focused || locked) return;
    const controls = orderFor(focused);
    if (!controls || controls.busy) return;
    if (direction < 0) {
      if (controls.canEarlier) controls.onEarlier();
    } else if (controls.canLater) controls.onLater();
  };
  // Shortcuts act only while Today is shown, nothing is being typed or pressed,
  // and no dialog is open. Enter/X act on the focused row. Alt+arrows reorder it
  // when focus is not already inside a card (the card handles that key itself).
  const latest = useRef({ focused, incomplete, locked, onTrack, onAddTask, onShowWeek, onShowProjects, reorderSelection });
  latest.current = { focused, incomplete, locked, onTrack, onAddTask, onShowWeek, onShowProjects, reorderSelection };
  useEffect(() => {
    if (!visible) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        if (event.defaultPrevented || event.repeat || document.querySelector(OPEN_DIALOG) || isTyping(event.target, event.key)) return;
        if (event.target instanceof Element && event.target.closest(".today-task, .wk-task")) return;
        event.preventDefault();
        latest.current.reorderSelection(event.key === "ArrowUp" ? -1 : 1);
        return;
      }
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target, event.key)) return;
      if (document.querySelector(OPEN_DIALOG)) return;
      const current = latest.current;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const move = (step: number) => {
        if (!current.incomplete.length) return;
        const index = current.focused ? current.incomplete.indexOf(current.focused) : -1;
        const next = current.incomplete[Math.min(current.incomplete.length - 1, Math.max(0, index + step))];
        setFocusedId(next.id);
        listRef.current?.querySelector<HTMLElement>(`[data-task-id="${next.id}"]`)?.scrollIntoView?.({ block: "nearest" });
      };
      if (key === "ArrowDown" || key === "j") move(1);
      else if (key === "ArrowUp" || key === "k") move(-1);
      else if (key === "Enter" && current.focused && !current.locked) current.onTrack(current.focused.id);
      else if (key === "x" && current.focused && !current.locked) listRef.current?.querySelector<HTMLElement>(`[data-task-id="${current.focused.id}"] [role="checkbox"]`)?.click();
      else if (key === "n" && current.onAddTask) current.onAddTask();
      else if (key === "w" && current.onShowWeek) current.onShowWeek();
      else if (key === "p" && current.onShowProjects) current.onShowProjects();
      else return;
      event.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [visible]);

  const row = (task: Task) => {
    const context = [names.get(task.project_id) ?? "Project", task.parent_id ? tasks.get(task.parent_id)?.title : null].filter(Boolean).join(" / ");
    return <TodayRow key={task.id} task={task} context={context} startTime={startTimes.get(task.id) ?? null} focused={!task.completed && focused?.id === task.id}
      locked={locked} order={orderFor(task)} marker={markerFor(task.id)} session={!task.completed && activeSession?.taskId === task.id ? activeSession : null} onFocusRow={() => setFocusedId(task.id)} onRun={onRun} onTrack={onTrack} onSaved={(id, complete) => setPendingFocus({ id, complete })} />;
  };

  return <section className="today-view" aria-label="Today">
    <div className="columns today-grid">
      <div className="today-side">
        <DailyStreak visible={visible} lastSessionId={lastSessionId} variant="card" />
      </div>
      <div className="today-main">
        {plan ? <section className="panel today-events-panel" aria-labelledby={`${disclosureId}-events`}>
          <h2 id={`${disclosureId}-events`}>Events</h2>
          {events.length ? <ul className="list events" aria-label="Calendar events today">
            {events.map((event) => <li key={`${event.calendar_id}/${event.event_id}`} className="event">
              <span className="event-time">{eventTime(event)}</span>
              <span className="event-title">{event.summary}</span>
            </li>)}
          </ul> : <p className="muted">No events today.</p>}
        </section> : null}
        <section className="panel today-tasks-panel" aria-labelledby={`${disclosureId}-tasks`}>
          <h2 id={`${disclosureId}-tasks`}>Tasks</h2>
          {loading && !plan ? <p className="muted" role="status">Loading today's tasks…</p> : null}
          {error ? <p className="error-line" role="alert"><span>Today's tasks may be out of date. Your saved work is safe.</span> <GlassButton material="tinted" className={GLASS_ACCENT_PALE} onClick={onRetry}>Retry</GlassButton></p> : null}
          {orderBusy ? <p className="order-status muted" role="status">Saving order…</p> : null}
          {orderError ? <p role="alert" className="error">{orderError} <button type="button" className="text-link" onClick={onRetry}>Refresh today's plan</button></p> : null}
          {plan ? <>
            {incomplete.length ? <ul ref={listRef} className="list today-list">{incomplete.map(row)}</ul> : <p className="muted today-empty">No unfinished tasks planned for today.</p>}
            {completed.length ? <div className="today-completed">
              <button id={disclosureId} type="button" className="panel-disclosure" aria-expanded={showCompleted} onClick={() => setShowCompleted((value) => !value)}>
                <span className="icon icon-chevron" aria-hidden="true" />Completed · {completed.length}
              </button>
              {showCompleted ? <ul className="list today-list-completed">{completed.map(row)}</ul> : null}
            </div> : null}
          </> : null}
        </section>
        {plan ? <EarlierUnfinished items={plan.earlier_unfinished ?? []} today={plan.today} locked={locked} onRun={onRun} markerFor={markerFor} /> : null}
      </div>
    </div>
  </section>;
}
