import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ApiError, getStatistics, getStreaks, type SavedSession, type StatisticsState, type StreakState } from "./api";
import { Corrections } from "./Corrections";
import { ForestCollection } from "./Forest";
import { savedDuration } from "./savedTime";
import {
  chartScale, compactDuration, compactMinutes, dayLabel, dayShort, eachDay, formatLongDay, formatLongRange, formatRange,
  monthRange, previousMonthAverage, savedOn, serviceDay, sumBetween, weekOf, wholeMinutes, yearRange,
} from "./statsModel";
import { DayCalendar } from "./DayCalendar";
import { EmptyState } from "./EmptyState";
import { GlassButton, GlassCard, GlassTabs } from "@/components/liquid-glass";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GLASS_ACCENT_PALE, GLASS_HIGHLIGHT } from "./glassTheme";
import { TintedButton } from "./TintedButton";
import { useRewardsHidden } from "./rewardVisibility";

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
  const [chosenView, setView] = useState<"dashboard" | "forest">("dashboard");
  const rewardsHidden = useRewardsHidden();
  const view = rewardsHidden ? "dashboard" : chosenView;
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
      getStatistics(signal), rewardsHidden ? Promise.resolve(null) : getStreaks(signal).then(validStreak)]);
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
  }, [begin, rewardsHidden]);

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
    (opener.current ?? rangeTabs.current?.querySelector<HTMLElement>('[role="combobox"]'))?.focus();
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

  const subLine = liveRange ? (liveRange.start === liveRange.end ? formatLongDay(liveRange.start) : formatLongRange(liveRange.start, liveRange.end)) : null;

  return <section hidden={!visible} className="ins-stats" aria-label="Statistics" aria-busy={loading}>
    <div className="screen-head ins-head">
      <div>
        <h2 id="stats-heading" className="ins-title">Stats</h2>
        {subLine ? <p className="sub">{subLine}</p> : null}
      </div>
      <div className="head-controls ins-controls">
        {base && liveRange ? <section className="ins-filters" aria-label="Filters">
          <div ref={rangeTabs} className="ins-time-slot">
            <GlassSelect
              label="Time"
              className="ins-time"
              value={preset}
              onValueChange={(next) => {
                if (!next) return;
                if (next === "manual") openCalendar(null);
                else setPreset(next as Preset);
              }}
              options={[...RANGE_OPTIONS]}
            />
          {preset === "manual" && manual ? <TintedButton tone="surface" className="ins-dates" onClick={(event) => openCalendar(event.currentTarget)}>
            {manual.start === manual.end ? formatLongDay(manual.start) : formatLongRange(manual.start, manual.end)}
          </TintedButton> : null}
          </div>
          <ProjectMenu projects={projects} projectIds={projectIds} label={scopeText} onToggle={toggleProject} onAll={() => setProjectIds(null)} />
          <p className={`note ins-scope${projectIds ? "" : " is-all"}`}>{scopeText}</p>
        </section> : null}
        {!rewardsHidden ? <GlassTabs
          aria-label="Stats view"
          size="lg"
          highlightClassName={GLASS_HIGHLIGHT}
          value={view}
          onValueChange={setView}
          options={STATS_VIEW_OPTIONS}
        /> : null}
      </div>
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
        {view === "dashboard" && shown ? <Dashboard base={base} shown={shown} streak={rewardsHidden ? null : streak} visible={visible} preset={preset} allProjects={projectIds === null}
          streakFailed={!rewardsHidden && streakError !== null && !streak}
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

  return <div className="ins-projects" ref={root}>
      {open ? <input ref={search} className="ins-projects-search" type="search" aria-label="Find a project"
        aria-controls={listId} value={query} style={slotWidth.current ? { width: slotWidth.current } : undefined}
        onChange={(event) => setQuery(event.target.value)} onKeyDown={onArrows} />
        : <TintedButton ref={button} tone="surface" size="sm" type="button" className="ins-projects-button" aria-haspopup="listbox" aria-expanded={false}
          aria-controls={listId} aria-label={`Projects, ${label}`} onClick={openMenu}
          icon={<span className="icon icon-chevron ins-projects-chevron" aria-hidden="true" />} iconPosition="end">{projectIds === null ? "All projects" : label}</TintedButton>}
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
  </div>;
}

function validStreak(value: StreakState): StreakState {
  if (!value || !Array.isArray(value.days) || typeof value.today !== "string" || typeof value.current_streak !== "number"
    || typeof value.threshold_microseconds !== "number" || value.threshold_microseconds <= 0) throw new Error("Invalid streak response");
  return value;
}

const FOCUS_LABEL: Record<Preset, string> = {
  week: "Focused this week", month: "Focused this month", year: "Focused this year", all: "Focused all time", manual: "Focused in these days",
};

