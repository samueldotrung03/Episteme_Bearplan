import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { GlassTabs } from "@/components/liquid-glass";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { GlassDialog, GlassDialogContent, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassMenu, GlassMenuContent, GlassMenuRadioGroup, GlassMenuRadioItem, GlassMenuTrigger } from "@/components/liquid-glass/glass-menu";
import { accentToken } from "./accentToken";
import type { Placement, Project, Task } from "./api";
import { useResolvedAppearance } from "./appearance";
import { useClosedDays, type ClosedDays, type ClosedWeeks } from "./closedWeeksApi";
import { GLASS_HIGHLIGHT } from "./glassTheme";
import { OPAQUE_GLASS, useReducedTransparency } from "./materialPreference";
import {
  addMonths, allClosedChips, allProjectChips, chipLimit, dayMark, daySummary, fitChips, groupsOn, monthGrid, monthOf, monthsOfYear, monthSummary, projectChips,
  projectClosedChips, shownRange, unfinished, weeksIn, withClosed, type ClosedChip, type DayChip, type DayChips, type PlannerChip, type PlannerMark,
} from "./projectPlannerModel";
import { formatEstimate, type ProjectTasks } from "./Projects";
import { DIALOG_CANCEL } from "./TaskCaptureForm";
import { TintedButton } from "./TintedButton";

export type ProjectPlannerProps = {
  project: Project;
  tasks: Task[];
  /** The service's own date. Without it there is no month to open on. */
  today?: string;
  /** The open plan's days. */
  placements?: Placement[];
  /** Every open project and its tasks. Without them there is no "All projects". */
  projects?: Project[];
  tasksByProject?: Record<string, ProjectTasks>;
  allProjects?: boolean;
  onAllProjects?: (all: boolean) => void;
  /** Held by the page, so that a look at another view does not lose it. */
  shown: PlannerShown;
  onShown: (shown: PlannerShown) => void;
  /** Whether closed weeks' days show too. Without it there is no such choice. */
  closedWeeks?: ClosedWeeks;
  onEditTask: (task: Task) => void;
};
type Span = "month" | "year";
/** A null month follows today, also past midnight. */
export type PlannerShown = { span: Span; month: string | null };
export const PLANNER_START: PlannerShown = { span: "month", month: null };
/** Opens a task from the element that should have the focus again afterwards. */
type EditFrom = (task: Task, opener: HTMLElement | null) => void;
/** A task's title, and for a subtask what it is under. */
type FullName = (task: Task) => string;

function fullNames(tasks: readonly Task[]): FullName {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return (task) => {
    const above: string[] = [];
    for (let id = task.parent_id; id;) {
      const parent = byId.get(id);
      if (!parent) break;
      above.unshift(parent.title);
      id = parent.parent_id;
    }
    return above.length ? `${task.title}, in ${above.join(" › ")}` : task.title;
  };
}

const SPANS = [{ value: "month", label: "Month" }, { value: "year", label: "Year" }] as const;
const NO_PLACEMENTS: Placement[] = [];

const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat(undefined, { ...options, timeZone: "UTC" });
  return (day: string) => formatter.format(new Date(`${day}T12:00:00Z`));
};
const monthAndYear = format({ month: "long", year: "numeric" });
const monthName = format({ month: "long" });
const monthDay = format({ month: "short", day: "numeric" });
const weekday = format({ weekday: "short" });
const weekdayLetter = format({ weekday: "narrow" });
const agendaDay = format({ weekday: "short", month: "short", day: "numeric" });
const spokenDay = format({ weekday: "long", month: "long", day: "numeric" });
const wholeDay = format({ weekday: "long", month: "long", day: "numeric", year: "numeric" });
const dayNumber = (day: string) => String(Number(day.slice(8)));

