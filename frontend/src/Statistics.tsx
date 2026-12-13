import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ApiError, getStatistics, getStreaks, type SavedSession, type StatisticsState, type StreakState } from "./api";
import { Corrections } from "./Corrections";
import { StreakCard } from "./DailyStreak";
import { ForestCollection } from "./Forest";
import { savedDuration } from "./savedTime";
import {
  chartScale, compactDuration, compactMinutes, dayLabel, eachDay, formatDay, formatRange,
  monthRange, previousMonthAverage, savedOn, serviceDay, sumBetween, weekOf, wholeMinutes, yearRange,
} from "./statsModel";
import { DayCalendar } from "./DayCalendar";
import { EmptyState } from "./EmptyState";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GLASS_ACCENT_PALE, GLASS_HIGHLIGHT } from "./glassTheme";
import { TintedButton } from "./TintedButton";

const STATS_VIEW_OPTIONS = [{ value: "dashboard", label: "Dashboard" }, { value: "forest", label: "Forest" }] as const;
const RANGE_OPTIONS = [
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "year", label: "This year" },
  { value: "all", label: "All time" },
  { value: "manual", label: "Manual" },
] as const;

type Range = { start: string; end: string };
type Preset = "week" | "month" | "year" | "all" | "manual";
type Choice = { preset: Preset; manual: Range | null; projectIds: string[] | null };
type Shown = { report: StatisticsState; range: Range };

function failureText(caught: unknown): string {
  return caught instanceof ApiError && caught.status === 404
    ? "Statistics need the updated local service. Restart BearPlans, then use Retry."
    : `${caught instanceof ApiError ? caught.message : "Could not load statistics."} Your saved sessions are safe.`;
}

function selectedRange(today: string, days: StatisticsState["days"], choice: Choice): Range {
  if (choice.preset === "week") {
    const week = weekOf(today);
    return { start: week.start, end: week.end };
  }
  if (choice.preset === "month") return monthRange(today);
  if (choice.preset === "year") return yearRange(today);
  if (choice.preset === "all") {
    const earliest = days.reduce<string | null>((min, day) => min === null || day.date < min ? day.date : min, null);
    return { start: earliest ?? today, end: today };
  }
  const manual = choice.manual ?? { start: today, end: today };
  return manual.start <= manual.end ? manual : { start: manual.end, end: manual.start };
}

function statisticsQuery(today: string, days: StatisticsState["days"], choice: Choice) {
  const range = selectedRange(today, days, choice);
  return { range, query: { start: range.start, end: range.end, projectIds: choice.projectIds ?? undefined } };
}