function Dashboard({ base, shown, streak, streakFailed, visible, preset, allProjects, includeSession, onApplied }: {
  base: StatisticsState; shown: Shown; streak: StreakState | null; streakFailed: boolean; visible: boolean;
  preset: Preset; allProjects: boolean;
  includeSession: (session: SavedSession) => boolean; onApplied: () => void;
}) {
  const saved = savedOn(shown.report);
  const focused = sumBetween(saved, shown.range.start, shown.range.end);
  const weeks = shown.report.weeks ?? [];
  const week = weekOf(base.today);
  const weekChart = shown.range.start === week.start && shown.range.end === week.end;
  const goal = streak ? wholeMinutes(streak.threshold_microseconds) : null;
  const pastDays = eachDay(shown.range.start, shown.range.end).filter((date) => date <= base.today);
  const focusedDays = pastDays.filter((date) => (saved.get(date) ?? 0) > 0).length;
  const goalDays = goal === null ? 0 : pastDays.filter((date) => wholeMinutes(saved.get(date) ?? 0) >= goal).length;
  const { completed, total } = shown.report.completion;
  // The streak counts every project up to today, so the figure shows only for All projects when today is in range.
  const showStreak = streak !== null && allProjects && base.today >= shown.range.start && base.today <= shown.range.end;
  return <>
    <GlassCard live role="region" className="ins-summary" aria-label="Summary">
      <Tile hero label={FOCUS_LABEL[preset]} value={compactDuration(focused)} exact={savedDuration(focused)} />
      <Tile label="Days with saved focus" value={String(focusedDays)} />
      {goal !== null && pastDays.length ? <Tile label="Goal met" value={`${goalDays} of ${pastDays.length} ${pastDays.length === 1 ? "day" : "days"}`} /> : null}
      <Tile label="Tasks done" value={total > 0 ? `${completed} of ${total} planned` : "None planned"} />
      {total > 0 ? <Tile label="Completion rate" value={`${Math.round((completed / total) * 100)}%`} /> : null}
      {showStreak ? <Tile label="Streak" value={`${streak.current_streak} ${streak.current_streak === 1 ? "day" : "days"}`} /> : null}
      {streakFailed && allProjects ? <Tile label="Streak" value="Unavailable" /> : null}
      {weeks.length ? <Tile label="Missed tasks" value={String(shown.report.missed ?? 0)} /> : null}
    </GlassCard>
    <div className="ins-dash">
    <FocusChart dates={eachDay(shown.range.start, shown.range.end)} saved={saved} today={base.today}
      goal={goal}
      average={weekChart ? previousMonthAverage(savedOn(base), week.start) : null}
      emptyHint={weekChart ? "Start a timer on Today and each day’s minutes appear here." : "Saved focus in this range will appear here."} />
    <TopProjects projects={shown.report.projects} />
    <Corrections visible={visible} onApplied={onApplied} toastVisible={visible} title="Sessions"
      emptyHint="Saved sessions in this range will appear here." include={includeSession} />
    <ByClosedWeek state={shown.report} saved={saved} />
    </div>
  </>;
}

function Tile({ label, value, exact, caption, hero = false }: { label: string; value: string; exact?: string; caption?: string; hero?: boolean }) {
  return <div className={`ins-tile${hero ? " is-hero" : ""}`}>
    <p className="ins-tile-label">{label}</p>
    <p className="ins-tile-value" title={exact}>{value}</p>
    {caption ? <p className="ins-tile-caption">{caption}</p> : null}
  </div>;
}

/** Side scale text: minutes below an hour's step ("30"), whole hours above it ("2h"). */
const tickLabel = (minutes: number, step: number) => minutes === 0 || step < 60 ? String(minutes) : `${minutes / 60}h`;
const shareStyle = (minutes: number, top: number) => ({ "--share": (minutes / top).toFixed(4) }) as CSSProperties;