/** A project's due dates and planned days in a calendar, by month or by year, for it alone or with every open project. */
export function ProjectPlanner({ project, tasks, today, placements = NO_PLACEMENTS, projects, tasksByProject, allProjects = false, onAllProjects, shown, onShown, closedWeeks, onEditTask }: ProjectPlannerProps) {
  const { span } = shown;
  const heading = useRef<HTMLHeadingElement>(null);
  const watchOpener = useFocusAfterEditor(heading);
  const editFrom: EditFrom = (task, opener) => { if (opener) watchOpener(opener); onEditTask(task); };
  const openedMonth = useRef(false);
  // The month's button in the year has gone, so its heading takes the focus.
  useEffect(() => {
    if (!openedMonth.current) return;
    openedMonth.current = false;
    heading.current?.focus();
  }, [span]);

  const everyProject = allProjects && projects && tasksByProject ? { projects, tasksByProject } : null;
  const openChips = useMemo(() => allProjects && projects && tasksByProject
    ? allProjectChips(projects, tasksByProject, placements) : projectChips(tasks, placements), [allProjects, projects, tasksByProject, tasks, placements]);
  const closedDays = useClosedDays(closedWeeks, today ? shownRange(span, shown.month ?? monthOf(today)) : null);
  const recorded = closedDays.placements;
  const planner = useRef<HTMLDivElement>(null);
  const retryClosed = useRetryFocus(planner, closedDays);
  const closedChips = useMemo(() => allProjects && projects && tasksByProject
    ? allClosedChips(recorded, projects) : projectClosedChips(recorded, project.id, tasks), [allProjects, projects, tasksByProject, recorded, project.id, tasks]);
  const chips = useMemo(() => withClosed(openChips, closedChips), [openChips, closedChips]);
  const fullName = useMemo(() => fullNames(allProjects && tasksByProject ? Object.values(tasksByProject).flatMap((entry) => entry.tasks) : tasks), [allProjects, tasksByProject, tasks]);

  if (!today) return <section className="panel"><p className="muted">The calendar shows here once your plan is read.</p></section>;

  const month = shown.month ?? monthOf(today);
  const year = month.slice(0, 4);
  const monthly = span === "month";
  const title = monthly ? monthAndYear(`${month}-01`) : year;
  const step = (amount: number) => onShown({ span, month: addMonths(month, monthly ? amount : amount * 12) });
  const days = monthly ? monthGrid(month) : [...chips.keys()].filter((day) => day.startsWith(`${year}-`));
  const groups = groupsOn(chips, days, (everyProject?.projects ?? tasks).map((item) => item.id));
  // Until the closed days are read, no day, month or year can be said to have nothing.
  const unsure = closedDays.reading || closedDays.failed;
  const nothing = !unsure && ![...chips.keys()].some((day) => day.startsWith(monthly ? `${month}-` : `${year}-`))
    ? `No due dates or planned days in ${title}` : null;
  const anyClosed = days.some((day) => chips.get(day)?.some((chip) => chip.kind === "closed"));
  const unread = everyProject?.projects.filter((item) => !everyProject.tasksByProject[item.id]) ?? [];

  return <div ref={planner} className="project-planner">
    <div className="planner-bar">
      <div className="planner-when">
        <TintedButton tone="surface" className="w-10 !px-0" aria-label={`Previous ${span}`} onClick={() => step(-1)}><Icon path="M7.5 2.5 4 6l3.5 3.5" /></TintedButton>
        <h3 ref={heading} tabIndex={-1} aria-live="polite">{title}</h3>
        <TintedButton tone="surface" className="w-10 !px-0" aria-label={`Next ${span}`} onClick={() => step(1)}><Icon path="M4.5 2.5 8 6 4.5 9.5" /></TintedButton>
        <TintedButton tone="surface" onClick={() => onShown({ span, month: null })}>Today</TintedButton>
      </div>
      <div className="planner-tools">
        {projects && tasksByProject && onAllProjects ? <ScopeMenu name={project.name} all={allProjects} onChange={onAllProjects} /> : null}
        {closedWeeks ? <ClosedSwitch closed={closedWeeks} /> : null}
        <GlassTabs<Span> aria-label="Show" highlightClassName={GLASS_HIGHLIGHT} value={span} onValueChange={(next) => onShown({ ...shown, span: next })} options={SPANS} />
      </div>
    </div>
    {nothing && !monthly ? <p className="planner-empty">{nothing}</p> : null}
    {monthly ? <MonthView days={days} month={month} title={title} nothing={nothing} unsure={unsure} today={today} chips={chips} named={Boolean(everyProject)} fullName={fullName} onEdit={editFrom} />
      : <YearView year={year} today={today} chips={chips} unsure={unsure} onOpen={(next) => { openedMonth.current = true; onShown({ span: "month", month: next }); }} />}
    {groups.length || anyClosed ? <div className="planner-legend">
      {groups.length ? <ul role="list" aria-label={everyProject ? "Projects" : "Main tasks"}>{groups.map((group) => <li key={group.id}><MarkShape mark={group.mark} /><span className="planner-legend-name" title={group.name}>{group.name}</span></li>)}</ul> : null}
      <ul role="list" aria-label="Key">
        <li><span className="planner-swatch" data-swatch={monthly ? "due" : "dot"} aria-hidden="true" />Task due</li>
        {monthly ? <li><span className="planner-swatch" data-swatch="planned" aria-hidden="true" />Planned work</li> : null}
        <li>{monthly ? <Flag /> : <span className="planner-swatch" data-swatch="ring" aria-hidden="true" />}Parent task due</li>
        <li><Check />Done</li>
        {anyClosed ? <li><Lock />Closed week</li> : null}
        {monthly ? null : <>
          <li><span className="planner-swatch" data-swatch="speck" aria-hidden="true" />Planned work only</li>
          <li><span className="planner-today-key" aria-hidden="true">{dayNumber(today)}</span>Today</li>
        </>}
      </ul>
    </div> : null}
    {unread.length ? <p className="planner-note">Tasks not read yet: {unread.map((item) => item.name).join(", ")}</p> : null}
    <PlannedNote closed={closedWeeks} days={closedDays} onRetry={retryClosed} />
  </div>;
}