export function Statistics({ visible }: { visible: boolean }) {
  const [base, setBase] = useState<StatisticsState | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [streak, setStreak] = useState<StreakState | null>(null);
  const [streakError, setStreakError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"dashboard" | "forest">("dashboard");
  const [preset, setPreset] = useState<Preset>("week");
  const [manual, setManual] = useState<Range | null>(null);
  const [projectIds, setProjectIds] = useState<string[] | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const visibleRef = useRef(visible);
  const baseRef = useRef(base);
  const choiceRef = useRef<Choice>({ preset, manual, projectIds });
  const rangeTabs = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  visibleRef.current = visible;
  baseRef.current = base;
  choiceRef.current = { preset, manual, projectIds };

  const begin = useCallback(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const current = ++generation.current;
    return { signal: controller.signal, live: () => !controller.signal.aborted && current === generation.current && visibleRef.current };
  }, []);

  const refresh = useCallback(async () => {
    if (!visibleRef.current || document.visibilityState === "hidden") return;
    const { signal, live } = begin();
    setLoading(true);
    setError(null);
    const [stats, streakResult] = await Promise.allSettled([
      getStatistics(signal), getStreaks(signal).then(validStreak)]);
    if (!live()) return;
    setStreakError(streakResult.status === "rejected" ? "Could not load your daily streak." : null);
    if (streakResult.status === "fulfilled") setStreak(streakResult.value);
    if (stats.status !== "fulfilled") {
      setError(failureText(stats.reason));
      setLoading(false);
      return;
    }
    setBase(stats.value);
    const choice = choiceRef.current;
    const { range, query } = statisticsQuery(stats.value.today, stats.value.days, choice);
    try {
      const report = await getStatistics(signal, query);
      if (!live()) return;
      setShown({ report, range });
      setError(null);
    } catch (caught) {
      if (!live()) return;
      setError(failureText(caught));
    }
    setLoading(false);
  }, [begin]);

  const reloadFiltered = useCallback(async () => {
    const stats = baseRef.current;
    if (!visibleRef.current || !stats || document.visibilityState === "hidden") return;
    const { signal, live } = begin();
    const { range, query } = statisticsQuery(stats.today, stats.days, choiceRef.current);
    setLoading(true);
    try {
      const report = await getStatistics(signal, query);
      if (!live()) return;
      setShown({ report, range });
      setError(null);
    } catch (caught) {
      if (!live()) return;
      setError(failureText(caught));
    }
    setLoading(false);
  }, [begin]);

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

  useEffect(() => {
    if (!baseRef.current) return;
    void reloadFiltered();
    // The choice is read from the latest render. Base identity is not a dependency:
    // refresh() already loads the filtered report for the current choice.
  }, [preset, manual, projectIds, reloadFiltered]);

  const closeCalendar = useCallback(() => {
    setCalendarOpen(false);
    // Chosen from the range tabs: return to the checked radio (now Manual).
    (opener.current ?? rangeTabs.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]'))?.focus();
  }, []);
  const openCalendar = (from: HTMLElement | null) => {
    opener.current = from;
    setManual((current) => current ?? (base ? { start: base.today, end: base.today } : current));
    setPreset("manual");
    setCalendarOpen(true);
  };

  const projects = base?.projects ?? [];
  const scopeNames = projectIds
    ? projects.filter((project) => projectIds.includes(project.project_id)).map((project) => project.name)
    : [];
  const scopeText = projectIds ? scopeNames.join(", ") : "All";
  const liveRange = base ? selectedRange(base.today, base.days, { preset, manual, projectIds }) : null;
  const chosenNames = projectIds
    ? new Set(projects.filter((project) => projectIds.includes(project.project_id)).map((project) => project.name))
    : null;

  const toggleProject = (id: string) => {
    const allIds = projects.map((project) => project.project_id);
    // All means no subset yet. The first project click narrows to that project,
    // including when it is the only one. An empty subset returns to All.
    if (projectIds === null) {
      setProjectIds([id]);
      return;
    }
    const current = new Set(projectIds);
    if (current.has(id)) current.delete(id);
    else current.add(id);
    setProjectIds(current.size === 0 ? null : allIds.filter((item) => current.has(item)));
  };

  const inScope = (projectName: string, day: string) => {
    if (!liveRange || day < liveRange.start || day > liveRange.end) return false;
    return chosenNames === null || chosenNames.has(projectName);
  };

  const subLine = liveRange ? (liveRange.start === liveRange.end ? formatDay(liveRange.start) : formatRange(liveRange.start, liveRange.end)) : null;

  return <section hidden={!visible} className="ins-stats" aria-label="Statistics" aria-busy={loading}>
    <div className="screen-head ins-head">
      <div>
        <p className="crumb" aria-hidden="true">Stats › {view === "forest" ? "Forest" : "Dashboard"}</p>
        <h2 id="stats-heading" className="ins-title">Stats</h2>
        {subLine ? <p className="sub">{subLine}</p> : null}
      </div>
      <div className="head-controls">
        <GlassTabs
          aria-label="Stats view"
          className="ins-switch"
          highlightClassName={GLASS_HIGHLIGHT}
          value={view}
          onValueChange={setView}
          options={STATS_VIEW_OPTIONS}
        />
      </div>
    </div>
    <div className="ins-top">
      {base && liveRange ? <section className="panel ins-filters" aria-label="Filters">
        <div ref={rangeTabs} className="ins-filter">
          <span className="ins-filter-label" aria-hidden="true">Day range</span>
          <GlassTabs
            aria-label="Day range"
            size="sm"
            highlightClassName={GLASS_HIGHLIGHT}
            value={preset}
            onValueChange={(next) => {
              if (next === "manual") openCalendar(null);
              else setPreset(next);
            }}
            options={RANGE_OPTIONS}
          />
        </div>
        {preset === "manual" && manual ? <TintedButton tone="surface" className="ins-dates" onClick={(event) => openCalendar(event.currentTarget)}>
          {manual.start === manual.end ? formatDay(manual.start) : formatRange(manual.start, manual.end)}
        </TintedButton> : null}
        <ProjectMenu projects={projects} projectIds={projectIds} label={scopeText} onToggle={toggleProject} onAll={() => setProjectIds(null)} />
        <p className="note ins-scope">{scopeText}</p>
      </section> : null}
      <StreakCard state={streak} loading={loading && !streak} error={streakError} onRefresh={() => void refresh()} />
    </div>

    {loading && !shown ? <section className="panel" aria-busy="true"><p role="status" className="muted">Loading statistics…</p></section> : null}
    {error && !shown ? <section className="panel ins-failure" role="alert">
      <h3>Stats can’t be read right now</h3>
      <p className="muted">{error}</p>
      <GlassButton material="tinted" className={GLASS_ACCENT_PALE} disabled={loading} onClick={() => void refresh()}>Retry</GlassButton>
    </section> : null}
    {error && shown ? <section className="panel" role="alert">
      <p className="error-line"><span>{error} Showing the last loaded statistics.</span>
        <GlassButton material="tinted" className={GLASS_ACCENT_PALE} disabled={loading} onClick={() => void refresh()}>Retry</GlassButton></p>
    </section> : null}

    {base ? <div className="ins-stage">
      {(view === "dashboard" && shown) || (view === "forest" && liveRange) ? <div className="ins-stage-body">
        {view === "dashboard" && shown ? <Dashboard base={base} shown={shown} streak={streak} visible={visible}
          includeSession={(session) => inScope(session.project_name, serviceDay(session.finished_at, base.timezone))}
          onApplied={() => void refresh()} /> : null}
        {view === "forest" && liveRange ? <ForestCollection visible={visible} lastSessionId={null}
          include={(tree) => inScope(tree.project_name, serviceDay(tree.finished_at, base.timezone))} /> : null}
      </div> : null}
    </div> : null}
    {calendarOpen && base && manual ? <DayCalendar today={base.today} range={manual} onChange={setManual} onClose={closeCalendar} /> : null}
  </section>;
}

