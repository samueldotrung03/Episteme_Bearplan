import { useId, useRef, useState, type ReactNode } from "react";
import { EmptyState } from "./EmptyState";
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

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

type YearGroup = { year: number; months: MonthGroup[] };
type MonthGroup = { month: number; weeks: DoneWeek[] };

function isIsoDate(value: string): boolean {
  return /^(\d{4})-(\d{2})-(\d{2})$/.test(value);
}

function dayParts(iso: string): { month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { month, day };
}

function rangeLabel(start: string, end: string): string {
  const opening = dayParts(start);
  const closing = dayParts(end);
  if (!opening || !closing) return `${start} - ${end}`;
  return `${SHORT_MONTHS[opening.month - 1]} ${opening.day} - ${SHORT_MONTHS[closing.month - 1]} ${closing.day}`;
}

function monthHeading(month: number): string {
  return MONTHS[month - 1] ?? `Month ${month}`;
}

function weekKey(week: DoneWeek): string {
  return `${week.year}-${week.month}:${week.week_start}:${week.week_end}`;
}

/** Newest Monday first. Year and month are the caller's Monday filing, not the week's ending month. */
function groupWeeks(weeks: DoneWeek[]): YearGroup[] {
  const visible = weeks.filter((week) => week.tasks.length > 0 || week.completed > 0);
  const sorted = [...visible].sort((a, b) => {
    if (a.year !== b.year) return b.year - a.year;
    if (a.month !== b.month) return b.month - a.month;
    return b.week_start.localeCompare(a.week_start) || b.week_end.localeCompare(a.week_end);
  });
  const years: YearGroup[] = [];
  for (const week of sorted) {
    let year = years.find((item) => item.year === week.year);
    if (!year) {
      year = { year: week.year, months: [] };
      years.push(year);
    }
    let month = year.months.find((item) => item.month === week.month);
    if (!month) {
      month = { month: week.month, weeks: [] };
      year.months.push(month);
    }
    month.weeks.push(week);
  }
  return years;
}

function containsToday(week: DoneWeek, today: string): boolean {
  return isIsoDate(today) && week.week_start <= today && today <= week.week_end;
}

function leafLabel(task: DoneTask): string {
  const parts = [task.title, task.project_name];
  if (task.parent_title?.trim()) parts.push(task.parent_title);
  return parts.filter((part) => part.trim()).join(", ");
}

function failureText(caught: unknown): string {
  if (typeof caught === "string" && caught.trim()) return caught.trim();
  if (caught instanceof Error && caught.message.trim()) return caught.message.trim();
  return "Try again in a moment.";
}