/** "Try again" goes while it tries. The focus it had waits on the status, then goes back to it, or to the switch once the days are read. */
function useRetryFocus(planner: RefObject<HTMLElement | null>, { reading, failed, retry }: ClosedDays) {
  const retried = useRef(false);
  useLayoutEffect(() => {
    if (!retried.current) return;
    retried.current = reading;
    // Focus that has gone elsewhere since is someone's new place.
    if (document.activeElement && document.activeElement !== document.body) return;
    planner.current?.querySelector<HTMLElement>(reading ? ".planner-reading" : failed ? ".planner-failed button" : ".planner-closed [role=switch]")?.focus({ preventScroll: true });
  }, [planner, reading, failed]);
  return () => { retried.current = true; retry(); };
}

function ClosedSwitch({ closed }: { closed: ClosedWeeks }) {
  const theme = useResolvedAppearance();
  return <div className="planner-closed"><Switch label="Closed weeks" size="sm" checked={closed.on} onChange={closed.onChange} theme={theme} color={accentToken()} /></div>;
}

/** Where the planned days come from, or that the closed weeks' are being read or could not be. The keys keep focus from staying on a line that has changed its role. */
function PlannedNote({ closed, days, onRetry }: { closed: ClosedWeeks | undefined; days: ClosedDays; onRetry: () => void }) {
  if (days.reading) return <p key="reading" className="planner-note planner-reading" role="status" tabIndex={-1}>Reading closed weeks…</p>;
  if (days.failed) return <div className="planner-note planner-failed">
    <p role="alert">Closed weeks could not be read.</p>
    <TintedButton tone="surface" onClick={onRetry}>Try again</TintedButton>
  </div>;
  return <p key="source" className="planner-note">{closed?.on ? "Days from closed weeks are shown as they were recorded."
    : `Planned days come from your open plan.${closed ? " Turn on Closed weeks to see days from weeks you have closed." : ""}`}</p>;
}

const DIALOG = 'dialog, [role="dialog"], [role="alertdialog"]';
const isClosed = (dialog: Element) => !dialog.isConnected || (dialog instanceof HTMLDialogElement && !dialog.open);

