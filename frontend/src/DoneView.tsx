import { useId, useRef, useState } from "react";
import { EmptyState } from "./EmptyState";
import { GlassButton } from "@/components/liquid-glass";
import { GLASS_ACCENT_PALE } from "./glassTheme";
import { shortDate, weekRange } from "./WeeklyPlanner";
import { TintedButton } from "./TintedButton";
import type { Project } from "./api";
import "./atelier-done-badges.css";

export type DoneTask = {
  id: string;
  title: string;
  project_id: string;
  project_name: string;
  parent_id: string | null;
  parent_title: string | null;
  completed_at: string | null;
  deadline: string | null;
  estimate_minutes: number | null;
  planned_dates: string[];
};

export type DoneWeek = {
  week_start: string;
  week_end: string;
  year: number;
  month: number;
  completed: number;
  tasks: DoneTask[];
};

/** A finished project, with its progress once its tasks have loaded. */
export type FinishedProject = { project: Project; progress: { completed: number; total: number } | null; hasDraft: boolean };

const finishedDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const finishedDayAndYear = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
function finishedOn(at: string, today: string): string {
  const day = new Date(at);
  return `Finished ${(today.startsWith(`${day.getFullYear()}-`) ? finishedDay : finishedDayAndYear).format(day)}`;
}

const dayName = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const plain = (iso: string) => new Date(`${iso}T00:00:00Z`);
const shortDay = (iso: string) => `${dayName.format(plain(iso))} ${plain(iso).getUTCDate()}`;

function isIsoDate(value: string): boolean {
  return /^(\d{4})-(\d{2})-(\d{2})$/.test(value);
}

function failureText(caught: unknown): string {
  if (typeof caught === "string" && caught.trim()) return caught.trim();
  if (caught instanceof Error && caught.message.trim()) return caught.message.trim();
  return "Try again in a moment.";
}

/** "Step of Essay · Planned Mon 7 · Due Fri 4 · 30 min", as the prototype's Done rows say it. Without a week heading above it, `day` names the month. */
function rowMeta(task: DoneTask, today: string, week: DoneWeek | null, day: (iso: string) => string = shortDay): string {
  const parts: string[] = [];
  if (task.parent_title?.trim()) parts.push(`Step of ${task.parent_title}`);
  const planned = (week ? task.planned_dates.find((date) => date >= week.week_start && date <= week.week_end) : null) ?? [...task.planned_dates].sort().at(-1);
  if (planned) parts.push(planned === today ? "Planned today" : `Planned ${day(planned)}`);
  else parts.push("Not planned");
  if (task.deadline && isIsoDate(task.deadline)) parts.push(task.deadline === today ? "Due today" : `Due ${day(task.deadline)}`);
  if (task.estimate_minutes) parts.push(`${task.estimate_minutes} min`);
  return parts.join(" · ");
}

