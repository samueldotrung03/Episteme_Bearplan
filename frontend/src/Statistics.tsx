import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ApiError, getPlanning, getStatistics, getStreaks, type Planning, type StatisticsState, type StreakState } from "./api";
import { Corrections, hasPendingCorrection } from "./Corrections";
import { CompactStreak } from "./DailyStreak";
import { savedDuration } from "./savedTime";
import { chartScale, compactDuration, compactMinutes, dayLabel, formatRange, plannedThisWeek, previousMonthAverage, savedOn, sumBetween, weekOf, wholeMinutes } from "./statsModel";
import "./atelier-stats.css";

type Loaded = { stats: StatisticsState; streak: StreakState | null; plan: Planning | null };

function validStreak(value: StreakState): StreakState {
  if (!value || !Array.isArray(value.days) || typeof value.today !== "string" || typeof value.current_streak !== "number"
    || typeof value.threshold_microseconds !== "number" || value.threshold_microseconds <= 0) throw new Error("Invalid streak response");
  return value;
}

export function Statistics({ visible }: { visible: boolean }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [streakError, setStreakError] = useState<string | null>(null);
  const [planError, setPlanError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [sessionsMounted, setSessionsMounted] = useState(false);
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const sessionsButton = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const popoverId = useId();

  const refresh = useCallback(async () => {
    if (!visibleRef.current || document.visibilityState === "hidden") return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const current = ++generation.current;
    const live = () => !controller.signal.aborted && current === generation.current;
    setLoading(true);
    setError(null);
    const [stats, streak, plan] = await Promise.allSettled([
      getStatistics(controller.signal), getStreaks(controller.signal).then(validStreak), getPlanning(undefined, controller.signal)]);
    if (!live()) return;
    if (stats.status === "fulfilled") {
      setLoaded((previous) => ({ stats: stats.value,
        streak: streak.status === "fulfilled" ? streak.value : previous?.streak ?? null,
        plan: plan.status === "fulfilled" ? plan.value : null }));
    } else {
      const caught = stats.reason;
      setError(caught instanceof ApiError && caught.status === 404
        ? "Statistics need the updated local service. Restart BearPlans, then use Retry."
        : `${caught instanceof ApiError ? caught.message : "Could not load statistics."} Your saved sessions are safe.`);
    }
    setStreakError(streak.status === "rejected" ? "Could not load your daily streak." : null);
    setPlanError(plan.status === "rejected");
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!visible) return;
    void refresh();
    const recheck = () => {
      if (document.visibilityState === "hidden") {
        request.current?.abort();
        generation.current += 1;
        setLoading(false);
      } else void refresh();
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
      request.current?.abort();
      generation.current += 1;
    };
  }, [visible, refresh]);

  const closeSessions = useCallback((restoreFocus: boolean) => {
    setSessionsOpen(false);
    if (restoreFocus) sessionsButton.current?.focus();
  }, []);

  // A click outside closes the popover only while no correction is being edited or reviewed.
  useEffect(() => {
    if (!sessionsOpen || !visible) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popover.current?.contains(target) || sessionsButton.current?.contains(target)) return;
      if (popover.current?.querySelector("form, [data-correction-review]")) return;
      closeSessions(false);
    };
    // Escape inside an open correction is handled (and prevented) there first.
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); closeSessions(true); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    popover.current?.focus();
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [sessionsOpen, visible, closeSessions]);

  const openSessions = () => { setSessionsMounted(true); setSessionsOpen(true); };
  const state = loaded?.stats ?? null;
  const week = state ? weekOf(state.today) : null;
  const sessionsDisabled = !state || (state.session_count === 0 && !hasPendingCorrection());

  return <section hidden={!visible} className="atelier-stats" aria-label="Statistics" aria-busy={loading}>
    <header className="atelier-stats-header">
      <h2 className="atelier-stats-title">Stats{week ? <span className="atelier-stats-range">{formatRange(week.start, week.end)}</span> : null}</h2>
      <CompactStreak state={loaded?.streak ?? null} loading={loading && !loaded?.streak} error={streakError} onRefresh={() => void refresh()} />
      <button ref={sessionsButton} type="button" className="button-secondary atelier-stats-sessions-button" aria-expanded={sessionsOpen} aria-controls={popoverId}
        disabled={sessionsDisabled && !sessionsOpen} onClick={() => sessionsOpen ? closeSessions(false) : openSessions()}>
        <span className="icon icon-clock" aria-hidden="true" />Recent sessions</button>
      {sessionsMounted ? <div ref={popover} id={popoverId} className="atelier-stats-popover" role="dialog" aria-label="Recent sessions" tabIndex={-1} hidden={!sessionsOpen}>
        <Corrections visible={visible && sessionsOpen} onApplied={() => void refresh()} onReveal={openSessions} toastVisible={visible} />
      </div> : null}
    </header>

    {loading && !state ? <p role="status" className="atelier-stats-note">Loading statistics…</p> : null}
    {error && !state ? <div className="atelier-stats-card atelier-stats-failure" role="alert">
      <h3>Stats can’t be read right now</h3>
      <p>{error}</p>
      <button type="button" className="button-secondary" disabled={loading} onClick={() => void refresh()}>Retry</button>
    </div> : null}
    {error && state ? <div className="atelier-stats-banner" role="alert">
      <p>{error} Showing the last loaded statistics.</p>
      <button type="button" className="button-secondary" disabled={loading} onClick={() => void refresh()}>Retry</button>
    </div> : null}

    {state && week ? <Report state={state} week={week} streak={loaded?.streak ?? null} plan={planError ? null : loaded?.plan ?? null} /> : null}
  </section>;
}

