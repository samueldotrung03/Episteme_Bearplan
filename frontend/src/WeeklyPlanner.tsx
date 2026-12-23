import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { ApiError, addGoogleEvent, assignTask, getPlanning, movePlacement, orderPlacement, removePlacement, setPlacementTime, setTaskCompletion, type GoogleEvent, type Placement, type Planning, type Project, type SourceMarker, type Task } from "./api";
import { WeekActions, WeekTaskDetails, historicalContext } from "./WeekActions";
import { RowMenu, useRowMenu } from "./RowMenu";
import { ORDER_CONFLICT_MESSAGE, PlanCheckbox, formatPlanned, onNeighborReorderKey, orderedDay, placementOrder, positionBeside, positionForTarget } from "./Today";
import { openBCoursesReview, TaskSourceBadges } from "./BCoursesBadges";
import { GlassButton, GlassLens } from "@/components/liquid-glass";
import { GlassDateReel } from "@/components/liquid-glass/glass-date-reel";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GLASS_ACCENT_PALE } from "./glassTheme";
import { spanStart, visibleDayCount } from "./weekSpan";

const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const dayName = new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: "UTC" });
const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const spanLabel = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const plainDate = (date: string) => new Date(`${date}T00:00:00Z`);
const dayOfMonth = (date: string) => String(plainDate(date).getUTCDate());

const monthLong = new Intl.DateTimeFormat(undefined, { month: "long", timeZone: "UTC" });
/** Atelier week title: "December 7 – 13, 2026", "December 28 – January 3, 2027". */
export function weekRange(start: string, end: string): string {
  const [from, to] = [plainDate(start), plainDate(end)];
  const startPart = `${monthLong.format(from)} ${from.getUTCDate()}`;
  const endPart = from.getUTCMonth() === to.getUTCMonth() ? `${to.getUTCDate()}` : `${monthLong.format(to)} ${to.getUTCDate()}`;
  return `${startPart} – ${endPart}, ${to.getUTCFullYear()}`;
}
export const showDate = (date: string) => fullDate.format(plainDate(date));
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
export const showTime = (time: string) => clock.format(new Date(`1970-01-01T${time}:00Z`));
const showPlanned = (placement: Placement) => showDate(placement.planned_date) + (placement.start_time ? ` at ${showTime(placement.start_time)}` : "");

/** Date-only arithmetic is deliberately independent of the browser timezone/DST. */
export function addDays(date: string, amount: number): string {
  const next = plainDate(date);
  next.setUTCDate(next.getUTCDate() + amount);
  return next.toISOString().slice(0, 10);
}

function message(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}