/** After the editor, the focus goes to what opened it, or to the heading once that has gone (its date moved, or its day has room for all). */
function useFocusAfterEditor(heading: RefObject<HTMLElement | null>) {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return (opener: HTMLElement) => {
    stop.current?.();
    /** Every dialog the focus has been in since: the editor, and any it opened. */
    const dialogs = new Set<Element>();
    const onPlanner = (target: EventTarget | null) => target instanceof Node && Boolean(heading.current?.closest(".project-planner")?.contains(target));
    const allClosed = () => [...dialogs].every(isClosed);
    // The save, the editor's closing and the dialog kit's own choice of focus come in any order, so look again at each.
    // While the editor makes the page inert nothing here can take the focus, and a later change tries again.
    const settle = () => {
      const target = opener.isConnected ? opener : heading.current;
      const active = document.activeElement;
      if (!target || active === target || active?.closest(`${DIALOG}, input, textarea, select, [contenteditable]`)) return;
      const lost = !opener.isConnected && (!active || active === document.body);
      // Focus back on the calendar also means that the editor is closing.
      if (lost || (dialogs.size && (allClosed() || onPlanner(active)))) target.focus({ preventScroll: true });
    };
    const onFocus = ({ target }: FocusEvent) => {
      const dialog = target instanceof Element ? target.closest(DIALOG) : null;
      if (dialog) dialogs.add(dialog); else settle();
    };
    // Once the user acts on the page, where the focus goes is theirs. With the editor open, a press outside it may be on its backdrop or a list of its own.
    const onUser = ({ target }: Event) => {
      if (target instanceof Element && target.closest(DIALOG)) return;
      if (allClosed() || onPlanner(target)) stop.current?.();
    };
    const observer = new MutationObserver(settle);
    stop.current = () => {
      observer.disconnect();
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("pointerdown", onUser, true);
      document.removeEventListener("keydown", onUser, true);
      stop.current = null;
    };
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["inert", "open"] });
    document.addEventListener("focusin", onFocus);
    document.addEventListener("pointerdown", onUser, true);
    document.addEventListener("keydown", onUser, true);
  };
}

/** This project, or every open one. */
function ScopeMenu({ name, all, onChange }: { name: string; all: boolean; onChange: (all: boolean) => void }) {
  return <GlassMenu>
    <GlassMenuTrigger className="planner-scope !h-10 !px-4 !text-sm !font-semibold" aria-label={`Project shown: ${all ? "All projects" : name}`}>
      <span className="planner-scope-name">{all ? "All projects" : name}</span><Icon path="M2.5 4.5 6 8l3.5-3.5" />
    </GlassMenuTrigger>
    <GlassMenuContent align="end">
      <GlassMenuRadioGroup aria-label="Project shown" value={all ? "all" : "one"} onValueChange={(next) => onChange(next === "all")}>
        <GlassMenuRadioItem value="one" closeOnSelect><span className="planner-scope-name">{name}</span></GlassMenuRadioItem>
        <GlassMenuRadioItem value="all" closeOnSelect>All projects</GlassMenuRadioItem>
      </GlassMenuRadioGroup>
    </GlassMenuContent>
  </GlassMenu>;
}

/** Seven columns of days; in a narrow space, a list of today and the month's days that have something. */
function MonthView({ days, month, title, nothing, unsure, today, chips, named, fullName, onEdit }: {
  days: string[]; month: string; title: string; nothing: string | null; unsure: boolean; today: string; chips: DayChips; named: boolean; fullName: FullName; onEdit: EditFrom;
}) {
  const [openDay, setOpenDay] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const weeks = weeksIn(days);
  return <><section className="panel planner-month" aria-label={title}>
    <div className="planner-weekdays" aria-hidden="true">{days.slice(0, 7).map((day) => <span key={day}>{weekday(day)}</span>)}</div>
    {nothing ? <p className="planner-empty">{nothing}</p> : null}
    <ol className="planner-days" data-weeks={weeks}>{days.map((day, index) => {
      const items = chips.get(day) ?? [];
      const { shown, more } = fitChips(items, chipLimit(weeks));
      const outside = monthOf(day) !== month;
      const isToday = day === today;
      return <li key={day} className="planner-day" data-outside={outside || undefined} data-empty={!items.length || undefined} aria-current={isToday ? "date" : undefined}>
        <p className="planner-date">
          <span className="planner-number" aria-hidden="true">{outside && (index === 0 || dayNumber(day) === "1") ? monthDay(day) : dayNumber(day)}{isToday ? " Today" : ""}</span>
          <span className="planner-agenda-date" aria-hidden="true">{agendaDay(day)}{isToday ? " · Today" : ""}</span>
          <span className="visually-hidden">{spokenDay(day)}{isToday ? ", today" : ""}</span>
        </p>
        {items.length ? <ul>
          {shown.map((chip) => <li key={chip.id}><AnyChip chip={chip} named={named} fullName={fullName} onChoose={onEdit} /></li>)}
          {more ? <li><button type="button" className="planner-more" aria-haspopup="dialog" onClick={(event) => { opener.current = event.currentTarget; setOpenDay(day); }}>
            +{more} more{" "}<span className="visually-hidden">on {spokenDay(day)}</span></button></li> : null}
        </ul> : isToday && !unsure ? <p className="planner-nothing">Nothing today</p> : null}
      </li>;
    })}</ol>
  </section>
    <DayDialog day={openDay} chips={chips} named={named} fullName={fullName} opener={opener} onClose={() => setOpenDay(null)} onEdit={onEdit} />
  </>;
}