function Report({ state, week, streak, plan }: { state: StatisticsState; week: ReturnType<typeof weekOf>; streak: StreakState | null; plan: Planning | null }) {
  const saved = savedOn(state);
  const weekTotal = sumBetween(saved, week.start, week.end);
  const lastClosed = state.weeks?.[0] ?? null;
  const planned = plan ? plannedThisWeek(plan) : null;
  return <>
    <div className="atelier-stats-figures">
      <Tile hero label="Focused this week" value={compactDuration(weekTotal)} exact={savedDuration(weekTotal)} />
      <Tile label="Tasks done" value={planned ? String(planned.done) : "—"}
        caption={planned ? `of ${planned.planned} planned` : "Planned tasks unavailable"} />
      <Tile label="Missed tasks" value={lastClosed ? String(lastClosed.missed) : "—"}
        caption={lastClosed ? `last closed week, ${formatRange(lastClosed.week_start, lastClosed.week_end)}` : "No closed week yet"} />
    </div>
    <FocusChart week={week} saved={saved} today={state.today}
      goal={streak ? wholeMinutes(streak.threshold_microseconds) : null} average={previousMonthAverage(saved, week.start)} />
    <div className="atelier-stats-breakdowns">
      {state.projects.length ? <ByProject state={state} /> : null}
      {state.weeks?.length ? <ByClosedWeek state={state} saved={saved} /> : null}
      {state.tasks.length ? <Estimates state={state} /> : null}
    </div>
  </>;
}

function Tile({ label, value, exact, caption, hero = false }: { label: string; value: string; exact?: string; caption?: string; hero?: boolean }) {
  return <div className={`atelier-stats-card atelier-stats-tile${hero ? " is-hero" : ""}`}>
    <p className="atelier-stats-tile-label">{label}</p>
    <p className="atelier-stats-tile-value" title={exact}>{value}</p>
    {caption ? <p className="atelier-stats-tile-caption">{caption}</p> : null}
  </div>;
}

const PLOT = 180;  // px between the zero baseline and the top tick
const LABEL_GAP = 15;