export function usePlanning() {
  const [plan, setPlan] = useState<Planning | null>(null);
  const [selectedDay, setSelectedDay] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  // Retain the requested destination while it loads or fails. A mutation refresh
  // must not cancel a pending navigation and silently return to the old week.
  const destination = useRef<{ week: string | undefined; chooseToday: boolean }>({ week: undefined, chooseToday: true });

  const load = useCallback(async (target: string | undefined, chooseToday = false) => {
    request.current?.abort();
    destination.current = { week: target, chooseToday };
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    try {
      const loaded = await getPlanning(target, controller.signal);
      if (controller.signal.aborted) return true;
      destination.current = { week: loaded.week_start, chooseToday: false };
      setPlan(loaded);
      setSelectedDay((current) => {
        if (chooseToday || !current) return loaded.today;
        return current >= loaded.week_start && current <= loaded.week_end ? current : loaded.week_start;
      });
      return true;
    } catch (caught) {
      if (!controller.signal.aborted) setError(message(caught));
      return controller.signal.aborted;
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(undefined, true);
    return () => request.current?.abort();
  }, [load]);

  const refresh = useCallback(() => load(destination.current.week, destination.current.chooseToday), [load]);
  const navigate = useCallback((date: string | undefined) => load(date, date === undefined), [load]);
  return { plan, selectedDay, setSelectedDay, loading, error, refresh, navigate };
}

type Run = (work: () => Promise<unknown>, done: string) => Promise<void>;

/** Kept with the task list, so unscheduled work and dates in other weeks remain accessible. */
const monthDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
/** "Dec 23", with the year only when it isn't this year's. */
export const shortDate = (date: string, today?: string) => today && today.slice(0, 4) === date.slice(0, 4) ? monthDay.format(plainDate(date)) : showDate(date);

/** "today", "Wed" within the coming week, otherwise the date; with its start time when it has one. */
function plannedDay({ planned_date: date, start_time: time }: Placement, today: string): string {
  const day = date === today ? "today" : date > today && date < addDays(today, 7) ? weekdayShort.format(plainDate(date)) : shortDate(date, today);
  return time ? `${day} at ${showTime(time)}` : day;
}

const placementsOf = (task: Task, plan: Planning) => plan.placements.filter((placement) => placement.task_id === task.id)
  .sort((a, b) => a.planned_date.localeCompare(b.planned_date));

/** A project row's plan in words: "Planned today", "Planned Wed · Oct 23" or "Not planned". */
export function PlanSummary({ task, plan }: { task: Task; plan: Planning }) {
  const placements = placementsOf(task, plan);
  return <span className="planning-summary" title={placements.length ? placements.map(showPlanned).join(" · ") : undefined}>
    {placements.length ? `Planned ${placements.map((placement) => plannedDay(placement, plan.today)).join(" · ")}` : "Not planned"}
  </span>;
}

/** Forms a row opens from its "…" menu. They take focus when they open; Close gives it back to that menu's button. */
function RowForms({ className, label, onClose, children }: { className: string; label: string; onClose?: () => void; children: ReactNode }) {
  const group = useRef<HTMLDivElement>(null);
  useEffect(() => group.current?.focus(), []);
  return <div ref={group} className={className} role="group" aria-label={label} tabIndex={-1}>
    {children}
    {onClose ? <button type="button" className="text-link" onClick={() => {
      group.current?.closest(".has-row-reveal")?.querySelector<HTMLElement>(".row-menu")?.focus();
      onClose();
    }}>Close</button> : null}
  </div>;
}

/** The planning forms a project row opens from its menu. */
export function TaskPlanning({ task, plan, selectedDay, onRun, onClose }: { task: Task; plan: Planning; selectedDay: string; onRun: Run; onClose?: () => void }) {
  const placements = placementsOf(task, plan);
  return (
    <RowForms className="task-planning" label={`Plan “${task.title}”`} onClose={onClose}>
      {!placements.length && !plan.closed_week ? <AssignForm key={selectedDay} task={task} initialDate={selectedDay || plan.today} onRun={onRun} /> : null}
      {!placements.length && plan.closed_week ? <p className="planning-hint muted">Viewing a closed week. Choose an open week to plan this task.</p> : null}
      {placements.length ? (
        <ul className="placement-list">
          {placements.map((placement) => (
            <li key={placement.id}>
              <p>Planned {showPlanned(placement)}</p>
              <PlacementActions key={`${placement.id}-${placement.planned_date}-${placement.start_time ?? ""}`} task={task} placement={placement} onRun={onRun} />
            </li>
          ))}
        </ul>
      ) : null}
    </RowForms>
  );
}

function AssignForm({ task, initialDate, onRun }: { task: Task; initialDate: string; onRun: Run }) {
  const [date, setDate] = useState(initialDate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  return (
    <form className="planning-form" onSubmit={async (event) => {
      event.preventDefault();
      if (!date || busy) return;
      setBusy(true);
      setError(null);
      try { await onRun(() => assignTask(task.id, date), `Planned “${task.title}” for ${showDate(date)}.`); }
      catch (caught) { setError(message(caught)); }
      finally { setBusy(false); }
    }}>
      <div className="field-row">
        <div className="field">
          <label htmlFor={id}>Planned date for “{task.title}”</label>
          <input id={id} type="date" value={date} required onChange={(event) => setDate(event.target.value)} disabled={busy} />
        </div>
        <button type="submit" disabled={busy || !date}>{busy ? "Saving…" : "Add to day"}</button>
      </div>
      {error ? <p role="alert" className="error">{error}</p> : null}
    </form>
  );
}

function PlacementActions({ task, placement, onRun }: { task: Task; placement: Placement; onRun: Run }) {
  const [date, setDate] = useState(placement.planned_date);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  async function save(work: () => Promise<unknown>, done: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await onRun(work, done); }
    catch (caught) { setError(message(caught)); }
    finally { setBusy(false); }
  }
  return (<>
    <TimeForm task={task} placement={placement} onRun={onRun} />
    <form className="planning-form" onSubmit={(event) => {
      event.preventDefault();
      if (date && date !== placement.planned_date) void save(() => movePlacement(placement.id, date), `Moved “${task.title}” to ${showDate(date)}.`);
    }}>
      <div className="field">
        <label htmlFor={id}>Move “{task.title}” from {showDate(placement.planned_date)} to</label>
        <input id={id} type="date" value={date} required disabled={busy} onChange={(event) => setDate(event.target.value)} />
      </div>
      <div className="form-actions">
        <button type="submit" disabled={busy || !date || date === placement.planned_date}>{busy ? "Saving…" : "Move placement"}</button>
        <button type="button" className="link" disabled={busy} onClick={() => void save(() => removePlacement(placement.id), `Removed “${task.title}” from ${showDate(placement.planned_date)}. Task kept.`)}>Remove from plan</button>
      </div>
      {error ? <p role="alert" className="error">{error}</p> : null}
    </form>
  </>);
}

function TimeForm({ task, placement, onRun }: { task: Task; placement: Placement; onRun: Run }) {
  const saved = placement.start_time ?? "";
  const [time, setTime] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  async function save(value: string | null) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onRun(() => setPlacementTime(placement.id, value), value
        ? `“${task.title}” starts at ${showTime(value)} on ${showDate(placement.planned_date)}. Google Calendar will remind you 30 minutes before.`
        : `Removed the start time from “${task.title}”.`);
    } catch (caught) { setError(message(caught)); }
    finally { setBusy(false); }
  }
  return (
    <form className="planning-form time-form" onSubmit={(event) => { event.preventDefault(); if (time && time !== saved) void save(time); }}>
      <div className="field">
        <label id={id}>Start time on {showDate(placement.planned_date)} (optional)</label>
        {/* A time alone, near and roughly known: the kit's time reel in five-minute steps. */}
        <GlassDateReel mode="time" minuteStep={5} aria-labelledby={id} value={time || null} disabled={busy}
          intro={typeof IntersectionObserver === "function"} onValueChange={(value) => setTime(value ?? "")} />
      </div>
      <div className="form-actions">
        <button type="submit" disabled={busy || !time || time === saved}>{busy ? "Saving…" : "Save time"}</button>
        {saved ? <button type="button" className="link" disabled={busy} onClick={() => { setTime(""); void save(null); }}>Clear time</button> : null}
      </div>
      {error ? <p role="alert" className="error">{error}</p> : null}
    </form>
  );
}