function FocusChart({ dates, saved, today, goal, average, emptyHint }: {
  dates: string[]; saved: Map<string, number>; today: string; goal: number | null;
  average: { month: string; minutes: number | null } | null; emptyHint: string;
}) {
  const many = dates.length > 7;
  const days = dates.map((date, index) => ({
    date, future: date > today,
    minutes: date > today ? 0 : wholeMinutes(saved.get(date) ?? 0),
    exact: date > today ? 0 : saved.get(date) ?? 0,
    // A week names its days; a longer range labels the first day, every 5th and today by number.
    label: !many ? dayShort(date) : dates.length > 31 ? monthLabel(date) : labelEvery(date, index, today),
  }));
  const todayDay = days.find((day) => day.date === today);
  const empty = days.every((day) => day.minutes === 0);
  const { top, step } = chartScale([...days.map((day) => day.minutes), goal ?? 0]);
  const ticks = Array.from({ length: top / step + 1 }, (_, index) => index * step);
  const titleId = useId();
  const showValues = dates.length <= 14;
  const wide = dates.length > 14; // scrolls only when its bars would be too thin to read

  return <section className="panel ins-chart" aria-labelledby={titleId}>
    <div className="panel-head">
      <h2 id={titleId}>Focus per day</h2>
      {empty || !todayDay ? null : <span className="count">Today {compactMinutes(todayDay.minutes)}</span>}
    </div>
    {empty ? <EmptyState className="ins-chart-empty" hint={emptyHint} /> : <>
      <div className="ins-chart-frame">
      <div className="ins-scale" aria-hidden="true">{ticks.map((tick) => <span key={tick} className="ins-tick" style={shareStyle(tick, top)}>{tickLabel(tick, step)}</span>)}</div>
      <div className={`ins-chart-scroll${wide ? " is-wide" : ""}`}>
        <div className={`ins-plot${many ? " is-dense" : ""}`} style={{ "--bar-count": String(dates.length) } as CSSProperties}>
          {ticks.map((tick) => <span key={tick} className="ins-line" style={shareStyle(tick, top)} aria-hidden="true" />)}
          {goal !== null ? <span className="ins-goal" style={shareStyle(goal, top)} aria-hidden="true" /> : null}
          <ol className="ins-bars" aria-label="Focus per day">
            {days.map((day) => <li key={day.date} className={`${day.date === today ? "is-today" : ""}${day.future ? " is-future" : ""}`}
              tabIndex={day.future ? undefined : 0} title={day.future ? undefined : savedDuration(day.exact)}
              aria-label={`${dayLabel(day.date)}: ${day.future ? "not yet" : compactMinutes(day.minutes)}${day.date === today ? ", today" : ""}`}>
              <span className="ins-value" aria-hidden="true">{day.future || !showValues ? "" : day.minutes}</span>
              <span className="ins-bar-slot" aria-hidden="true">
                {!day.future && day.minutes > 0 ? <span className="ins-bar" style={{ height: `${(day.minutes / top) * 100}%` }} /> : null}
              </span>
              <span className="ins-day" aria-hidden="true">{day.label}</span>
            </li>)}
          </ol>
        </div>
      </div>
      </div>
      {goal !== null ? <p className="note ins-caption">the line marks the {goal} min daily goal</p> : null}
      {average?.minutes != null ? <p className="visually-hidden">{average.month} average {average.minutes} min a day</p> : null}
    </>}
  </section>;
}

const MONTH_SHORT = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
function monthLabel(date: string): string {
  return date.endsWith("-01") ? MONTH_SHORT.format(new Date(`${date}T00:00:00Z`)) : "";
}
function labelEvery(date: string, index: number, today: string): string {
  const day = Number(date.slice(8));
  return index === 0 || day % 5 === 0 || date === today ? String(day) : "";
}

const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

/** Each project's saved focus in the range, most time first, with its share and planned work done (all from the statistics report). */
function TopProjects({ projects }: { projects: StatisticsState["projects"] }) {
  const rows = projects.filter((row) => row.active_microseconds > 0 || row.completion.total > 0)
    .sort((a, b) => b.active_microseconds - a.active_microseconds || a.name.localeCompare(b.name));
  const total = rows.reduce((sum, row) => sum + row.active_microseconds, 0);
  const titleId = useId();
  return <section className="panel ins-top-projects" aria-labelledby={titleId}>
    <div className="panel-head">
      <h2 id={titleId}>Top projects</h2>
      <span className="count">{rows.length}</span>
    </div>
    {rows.length ? <ol className="ins-top-list" aria-label="Top projects">
      {rows.map((row) => <li key={row.project_id} className="ins-top-row">
        <div className="ins-top-line">
          <span className="ins-top-name">{row.name}</span>
          <span className="ins-top-time" title={savedDuration(row.active_microseconds)}>{compactDuration(row.active_microseconds)}</span>
        </div>
        <div className="ins-share" aria-hidden="true"><span style={{ width: total ? `${(row.active_microseconds / total) * 100}%` : "0%" }} /></div>
        <p className="ins-top-meta">
          {total ? `${percent(row.active_microseconds, total)} of focus` : "No focus yet"}
          {" · "}
          {row.completion.total ? `${row.completion.completed} of ${row.completion.total} tasks done · ${percent(row.completion.completed, row.completion.total)} complete` : "No tasks planned"}
        </p>
      </li>)}
    </ol> : <p className="muted">No project time in this range.</p>}
  </section>;
}

function ByClosedWeek({ state, saved }: { state: StatisticsState; saved: Map<string, number> }) {
  const weeks = state.weeks ?? [];
  const [open, setOpen] = useState(true);
  const id = useId();
  return <section className="panel ins-breakdown">
    <div className="panel-head">
      <h2><button type="button" className="panel-disclosure" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
        <span className="icon icon-chevron" aria-hidden="true" />By closed week</button></h2>
      <span className="count">{weeks.length === 1 ? "1 week" : `${weeks.length} weeks`}</span>
    </div>
    <div id={id} className="ins-breakdown-body" hidden={!open}>
      {weeks.length ? <table className="ins-table" aria-label="Weekly statistics">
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
      </table> : <p className="muted">No closed week in this range.</p>}
      <details className="ins-missed"><summary>How missed is counted</summary><p>Missed counts planned work still unfinished when its week closed, once per week, even if it was carried over and finished later. Open weeks are not counted.</p></details>
    </div>
  </section>;
}