function FocusChart({ week, saved, today, goal, average }: { week: ReturnType<typeof weekOf>; saved: Map<string, number>; today: string;
  goal: number | null; average: { month: string; minutes: number | null } }) {
  const days = week.days.map((date) => ({ date, future: date > today, minutes: date > today ? 0 : wholeMinutes(saved.get(date) ?? 0), exact: saved.get(date) ?? 0 }));
  const todayMinutes = days.find((day) => day.date === today)?.minutes ?? 0;
  const empty = days.every((day) => day.minutes === 0);
  const { top, step } = chartScale([...days.map((day) => day.minutes), goal ?? 0, average.minutes ?? 0]);
  const y = (minutes: number) => PLOT - (minutes / top) * PLOT;
  const ticks = Array.from({ length: top / step + 1 }, (_, index) => index * step);

  // Reference labels sit at their line; a later one moves down to stay readable,
  // and a tick label is hidden when a reference label covers its height.
  const refs = [goal !== null ? { kind: "goal", minutes: goal, text: `goal ${goal}` } : null,
    average.minutes !== null ? { kind: "avg", minutes: average.minutes, text: `avg ${average.minutes}` } : null]
    .filter((ref): ref is { kind: string; minutes: number; text: string } => ref !== null)
    .sort((a, b) => b.minutes - a.minutes)
    .map((ref) => ({ ...ref, at: y(ref.minutes) }));
  refs.forEach((ref, index) => { if (index && ref.at < refs[index - 1].at + LABEL_GAP) ref.at = refs[index - 1].at + LABEL_GAP; });
  const tickLabels = ticks.filter((tick) => !refs.some((ref) => Math.abs(ref.at - y(tick)) < LABEL_GAP))
    .map((tick) => ({ tick, text: tick === top ? `${tick} min` : String(tick) }));

  const titleId = useId();
  const headline = empty ? "No focus yet this week" : `Today ${compactMinutes(todayMinutes)} · ${average.minutes !== null
    ? `${average.month} average ${average.minutes} min a day` : `no focus saved in ${average.month} to average yet`}`;

  return <section className="atelier-stats-card atelier-stats-chart" aria-labelledby={titleId}>
    <div className="atelier-stats-chart-head">
      <h3 id={titleId}>Focus per day</h3>
      <p>{headline}</p>
    </div>
    <div className="atelier-stats-plot">
      <div className="atelier-stats-plot-area" aria-hidden="true">
        {ticks.filter((tick) => tick > 0).map((tick) => <span key={tick} className="atelier-stats-gridline" style={{ top: y(tick) }} />)}
        {refs.map((ref) => <span key={ref.kind} className={`atelier-stats-refline is-${ref.kind}`} style={{ top: y(ref.minutes) }} />)}
      </div>
      <div className="atelier-stats-axis" aria-hidden="true">
        {tickLabels.map(({ tick, text }) => <span key={tick} style={{ top: y(tick) }}>{text}</span>)}
        {refs.map((ref) => <span key={ref.kind} className={`is-${ref.kind}`} style={{ top: ref.at }}>{ref.text}</span>)}
      </div>
      <ol className="atelier-stats-bars" aria-label="Focus per day">
        {days.map((day) => <li key={day.date} className={`${day.date === today ? "is-today" : ""}${day.future ? " is-future" : ""}`}
          tabIndex={day.future ? undefined : 0} title={day.future ? undefined : savedDuration(day.exact)}
          aria-label={`${dayLabel(day.date)}: ${day.future ? "not yet" : compactMinutes(day.minutes)}${day.date === today ? ", today" : ""}`}>
          <span className="atelier-stats-bar-slot" aria-hidden="true">
            {!day.future && day.minutes > 0 ? <span className="atelier-stats-bar" style={{ height: (Math.min(day.minutes, top) / top) * PLOT }} /> : null}
            {!day.future ? <span className="atelier-stats-tooltip" style={{ bottom: (Math.min(day.minutes, top) / top) * PLOT + 8 }}>{compactMinutes(day.minutes)}</span> : null}
          </span>
          <span className="atelier-stats-day" aria-hidden="true">{dayLabel(day.date)}</span>
        </li>)}
      </ol>
      {empty ? <p className="atelier-stats-chart-empty">Start a timer on Today and each day’s minutes appear here.</p> : null}
    </div>
  </section>;
}