const eventClock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function CalendarEvents({ events, date, onRun, locked }: { events: GoogleEvent[]; date: string; onRun: Run; locked: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!events.length) return null;
  // Closed by default: a busy week has about 28 events (user decision, 2026-11-03).
  // Events use the wood bar, never the calendar's own colour (Atelier event row).
  return <details className="wk-events">
    <summary><span className="icon icon-chevron" aria-hidden="true" />{events.length} {events.length === 1 ? "event" : "events"}</summary>
    <ul aria-label={`Calendar events, ${showDate(date)}`}>
      {events.map((event) => {
        const when = event.all_day ? "All day" : `${eventClock.format(new Date(event.start_at ?? ""))} – ${eventClock.format(new Date(event.end_at ?? event.start_at ?? ""))}`;
        const key = `${event.calendar_id}/${event.event_id}`;
        return <li key={key} className="wk-event">
          <p className="wk-event-title">{event.summary}</p>
          <p className="wk-meta">{when} · {event.calendar_summary}{event.location ? ` · ${event.location}` : ""}</p>
          {event.task_id ? <p className="wk-meta">Added as a task</p>
            : <button type="button" className="text-link" disabled={locked || busy !== null} onClick={async () => {
              setBusy(key);
              setError(null);
              try { await onRun(() => addGoogleEvent(event.account_key, event.calendar_id, event.event_id), `Added “${event.summary}” as a task${event.first_day >= date ? ` planned ${showDate(event.first_day)}` : ""}.`); }
              catch (caught) { setError(message(caught)); }
              finally { setBusy(null); }
            }}>{busy === key ? "Adding…" : "Add as task"}</button>}
        </li>;
      })}
    </ul>
    {error ? <p role="alert" className="error">{error}</p> : null}
  </details>;
}

type DraggedPlacement = { placement: Placement; title: string };
type CardOrder = { earlier: boolean; later: boolean; onEarlier: () => void; onLater: () => void } | null;
type DragControls = {
  start: (event: DragEvent<HTMLElement>, placement: Placement, task: Task) => void;
  end: () => void;
  overCard: (event: DragEvent<HTMLElement>, placement: Placement) => void;
  dropCard: (event: DragEvent<HTMLElement>, placement: Placement) => void;
};

