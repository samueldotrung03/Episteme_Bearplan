import { useEffect, useRef, useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PlayIcon } from "@hugeicons/core-free-icons";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import {
  FOCUS_GOAL_MIN,
  FOCUS_SO_FAR_MIN,
  SAMPLE_EVENTS,
  STREAK_BEFORE_TODAY,
  STREAK_DAYS,
  TODAY,
  dayLetter,
  dayName,
  estimateOf,
  longDate,
  type Task,
} from "../data";
import type { ScreenState, Session } from "../App";
import { clock } from "./Track";
import { Skeleton } from "./Skeleton";

const LAPIS = "#1F4FB8";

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
  const earlier = tasks.filter((task) => !task.done && task.plannedDate && task.plannedDate < TODAY);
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
        <div className="head-controls">{switcher}</div>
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
              <ul ref={listRef} className="list" aria-label="Today's tasks">
                {todays.map((task) => {
                  const isActive = active?.taskId === task.id;
                  const main = isActive || (!active && task.id === firstOpen);
                  return (
                    <li key={task.id} data-task={task.id} className={`row${task.done ? " is-done" : ""}`}>
                      <div className="row-main">
                        <Checkbox
                          label={task.title}
                          description={`${task.course} · ${estimateOf(task)} min`}
                          checked={task.done}
                          color={LAPIS}
                          onChange={(checked) => onComplete(task.id, checked)}
                        />
                      </div>
                      {!task.done ? (
                        <div className="row-actions">
                          {isActive ? (
                            <span className="timer" aria-label={`${clock(remaining)} left${active.since === null ? ", paused" : ""}`}>
                              {active.since === null ? "Paused · " : ""}
                              {clock(remaining)}
                            </span>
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