function ProjectMenu({ projects, projectIds, label, onToggle, onAll }: {
  projects: StatisticsState["projects"]; projectIds: string[] | null; label: string;
  onToggle: (id: string) => void; onAll: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = useId();
  const included = (id: string) => projectIds === null || projectIds.includes(id);
  const matches = projects.filter((project) => {
    const needle = query.trim().toLowerCase();
    return needle === "" || project.name.toLowerCase().includes(needle);
  });

  const restoreFocus = useRef(false);
  const slotWidth = useRef<number | null>(null);
  const close = useCallback((focusButton: boolean) => {
    restoreFocus.current = focusButton;
    setOpen(false);
    setQuery("");
  }, []);

  useEffect(() => {
    if (!open) {
      if (restoreFocus.current) {
        restoreFocus.current = false;
        button.current?.focus();
      }
      return;
    }
    search.current?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof Element && target.closest("dialog")) return;
      event.preventDefault();
      close(true);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, close]);

  const move = (event: ReactKeyboardEvent<HTMLElement>, delta: number) => {
    const nodes = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
    if (!nodes.length) return;
    event.preventDefault();
    const index = nodes.findIndex((node) => node === document.activeElement);
    const next = index < 0 ? (delta > 0 ? 0 : nodes.length - 1) : (index + delta + nodes.length) % nodes.length;
    nodes[next]?.focus();
  };
  const onArrows = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowDown") move(event, 1);
    else if (event.key === "ArrowUp") move(event, -1);
  };

  const openMenu = () => {
    const measured = button.current?.getBoundingClientRect().width ?? 0;
    slotWidth.current = measured > 0 ? measured : null;
    setOpen(true);
  };

  return <div className="ins-filter"><span className="ins-filter-label" aria-hidden="true">Projects</span>
    <div className="ins-projects" ref={root}>
      {open ? <input ref={search} className="ins-projects-search" type="search" aria-label="Find a project"
        aria-controls={listId} value={query} style={slotWidth.current ? { width: slotWidth.current } : undefined}
        onChange={(event) => setQuery(event.target.value)} onKeyDown={onArrows} />
        : <TintedButton ref={button} tone="surface" size="sm" type="button" className="ins-projects-button" aria-haspopup="listbox" aria-expanded={false}
          aria-controls={listId} aria-label={`Projects, ${label}`} onClick={openMenu}
          icon={<span className="icon icon-chevron ins-projects-chevron" aria-hidden="true" />} iconPosition="end">{label}</TintedButton>}
      {open ? <ul id={listId} className="ins-projects-menu" role="listbox" aria-label="Projects" aria-multiselectable="true">
        <li role="none">
          <button type="button" role="option" aria-selected={projectIds === null}
            onPointerDown={(event) => event.stopPropagation()} onClick={onAll} onKeyDown={onArrows}>All projects</button>
        </li>
        {matches.map((project) => <li role="none" key={project.project_id}>
          <button type="button" role="option" aria-selected={included(project.project_id)}
            onPointerDown={(event) => event.stopPropagation()} onClick={() => onToggle(project.project_id)} onKeyDown={onArrows}>{project.name}</button>
        </li>)}
      </ul> : null}
    </div>
  </div>;
}