function Breakdown({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <section className="atelier-stats-breakdown">
    <button type="button" className="disclosure" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
      <span className="icon icon-chevron" aria-hidden="true" />{label}</button>
    <div id={id} className="atelier-stats-breakdown-body" hidden={!open}>{children}</div>
  </section>;
}

function ByProject({ state }: { state: StatisticsState }) {
  return <Breakdown label={`By project · ${state.projects.length}`}>
    <table className="atelier-stats-table" aria-label="Project statistics">
      <thead><tr><th scope="col">Project</th><th scope="col">Saved time</th><th scope="col">Done</th></tr></thead>
      <tbody>{state.projects.map((project) => <tr key={project.project_id}>
        <th scope="row">{project.name}</th>
        <td title={savedDuration(project.active_microseconds)}>{compactDuration(project.active_microseconds)}</td>
        <td>{project.completion.completed} of {project.completion.total}</td>
      </tr>)}</tbody>
      <tfoot><tr><th scope="row">All projects</th>
        <td title={savedDuration(state.active_microseconds)}>{compactDuration(state.active_microseconds)}</td>
        <td>{state.completion.completed} of {state.completion.total} ({state.completion.percent}%)</td></tr></tfoot>
    </table>
    <p className="atelier-stats-note">All-time saved time. Time belongs to the project recorded when tracking began; task edits and removal do not erase saved work. Done counts current leaf tasks, not parent containers.</p>
  </Breakdown>;
}

function ByClosedWeek({ state, saved }: { state: StatisticsState; saved: Map<string, number> }) {
  const weeks = state.weeks ?? [];
  return <Breakdown label={`By closed week · ${weeks.length}`}>
    <table className="atelier-stats-table" aria-label="Weekly statistics">
      <thead><tr><th scope="col">Week</th><th scope="col">Focus</th><th scope="col">Done</th><th scope="col">Missed</th></tr></thead>
      <tbody>{weeks.map((week) => {
        const focus = sumBetween(saved, week.week_start, week.week_end);
        return <tr key={week.week_start}>
          <th scope="row">{formatRange(week.week_start, week.week_end)}</th>
          <td title={savedDuration(focus)}>{compactDuration(focus)}</td>
          <td>{week.completed} of {week.total}</td><td>{week.missed}</td>
        </tr>;
      })}</tbody>
      <tfoot><tr><th scope="row">All closed weeks</th><td /><td /><td>{state.missed ?? 0}</td></tr></tfoot>
    </table>
    <p className="atelier-stats-note">Missed counts planned work still unfinished when its week closed, once per week, even if it was carried over and finished later. Open weeks are not counted.</p>
  </Breakdown>;
}

function Estimates({ state }: { state: StatisticsState }) {
  const [projectId, setProjectId] = useState("");
  const tasks = state.tasks.filter((task) => !projectId || task.project_id === projectId);
  const project = (id: string) => state.projects.find((row) => row.project_id === id)?.name;
  return <Breakdown label={`Estimates vs actual · ${state.tasks.length}`}>
    <label className="atelier-stats-filter">Filter task details by project
      <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
        <option value="">All projects</option>{state.projects.map((row) => <option key={row.project_id} value={row.project_id}>{row.name}</option>)}
      </select>
    </label>
    {tasks.length ? <table className="atelier-stats-table" aria-label="Task statistics">
      <thead><tr><th scope="col">Task</th><th scope="col">Estimate</th><th scope="col">Actual</th></tr></thead>
      <tbody>{tasks.map((task) => <tr key={`${task.project_id}:${task.task_id}`}>
        <th scope="row"><span className="atelier-stats-task">{task.title}</span>
          <span className="atelier-stats-task-meta">{project(task.project_id)}{task.parent_title ? ` / ${task.parent_title}` : ""}
            {" · "}{task.current_leaf ? task.completed ? "Complete" : "Incomplete" : "Historical work · no current leaf"}
            {task.missed_count ? ` · Missed ${task.missed_count}×` : ""}</span></th>
        <td>{task.estimate_minutes === null ? "Not set" : compactMinutes(task.estimate_minutes)}</td>
        <td title={`${savedDuration(task.active_microseconds)} · ${task.session_count} saved ${task.session_count === 1 ? "session" : "sessions"}`}>{compactDuration(task.active_microseconds)}</td>
      </tr>)}</tbody>
    </table> : <p className="atelier-stats-note">No task details in this project.</p>}
    <p className="atelier-stats-note">Each current leaf estimate is compared with all its saved time. Missing estimates stay unspecified. Historical rows keep their time but add no current completion or estimate.</p>
  </Breakdown>;
}