function DoneLeaf({ task, meta, onReopenTask }: { task: DoneTask; meta: string; /** Absent in a finished project, whose tasks reopen only with it. */ onReopenTask?: (taskId: string) => Promise<void> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const errorId = useId();
  const context = [task.project_name, task.parent_title].filter((part) => part?.trim()).join(", ");

  const reopen = async () => {
    if (pendingRef.current || !onReopenTask) return;
    pendingRef.current = true;
    setPending(true);
    try {
      await onReopenTask(task.id);
      setError(null);
    } catch (caught) {
      setError(`Couldn't reopen '${task.title}'. ${failureText(caught)}`);
      queueMicrotask(() => buttonRef.current?.focus());
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return <li className="row is-done done-row" aria-busy={pending || undefined}>
    <div className="row-main">
      <div className="row-title done-title">{task.title}</div>
      <div className="row-meta">{meta}</div>
      <span className="atelier-sr-only">{context}</span>
      {error ? <p id={errorId} role="alert" className="done-row-error">{error}</p> : null}
    </div>
    {onReopenTask ? <div className="row-actions">
      {error ? <GlassButton material="tinted" className={GLASS_ACCENT_PALE} onClick={() => { void reopen(); }}>Try again</GlassButton> : null}
      <GlassButton ref={buttonRef} material="tinted" className={GLASS_ACCENT_PALE} aria-label={`Reopen ${leafLabel(task)}`} aria-describedby={error ? errorId : undefined} disabled={pending} onClick={() => { void reopen(); }}>Reopen</GlassButton>
    </div> : null}
    {pending ? <span className="atelier-sr-only" role="status">Reopening {task.title}.</span> : null}
  </li>;
}

function leafLabel(task: DoneTask): string {
  return [task.title, task.project_name, task.parent_title].filter((part) => part?.trim()).join(", ");
}

/** One finished project: when it ended, its Reopen, and its tasks behind a disclosure. */
function FinishedPanel({ entry: { project, progress, hasDraft }, tasks, today, onReopen }: {
  entry: FinishedProject; tasks: DoneTask[]; today: string; onReopen: (project: Project) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reopenButton = useRef<HTMLButtonElement>(null);
  const listId = useId();

  async function reopen() {
    if (pending) return;
    setPending(true);
    setError(null);
    try { await onReopen(project); }
    catch (caught) {
      setError(failureText(caught));
      requestAnimationFrame(() => reopenButton.current?.focus());
    } finally { setPending(false); }
  }

  return <section className="panel done-project-panel" aria-label={project.name} aria-busy={pending || undefined}>
    <div className="panel-head">
      <div className="done-project-name">
        <h2 id={`history-project-${project.id}`} tabIndex={-1}>{project.name}</h2>
        <p className="row-meta">{finishedOn(project.completed_at!, today)}</p>
      </div>
      <div className="project-head-tools">
        {progress ? <span className="count">{progress.total ? `${progress.completed} of ${progress.total} done` : "No tasks"}</span> : null}
        <TintedButton ref={reopenButton} tone="surface" size="sm" disabled={pending} onClick={() => void reopen()}>
          {pending ? "Reopening…" : "Reopen"}<span className="visually-hidden"> “{project.name}”</span>
        </TintedButton>
      </div>
    </div>
    {error ? <p className="error" role="alert">{error}</p> : null}
    {hasDraft ? <p className="muted">A task draft is kept here. Reopen the project to continue it.</p> : null}
    {tasks.length ? <>
      <button type="button" className="panel-disclosure" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((value) => !value)}>
        <span className="icon icon-chevron" aria-hidden="true" />Completed tasks<span className="visually-hidden"> in {project.name}</span>
      </button>
      <ul id={listId} className="list" hidden={!open}>{tasks.map((task) => <DoneLeaf key={task.id} task={task} meta={rowMeta(task, today, null, (iso) => shortDate(iso, today))} />)}</ul>
    </> : null}
  </section>;
}

type ProjectGroup = { id: string; name: string; count: number; weeks: { key: string; label: string; week: DoneWeek | null; tasks: DoneTask[] }[] };

/** Prototype Done: a panel per project; inside, groups by planned week, newest first, then work with no week. */
function groupByProject(weeks: DoneWeek[], unplanned: DoneTask[], today: string, order: string[]): ProjectGroup[] {
  const projects = new Map<string, ProjectGroup>();
  const group = (task: DoneTask) => {
    let found = projects.get(task.project_id);
    if (!found) {
      found = { id: task.project_id, name: task.project_name, count: 0, weeks: [] };
      projects.set(task.project_id, found);
    }
    return found;
  };
  const seen = new Set<string>();
  const sorted = [...weeks].filter((week) => week.tasks.length > 0).sort((a, b) => b.week_start.localeCompare(a.week_start));
  for (const week of sorted) {
    const label = week.week_start <= today && today <= week.week_end ? `This week · ${weekRange(week.week_start, week.week_end)}` : weekRange(week.week_start, week.week_end);
    for (const task of week.tasks) {
      const project = group(task);
      let bucket = project.weeks.find((item) => item.key === week.week_start);
      if (!bucket) {
        bucket = { key: week.week_start, label, week, tasks: [] };
        project.weeks.push(bucket);
      }
      bucket.tasks.push(task);
      if (!seen.has(task.id)) { seen.add(task.id); project.count += 1; }
    }
  }
  for (const task of unplanned) {
    const project = group(task);
    let bucket = project.weeks.find((item) => item.key === "none");
    if (!bucket) {
      bucket = { key: "none", label: "Not planned", week: null, tasks: [] };
      project.weeks.push(bucket);
    }
    bucket.tasks.push(task);
    if (!seen.has(task.id)) { seen.add(task.id); project.count += 1; }
  }
  const rank = (id: string) => { const index = order.indexOf(id); return index < 0 ? order.length : index; };
  return [...projects.values()].sort((a, b) => rank(a.id) - rank(b.id));
}

export function DoneView({ doneWeeks, doneCompleted, doneUnplanned, today, onReopenTask, loading = false, error = null, onRetry, projectOrder = [], finished = [], onReopenProject }: {
  doneWeeks: DoneWeek[];
  /** Unique completed leaves that already have a planned week. Do not recompute this by summing `doneWeeks[].completed`. */
  doneCompleted: number;
  doneUnplanned: DoneTask[];
  today: string;
  onReopenTask: (taskId: string) => Promise<void>;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** Project ids in the order the Projects screen lists them. */
  projectOrder?: string[];
  finished?: FinishedProject[];
  onReopenProject?: (project: Project) => Promise<void>;
}) {
  const headingId = useId();
  const closed = new Set(finished.map((entry) => entry.project.id));
  const stillOpen = (task: DoneTask) => !closed.has(task.project_id);
  const groups = groupByProject(doneWeeks.map((week) => ({ ...week, tasks: week.tasks.filter(stillOpen) })), doneUnplanned.filter(stillOpen), today, projectOrder);
  // A task planned in two weeks is listed once under its finished project.
  const everyTask = [...new Map([...doneWeeks.flatMap((week) => week.tasks), ...doneUnplanned].map((task) => [task.id, task])).values()];
  const newestFirst = [...finished].sort((a, b) => b.project.completed_at!.localeCompare(a.project.completed_at!));
  const listed = groups.length > 0 || finished.length > 0;
  const total = doneCompleted + doneUnplanned.length;
  const todayLabel = isIsoDate(today)
    ? new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${today}T00:00:00Z`))
    : "";

  return <div className="done-view" role="group" aria-labelledby={headingId} aria-busy={loading || undefined}>
    <h2 id={headingId} className="atelier-sr-only">History</h2>
    {listed ? <p className="atelier-sr-only">{total} completed</p> : null}
    {todayLabel ? <p className="atelier-sr-only">Service today is {todayLabel}.</p> : null}
    {loading ? <section className="panel"><p role="status" className="muted">Loading completed tasks…</p></section> : null}
    {error ? <section className="panel"><div className="error-line done-load-error" role="alert">
      <p>{error}</p>
      {onRetry ? <GlassButton material="tinted" className={GLASS_ACCENT_PALE} onClick={onRetry}>Try again</GlassButton> : null}
    </div></section> : null}
    {!listed && !loading && !error ? <section className="panel"><EmptyState hint="Complete a task or finish a project to see it here." /></section> : null}
    {onReopenProject ? newestFirst.map((entry) => <FinishedPanel key={entry.project.id} entry={entry} today={today} onReopen={onReopenProject}
      tasks={everyTask.filter((task) => task.project_id === entry.project.id)} />) : null}
    {groups.map((project) => <section key={project.id} className="panel done-project-panel" aria-label={project.name}>
      <div className="panel-head">
        <h2>{project.name}</h2>
        <span className="count">{project.count}</span>
      </div>
      {project.weeks.map((bucket) => <div key={bucket.key} className="week-group">
        <h3>{bucket.label}</h3>
        <ul className="list">
          {bucket.tasks.map((task, index) => <DoneLeaf key={`${task.id}:${index}`} task={task} meta={rowMeta(task, today, bucket.week)} onReopenTask={onReopenTask} />)}
        </ul>
      </div>)}
    </section>)}
  </div>;
}