function validStreak(value: StreakState): StreakState {
  if (!value || !Array.isArray(value.days) || typeof value.today !== "string" || typeof value.current_streak !== "number"
    || typeof value.threshold_microseconds !== "number" || value.threshold_microseconds <= 0) throw new Error("Invalid streak response");
  return value;
}

function Dashboard({ base, shown, streak, visible, includeSession, onApplied }: {
  base: StatisticsState; shown: Shown; streak: StreakState | null; visible: boolean;
  includeSession: (session: SavedSession) => boolean; onApplied: () => void;
}) {
  const saved = savedOn(shown.report);
  const focused = sumBetween(saved, shown.range.start, shown.range.end);
  const weeks = shown.report.weeks ?? [];
  const week = weekOf(base.today);
  const weekChart = shown.range.start === week.start && shown.range.end === week.end;
  return <>
    <section className="ins-summary" aria-label="Summary">
      <Tile hero label="Focused" value={compactDuration(focused)} exact={savedDuration(focused)} />
      <Tile label="Tasks done" value={String(shown.report.completion.completed)} caption={`of ${shown.report.completion.total} planned`} />
      <Tile label="Missed tasks" value={weeks.length ? String(shown.report.missed ?? 0) : "—"}
        caption={weeks.length ? undefined : "No closed week in this range."} />
    </section>
    <FocusChart dates={eachDay(shown.range.start, shown.range.end)} saved={saved} today={base.today}
      goal={streak ? wholeMinutes(streak.threshold_microseconds) : null}
      average={weekChart ? previousMonthAverage(savedOn(base), week.start) : null}
      emptyHint={weekChart ? "Start a timer on Today and each day’s minutes appear here." : "Saved focus in this range will appear here."} />
    {weeks.length ? <ByClosedWeek state={shown.report} saved={saved} /> : null}
    <Corrections visible={visible} onApplied={onApplied} toastVisible={visible} title="History"
      emptyHint="Saved sessions in this range will appear here." include={includeSession} />
  </>;
}

function Tile({ label, value, exact, caption, hero = false }: { label: string; value: string; exact?: string; caption?: string; hero?: boolean }) {
  return <div className={`ins-tile${hero ? " is-hero" : ""}`}>
    <p className="ins-tile-label">{label}</p>
    <p className="ins-tile-value" title={exact}>{value}</p>
    {caption ? <p className="ins-tile-caption">{caption}</p> : null}
  </div>;
}

const PLOT = 180;
const LABEL_GAP = 15;

