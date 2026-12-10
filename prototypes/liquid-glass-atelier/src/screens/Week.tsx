import { useSyncExternalStore, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassTabs } from "@/components/liquid-glass";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { TODAY, WEEK_START, addDays, dayName, dayOfMonth, dayShort, weekDates, weekRange, type Task } from "../data";
import type { ScreenState } from "../App";
import { Skeleton } from "./Skeleton";

const LAPIS = "#1F4FB8";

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
  onRetry,
}: {
  state: ScreenState;
  tasks: Task[];
  weekStart: string;
  selectedDay: string;
  switcher: ReactNode;
  onWeek: (start: string) => void;
  onSelectDay: (date: string) => void;
  onComplete: (id: string, done: boolean) => void;
  onRetry: () => void;
}) {
  const narrow = useNarrow();
  const days = weekDates(weekStart);
  const inWeek = tasks.filter((task) => task.plannedDate && days.includes(task.plannedDate));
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
              {open} to do · {inWeek.length - open} done
            </p>
          ) : null}
        </div>
        <div className="head-controls">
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
              <DayColumn date={day} tasks={tasks} onComplete={onComplete} />
            </>
          ) : (
            <div className="week-grid">
              {days.map((date) => (
                <DayColumn key={date} date={date} tasks={tasks} onComplete={onComplete} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

/** One day: deadlines first, kept apart from the work planned for it. */
function DayColumn({ date, tasks, onComplete }: { date: string; tasks: Task[]; onComplete: (id: string, done: boolean) => void }) {
  const planned = tasks.filter((task) => task.plannedDate === date);
  const due = tasks.filter((task) => task.deadline === date && !task.done);
  const isToday = date === TODAY;
  const allDone = planned.length > 0 && planned.every((task) => task.done);

  return (
    <section className={`day-col${isToday ? " is-today" : ""}`} aria-label={`${dayName(date)} ${dayOfMonth(date)}${isToday ? ", today" : ""}`}>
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
            <li key={task.id} data-task={task.id} className={`week-task${task.done ? " is-done" : ""}`}>
              <Checkbox
                size="sm"
                label={task.title}
                description={task.course}
                checked={task.done}
                color={LAPIS}
                onChange={(checked) => onComplete(task.id, checked)}
              />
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
