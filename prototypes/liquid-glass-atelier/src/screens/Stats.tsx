import { useState, type CSSProperties } from "react";
import { GlassButton, GlassCard, GlassTabs } from "@/components/liquid-glass";
import { Forest, type GrowingSession } from "./Forest";
import { GlassDateReel } from "@/components/liquid-glass/glass-date-reel";
import { GlassPopupAnchor, GlassPopupSurface, useGlassPopup } from "@/components/liquid-glass";
import { GlassMenuCheckboxItem, GlassMenuSeparator } from "@/components/liquid-glass/glass-menu";
import { Menu, MenuContent, MenuTrigger } from "@ui-sdk/react/menu";
import { Popover, PopoverContent } from "@ui-sdk/react/popover";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import {
  FOCUS_GOAL_MIN,
  STREAK_BEFORE_TODAY,
  TODAY,
  WEEK_START,
  addDays,
  dayName,
  dayOfMonth,
  dayShort,
  datesBetween,
  duration,
  rangeLabel,
  weekStartOf,
  type ClosedWeek,
  type Correction,
  type FocusSession,
  type Task,
} from "../data";
import type { ScreenState } from "../App";
import { Skeleton } from "./Skeleton";
import { CorrectSession } from "./CorrectSession";

export type StatsView = "dashboard" | "forest";
export type TimeRange = "week" | "last-week" | "month" | "year" | "manual";
export type StatsFilter = {
  time: TimeRange;
  /** Manual range, both days included. */
  from: string;
  to: string;
  /** Chosen projects; null means all of them. */
  projects: string[] | null;
};
export const DEFAULT_FILTER: StatsFilter = { time: "week", from: "2026-12-01", to: TODAY, projects: null };

const TIME_OPTIONS: { value: TimeRange; label: string }[] = [
  { value: "week", label: "This week" },
  { value: "last-week", label: "Last week" },
  { value: "month", label: "This month" },
  { value: "year", label: "This year" },
  { value: "manual", label: "Manual" },
];
const YEAR_START = "2026-01-01";
const DAYS_PER_PAGE = 14;

/** The first and last day a filter covers. */
function spanOf(filter: StatsFilter): [string, string] {
  switch (filter.time) {
    case "week":
      return [WEEK_START, addDays(WEEK_START, 6)];
    case "last-week":
      return [addDays(WEEK_START, -7), addDays(WEEK_START, -1)];
    case "month":
      return ["2026-12-01", "2026-12-31"];
    case "year":
      return [YEAR_START, "2026-12-31"];
    case "manual":
      return [filter.from, filter.to];
  }
}

