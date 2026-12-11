import { useSyncExternalStore, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassTabs } from "@/components/liquid-glass";
import { LAST_WEEK_START, TODAY, WEEK_START, addDays, dayName, dayOfMonth, dayShort, weekDates, weekRange, type ClosedWeek, type Task } from "../data";
import type { ScreenState } from "../App";
import { Skeleton } from "./Skeleton";
import { dragSource, dropOnDay, dropOnTask, onReorderKey, type Drop } from "../reorder";
import { TaskCheck } from "./TaskCheck";


// Below 900px the seven columns do not fit: one day at a time, picked with tabs.
const NARROW = "(max-width: 900px)";
const watchNarrow = (change: () => void) => {
  const query = matchMedia(NARROW);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};
const useNarrow = () => useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches, () => false);

export function Week({
  state,
  tasks,
  weekStart,
  selectedDay,
  switcher,
  onWeek,
  onSelectDay,
  onComplete,
  onReorder,
  onMove,
  onEdit,
  onRetry,
  closed,
  canClose,
  lastWeekOpen,
  carryCount,
  onEndWeek,
  onCarry,
}: {
  state: ScreenState;
  tasks: Task[];
  weekStart: string;
  selectedDay: string;
  switcher: ReactNode;
  onWeek: (start: string) => void;
  onSelectDay: (date: string) => void;
  onComplete: (id: string, done: boolean) => void;
  onReorder: (id: string, direction: -1 | 1) => void;
  onMove: (drop: Drop) => void;
  onEdit: (task: Task) => void;
  onRetry: () => void;
  /** This week's saved history, when it is closed. */
  closed: ClosedWeek | null;
  /** The week has ended and is still open. */
  canClose: boolean;
  /** Last week has ended but is not closed yet. */
  lastWeekOpen: boolean;
  /** Unfinished tasks of this closed week that can still be carried over. */
  carryCount: number;
  onEndWeek: () => void;
  onCarry: () => void;
}) {
  const narrow = useNarrow();
  const days = weekDates(weekStart);
  // A closed week shows what was saved when it closed, not the tasks as they are now.
  const shown: Task[] = closed
    ? closed.items.map((item) => ({ id: item.taskId, title: item.title, course: item.course, plannedDate: item.planned, done: item.done }))
    : tasks;
  const inWeek = shown.filter((task) => task.plannedDate && days.includes(task.plannedDate));
  const open = inWeek.filter((task) => !task.done).length;
  const isThisWeek = weekStart === WEEK_START;
  const day = days.includes(selectedDay) ? selectedDay : days[0];
  const loading = state === "loading";
  const failed = state === "error";

  return (
    <>
      <div className="screen-head">
        <div>
          <p className="crumb">Plan › Week</p>
          <h1 tabIndex={-1}>{weekRange(weekStart)}</h1>
          {!loading && !failed ? (
            <p className="sub">
              {closed ? `Closed · ${inWeek.length - open} of ${inWeek.length} complete` : `${open} to do · ${inWeek.length - open} done`}
            </p>
          ) : null}
        </div>
        <div className="head-controls is-stacked">
          {switcher}
          <GlassButtonGroup aria-label="Change week">
            <GlassButtonGroupItem aria-label="Previous week" onClick={() => onWeek(addDays(weekStart, -7))}>
              <HugeiconsIcon icon={ArrowLeft01Icon} />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem disabled={isThisWeek} onClick={() => onWeek(WEEK_START)}>
              This week
            </GlassButtonGroupItem>
            <GlassButtonGroupItem aria-label="Next week" onClick={() => onWeek(addDays(weekStart, 7))}>
              <HugeiconsIcon icon={ArrowRight01Icon} />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>
      </div>

      {loading ? (
        <section className="panel" aria-busy="true">
          <Skeleton />
        </section>
      ) : failed ? (
        <section className="panel">
          <div className="error-line" role="alert">
            <span>Could not load this week. Your saved work is safe.</span>
            <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={onRetry}>
              Retry
            </GlassButton>
          </div>
        </section>
      ) : (
        <>
          {closed ? (
            <div className="week-status" role="note">
              <span className="week-badge">Closed week · read-only history</span>
              {carryCount ? (
                <>
                  <span className="week-status-text">
                    {carryCount === 1 ? "1 unfinished task can move to next week." : `${carryCount} unfinished tasks can move to next week.`}
                  </span>
                  <GlassButton material="tinted" className="bg-lapis text-white" onClick={onCarry}>
                    Carry Over
                  </GlassButton>
                </>
              ) : null}
            </div>
          ) : canClose ? (
            <div className="week-status" role="note">
              <span className="week-status-text">This week has ended. Close it to save its plan and completion as history.</span>
              <GlassButton material="tinted" className="bg-lapis text-white" onClick={onEndWeek}>
                End Week
              </GlassButton>
            </div>
          ) : isThisWeek && lastWeekOpen ? (
            <div className="week-status" role="note">
              <span className="week-status-text">Last week is still open.</span>
              <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={() => onWeek(LAST_WEEK_START)}>
                Review Last Week
              </GlassButton>
            </div>
          ) : null}
          {inWeek.length === 0 ? (
            <p className="muted week-empty">
              {state === "empty" ? "Nothing is planned yet. Tasks you plan show on their day." : "Nothing is planned this week."}
            </p>
          ) : null}
          {narrow ? (
            <>
              <div className="day-picker">
                <GlassTabs
                  aria-label="Day"
                  size="sm"
                  value={day}
                  onValueChange={onSelectDay}
                  options={days.map((date) => ({ value: date, label: dayShort(date), "aria-label": `${dayName(date)} ${dayOfMonth(date)}` }))}
                />
              </div>
              <DayColumn date={day} tasks={shown} readOnly={!!closed} onComplete={onComplete} onReorder={onReorder} onMove={onMove} onEdit={onEdit} />
            </>
          ) : (
            <div className="week-grid">
              {days.map((date) => (
                <DayColumn key={date} date={date} tasks={shown} readOnly={!!closed} onComplete={onComplete} onReorder={onReorder} onMove={onMove} onEdit={onEdit} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

/** One day: deadlines first, kept apart from the work planned for it. */
function DayColumn({
  date,
  tasks,
  readOnly,
  onComplete,
  onReorder,
  onMove,
  onEdit,
}: {
  date: string;
  tasks: Task[];
  /** A closed week: no checkboxes, no editing. */
  readOnly: boolean;
  onComplete: (id: string, done: boolean) => void;
  onReorder: (id: string, direction: -1 | 1) => void;
  onMove: (drop: Drop) => void;
  onEdit: (task: Task) => void;
}) {
  const planned = tasks.filter((task) => task.plannedDate === date);
  const due = tasks.filter((task) => task.deadline === date && !task.done);
  const isToday = date === TODAY;
  const allDone = planned.length > 0 && planned.every((task) => task.done);

  return (
    <section
      className={`day-col${isToday ? " is-today" : ""}`}
      aria-label={`${dayName(date)} ${dayOfMonth(date)}${isToday ? ", today" : ""}`}
      {...(readOnly ? {} : dropOnDay(date, onMove))}
    >
      <header className="day-col-head">
        <span>{dayShort(date)}</span>
        <span className="day-col-num">{dayOfMonth(date)}</span>
        {isToday ? <span className="today-pill">Today</span> : null}
      </header>

      {due.length ? (
        <ul className="due-list" aria-label="Due this day">
          {due.map((task) => (
            <li key={task.id}>
              <span className="due-label">Due</span> {task.title}
            </li>
          ))}
        </ul>
      ) : null}

      {planned.length ? (
        <ul className="list" aria-label="Planned">
          {planned.map((task) => (
            <li
              key={task.id}
              data-task={task.id}
              className={`week-task${task.done ? " is-done" : ""}`}
              {...(readOnly || task.done ? {} : dragSource(task.id))}
              {...(readOnly ? {} : dropOnTask(task.id, date, onMove))}
              onKeyDown={task.done || readOnly ? undefined : (event) => onReorderKey(event, task.id, onReorder)}
            >
              {readOnly ? (
                <div className="closed-item">
                  <span className="task-open-title">{task.title}</span>
                  <span className="task-open-meta">
                    {task.course} · {task.done ? "Complete" : "Unfinished"}
                  </span>
                </div>
              ) : (
                <TaskCheck task={task} meta={task.course} size="sm" onComplete={onComplete} onOpen={onEdit} />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted day-empty">Nothing planned</p>
      )}
      {allDone ? <p className="note day-note">all done</p> : null}
    </section>
  );
}