/** Everything on one day. Choosing a task closes this and opens the task. */
function DayDialog({ day, chips, named, fullName, opener, onClose, onEdit }: {
  day: string | null; chips: DayChips; named: boolean; fullName: FullName; opener: RefObject<HTMLButtonElement | null>; onClose: () => void; onEdit: EditFrom;
}) {
  const reduceTransparency = useReducedTransparency();
  // The pane sinks away over a moment; keep the day it showed until it has gone.
  const last = useRef<string | null>(null);
  if (day) last.current = day;
  const shown = last.current;
  const [chosen, setChosen] = useState<Task | null>(null);
  const edit = useRef(onEdit);
  useEffect(() => { edit.current = onEdit; });
  useEffect(() => { if (day) setChosen(null); }, [day]);
  // The editor gives the focus back to what had it, so that must be on the page and not in this closing pane.
  useEffect(() => {
    if (!chosen) return;
    opener.current?.focus();
    edit.current(chosen, opener.current);
  }, [chosen, opener]);
  return <GlassDialog open={Boolean(day)} onOpenChange={(next) => { if (!next) onClose(); }}>
    <GlassDialogContent {...(reduceTransparency ? OPAQUE_GLASS : {})} className="project-dialog" finalFocus={chosen ? "none" : () => opener.current}>
      <GlassDialogTitle>{shown ? wholeDay(shown) : ""}</GlassDialogTitle>
      {shown ? <div className="project-dialog-body planner-day-list">
        <ul aria-label="Tasks">{(chips.get(shown) ?? []).map((chip) => <li key={chip.id}><AnyChip chip={chip} named={named} fullName={fullName} onChoose={(task) => { onClose(); setChosen(task); }} /></li>)}</ul>
        <TintedButton tone="surface" className={DIALOG_CANCEL} type="button" onClick={onClose}>Close</TintedButton>
      </div> : null}
    </GlassDialogContent>
  </GlassDialog>;
}

function AnyChip({ chip, named, fullName, onChoose }: { chip: DayChip; named: boolean; fullName: FullName; onChoose: EditFrom }) {
  return chip.kind === "closed" ? <ClosedDay chip={chip} named={named} />
    : <Chip chip={chip} named={named} fullName={fullName} onChoose={(button) => onChoose(chip.task, button)} />;
}

/** A closed week cannot be changed, so its day is not a button. */
function ClosedDay({ chip: { title, date, done, projectName, group }, named }: { chip: ClosedChip; named: boolean }) {
  return <div className="planner-chip" title={named ? `${title}, ${projectName}` : title} data-kind="closed" data-mark={group?.mark}>
    <span className="visually-hidden">{title}, planned {spokenDay(date)}, closed week{done ? ", done" : ""}{named ? `, ${projectName}` : ""}</span>
    {group ? <span className="planner-chip-marks" aria-hidden="true"><MarkShape mark={group.mark} outline /></span> : null}
    <span className="planner-chip-text" aria-hidden="true">
      <span className="planner-chip-title">{title}</span>
      <span className="planner-chip-detail"><Lock />{done ? "Closed, Done" : "Closed"}</span>
    </span>
  </div>;
}

function Chip({ chip: { kind, task, group, minutes }, named, fullName, onChoose }: { chip: PlannerChip; named: boolean; fullName: FullName; onChoose: (button: HTMLButtonElement) => void }) {
  const what = kind === "planned" ? "Planned" : "Due";
  const done = task.completed;
  const detail = kind === "parent" ? `Due · ${task.completed_subtask_count} of ${task.subtask_count} done`
    : done ? `${what}, Done` : minutes ? `${what} · ${formatEstimate(minutes)}` : what;
  return <button type="button" className="planner-chip" title={fullName(task)} data-kind={kind} data-mark={group.mark} data-done={done || undefined} aria-haspopup="dialog" onClick={(event) => onChoose(event.currentTarget)}>
    <span className="planner-chip-marks"><MarkShape mark={group.mark} />{kind === "parent" ? <Flag /> : null}</span>
    <span className="planner-chip-text">
      <span className="planner-chip-title">{task.title}</span>{" "}
      <span className="planner-chip-detail">{done ? <Check /> : null}
        {/* One run of text for a screen reader: a hidden ", project" of its own would be read with a space before the comma. */}
        {named ? <><span aria-hidden="true">{detail}</span><span className="visually-hidden">{detail}, {group.name}</span></> : detail}</span>
    </span>
  </button>;
}

