import { useEffect, useRef, useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, ArrowUp01Icon, PlayIcon } from "@hugeicons/core-free-icons";
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassCard } from "@/components/liquid-glass";
import {
  FOCUS_GOAL_MIN,
  FOCUS_SO_FAR_MIN,
  SAMPLE_EVENTS,
  STREAK_BEFORE_TODAY,
  STREAK_DAYS,
  TODAY,
  WEEK_START,
  dayLetter,
  dayName,
  estimateOf,
  longDate,
  type Task,
} from "../data";
import type { ScreenState, Session } from "../App";
import { clock } from "./Track";
import { Skeleton } from "./Skeleton";
import { dragSource, dropOnDay, dropOnTask, onReorderKey, type Drop } from "../reorder";
import { TaskCheck } from "./TaskCheck";

export function Today({
  state,
  tasks,
  session,
  remaining,
  focusSeconds,
  switcher,
  onRetry,
  onStart,
  onOpenTimer,
  onComplete,
  onMoveToToday,
  onReorder,
  onMove,
  onEdit,
  calendarOn,
  onOpenSettings,
}: {
  state: ScreenState;
  tasks: Task[];
  session: Session | null;
  /** Seconds left in the active session. */
  remaining: number;
  /** Saved focus time today, the active session included. */
  focusSeconds: number;
  switcher: ReactNode;
  onRetry: () => void;
  onStart: (id: string) => void;
  onOpenTimer: () => void;
  onComplete: (id: string, done: boolean) => void;
  onMoveToToday: (id: string) => void;
  /** Moves an open task one place earlier (-1) or later (1) today. */
  onReorder: (id: string, direction: -1 | 1) => void;
  /** A task dropped in a new place by drag. */
  onMove: (drop: Drop) => void;
  /** Opens a task in the editor. */
  onEdit: (task: Task) => void;
  /** Google Calendar is connected in Settings. */
  calendarOn: boolean;
  onOpenSettings: () => void;
}) {
  const [moved, setMoved] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const active = session && !session.finished ? session : null;

  // After Move to today, focus follows the task into today's list.
  useEffect(() => {
    if (!moved) return;
    listRef.current?.querySelector<HTMLElement>(`[data-task="${moved}"] [role="checkbox"]`)?.focus();
    setMoved(null);
  }, [moved, tasks]);

  const todays = tasks.filter((task) => task.plannedDate === TODAY);
  const open = todays.filter((task) => !task.done);
  const doneCount = todays.length - open.length;
  const earlier = tasks.filter((task) => !task.done && task.plannedDate && task.plannedDate >= WEEK_START && task.plannedDate < TODAY);
  const events = state === "empty" ? [] : SAMPLE_EVENTS;
  const firstOpen = open[0]?.id;

  const failed = state === "error";
  const loading = state === "loading";

  return (
    <>
      <div className="screen-head">
        <div>
          <p className="crumb">Plan › Today</p>
          <h1 tabIndex={-1}>{longDate(TODAY)}</h1>
          {!loading && !failed ? (
            <p className="sub">
              {open.length} to do · {doneCount} done
            </p>
          ) : null}
        </div>
        <div className="head-controls is-stacked">{switcher}</div>
      </div>

      <div className="columns today-grid">
        <div className="today-side">
          <Streak state={state} focusSeconds={focusSeconds} />
        </div>

        <div className="today-main">
          <section className="panel" aria-labelledby="today-events">
            <h2 id="today-events">Events</h2>
            {loading ? (
              <Skeleton />
            ) : failed ? (
              <p className="muted">Events could not load.</p>
            ) : !calendarOn ? (
              <p className="muted">
                Google Calendar isn’t connected. Connect it in{" "}
                <button type="button" className="text-link" onClick={onOpenSettings}>
                  Settings
                </button>{" "}
                to see your events here.
              </p>
            ) : events.length ? (
              <ul className="list events" aria-label="Calendar events today">
                {events.map((event) => (
                  <li key={event.id} className="event">
                    <span className="event-time">{event.time}</span>
                    <span>{event.title}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No events today.</p>
            )}
          </section>

          <section className="panel" aria-labelledby="today-tasks">
            <h2 id="today-tasks">Tasks</h2>
            {loading ? (
              <Skeleton />
            ) : failed ? (
              <div className="error-line" role="alert">
                <span>Could not load today's plan. Your saved work is safe.</span>
                <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={onRetry}>
                  Retry
                </GlassButton>
              </div>
            ) : todays.length ? (
              <ul ref={listRef} className="list" aria-label="Today's tasks" {...dropOnDay(TODAY, onMove)}>
                {todays.map((task) => {
                  const isActive = active?.taskId === task.id;
                  const main = isActive || (!active && task.id === firstOpen);
                  const place = open.findIndex((item) => item.id === task.id);
                  return (
                    <li
                      key={task.id}
                      data-task={task.id}
                      className={`row${task.done ? " is-done" : ""}`}
                      {...(task.done ? {} : dragSource(task.id))}
                      {...dropOnTask(task.id, TODAY, onMove)}
                      onKeyDown={task.done ? undefined : (event) => onReorderKey(event, task.id, onReorder)}
                    >
                      <div className="row-main">
                        <TaskCheck task={task} meta={`${task.course} · ${estimateOf(task)} min`} onComplete={onComplete} onOpen={onEdit} />
                      </div>
                      {!task.done ? (
                        <div className="row-actions">
                          {isActive ? (
                            <span className="timer" aria-label={`${clock(remaining)} left${active.since === null ? ", paused" : ""}`}>
                              {active.since === null ? "Paused · " : ""}
                              {clock(remaining)}
                            </span>
                          ) : null}
                          {open.length > 1 ? (
                            <GlassButtonGroup aria-label={`Order of ${task.title}`} className="order-group bg-white/60 text-neutral-900 dark:bg-[rgb(239_233_220/0.1)] dark:text-[var(--ink)]">
                              <GlassButtonGroupItem
                                data-order="earlier"
                                reveal="Earlier"
                                aria-label={`Move ${task.title} earlier today`}
                                disabled={place === 0}
                                onClick={() => onReorder(task.id, -1)}
                              >
                                <HugeiconsIcon icon={ArrowUp01Icon} />
                              </GlassButtonGroupItem>
                              <GlassButtonGroupItem
                                data-order="later"
                                reveal="Later"
                                aria-label={`Move ${task.title} later today`}
                                disabled={place === open.length - 1}
                                onClick={() => onReorder(task.id, 1)}
                              >
                                <HugeiconsIcon icon={ArrowDown01Icon} />
                              </GlassButtonGroupItem>
                            </GlassButtonGroup>
                          ) : null}
                          <GlassButton
                            material="tinted"
                            className={main ? "bg-lapis text-white" : "bg-lapis-pale text-lapis"}
                            icon={isActive ? undefined : <HugeiconsIcon icon={PlayIcon} />}
                            iconPosition="start"
                            aria-label={isActive ? `Open the timer for ${task.title}` : `Start ${task.title}`}
                            onClick={() => (isActive ? onOpenTimer() : onStart(task.id))}
                          >
                            {isActive ? "Open timer" : "Start"}
                          </GlassButton>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted">No tasks for today yet. Tasks you plan for today show here.</p>
            )}
          </section>

          {!loading && !failed && earlier.length ? (
            <section className="panel" aria-labelledby="today-earlier">
              <h2 id="today-earlier">Earlier this week, not done</h2>
              <ul className="list" aria-label="Earlier unfinished tasks">
                {earlier.map((task) => (
                  <li key={task.id} className="row" data-task={task.id}>
                    <div className="row-main">
                      <div className="row-title">{task.title}</div>
                      <div className="row-meta">
                        Planned {dayName(task.plannedDate!)} · {task.course}
                      </div>
                    </div>
                    <div className="row-actions">
                      <GlassButton
                        material="tinted"
                        className="bg-lapis-pale text-lapis"
                        aria-label={`Move ${task.title} to today`}
                        onClick={() => {
                          onMoveToToday(task.id);
                          setMoved(task.id);
                        }}
                      >
                        Move to today
                      </GlassButton>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Streak({ state, focusSeconds }: { state: ScreenState; focusSeconds: number }) {
  const first = state === "empty";
  const minutes = (first ? 0 : FOCUS_SO_FAR_MIN) + Math.floor(focusSeconds / 60);
  const qualified = minutes >= FOCUS_GOAL_MIN;
  const streak = first ? (qualified ? 1 : 0) : STREAK_BEFORE_TODAY + (qualified ? 1 : 0);
  const pct = Math.min(100, Math.round((minutes / FOCUS_GOAL_MIN) * 100));

  return (
    <GlassCard live className="streak-card" role="group" aria-label="Daily streak">
      {state === "loading" ? (
        <Skeleton />
      ) : state === "error" ? (
        <p className="muted">Your streak could not load. It will show again after Retry.</p>
      ) : (
        <>
          <div className="streak-number">{streak}</div>
          <div className="streak-label">day streak</div>
          <div className="meter" aria-hidden="true">
            <span style={{ width: `${pct}%` }} />
          </div>
          <p className="muted">
            {minutes} of {FOCUS_GOAL_MIN} min focused today
          </p>
          <ul className="days" aria-label="Last seven days">
            {STREAK_DAYS.map((day) => {
              const isToday = day.date === TODAY;
              const ok = first ? isToday && qualified : isToday ? qualified : day.qualified;
              const status = ok ? "met the goal" : isToday ? "in progress" : "below the goal";
              return (
                <li key={day.date} aria-label={`${dayName(day.date)}: ${status}${isToday ? ", today" : ""}`} aria-current={isToday ? "date" : undefined}>
                  <div className="day-name" aria-hidden="true">
                    {dayLetter(day.date)}
                  </div>
                  <div className={`day-dot${ok ? " ok" : ""}${isToday && !ok ? " today" : ""}`} aria-hidden="true">
                    {ok ? "✓" : ""}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="note streak-caption">
            {first ? "Finish a focus session to start your streak" : qualified ? "Today counts" : "Today can still count"}
          </p>
        </>
      )}
    </GlassCard>
  );
}
