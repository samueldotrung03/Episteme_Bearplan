import { useEffect, useRef, useState } from "react";
import { GlassTabs } from "@/components/liquid-glass";
import { GlassToaster, toast } from "@/components/liquid-glass/glass-toast";
import { Scene } from "@/components/scene/Scene";
import { Sky } from "@/components/scene/Sky";
import { SAMPLE_TASKS, TODAY, WEEK_START, estimateOf, type Task } from "./data";
import { Feed } from "./screens/Feed";
import { Today } from "./screens/Today";
import { Track } from "./screens/Track";
import { Week } from "./screens/Week";

export type ScreenState = "sample" | "empty" | "loading" | "error";
type View = "feed" | "plan" | "track";
type PlanView = "today" | "week";

const NAV = [
  { value: "feed", label: "Feed" },
  { value: "plan", label: "Plan" },
  { value: "track", label: "Track" },
];

const PLAN_VIEWS = [
  { value: "today", label: "Today" },
  { value: "week", label: "Week" },
];

const STATES: { value: ScreenState; label: string }[] = [
  { value: "sample", label: "Sample week" },
  { value: "empty", label: "First use" },
  { value: "loading", label: "Loading" },
  { value: "error", label: "Error" },
];

/**
 * One focus session. `banked` is the time from earlier runs; `since` is when the current run
 * began (null while paused). `finished` holds the result once it ends.
 */
export type Session = {
  taskId: string;
  estimate: number; // seconds
  banked: number; // seconds
  since: number | null;
  finished: { seconds: number; early: boolean } | null;
};

const elapsedOf = (session: Session | null, now: number) =>
  !session ? 0 : session.finished ? session.finished.seconds : session.banked + (session.since === null ? 0 : (now - session.since) / 1000);