/** Stats: focus per day against the daily goal, what got done, and the sessions behind it, for any days and projects. */
export function Stats({
  state,
  tasks,
  sessions,
  liveSeconds,
  liveCourse,
  projects,
  filter,
  onFilter,
  onGoToday,
  onRetry,
  view,
  onView,
  growing,
  onCorrect,
  closedWeeks,
}: {
  state: ScreenState;
  tasks: Task[];
  /** Saved sessions: the sample history and any finished in Track. */
  sessions: FocusSession[];
  /** A timer running now counts toward today, for its task's project. */
  liveSeconds: number;
  liveCourse: string | null;
  projects: string[];
  filter: StatsFilter;
  onFilter: (filter: StatsFilter) => void;
  onGoToday: () => void;
  onRetry: () => void;
  view: StatsView;
  onView: (view: StatsView) => void;
  /** The session running now, if any, for the Forest. */
  growing: GrowingSession | null;
  /** Saves a corrected time for a saved session. */
  onCorrect: (id: string, fix: Correction) => void;
  /** Closed weeks' saved history, for the By closed week table. */
  closedWeeks: ClosedWeek[];
}) {
  const [from, to] = spanOf(filter);
  // Manual dates are a draft until Apply: Cancel leaves the range you had.
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const draftBad = !!draft && draft.from > draft.to;
  const focusTime = () => window.setTimeout(() => document.querySelector<HTMLElement>('.stats-filters [role="combobox"]')?.focus(), 50);
  const chosen = (course: string) => filter.projects === null || filter.projects.includes(course);
  const noProject = filter.projects !== null && filter.projects.length === 0;

  const days = datesBetween(from, to);
  const inRange = sessions.filter((session) => session.date >= from && session.date <= to && chosen(session.course));
  const live = liveCourse && chosen(liveCourse) ? liveSeconds : 0;
  const byDate = new Map<string, number>();
  for (const session of inRange) byDate.set(session.date, (byDate.get(session.date) ?? 0) + session.seconds);
  if (live && TODAY >= from && TODAY <= to) byDate.set(TODAY, (byDate.get(TODAY) ?? 0) + live);
  const secondsOn = (date: string) => byDate.get(date) ?? 0;

  const pastDays = days.filter((date) => date <= TODAY);
  const total = pastDays.reduce((sum, date) => sum + secondsOn(date), 0);
  const goalDays = pastDays.filter((date) => secondsOn(date) >= FOCUS_GOAL_MIN * 60).length;
  // A closed week counts as it was saved when it closed, so carrying work out later doesn't change its history.
  // Open weeks count the tasks as they are now.
  const closedStarts = new Set(closedWeeks.map((week) => week.start));
  const inSpan = (date: string) => date >= from && date <= to;
  const planned: PlannedWork[] = [
    ...closedWeeks.flatMap((week) => week.items.filter((item) => inSpan(item.planned) && chosen(item.course))),
    ...tasks.filter(
      (task) => !task.hasSteps && task.plannedDate && inSpan(task.plannedDate) && !closedStarts.has(weekStartOf(task.plannedDate)) && chosen(task.course),
    ),
  ];
  const done = planned.filter((task) => task.done).length;
  // The streak counts all projects up to today, so it shows only then.
  const showStreak = filter.projects === null && TODAY >= from && TODAY <= to;
  const streak = STREAK_BEFORE_TODAY + (secondsOn(TODAY) >= FOCUS_GOAL_MIN * 60 ? 1 : 0);

  const loading = state === "loading";
  const failed = state === "error";
  const timeLabel = TIME_OPTIONS.find((option) => option.value === filter.time)!.label.toLowerCase();

  return (
    <>
      <div className="screen-head">
        <div>
          <h1 tabIndex={-1}>Stats</h1>
          <p className="sub">{rangeLabel(from, to)}</p>
        </div>
        <div className="head-controls">
          <GlassTabs<StatsView>
            aria-label="Show"
            value={view}
            onValueChange={onView}
            options={[
              { value: "dashboard", label: "Dashboard" },
              { value: "forest", label: "Forest" },
            ]}
          />
        </div>
      </div>

      <section className="panel stats-filters" aria-label="Filters">
        <div className="filter-row">
          <GlassSelect
            label="Time"
            className="filter-field time-field"
            value={draft ? "manual" : filter.time}
            onValueChange={(value) => {
              if (!value) return;
              if (value === "manual") setDraft({ from, to: to > TODAY ? TODAY : to });
              else {
                setDraft(null);
                onFilter({ ...filter, time: value as TimeRange });
              }
            }}
            options={TIME_OPTIONS}
            disabled={loading}
          />
          <ProjectFilter projects={projects} chosen={filter.projects} disabled={loading} onChange={(next) => onFilter({ ...filter, projects: next })} />
        </div>
        {/* Manual dates open in a small pop-up under the Time box, so the page below stays where it is. */}
        <Popover open={!!draft} onOpenChange={(open) => (open ? undefined : setDraft(null))} modal={false}>
          <PopoverContent
            anchor=".time-field"
            side="bottom"
            align="start"
            sideOffset={8}
            finalFocus={() => document.querySelector<HTMLElement>('.stats-filters [role="combobox"]')}
            className="manual-pop"
          >
            {draft ? (
              <GlassCard className="manual-card">
                <div className="manual-edit" role="group" aria-label="Manual dates">
                    <div className="filter-row manual-range">
                      <div className="reel-field">
                        <span className="field-label" id="from-label">
                          From
                        </span>
                        <GlassDateReel
                          mode="date"
                          aria-labelledby="from-label"
                          min={YEAR_START}
                          max={TODAY}
                          value={draft.from}
                          onValueChange={(value) => value && setDraft({ ...draft, from: String(value).slice(0, 10) })}
                        />
                      </div>
                      <div className="reel-field">
                        <span className="field-label" id="to-label">
                          To
                        </span>
                        <GlassDateReel
                          mode="date"
                          aria-labelledby="to-label"
                          min={YEAR_START}
                          max={TODAY}
                          value={draft.to}
                          onValueChange={(value) => value && setDraft({ ...draft, to: String(value).slice(0, 10) })}
                        />
                      </div>
                    </div>
                    {draftBad ? (
                      <p className="form-error" role="alert">
                        The start date is after the end date. Move one of them.
                      </p>
                    ) : null}
                    <div className="manual-actions">
                      <GlassButton
                        material="tinted"
                        className="bg-lapis-pale text-lapis"
                        onClick={() => {
                          setDraft(null);
                          focusTime();
                        }}
                      >
                        Cancel
                      </GlassButton>
                      <GlassButton
                        material="tinted"
                        className="bg-lapis text-white"
                        disabled={draftBad}
                        onClick={() => {
                          onFilter({ ...filter, time: "manual", from: draft.from, to: draft.to });
                          setDraft(null);
                          focusTime();
                        }}
                      >
                        Apply
                      </GlassButton>
                    </div>
                  </div>
              </GlassCard>
            ) : null}
          </PopoverContent>
        </Popover>
        {filter.time === "manual" ? (
          <div className="manual-summary">
            <span>{rangeLabel(filter.from, filter.to)}</span>
            <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={() => setDraft({ from: filter.from, to: filter.to })}>
              Change dates
            </GlassButton>
          </div>
        ) : null}
      </section>

      {loading ? (
        <section className="panel" aria-busy="true">
          <Skeleton />
        </section>
      ) : failed ? (
        <section className="panel">
          <div className="error-line" role="alert">
            <span>Stats can’t be read right now. Your saved focus is safe.</span>
            <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={onRetry}>
              Retry
            </GlassButton>
          </div>
        </section>
      ) : noProject ? (
        <section className="panel">
          <p className="muted">No project is chosen. Choose one or more projects, or All projects.</p>
        </section>
      ) : total === 0 ? (
        <section className="panel stats-empty">
          <p className="muted">
            {state === "empty"
              ? view === "forest"
                ? "No trees yet. Each focus session you finish on Today plants one here."
                : "No focus saved yet. Start a timer on Today, and each day’s minutes show here."
              : view === "forest"
                ? "No trees grew in these days for these projects."
                : "No focus was saved in these days for these projects."}
          </p>
          {state === "empty" ? (
            <GlassButton material="tinted" className="bg-lapis text-white" onClick={onGoToday}>
              Go to Today
            </GlassButton>
          ) : null}
        </section>
      ) : view === "forest" ? (
        <Forest sessions={inRange} growing={growing && TODAY >= from && TODAY <= to && chosen(growing.course) ? growing : null} key={`${from}-${to}-${filter.projects?.join() ?? "all"}`} />
      ) : (
        <>
          <GlassCard live className="stats-card" role="group" aria-label="Summary">
            <p className="stats-label">Focused {filter.time === "manual" ? "in these days" : timeLabel}</p>
            <p className="stats-total">{duration(total)}</p>
            <dl className="stats-facts">
              <div>
                <dt>Goal met</dt>
                <dd>
                  {goalDays} of {pastDays.length} {pastDays.length === 1 ? "day" : "days"}
                </dd>
              </div>
              <div>
                <dt>Tasks done</dt>
                <dd>{planned.length ? `${done} of ${planned.length} planned` : "None planned"}</dd>
              </div>
              {planned.length ? (
                <div>
                  <dt>Completion rate</dt>
                  <dd>{percent(done, planned.length)}</dd>
                </div>
              ) : null}
              {showStreak ? (
                <div>
                  <dt>Streak</dt>
                  <dd>
                    {streak} {streak === 1 ? "day" : "days"}
                  </dd>
                </div>
              ) : null}
            </dl>
          </GlassCard>

          <FocusChart days={days} secondsOn={secondsOn} />

          <TopProjects
            sessions={inRange}
            planned={planned}
            // Deadlines in these days that have already passed: missed when the task is still not done.
            dueWork={deadlineWork(tasks, closedWeeks, from, to, chosen)}
            total={total}
          />

          <ClosedWeekTable
            weeks={closedWeeks.filter((week) => addDays(week.start, 6) >= from && week.start <= to)}
            chosen={chosen}
            sessions={sessions.filter((session) => chosen(session.course))}
          />

          <SessionList sessions={inRange} allSessions={sessions} onCorrect={onCorrect} key={`${from}-${to}-${filter.projects?.join() ?? "all"}`} />
        </>
      )}
    </>
  );
}