function FocusChart({ dates, saved, today, goal, average, emptyHint }: {
  dates: string[]; saved: Map<string, number>; today: string; goal: number | null;
  average: { month: string; minutes: number | null } | null; emptyHint: string;
}) {
  const days = dates.map((date) => ({
    date, future: date > today,
    minutes: date > today ? 0 : wholeMinutes(saved.get(date) ?? 0),
    exact: date > today ? 0 : saved.get(date) ?? 0,
  }));
  const todayMinutes = days.find((day) => day.date === today)?.minutes ?? 0;
  const empty = days.every((day) => day.minutes === 0);
  const { top, step } = chartScale([...days.map((day) => day.minutes), goal ?? 0, average?.minutes ?? 0]);
  const y = (minutes: number) => PLOT - (minutes / top) * PLOT;
  const ticks = Array.from({ length: top / step + 1 }, (_, index) => index * step);
  const refs = [goal !== null ? { kind: "goal", minutes: goal, text: `goal ${goal}` } : null,
    average?.minutes != null ? { kind: "avg", minutes: average.minutes, text: `avg ${average.minutes}` } : null]
    .filter((ref): ref is { kind: string; minutes: number; text: string } => ref !== null)
    .sort((a, b) => b.minutes - a.minutes)
    .map((ref) => ({ ...ref, at: y(ref.minutes) }));
  refs.forEach((ref, index) => { if (index && ref.at < refs[index - 1].at + LABEL_GAP) ref.at = refs[index - 1].at + LABEL_GAP; });
  const tickLabels = ticks.filter((tick) => !refs.some((ref) => Math.abs(ref.at - y(tick)) < LABEL_GAP))
    .map((tick) => ({ tick, text: tick === top ? `${tick} min` : String(tick) }));
  const titleId = useId();
  const headline = average
    ? `Today ${compactMinutes(todayMinutes)} · ${average.minutes !== null ? `${average.month} average ${average.minutes} min a day` : `no focus saved in ${average.month} to average yet`}`
    : `Today ${compactMinutes(todayMinutes)}`;
  const wide = dates.length > 14;

  return <section className="panel ins-chart" aria-labelledby={titleId}>
    <div className="panel-head">
      <h2 id={titleId}>Focus per day</h2>
      {empty ? null : <span className="count">{headline}</span>}
    </div>
    {empty ? <EmptyState className="ins-chart-empty" hint={emptyHint} /> : <div className={`ins-chart-scroll${wide ? " is-wide" : ""}`}>
      <div className="ins-plot" style={{ "--bar-count": String(dates.length) } as CSSProperties}>
        <div className="ins-plot-area" aria-hidden="true">
          {ticks.filter((tick) => tick > 0).map((tick) => <span key={tick} className="ins-gridline" style={{ top: y(tick) }} />)}
          {refs.map((ref) => <span key={ref.kind} className={`ins-refline is-${ref.kind}`} style={{ top: y(ref.minutes) }} />)}
        </div>
        <div className="ins-axis" aria-hidden="true">
          {tickLabels.map(({ tick, text }) => <span key={tick} style={{ top: y(tick) }}>{text}</span>)}
          {refs.map((ref) => <span key={ref.kind} className={`is-${ref.kind}`} style={{ top: ref.at }}>{ref.text}</span>)}
        </div>
        <ol className="ins-bars" aria-label="Focus per day">
          {days.map((day) => <li key={day.date} className={`${day.date === today ? "is-today" : ""}${day.future ? " is-future" : ""}`}
            tabIndex={day.future ? undefined : 0} title={day.future ? undefined : savedDuration(day.exact)}
            aria-label={`${dayLabel(day.date)}: ${day.future ? "not yet" : compactMinutes(day.minutes)}${day.date === today ? ", today" : ""}`}>
            <span className="ins-bar-slot" aria-hidden="true">
              {!day.future && day.minutes > 0 ? <span className="ins-bar" style={{ height: (Math.min(day.minutes, top) / top) * PLOT }} /> : null}
              {!day.future ? <span className="ins-tooltip" style={{ bottom: (Math.min(day.minutes, top) / top) * PLOT + 8 }}>{compactMinutes(day.minutes)}</span> : null}
            </span>
            <span className="ins-day" aria-hidden="true">{dayLabel(day.date)}</span>
          </li>)}
        </ol>
      </div>
    </div>}
  </section>;
}

function Breakdown({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <section className="panel ins-breakdown">
    <button type="button" className="panel-disclosure" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
      <span className="icon icon-chevron" aria-hidden="true" />{label}</button>
    <div id={id} className="ins-breakdown-body" hidden={!open}>{children}</div>
  </section>;
}

function ByClosedWeek({ state, saved }: { state: StatisticsState; saved: Map<string, number> }) {
  const weeks = state.weeks ?? [];
  return <Breakdown label={`By closed week · ${weeks.length}`}>
    <table className="ins-table" aria-label="Weekly statistics">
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
    <p className="note ins-caption">Missed counts planned work still unfinished when its week closed, once per week, even if it was carried over and finished later. Open weeks are not counted.</p>
  </Breakdown>;
}