export function App() {
  const [view, setView] = useState<View>("feed");
  const [planView, setPlanView] = useState<PlanView>("today");
  const [weekStart, setWeekStart] = useState(WEEK_START);
  const [weekDay, setWeekDay] = useState(TODAY);
  const [state, setState] = useState<ScreenState>("sample");
  const [tasks, setTasks] = useState<Task[]>(SAMPLE_TASKS);
  const [session, setSession] = useState<Session | null>(null);
  const [savedFocus, setSavedFocus] = useState(0); // seconds from finished sessions
  const [now, setNow] = useState(() => Date.now());
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  const shownTasks = state === "empty" ? [] : tasks;
  const running = !!session && !session.finished && session.since !== null;
  const elapsed = elapsedOf(session, now);
  const active = session && !session.finished ? session : null;

  // A clock tick only while a session runs.
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  // When the estimate runs out, the session ends by itself.
  useEffect(() => {
    if (active && elapsed >= active.estimate) finish(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsed, active]);

  function updateTask(id: string, change: Partial<Task>) {
    setTasks((all) => all.map((task) => (task.id === id ? { ...task, ...change } : task)));
  }

  function finish(early: boolean) {
    if (!active) return;
    const seconds = Math.min(active.estimate, Math.round(elapsedOf(active, Date.now())));
    setSavedFocus((total) => total + seconds);
    setSession({ ...active, banked: seconds, since: null, finished: { seconds, early } });
  }

  /** Ends any open session quietly, keeping its time. */
  function settle() {
    if (!active) return;
    const seconds = Math.round(elapsedOf(active, Date.now()));
    setSavedFocus((total) => total + seconds);
    setSession(null);
  }

  // After an Undo from a toast, give focus back to the task's row instead of the page.
  function refocus(id: string, selector: string) {
    window.setTimeout(() => document.querySelector<HTMLElement>(`[data-task="${id}"] ${selector}`)?.focus(), 50);
  }

  function changeState(next: ScreenState) {
    settle();
    setSession(null);
    setState(next);
  }

  function go(next: View, target?: string) {
    setView(next);
    setFocusTarget(target ?? null);
  }

  // When a Feed item opens a task, focus follows it into Plan. Tab changes keep focus on the tabs.
  useEffect(() => {
    if (!focusTarget) return;
    mainRef.current?.querySelector<HTMLElement>(`[data-task="${focusTarget}"] [role="checkbox"], [data-task="${focusTarget}"] button`)?.focus();
  }, [view, planView, focusTarget]);

  function openFromFeed(task: Task) {
    if (task.plannedDate && task.plannedDate !== TODAY) {
      // Earlier or later in the week: open that weekday in Week.
      setPlanView("week");
      setWeekStart(WEEK_START);
      setWeekDay(task.plannedDate);
    } else {
      setPlanView("today");
    }
    go("plan", task.id);
  }

  function complete(id: string, done: boolean) {
    if (done && active?.taskId === id) finish(true);
    updateTask(id, { done });
    const title = tasks.find((task) => task.id === id)?.title ?? "Task";
    if (done)
      toast("Task complete", {
        description: title,
        action: {
          label: "Undo",
          onAction: () => {
            updateTask(id, { done: false });
            refocus(id, '[role="checkbox"]');
          },
        },
      });
  }

  const nav = () => <GlassTabs aria-label="Sections" value={view} onValueChange={(value) => go(value as View)} options={NAV} />;
  const planSwitcher = (
    <GlassTabs aria-label="Plan view" value={planView} onValueChange={(value) => setPlanView(value as PlanView)} options={PLAN_VIEWS} />
  );
  const sessionTask = session ? tasks.find((task) => task.id === session.taskId) ?? null : null;

  return (
    <>
      <Scene>
        <Sky />
      </Scene>
      <div className="app">
        <header className="topbar">
          <div className="brand">BearPlans</div>
          <div className="topnav">{nav()}</div>
          <span className="concept-tag">Concept · nothing is saved</span>
        </header>

        <main ref={mainRef} key={view === "plan" ? `plan-${planView}` : view} className="screen">
          {view === "feed" ? (
            <Feed
              state={state}
              tasks={shownTasks}
              onRetry={() => changeState("sample")}
              onSynced={(task) => setTasks((all) => (all.some((t) => t.id === task.id) ? all : [...all, task]))}
              onOpen={openFromFeed}
            />
          ) : view === "track" ? (
            <Track
              state={state}
              session={session}
              task={sessionTask}
              elapsed={elapsed}
              onPause={() => active && setSession({ ...active, banked: elapsedOf(active, Date.now()), since: null })}
              onResume={() => active && setSession({ ...active, since: Date.now() })}
              onFinish={() => finish(true)}
              onComplete={() => session && complete(session.taskId, true)}
              onBack={() => {
                if (session?.finished) setSession(null);
                setPlanView("today");
                go("plan", session?.taskId);
              }}
              onRetry={() => changeState("sample")}
            />
          ) : planView === "week" ? (
            <Week
              state={state}
              tasks={shownTasks}
              weekStart={weekStart}
              selectedDay={weekDay}
              switcher={planSwitcher}
              onWeek={(start) => {
                setWeekStart(start);
                setWeekDay(start === WEEK_START ? TODAY : start);
              }}
              onSelectDay={setWeekDay}
              onComplete={complete}
              onRetry={() => changeState("sample")}
            />
          ) : (
            <Today
              state={state}
              tasks={shownTasks}
              session={session}
              remaining={active ? Math.max(0, active.estimate - elapsed) : 0}
              focusSeconds={savedFocus + (active ? elapsed : 0)}
              switcher={planSwitcher}
              onRetry={() => changeState("sample")}
              onStart={(id) => {
                settle();
                const task = tasks.find((t) => t.id === id);
                setNow(Date.now());
                setSession({ taskId: id, estimate: estimateOf(task!) * 60, banked: 0, since: Date.now(), finished: null });
                go("track");
              }}
              onOpenTimer={() => go("track")}
              onComplete={complete}
              onMoveToToday={(id) => {
                const before = tasks.find((task) => task.id === id)?.plannedDate;
                updateTask(id, { plannedDate: TODAY });
                toast("Moved to today", {
                  description: tasks.find((task) => task.id === id)?.title,
                  action: {
                    label: "Undo",
                    onAction: () => {
                      updateTask(id, { plannedDate: before });
                      refocus(id, "button");
                    },
                  },
                });
              }}
            />
          )}
        </main>

        <nav className="bottomnav" aria-label="Sections">
          {nav()}
        </nav>

        <footer className="concept">
          <span>Concept with sample data. Nothing is saved.</span>
          <fieldset>
            <legend>Show state:</legend>
            {STATES.map((option) => (
              <button key={option.value} type="button" aria-pressed={state === option.value} onClick={() => changeState(option.value)}>
                {option.label}
              </button>
            ))}
          </fieldset>
        </footer>
      </div>
      <GlassToaster aria-label="Notifications" />
    </>
  );
}