function PlannedCard({ task, placement, context, onRun, locked, onTrack, drag, order, reorderOver, marker }: { task: Task; placement: Placement; context: string; onRun: Run; locked: boolean; onTrack?: (taskId: string) => void; drag: DragControls; order: CardOrder; reorderOver: boolean; marker: SourceMarker | null }) {
  const id = useId();
  const checkboxRef = useRef<HTMLSpanElement>(null);
  const [busy, setBusy] = useState(false);
  const refocusAfterSave = useRef(false);
  useEffect(() => {
    if (busy || !refocusAfterSave.current) return;
    refocusAfterSave.current = false;
    if (document.activeElement === document.body) checkboxRef.current?.querySelector<HTMLElement>("[role=checkbox]")?.focus();
  }, [busy]);
  const [error, setError] = useState<string | null>(null);
  const menu = useRowMenu();
  const [moving, setMoving] = useState(false);
  useEffect(() => { if (task.completed) setMoving(false); }, [task.completed]);
  // The box and title, then one quiet line (time, project, estimate, due date). Its actions are in the
  // menu; the date and time form opens under the card. A completed task keeps only the box and title.
  return (
    <li className={`wk-task${task.completed ? " is-done" : " has-row-reveal"}${reorderOver ? " reorder-over" : ""}`} data-task-id={task.id} data-planned-date={placement.planned_date} tabIndex={-1} onContextMenu={task.completed || busy || locked ? undefined : menu.onContextMenu} onKeyDown={(event) => onNeighborReorderKey(event, order)} onDragStart={(event) => {
      if (!(event.target instanceof Element) || !event.target.closest(".placement-drag-handle")) event.preventDefault();
    }} onDragEnter={(event) => drag.overCard(event, placement)} onDragOver={(event) => drag.overCard(event, placement)} onDrop={(event) => drag.dropCard(event, placement)}>
      <div className="wk-task-title task-check">
        <PlanCheckbox boxRef={checkboxRef} size="sm" label={`${task.title}, planned ${showDate(placement.planned_date)}`} checked={task.completed} disabled={busy || locked} describedBy={[task.completed ? `${id}-context` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined} onChange={async (complete) => {
          const restoreFocus = document.activeElement instanceof Element && Boolean(checkboxRef.current?.contains(document.activeElement));
          setBusy(true);
          setError(null);
          try { await onRun(() => setTaskCompletion(task.id, complete), complete ? "Task marked complete." : "Task reopened."); }
          catch (caught) { setError(message(caught)); }
          finally {
            // Disabled while saving, the checkbox lost focus. Give it back once it is enabled again
            // (an effect above): refocusing in the next frame raced React's re-render.
            refocusAfterSave.current = restoreFocus;
            setBusy(false);
          }
        }} />
        <span className="wk-task-name">{task.title}</span>
      </div>
      <div className="wk-task-head" hidden={task.completed}>
        <span className="placement-drag-handle row-reveal" draggable={!busy && !locked} role="img" aria-label={`Move “${task.title}” from ${showDate(placement.planned_date)}`} title="Drag to another day or place. Move or remove is in the task’s menu." onDragStart={(event) => drag.start(event, placement, task)} onDragEnd={drag.end}>
          <svg width="10" height="16" viewBox="0 0 12 18" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.5" /><circle cx="9" cy="3" r="1.5" /><circle cx="3" cy="9" r="1.5" /><circle cx="9" cy="9" r="1.5" /><circle cx="3" cy="15" r="1.5" /><circle cx="9" cy="15" r="1.5" /></svg>
        </span>
        <p id={`${id}-context`} className="wk-task-context">
          {placement.start_time ? <><span className="wk-task-time">{showTime(placement.start_time)}</span><span aria-hidden="true"> · </span></> : null}
          <span>{context}</span>
          {task.estimate_minutes ? <><span aria-hidden="true"> · </span><span className="wk-nowrap">{task.estimate_minutes} min</span></> : null}
          {task.deadline ? <><span aria-hidden="true"> · </span><span>Due {showDate(task.deadline)}</span></> : null}
        </p>
        {task.completed ? null : <span className="wk-task-menu row-reveal"><RowMenu label={`More actions for ${task.title}, planned ${showDate(placement.planned_date)}`} disabled={busy || locked} open={menu.open} onOpenChange={menu.setOpen} items={[
          ...(onTrack && !task.subtask_count ? [{ label: "Start tracking", onSelect: () => onTrack(task.id) }] : []),
          ...(order ? [
            { label: "Move earlier", onSelect: order.onEarlier, disabled: !order.earlier },
            { label: "Move later", onSelect: order.onLater, disabled: !order.later },
          ] : []),
          { label: moving ? "Close move or remove" : "Move or remove…", onSelect: () => setMoving(!moving), separatorBefore: Boolean(order || onTrack) },
        ]} /></span>}
      </div>
      {marker ? <TaskSourceBadges marker={marker} taskTitle={task.title} onReviewChanges={openBCoursesReview} /> : null}
      {moving && !task.completed ? <RowForms className="wk-move" label={`Move or remove “${task.title}”`} onClose={() => setMoving(false)}>
        <PlacementActions key={`${placement.id}-${placement.planned_date}-${placement.start_time ?? ""}`} task={task} placement={placement} onRun={onRun} />
      </RowForms> : null}
      {error ? <p id={`${id}-error`} role="alert" className="error">{error}</p> : null}
    </li>
  );
}

/** The prototype's head counts for the week: "3 to do · 2 done", or "Closed · 2 of 5 complete". */
export function weekSummary(plan: Planning): string {
  const { completed, total } = weekCounts(plan);
  return plan.closed_week ? `Closed · ${completed} of ${total} complete` : `${total - completed} to do · ${completed} done`;
}

/** The open week's slim bar beside its counts; its name says what the bar shows. A closed week shows its own in the saved note. */
export function WeekProgress({ plan }: { plan: Planning }) {
  if (plan.closed_week) return null;
  const { completed, total } = weekCounts(plan);
  const percent = total ? Math.round(completed / total * 100) : 0;
  return <progress className="wk-progress" aria-label={`Weekly completion: ${completed} of ${total} work items complete (${percent}%).`} value={percent} max={100} />;
}

function weekCounts(plan: Planning) {
  const closed = plan.closed_week;
  if (closed) return { completed: closed.completed, total: closed.total };
  const tasksById = new Map(plan.tasks.map((task) => [task.id, task]));
  const ids = new Set(plan.placements.filter((placement) => placement.planned_date >= plan.week_start && placement.planned_date <= plan.week_end).map((placement) => placement.task_id));
  const leaves = [...ids].map((id) => tasksById.get(id)).filter((task): task is Task => !!task && !task.subtask_count);
  return { completed: leaves.filter((task) => task.completed).length, total: leaves.length };
}

export function WeeklyPlanner({ state, projects, onRun, locked, onTrack, focusFromFeed = null }: { state: ReturnType<typeof usePlanning>; projects: Project[]; onRun: Run; locked: boolean; onTrack?: (taskId: string) => void; focusFromFeed?: { taskId: string; date: string; nonce: number } | null }) {
  const { plan, selectedDay, setSelectedDay, loading, error, navigate, refresh } = state;
  const [dragged, setDragged] = useState<DraggedPlacement | null>(null);
  const draggedRef = useRef<DraggedPlacement | null>(null);
  const [overDay, setOverDay] = useState<string | null>(null);
  const [overPlacement, setOverPlacement] = useState<string | null>(null);
  const [dragBusy, setDragBusy] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const dragBusyRef = useRef(false);
  const [dragError, setDragError] = useState<string | null>(null);
  const endDrag = useCallback(() => {
    draggedRef.current = null;
    setDragged(null);
    setOverDay(null);
    setOverPlacement(null);
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") endDrag(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [endDrag]);
  useEffect(endDrag, [plan?.week_start, Boolean(plan?.closed_week), endDrag]);
  useLayoutEffect(() => {
    if (!focusFromFeed || !plan) return;
    const root = document.querySelector(".weekly-planner");
    if (!root) return;
    const card = root.querySelector<HTMLElement>(`[data-task-id="${focusFromFeed.taskId}"][data-planned-date="${focusFromFeed.date}"]`)
      ?? root.querySelector<HTMLElement>(`[data-task-id="${focusFromFeed.taskId}"]`);
    const column = root.querySelector<HTMLElement>(`.wk-day[data-day="${focusFromFeed.date}"]`);
    const target = card ?? column;
    target?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    if (card) {
      card.classList.add("is-feed-focus");
      const focusable = card.querySelector<HTMLElement>('input[type="checkbox"]') ?? card;
      focusable.focus({ preventScroll: true });
      const timer = window.setTimeout(() => card.classList.remove("is-feed-focus"), 1600);
      return () => window.clearTimeout(timer);
    }
    column?.focus({ preventScroll: true });
  }, [focusFromFeed, plan]);
  const days = plan ? Array.from({ length: 7 }, (_, index) => addDays(plan.week_start, index)) : [];
  // The planner's own width decides how many day columns fit: 7, 5, 3, or one day with a picker.
  const rootRef = useRef<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  const [manualStart, setManualStart] = useState<number | null>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => setWidth(Math.round(root.getBoundingClientRect().width));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setManualStart(null), [plan?.week_start]);
  const dayCount = visibleDayCount(width);
  const selectedIndex = days.indexOf(selectedDay) >= 0 ? days.indexOf(selectedDay) : plan ? Math.max(0, days.indexOf(plan.today)) : 0;
  const firstShown = spanStart(dayCount, selectedIndex, manualStart);
  const shownDays = dayCount === 1 ? days : days.slice(firstShown, firstShown + dayCount);
  const moveSpan = (direction: -1 | 1) => {
    const next = Math.min(7 - dayCount, Math.max(0, firstShown + direction * dayCount));
    setManualStart(next);
    if (selectedIndex < next) setSelectedDay(days[next]);
    else if (selectedIndex >= next + dayCount) setSelectedDay(days[next + dayCount - 1]);
  };
  // Events from the user's followed Google calendars (read-only), sent with the week.
  const events = plan?.calendar_events ?? [];
  const tasksById = new Map(plan?.tasks.map((task) => [task.id, task]) ?? []);
  const projectById = new Map(projects.map((project) => [project.id, project.name]));
  const closed = plan?.closed_week;
  const historicalTasks = new Map(closed?.tasks.map((task) => [task.id, task]) ?? []);
  const visiblePlacements = closed?.placements ?? plan?.placements ?? [];
  const { completed, total } = plan ? weekCounts(plan) : { completed: 0, total: 0 };
  const dragLocked = locked || loading || dragBusy || !!closed;
  const duplicateDay = (date: string, item = draggedRef.current) => !!item && !!plan?.placements.some((placement) => placement.task_id === item.placement.task_id && placement.planned_date === date && placement.id !== item.placement.id);
  const destinationClass = (date: string) => !dragged || dragLocked ? "" : date === dragged.placement.planned_date ? " is-drop-source" : duplicateDay(date) ? ` is-drop-conflict${overDay === date ? " is-drop-over" : ""}` : ` is-drop-ok${overDay === date ? " is-drop-over" : ""}`;
  function dragOver(event: DragEvent<HTMLElement>, date: string) {
    if (!draggedRef.current || dragLocked) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setOverDay(date);
    setOverPlacement(null);
  }
  async function saveOrder(item: DraggedPlacement, position: number) {
    if (!plan || dragLocked || dragBusyRef.current) return;
    const day = orderedDay(plan.placements, item.placement.planned_date);
    if (!day.some((placement) => placement.id === item.placement.id && placement.revision === item.placement.revision)) {
      setDragError(ORDER_CONFLICT_MESSAGE);
      void refresh();
      return;
    }
    const order = placementOrder(day);
    setDragError(null);
    dragBusyRef.current = true;
    setDragBusy(true);
    setSavingOrder(true);
    try {
      // Same-day reorder sends the list the client read. start_time is not part of the request.
      await onRun(() => orderPlacement(item.placement.id, item.placement.planned_date, position, order, order), `Reordered “${item.title}” on ${showDate(item.placement.planned_date)}.`);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "placement_order_conflict") {
        setDragError(ORDER_CONFLICT_MESSAGE);
        void refresh();
      } else {
        setDragError(`${message(caught)} Refresh the weekly plan to check its saved state before retrying.`);
      }
    } finally {
      dragBusyRef.current = false;
      setDragBusy(false);
      setSavingOrder(false);
    }
  }
  async function drop(event: DragEvent<HTMLElement>, date: string) {
    const item = draggedRef.current;
    if (!item) return;
    event.preventDefault();
    endDrag();
    if (dragLocked || dragBusyRef.current || !plan || !days.includes(date) || date === item.placement.planned_date) return;
    if (!plan.placements.some((placement) => placement.id === item.placement.id && placement.task_id === item.placement.task_id && placement.planned_date === item.placement.planned_date)) {
      setDragError("The source placement changed. Refresh the weekly plan before trying again.");
      return;
    }
    if (duplicateDay(date, item)) {
      setDragError(`“${item.title}” is already planned for ${showDate(date)}. Both existing placements are kept. Choose another day.`);
      return;
    }
    setDragError(null);
    dragBusyRef.current = true;
    setDragBusy(true);
    setSavingOrder(false);
    try {
      // A date move appends on the destination day and keeps the placement's start time.
      await onRun(() => movePlacement(item.placement.id, date), `Moved “${item.title}” to ${showDate(date)}.`);
    } catch (caught) {
      setDragError(`${message(caught)} Refresh the weekly plan to check its saved state before retrying.`);
    } finally {
      dragBusyRef.current = false;
      setDragBusy(false);
    }
  }
  const dragControls: DragControls = {
    start: (event, placement, task) => {
      if (dragLocked || task.subtask_count > 0 || dragBusyRef.current) { event.preventDefault(); return; }
      event.dataTransfer.effectAllowed = "move";
      // Keep the source identity in this board, never trust an external drag payload.
      event.dataTransfer.setData("text/plain", task.title);
      const next = { placement, title: task.title };
      draggedRef.current = next;
      setDragged(next);
      setOverPlacement(null);
      // Keep in-flow feedback in place while the native gesture starts; removing
      // it here would move the source card underneath the pointer.
    },
    end: endDrag,
    overCard: (event, placement) => {
      const item = draggedRef.current;
      if (!item || dragLocked || item.placement.planned_date !== placement.planned_date) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      setOverDay(placement.planned_date);
      setOverPlacement(placement.id);
    },
    dropCard: (event, placement) => {
      const item = draggedRef.current;
      if (!item || item.placement.planned_date !== placement.planned_date) return;
      event.preventDefault();
      event.stopPropagation();
      endDrag();
      if (!plan || dragLocked || dragBusyRef.current) return;
      const day = orderedDay(plan.placements, placement.planned_date);
      const position = positionForTarget(day, item.placement.id, placement.id);
      if (position === null) return;
      void saveOrder(item, position);
    },
  };
  const reordering = Boolean(overPlacement && dragged && overPlacement !== dragged.placement.id && overDay === dragged.placement.planned_date);
  const percent = total ? Math.round(completed / total * 100) : 0;
  return (
    <section ref={rootRef} className={`weekly-planner wk${closed ? " weekly-planner-closed" : ""}`} data-days={dayCount} aria-label="Weekly plan" aria-busy={loading}>
      {plan && closed ? <div className="wk-status" role="note">
        <strong className="wk-badge is-closed">Closed week · read-only history</strong>
        <p className="wk-progress-label">At closure: {completed} of {total} work items complete ({percent}%).</p>
        <progress className="wk-progress" aria-label="Completion at week closure" value={percent} max={100} />
        <p className="wk-status-note">Saved {closed.closed_at ? new Date(closed.closed_at).toLocaleString() : "at closure"} · {closed.timezone}. Historical details and completion stay fixed. Current task status is shown separately. The project list edits current tasks.</p>
      </div> : null}
      {plan?.closed_weeks?.length ? <div className="wk-history">
        <GlassSelect label="Closed-week history" className="wk-history-select" placeholder="Choose a closed week"
          value={closed ? plan.week_start : null} disabled={loading || locked}
          onValueChange={(value) => { if (value) void navigate(value); }}
          options={plan.closed_weeks.map((week) => ({ value: week.week_start, label: `${showDate(week.week_start)} – ${showDate(week.week_end)} · ${week.completed}/${week.total} complete` }))} />
      </div> : null}
      {dragged ? <p className="drag-indicator wk-drag-note" role="status"><strong>{reordering ? "Reorder" : "Move"}</strong> “{dragged.title}”{reordering ? ` · ${showDate(dragged.placement.planned_date)} · new position` : overDay ? ` · ${showDate(overDay)}` : " · drop on a highlighted day"}{!reordering && overDay === dragged.placement.planned_date ? " · same day: no change" : !reordering && overDay && duplicateDay(overDay) ? " · already planned here; choose another day" : ""}</p> : null}
      {dragBusy ? <p className="wk-saving" role="status">{savingOrder ? "Saving order…" : "Saving planned date…"}</p> : null}
      {dragError ? <p role="alert" className="error-line panel wk-alert"><span>{dragError}</span> <button type="button" className="text-link" disabled={loading || dragBusy} onClick={() => void refresh()}>Refresh weekly plan</button></p> : null}
      {error ? <p role="alert" className="error-line panel wk-alert"><span>{error}</span> <GlassButton material="tinted" className={GLASS_ACCENT_PALE} onClick={() => void refresh()}>Retry weekly plan</GlassButton></p> : null}
      {plan ? (
        <>
          {/* Narrow planner: one day at a time. Day tiles in the role of tabs so the kit's GlassLens travels between them. */}
          <div className="wk-picker relative isolate" role="tablist" aria-label="Selected day" data-glass-host="">
            <GlassLens value={selectedDay} />
            {days.map((date) => {
              const count = visiblePlacements.filter((placement) => placement.planned_date === date && (closed ? historicalTasks.has(placement.task_id) : tasksById.has(placement.task_id))).length;
              return <button key={date} type="button" role="tab" className={`wk-pick${selectedDay === date ? " is-on" : ""}${date === plan.today ? " is-today" : ""} relative${destinationClass(date)}`} onDragOver={(event) => dragOver(event, date)} onDrop={(event) => void drop(event, date)} aria-selected={selectedDay === date} aria-label={`${dayName.format(plainDate(date))}, ${showDate(date)}${date === plan.today ? ", Today" : ""}, ${count} planned ${count === 1 ? "task" : "tasks"}`} onClick={() => setSelectedDay(date)}>
                {selectedDay === date ? <span aria-hidden="true" data-glass-highlight="" className="wk-pick-pill absolute inset-0 [[data-glass-moving]_&]:opacity-0" /> : null}
                <span className="wk-pick-face relative z-20"><span className="wk-pick-weekday">{weekdayShort.format(plainDate(date))}</span><span className="wk-pick-date">{dayOfMonth(date)}</span><span className={`wk-pick-count${count ? "" : " is-zero"}`}>{count}</span>{date === plan.today ? <span className="wk-pick-today">Today</span> : null}</span>
              </button>;
            })}
          </div>
          {dayCount === 3 || dayCount === 5 ? <div className="wk-span" role="group" aria-label="Days shown">
            <GlassButton material="tinted" className={`wk-span-btn ${GLASS_ACCENT_PALE}`} aria-label="Earlier days" disabled={firstShown === 0} onClick={() => moveSpan(-1)}>‹ Earlier</GlassButton>
            <p className="wk-span-label" aria-live="polite">{spanLabel.format(plainDate(shownDays[0]))} – {spanLabel.format(plainDate(shownDays[shownDays.length - 1]))}</p>
            <GlassButton material="tinted" className={`wk-span-btn ${GLASS_ACCENT_PALE}`} aria-label="Later days" disabled={firstShown + dayCount >= 7} onClick={() => moveSpan(1)}>Later ›</GlassButton>
          </div> : null}
          <div className="wk-board">
            {days.map((date) => {
              const placements = visiblePlacements.filter((placement) => placement.planned_date === date);
              const dayTasks = placements.map((placement) => closed ? historicalTasks.get(placement.task_id) : tasksById.get(placement.task_id)).filter((task): task is Task => !!task);
              const dayMinutes = dayTasks.reduce((sum, task) => sum + (task.estimate_minutes ?? 0), 0);
              // Deadlines first, kept apart from the work planned for the day (prototype "Due" list).
              const due = closed ? [] : plan.tasks.filter((task) => task.deadline === date && !task.completed);
              const allDone = !closed && dayTasks.length > 0 && dayTasks.every((task) => task.completed);
              const isToday = date === plan.today;
              return (
                <section key={date} className={`wk-day${shownDays.includes(date) ? "" : " is-off"}${selectedDay === date ? " is-selected" : ""}${isToday ? " is-today" : ""}${destinationClass(date)}`} data-day={date} tabIndex={-1} onDragOver={(event) => dragOver(event, date)} onDrop={(event) => void drop(event, date)} aria-label={`${dayName.format(plainDate(date))}, ${showDate(date)}`}>
                  <h3 className="wk-day-head">
                    <button type="button" className="wk-day-label" aria-pressed={selectedDay === date} aria-label={`${dayName.format(plainDate(date))}, ${showDate(date)}${isToday ? ", Today" : ""}`} onClick={() => setSelectedDay(date)}>
                      {weekdayShort.format(plainDate(date))} <span className="wk-day-num">{dayOfMonth(date)}</span>
                    </button>
                    {isToday ? <span className="wk-today-pill" aria-hidden="true">Today</span> : null}
                  </h3>
                  {dayTasks.length ? <p className="wk-day-load">{dayTasks.length} · {formatPlanned(dayMinutes)}</p> : null}
                  {due.length ? <ul className="wk-due" aria-label="Due this day">
                    {due.map((task) => <li key={task.id}><span className="wk-due-label">Due</span> {task.title}</li>)}
                  </ul> : null}
                  <CalendarEvents events={events.filter((event) => event.first_day <= date && event.last_day >= date)} date={date} onRun={onRun} locked={locked || loading} />
                  {placements.length ? (
                    <ul className="list wk-list">
                      {placements.map((placement) => {
                        if (closed) {
                          const historical = historicalTasks.get(placement.task_id);
                          const current = tasksById.get(placement.task_id);
                          if (!historical) return null;
                          return <li key={placement.id} className={`wk-task wk-history-task${historical.completed ? " is-done" : ""}`}>
                            <WeekTaskDetails task={historical} context={historicalContext(historical)} />
                            <p className="wk-history-status">At closure: {historical.completed ? "Complete" : "Unfinished"}</p>
                            <p className="wk-meta">Current task: {current ? current.completed ? "Complete" : "Unfinished" : "No longer available"}</p>
                          </li>;
                        }
                        const task = tasksById.get(placement.task_id);
                        if (!task) return null;
                        const parent = task.parent_id ? tasksById.get(task.parent_id) : null;
                        const context = [projectById.get(task.project_id) ?? "Project", parent?.title].filter(Boolean).join(" / ");
                        const dayOrder = orderedDay(plan.placements, date);
                        const index = dayOrder.findIndex((item) => item.id === placement.id);
                        const visibleIds = dayOrder.map((item) => item.id);
                        const cardOrder = !task.completed && dayOrder.length > 1 ? {
                          earlier: index > 0,
                          later: index >= 0 && index < dayOrder.length - 1,
                          onEarlier: () => {
                            const position = positionBeside(dayOrder, placement.id, -1, visibleIds);
                            if (position !== null) void saveOrder({ placement, title: task.title }, position);
                          },
                          onLater: () => {
                            const position = positionBeside(dayOrder, placement.id, 1, visibleIds);
                            if (position !== null) void saveOrder({ placement, title: task.title }, position);
                          },
                        } : null;
                        return <PlannedCard key={placement.id} task={task} placement={placement} context={context} onRun={onRun} locked={locked || loading || dragBusy} onTrack={onTrack} drag={dragControls} order={cardOrder} reorderOver={overPlacement === placement.id && dragged?.placement.id !== placement.id} marker={plan.source_markers?.[task.id] ?? null} />;
                      })}
                    </ul>
                  ) : <p className="wk-empty">Nothing planned</p>}
                  {allDone ? <p className="note wk-day-note">all done</p> : null}
                </section>
              );
            })}
          </div>
        </>
      ) : null}
      {plan ? <div className="wk-footer"><WeekActions key={plan.week_start} plan={plan} onRun={onRun} locked={locked || loading} /></div> : null}
      {plan ? <p className="wk-zone">Today is {showDate(plan.today)} · {plan.timezone}</p> : null}
    </section>
  );
}