/** One or more projects, or all of them, from checkable items in a glass menu. */
function ProjectFilter({
  projects,
  chosen,
  disabled,
  onChange,
}: {
  projects: string[];
  chosen: string[] | null;
  disabled: boolean;
  onChange: (next: string[] | null) => void;
}) {
  const isOn = (name: string) => chosen === null || chosen.includes(name);
  const summary = chosen === null ? "All projects" : chosen.length === 1 ? chosen[0] : chosen.length === 0 ? "No project" : `${chosen.length} projects`;
  function toggle(name: string, on: boolean) {
    const current = chosen ?? projects;
    const next = on ? [...current, name] : current.filter((item) => item !== name);
    // Every project ticked is the same as All.
    onChange(projects.every((item) => next.includes(item)) ? null : projects.filter((item) => next.includes(item)));
  }
  // The kit's own popup, as the Time select uses it: the list stretches out under the button, which stays.
  const popup = useGlassPopup({ matchWidth: true });
  return (
    <div className="filter-field">
      <span className="field-label" id="project-label">
        Project
      </span>
      <Menu>
        <MenuTrigger data-glass-host="" aria-labelledby="project-label project-value" disabled={disabled}
          // The same look as the Time select's button.
          className="flex h-12 w-full cursor-pointer items-center justify-between rounded-full border border-black/10 bg-white/60 pr-4 pl-5 text-[15px] font-medium text-neutral-900 dark:border-white/15 dark:bg-white/10 dark:text-[var(--ink)] outline-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900"
        >
          <GlassPopupAnchor popup={popup} />
          <span id="project-value" className="filter-value">
            {summary}
          </span>
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 opacity-60">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </MenuTrigger>
        <MenuContent data-glass-popup="" data-glass-skip="" sideOffset={12} className="rounded-3xl p-1.5 text-[15px] text-neutral-900 outline-none data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900">
          <GlassPopupSurface popup={popup} />
          <div role="group" aria-label="Projects" className="max-h-72 overflow-y-auto rounded-[18px] outline-none">
            <GlassMenuCheckboxItem value="all" style={{ "--glass-i": 0 } as CSSProperties} checked={chosen === null} onCheckedChange={(on) => onChange(on ? null : [])}>
              All projects
            </GlassMenuCheckboxItem>
            <GlassMenuSeparator />
            {projects.map((name, index) => (
              <GlassMenuCheckboxItem key={name} value={name} style={{ "--glass-i": index + 1 } as CSSProperties} checked={isOn(name)} onCheckedChange={(on) => toggle(name, on)}>
                {name}
              </GlassMenuCheckboxItem>
            ))}
          </div>
        </MenuContent>
      </Menu>
    </div>
  );
}

