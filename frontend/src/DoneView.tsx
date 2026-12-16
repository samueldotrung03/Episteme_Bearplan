import { useId, useRef, useState } from "react";
import { EmptyState } from "./EmptyState";
import { GlassButton } from "@/components/liquid-glass";
import { GLASS_ACCENT_PALE } from "./glassTheme";
import { weekRange } from "./WeeklyPlanner";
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

/** "Step of Essay · Planned Mon 7 · Due Fri 4 · 30 min", as the prototype's Done rows say it. */
function rowMeta(task: DoneTask, today: string, week: DoneWeek | null): string {
  const parts: string[] = [];
  if (task.parent_title?.trim()) parts.push(`Step of ${task.parent_title}`);
  const planned = (week ? task.planned_dates.find((date) => date >= week.week_start && date <= week.week_end) : null) ?? task.planned_dates[0];
  if (planned) parts.push(planned === today ? "Planned today" : `Planned ${shortDay(planned)}`);
  else parts.push("Not planned");
  if (task.deadline && isIsoDate(task.deadline)) parts.push(task.deadline === today ? "Due today" : `Due ${shortDay(task.deadline)}`);
  if (task.estimate_minutes) parts.push(`${task.estimate_minutes} min`);
  return parts.join(" · ");
}

function DoneLeaf({ task, meta, onReopenTask }: { task: DoneTask; meta: string; onReopenTask: (taskId: string) => Promise<void> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const errorId = useId();
  const context = [task.project_name, task.parent_title].filter((part) => part?.trim()).join(", ");

  const reopen = async () => {
    if (pendingRef.current) return;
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
    <div className="row-actions">
      {error ? <GlassButton material="tinted" className={GLASS_ACCENT_PALE} onClick={() => { void reopen(); }}>Try again</GlassButton> : null}
      <GlassButton ref={buttonRef} material="tinted" className={GLASS_ACCENT_PALE} aria-label={`Reopen ${leafLabel(task)}`} aria-describedby={error ? errorId : undefined} disabled={pending} onClick={() => { void reopen(); }}>Reopen</GlassButton>
    </div>
    {pending ? <span className="atelier-sr-only" role="status">Reopening {task.title}.</span> : null}
  </li>;
}

function leafLabel(task: DoneTask): string {
  return [task.title, task.project_name, task.parent_title].filter((part) => part?.trim()).join(", ");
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

export function DoneView({ doneWeeks, doneCompleted, doneUnplanned, today, onReopenTask, loading = false, error = null, onRetry, projectOrder = [] }: {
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
}) {
  const headingId = useId();
  const groups = groupByProject(doneWeeks, doneUnplanned, today, projectOrder);
  const listed = groups.length > 0;
  const total = doneCompleted + doneUnplanned.length;
  const todayLabel = isIsoDate(today)
    ? new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${today}T00:00:00Z`))
    : "";

  return <div className="done-view" role="group" aria-labelledby={headingId} aria-busy={loading || undefined}>
    <h2 id={headingId} className="atelier-sr-only">Done</h2>
    {listed ? <p className="atelier-sr-only">{total} completed</p> : null}
    {todayLabel ? <p className="atelier-sr-only">Service today is {todayLabel}.</p> : null}
    {loading ? <section className="panel"><p role="status" className="muted">Loading completed tasks…</p></section> : null}
    {error ? <section className="panel"><div className="error-line done-load-error" role="alert">
      <p>{error}</p>
      {onRetry ? <GlassButton material="tinted" className={GLASS_ACCENT_PALE} onClick={onRetry}>Try again</GlassButton> : null}
    </div></section> : null}
    {!listed && !loading && !error ? <section className="panel"><EmptyState hint="Complete a task to see it here." /></section> : null}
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