function Disclosure({ className, open, label, extra, onToggle, children }: {
  className: string;
  open: boolean;
  label: string;
  extra?: ReactNode;
  onToggle: () => void;
  children: ReactNode;
}) {
  return <details className={className} open={open}>
    <summary
      className="done-disclosure"
      onKeyDown={(event) => {
        if (event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        onToggle();
      }}
      onClick={(event) => {
        event.preventDefault();
        // Enter and Space already toggle on keydown. A keyboard click has no
        // pointer detail; counting it again would close the disclosure immediately.
        if (event.detail === 0) return;
        onToggle();
      }}
    >
      <span className="done-disclosure-label">{label}</span>
      {extra}
    </summary>
    {children}
  </details>;
}

function DoneLeaf({ task, onReopenTask }: { task: DoneTask; onReopenTask: (taskId: string) => Promise<void> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const checkboxRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const contextId = useId();
  const errorId = useId();
  const context = [task.project_name, task.parent_title].filter((part) => part?.trim()).join(", ");

  const reopen = async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    try {
      await onReopenTask(task.id);
      setError(null);
      queueMicrotask(() => checkboxRef.current?.focus());
    } catch (caught) {
      setError(`Couldn't reopen '${task.title}'. ${failureText(caught)}`);
      queueMicrotask(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement && active.isConnected) active.focus();
        else checkboxRef.current?.focus();
      });
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return <li className="done-row" aria-busy={pending || undefined}>
    <label className="done-row-hit" htmlFor={titleId}>
      <span className="done-check">
        <input
          ref={checkboxRef}
          id={titleId}
          type="checkbox"
          checked
          aria-label={leafLabel(task)}
          aria-describedby={error ? `${contextId} ${errorId}` : contextId}
          aria-invalid={error ? true : undefined}
          onChange={() => { void reopen(); }}
        />
      </span>
      <span className="done-title" aria-hidden="true">{task.title}</span>
    </label>
    <span id={contextId} className="atelier-sr-only">{context}</span>
    {pending ? <span className="atelier-sr-only" role="status">Reopening {task.title}.</span> : null}
    {error ? <div className="done-recovery">
      <p id={errorId} role="alert" className="done-row-error">{error}</p>
      <button type="button" className="done-retry" onClick={() => { void reopen(); }}>Try again</button>
    </div> : null}
  </li>;
}

function TaskList({ tasks, onReopenTask }: { tasks: DoneTask[]; onReopenTask: (taskId: string) => Promise<void> }) {
  return <ul className="done-tasks">
    {tasks.map((task, index) => <DoneLeaf key={`${task.id}:${index}`} task={task} onReopenTask={onReopenTask} />)}
  </ul>;
}

export function DoneView({ doneWeeks, doneCompleted, doneUnplanned, today, onReopenTask, loading = false, error = null, onRetry }: {
  doneWeeks: DoneWeek[];
  /** Unique completed leaves that already have a planned week. Do not recompute this by summing `doneWeeks[].completed`. */
  doneCompleted: number;
  doneUnplanned: DoneTask[];
  today: string;
  onReopenTask: (taskId: string) => Promise<void>;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const headingId = useId();
  const groups = groupWeeks(doneWeeks);
  const newest = groups[0]?.months[0]?.weeks[0];
  const newestKey = newest ? weekKey(newest) : null;
  const [openOverrides, setOpenOverrides] = useState<Record<string, boolean>>({});
  const isOpen = (key: string, fallback: boolean) => (key in openOverrides ? openOverrides[key] : fallback);
  const toggle = (key: string, fallback: boolean) => {
    setOpenOverrides((current) => ({ ...current, [key]: !(key in current ? current[key] : fallback) }));
  };
  const listed = groups.length > 0 || doneUnplanned.length > 0;
  const total = doneCompleted + doneUnplanned.length;
  const todayLabel = isIsoDate(today)
    ? new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${today}T00:00:00Z`))
    : "";

  return <section className="done-view" aria-labelledby={headingId} aria-busy={loading || undefined}>
    <header className="done-header">
      <h2 id={headingId}>Done</h2>
      {listed ? <p className="done-summary">{total} completed</p> : null}
      {todayLabel ? <p className="atelier-sr-only">Service today is {todayLabel}.</p> : null}
    </header>
    {loading ? <p role="status" className="done-loading">Loading completed tasks…</p> : null}
    {error ? <div className="done-load-error" role="alert">
      <p>{error}</p>
      {onRetry ? <button type="button" className="done-retry" onClick={onRetry}>Try again</button> : null}
    </div> : null}
    {!listed && !loading && !error ? <EmptyState hint="Complete a task to see it here." /> : null}
    {listed ? <div className="done-groups">
      {groups.map((year) => <section key={year.year} className="done-year" aria-label={String(year.year)}>
        <h3>{year.year}</h3>
        {year.months.map((month) => <div key={month.month} className="done-month">
          <h4>{monthHeading(month.month)}</h4>
          {month.weeks.map((week) => {
            const key = weekKey(week);
            const open = isOpen(key, key === newestKey);
            return <Disclosure
              key={key}
              className="done-week"
              open={open}
              label={`${rangeLabel(week.week_start, week.week_end)} · ${week.completed} done`}
              extra={containsToday(week, today) ? <span className="done-week-current">This week</span> : null}
              onToggle={() => toggle(key, key === newestKey)}
            >
              <TaskList tasks={week.tasks} onReopenTask={onReopenTask} />
            </Disclosure>;
          })}
        </div>)}
      </section>)}
      {doneUnplanned.length > 0 ? <Disclosure
        className="done-unplanned"
        open={isOpen("unplanned", groups.length === 0)}
        label={`No planned week · ${doneUnplanned.length} done`}
        onToggle={() => toggle("unplanned", groups.length === 0)}
      >
        <TaskList tasks={doneUnplanned} onReopenTask={onReopenTask} />
      </Disclosure> : null}
    </div> : null}
  </section>;
}