const GOAL_SHARE = 0.6; // with no taller bar, the goal line sits at 60% of the plot
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const MONTH_LONG = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
const monthOf = (date: string) => new Date(`${date}T00:00:00Z`);

type Bar = { key: string; label: string; name: string; seconds: number; future: boolean; today: boolean; showLabel: boolean };

/**
 * Up to a month: one bar a day. Longer: one bar a month, its average day. The goal line is always
 * the daily goal, and each bar has its minutes as text, so nothing depends on height alone.
 */
function FocusChart({ days, secondsOn }: { days: string[]; secondsOn: (date: string) => number }) {
  const byMonth = days.length > 31;
  let bars: Bar[];
  if (!byMonth) {
    bars = days.map((date, index) => ({
      key: date,
      label: days.length <= 7 ? dayShort(date) : String(dayOfMonth(date)),
      name: `${dayName(date)} ${dayOfMonth(date)}`,
      seconds: date > TODAY ? 0 : secondsOn(date),
      future: date > TODAY,
      today: date === TODAY,
      // In a long range, label the first, every 5th day and today.
      showLabel: days.length <= 7 || index === 0 || dayOfMonth(date) % 5 === 0 || date === TODAY,
    }));
  } else {
    const months = [...new Set(days.map((date) => date.slice(0, 7)))];
    bars = months.map((month) => {
      const past = days.filter((date) => date.startsWith(month) && date <= TODAY);
      const sum = past.reduce((total, date) => total + secondsOn(date), 0);
      const first = `${month}-01`;
      return {
        key: month,
        label: MONTH.format(monthOf(first)),
        name: MONTH_LONG.format(monthOf(first)),
        seconds: past.length ? sum / past.length : 0,
        future: past.length === 0,
        today: TODAY.startsWith(month),
        showLabel: true,
      };
    });
  }
  const goal = FOCUS_GOAL_MIN * 60;
  const top = Math.max(...bars.map((bar) => bar.seconds), goal / GOAL_SHARE);
  const todayBar = bars.find((bar) => bar.today && !byMonth);
  return (
    <section className="panel" aria-labelledby="stats-chart">
      <div className="panel-head">
        <h2 id="stats-chart">{byMonth ? "Average focus a day, by month" : "Focus per day"}</h2>
        {todayBar ? <span className="count">Today {duration(todayBar.seconds)}</span> : null}
      </div>
      <div className={`chart${bars.length > 7 ? " is-dense" : ""}`}>
        <span className="chart-goal" style={{ bottom: `calc(22px + ${(goal / top).toFixed(4)} * (100% - 40px))` }} aria-hidden="true">
          <span>goal</span>
        </span>
        <ol className="chart-bars" aria-label={byMonth ? "Average focus a day, by month" : "Focus per day"} style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
          {bars.map((bar) => {
            const minutes = Math.floor(bar.seconds / 60);
            const met = bar.seconds >= goal;
            return (
              <li
                key={bar.key}
                className={`${bar.today ? "is-today" : ""}${bar.future ? " is-future" : ""}${met ? " is-met" : ""}`}
                aria-label={`${bar.name}: ${bar.future ? "not yet" : `${minutes} min${byMonth ? " a day" : ""}${met ? ", goal met" : ""}`}${bar.today ? (byMonth ? ", this month" : ", today") : ""}`}
              >
                <span className="chart-value" aria-hidden="true">
                  {bar.future || bars.length > 14 ? "" : minutes}
                </span>
                <span className="chart-slot" aria-hidden="true">
                  {!bar.future && bar.seconds > 0 ? <span className="chart-bar" style={{ height: `${(bar.seconds / top) * 100}%` }} /> : null}
                </span>
                <span className="chart-day" aria-hidden="true">
                  {bar.showLabel ? bar.label : ""}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="note stats-caption">
        {byMonth ? `the line marks the ${FOCUS_GOAL_MIN} min daily goal; each bar is a month’s average day` : `the line marks the ${FOCUS_GOAL_MIN} min daily goal`}
      </p>
    </section>
  );
}

const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

/**
 * Work whose deadline fell in these days and has passed, each marked missed or not by its deadline alone.
 * The planned day plays no part: a task planned Monday, done Wednesday, due Friday met its deadline.
 * A live task is missed when it is still open, or was checked off after its deadline. Sample history with no
 * live task left counts as it stood when its week closed, which was after its deadline.
 */
function deadlineWork(tasks: Task[], closedWeeks: ClosedWeek[], from: string, to: string, chosen: (course: string) => boolean): PlannedWork[] {
  const passed = (deadline?: string): deadline is string => !!deadline && deadline >= from && deadline <= to && deadline < TODAY;
  const live = tasks
    .filter((task) => passed(task.deadline) && chosen(task.course))
    .map((task) => ({ course: task.course, done: task.done && (!task.doneOn || task.doneOn <= task.deadline!) }));
  const ids = new Set(tasks.map((task) => task.id));
  const history = closedWeeks.flatMap((week) =>
    week.items
      .filter((item) => !ids.has(item.taskId) && passed(item.deadline) && item.deadline! <= addDays(week.start, 6) && chosen(item.course))
      .map((item) => ({ course: item.course, done: item.done })),
  );
  return [...live, ...history];
}

/** Planned work for the counts: a live task, or an item saved in a closed week. */
type PlannedWork = { course: string; done: boolean };

/** Each project in the range: time spent, its share of all focus, and how much planned work got done. Most time first. */
function TopProjects({ sessions, planned, dueWork, total }: { sessions: FocusSession[]; planned: PlannedWork[]; dueWork: PlannedWork[]; total: number }) {
  const names = [...new Set([...sessions.map((session) => session.course), ...planned.map((task) => task.course), ...dueWork.map((task) => task.course)])];
  const rows = names
    .map((name) => {
      const seconds = sessions.filter((session) => session.course === name).reduce((sum, session) => sum + session.seconds, 0);
      const tasks = planned.filter((task) => task.course === name);
      const due = dueWork.filter((task) => task.course === name);
      return { name, seconds, done: tasks.filter((task) => task.done).length, planned: tasks.length, due: due.length, missed: due.filter((task) => !task.done).length };
    })
    .sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name));
  return (
    <section className="panel" aria-labelledby="stats-projects">
      <div className="panel-head">
        <h2 id="stats-projects">Top projects</h2>
        <span className="count">{rows.length}</span>
      </div>
      <ol className="list top-projects">
        {rows.map((row) => (
          <li key={row.name} className="top-project">
            <div className="top-project-line">
              <span className="row-title">{row.name}</span>
              <span className="session-time">{duration(row.seconds)}</span>
            </div>
            <div className="share-bar" aria-hidden="true">
              <span style={{ width: total ? `${(row.seconds / total) * 100}%` : "0%" }} />
            </div>
            <div className="row-meta">
              {total ? `${percent(row.seconds, total)} of focus` : "No focus yet"}
              {" · "}
              {row.planned ? `${row.done} of ${row.planned} tasks done · ${percent(row.done, row.planned)} complete` : "No tasks planned"}
              {" · "}
              {row.due ? `Missed deadline rate ${percent(row.missed, row.due)}` : "No deadlines passed"}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Closed weeks, newest first: focus, and the planned work done or missed as it stood at closing. */
function ClosedWeekTable({ weeks, chosen, sessions }: { weeks: ClosedWeek[]; chosen: (course: string) => boolean; sessions: FocusSession[] }) {
  const rows = [...weeks]
    .sort((a, b) => b.start.localeCompare(a.start))
    .map((week) => {
      const items = week.items.filter((item) => chosen(item.course));
      const end = addDays(week.start, 6);
      const focus = sessions.filter((session) => session.date >= week.start && session.date <= end).reduce((sum, session) => sum + session.seconds, 0);
      const done = items.filter((item) => item.done).length;
      return { start: week.start, end, focus, done, total: items.length, missed: items.length - done };
    });
  const sum = (key: "focus" | "done" | "total" | "missed") => rows.reduce((total, row) => total + row[key], 0);
  const label = (start: string, end: string) => {
    const a = `${MONTH.format(monthOf(start))} ${dayOfMonth(start)}`;
    return start.slice(5, 7) === end.slice(5, 7) ? `${a} – ${dayOfMonth(end)}` : `${a} – ${MONTH.format(monthOf(end))} ${dayOfMonth(end)}`;
  };
  return (
    <section className="panel" aria-labelledby="stats-weeks">
      <details className="sessions-all">
        <summary>
          <h2 id="stats-weeks">By closed week</h2>
          <span className="count">{rows.length === 1 ? "1 week" : `${rows.length} weeks`}</span>
        </summary>
        {rows.length ? (
          <div className="week-table-wrap">
            <table className="week-table">
              <thead>
                <tr>
                  <th scope="col">Week</th>
                  <th scope="col">Focus</th>
                  <th scope="col">Done</th>
                  <th scope="col">Missed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.start}>
                    <th scope="row">{label(row.start, row.end)}</th>
                    <td>{duration(row.focus)}</td>
                    <td>
                      {row.done} of {row.total}
                    </td>
                    <td>{row.missed}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">All closed weeks</th>
                  <td>{duration(sum("focus"))}</td>
                  <td>
                    {sum("done")} of {sum("total")}
                  </td>
                  <td>{sum("missed")}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="muted week-table-empty">No closed week in these days.</p>
        )}
        <p className="note stats-caption">missed counts planned work still unfinished when its week closed, even if it was carried over and finished later</p>
      </details>
    </section>
  );
}

/** Saved sessions by day, newest first. The section and each day start folded; long ranges show 14 days at a time. */
function SessionList({
  sessions,
  allSessions,
  onCorrect,
}: {
  sessions: FocusSession[];
  /** Every saved session, for a day's full total in the correction preview. */
  allSessions: FocusSession[];
  onCorrect: (id: string, fix: Correction) => void;
}) {
  const [shown, setShown] = useState(DAYS_PER_PAGE);
  const [correcting, setCorrecting] = useState<string | null>(null);
  const target = allSessions.find((session) => session.id === correcting) ?? null;
  const dayTotal = target ? allSessions.filter((session) => session.date === target.date).reduce((sum, session) => sum + session.seconds, 0) : 0;
  const close = (id: string) => window.setTimeout(() => document.querySelector<HTMLElement>(`[data-session="${id}"] button`)?.focus(), 50);
  const dates = [...new Set(sessions.map((session) => session.date))].sort().reverse();
  const visible = dates.slice(0, shown);
  return (
    <section className="panel" aria-labelledby="stats-sessions">
      <details className="sessions-all">
        <summary>
          <h2 id="stats-sessions">Sessions</h2>
          <span className="count">
            {sessions.length} on {dates.length} {dates.length === 1 ? "day" : "days"}
          </span>
        </summary>
      <div className="session-days">
        {visible.map((date) => {
          const list = sessions.filter((session) => session.date === date);
          const total = list.reduce((sum, session) => sum + session.seconds, 0);
          return (
            <details key={date} className="session-day">
              <summary>
                <span className="session-day-name">{`${date === TODAY ? "Today · " : ""}${dayName(date)}, ${MONTH.format(monthOf(date))} ${dayOfMonth(date)}`}</span>
                <span className="session-day-meta">
                  {list.length} {list.length === 1 ? "session" : "sessions"} · {duration(total)}
                </span>
              </summary>
              <ul className="list">
                {list.map((session) => (
                  <li key={session.id} data-session={session.id} className="row session-row">
                    <div className="row-main">
                      <div className="row-title">{session.title}</div>
                      <div className="row-meta">
                        {session.course}
                        {session.original !== undefined ? ` · corrected from ${duration(session.original)}` : ""}
                      </div>
                    </div>
                    <span className="session-time">{duration(session.seconds)}</span>
                    <GlassButton
                      material="tinted"
                      size="sm"
                      className="bg-lapis-pale text-lapis"
                      aria-label={`Correct the time for ${session.title}, ${duration(session.seconds)}`}
                      onClick={() => setCorrecting(session.id)}
                    >
                      Correct
                    </GlassButton>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
      {dates.length > shown ? (
        <div className="more-days">
          <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={() => setShown((count) => count + DAYS_PER_PAGE)}>
            Show {Math.min(DAYS_PER_PAGE, dates.length - shown)} more days
          </GlassButton>
          <span className="muted">
            {shown} of {dates.length} days shown
          </span>
        </div>
      ) : null}
      </details>
      <CorrectSession
        session={target}
        dayTotal={dayTotal}
        onSave={(id, fix) => {
          onCorrect(id, fix);
          setCorrecting(null);
          close(id);
        }}
        onClose={() => {
          if (correcting) close(correcting);
          setCorrecting(null);
        }}
      />
    </section>
  );
}