/** Twelve small months. Each is a button that opens it. */
function YearView({ year, today, chips, unsure, onOpen }: { year: string; today: string; chips: DayChips; unsure: boolean; onOpen: (month: string) => void }) {
  return <ol className="planner-year" aria-label={year}>{monthsOfYear(year).map((month) => {
    const days = monthGrid(month);
    const busy = days.filter((day) => monthOf(day) === month && chips.has(day));
    const summary = busy.length || !unsure ? monthSummary(chips, month) : null;
    return <li key={month} className="panel planner-mini">
      <div className="planner-mini-head">
        <h4><button type="button" onClick={() => onOpen(month)}>{monthName(`${month}-01`)}</button></h4>
        <span data-busy={busy.some((day) => unfinished(chips.get(day)!).length) || undefined}>{summary}</span>
      </div>
      <div className="planner-mini-days" aria-hidden="true">
        {days.slice(0, 7).map((day) => <span key={day} className="planner-mini-weekday">{weekdayLetter(day)}</span>)}
        {days.map((day) => monthOf(day) === month ? <MiniDay key={day} day={day} isToday={day === today} mark={dayMark(chips.get(day) ?? [])} /> : <span key={day} />)}
      </div>
      {busy.length ? <ul className="visually-hidden">{busy.map((day) => <li key={day}>{monthName(day)} {dayNumber(day)}: {daySummary(chips.get(day)!)}</li>)}</ul> : null}
    </li>;
  })}</ol>;
}

function MiniDay({ day, isToday, mark }: { day: string; isToday: boolean; mark: PlannerChip | "done" | "closed" | null }) {
  return <span className="planner-mini-day" data-kind={typeof mark === "string" ? mark : mark?.kind} data-today={isToday || undefined}>
    {mark === "done" ? <Check /> : mark === "closed" ? <Lock /> : mark ? <MarkShape mark={mark.group.mark} outline={mark.kind === "parent"} /> : null}<span>{dayNumber(day)}</span>
  </span>;
}

/** Each shape is wide enough in the middle for a day's number. */
const SHAPES: Record<PlannerMark, string> = {
  circle: "M10 0a10 10 0 1 1 0 20a10 10 0 0 1 0-20z",
  square: "M4 0h12a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4z",
  diamond: "M10-3 23 10 10 23-3 10z",
  hexagon: "M4 0h12l6 10-6 10H4L-2 10z",
  cross: "M5-2h10v6h7v12h-7v6H5v-6h-7V4h7z",
  house: "M10-3 21 6v14H-1V6z",
  shield: "M-1 0h22v13L10 23-1 13z",
  tag: "M-2 1h16l9 9-9 9H-2z",
  pointer: "M22 1H6l-9 9 9 9h16z",
};

function MarkShape({ mark, outline = false }: { mark: PlannerMark; outline?: boolean }) {
  return <svg className="planner-mark" data-mark={mark} data-outline={outline || undefined} viewBox="0 0 20 20" aria-hidden="true"><path d={SHAPES[mark]} /></svg>;
}

const Icon = ({ path, weight = 1.7 }: { path: string; weight?: number }): ReactNode => <svg className="planner-icon" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor"
  strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
const Check = () => <Icon path="m2.5 6.3 2.4 2.4 4.7-5.2" weight={2} />;
const Lock = () => <Icon path="M2.75 5.5h6.5v4.75h-6.5zM4.25 5.5V3.75a1.75 1.75 0 0 1 3.5 0V5.5" weight={1.4} />;
const Flag = () => <svg className="planner-flag" width="12" height="13" viewBox="0 0 12 13" aria-hidden="true">
  <path d="M2 1v11.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /><path d="M2.5 1.5h8l-2 2.7 2 2.8h-8z" fill="currentColor" />
</svg>;
