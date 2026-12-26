import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type SetStateAction } from "react";
import {
  listProjects,
  listTasks,
  type Project,
  type Task,
} from "./api";
import { WeekProgress, WeeklyPlanner, addDays, usePlanning, weekRange, weekSummary } from "./WeeklyPlanner";
import { TrackScreen, formatRemaining, useCountdown } from "./Countdown";
import { Statistics } from "./Statistics";
import { Today, todaySummary } from "./Today";
import { Assistant } from "./Assistant";
import { Feed } from "./Feed";
import { Inbox } from "./Inbox";
import { feedTargetDay } from "./feedModel";
import { useGoogleChanges } from "./Google";
import { readSettingsPane, SettingsScreen } from "./Settings";
import { TaskCaptureForm } from "./TaskCaptureForm";
import { ProjectsScreen, TaskCaptureDialog, errorMessage, type ProjectTasks } from "./Projects";
import { OPEN_DIALOG } from "./openDialog";
import { readPendingCapture } from "./taskCaptureRecovery";
import { guardProfileLeave, isProfileDirty } from "./profileLeave";
import { useResolvedAppearance } from "./appearance";
import { PRIMARY_BRAND_LOGOS } from "./assets/logos";
import { AtelierScene } from "./AtelierScene";
import { LiveSlot } from "./LiveBar";
import { isMini, subscribeMini } from "./macWindow";
import { MiniTimer } from "./MiniTimer";
import { carriesCountdownMotion, type AppliedAssistantAction, type PendingAssistantAction } from "./assistantActionPresentation";
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassTabs } from "@/components/liquid-glass";
import { GLASS_ACCENT_PALE, GLASS_HIGHLIGHT, GLASS_SURFACE } from "./glassTheme";
import { NavigationTrack } from "./NavigationTrack";
import { More } from "./More";
import { Study } from "./Study";

const NAV_DESTINATIONS = [
  { id: "feed", label: "Feed" }, { id: "inbox", label: "Inbox" }, { id: "plan", label: "Plan" }, { id: "track", label: "Track" },
  { id: "projects", label: "Projects" }, { id: "study", label: "Study" }, { id: "stats", label: "Stats" }, { id: "assistant", label: "Assistant" },
] as const;
// In a small window the bottom bar holds Feed, Plan, Track and Assistant. The rest are under the More
// button beside the gear, which wide screens hide.
const WIDE_ONLY = ["inbox", "projects", "study", "stats"];
const MORE_SCREENS = ["more", ...WIDE_ONLY];
const PLAN_VIEW_OPTIONS = [{ value: "today", label: "Today" }, { value: "week", label: "Week" }] as const;

const planDateLabel = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

function plainClick(event: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "SELECT") return true;
  if (target instanceof HTMLInputElement) return !["checkbox", "radio", "button", "submit", "reset"].includes(target.type);
  return false;
}

function visiblePlanControl(selector: string): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>(selector)].find((element) => !element.closest("[hidden], [inert], [aria-hidden='true']")) ?? null;
}

function focusPlanControl(element: HTMLElement | null | undefined) {
  element?.focus({ preventScroll: true });
}

function readScreen() {
  if (readSettingsPane()) return "settings";
  switch (window.location.hash) {
    case "#feed": return "feed";
    case "#inbox": return "inbox";
    case "#plan": return "plan";
    case "#assistant": return "assistant";
    case "#track": return "track";
    case "#projects": return "projects";
    case "#stats": return "stats";
    case "#study": return "study";
    case "#more": return "more";
    case "#bcourses": return "bcourses";
    default: return "feed";
  }
}

/** The chosen project, or the first unfinished one when it was removed or finished. */
function openSelection(projects: Project[], current: string | null): string | null {
  const open = projects.filter((project) => !project.completed_at);
  return open.some((project) => project.id === current) ? current : open[0]?.id ?? null;
}

function BrandMark() {
  const theme = useResolvedAppearance();
  return <img className="app-brand-logo app-brand-mark" src={PRIMARY_BRAND_LOGOS[theme]} width={28} height={28} alt="" aria-hidden="true" />;
}

export default function App() {
  const planning = usePlanning();
  const timer = useCountdown();
  const mini = useSyncExternalStore(subscribeMini, isMini);
  const [assistantAction, setAssistantAction] = useState<AppliedAssistantAction | null>(null);
  const [pickedTask, setPickedTask] = useState<string | null>(null);
  const [pendingActions, setPendingActions] = useState<PendingAssistantAction[]>([]);
  const [screen, setScreen] = useState(readScreen);
  const navCurrent = NAV_DESTINATIONS.some((item) => item.id === screen) ? screen : null;
  const [board, setBoard] = useState<"today" | "week">("today");
  const [feedFocus, setFeedFocus] = useState<{ taskId: string; date: string; nonce: number } | null>(null);
  // One header stays mounted for Today and Week. Keep the page from scrolling the
  // header when a click or key switches views.
  const planNavFocused = useRef(false);
  const heldScroll = useRef<number | null>(null);
  function showBoard(view: "today" | "week") {
    const active = document.activeElement;
    const inPlanNav = active instanceof HTMLElement && active.closest(".plan-navigation") !== null;
    const inLeavingBoard = active instanceof HTMLElement && active.closest(".plan-board, .plan-workspace") !== null;
    planNavFocused.current = inPlanNav || inLeavingBoard;
    if (view !== board) heldScroll.current = window.scrollY;
    setBoard(view);
  }
  function showProjects() {
    guardProfileLeave(() => {
      if (window.location.hash !== "#projects") window.location.hash = "projects";
      setScreen("projects");
    });
  }
  useLayoutEffect(() => {
    const y = heldScroll.current;
    heldScroll.current = null;
    if (y !== null && y !== window.scrollY && typeof window.scrollTo === "function") window.scrollTo(0, y);
    if (!planNavFocused.current) return;
    planNavFocused.current = false;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !active.closest("[hidden], [inert], [aria-hidden='true']")) return;
    focusPlanControl(visiblePlanControl(".plan-navigation [role='radio'][aria-checked='true']"));
  }, [board]);
  const settingsEntry = useRef<HTMLAnchorElement>(null);
  const settingsHeading = useRef<HTMLHeadingElement>(null);
  const settingsReturn = useRef<{ screen: Exclude<ReturnType<typeof readScreen>, "settings">; scrollY: number } | null>(null);
  const previousScreen = useRef(screen);
  const [trackingTaskId, setTrackingTaskId] = useState<string | null>(null);
  const [trackingRequest, setTrackingRequest] = useState(0);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [, setTasks] = useState<Task[] | null>(null);
  // Every project's tasks, for the Projects screen, which lists all projects at once.
  const [tasksByProject, setTasksByProject] = useState<Record<string, ProjectTasks>>({});
  const [, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [taskDraftProjects, setTaskDraftProjects] = useState<string[]>([]);
  const [openTaskDraft, setOpenTaskDraft] = useState<string | null>(null);
  const addTaskTrigger = useRef<HTMLButtonElement>(null);
  const tasksHeading = useRef<HTMLHeadingElement>(null);
  const [pendingCapture, setPendingCapture] = useState(() => { try { return readPendingCapture(); } catch { return null; } });
  const [reviewPendingCapture, setReviewPendingCapture] = useState(false);
  useEffect(() => {
    const update = () => { try { setPendingCapture(readPendingCapture()); } catch { /* Form reports unavailable recovery storage. */ } };
    window.addEventListener("storage", update); window.addEventListener("bearplans-capture-change", update);
    return () => { window.removeEventListener("storage", update); window.removeEventListener("bearplans-capture-change", update); };
  }, []);
  const addProjectTrigger = useRef<HTMLButtonElement>(null);
  const [mutations, setMutations] = useState(0);
  const taskRequest = useRef<AbortController | null>(null);
  // Handlers capture the project that was selected when they were created. A mutation
  // can resolve after the user has moved on, so the refresh needs the current project,
  // not the captured one.
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;

  const selected = projects?.find((p) => p.id === selectedId) ?? null;
  const [newProjectRequest, setNewProjectRequest] = useState(0);

  useEffect(() => {
    const navigate = () => {
      const hash = window.location.hash;
      if (isProfileDirty() && hash !== "#settings/profile") {
        const wanted = hash || "#feed";
        const state = window.history.state;
        window.history.replaceState(state, "", "#settings/profile");
        guardProfileLeave(() => {
          window.history.replaceState(state, "", wanted);
          setScreen(readScreen());
        });
        return;
      }
      setScreen(readScreen());
    };
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);

  useLayoutEffect(() => {
    if (screen === "settings") {
      settingsReturn.current = window.history.state?.settingsReturn ?? null;
      settingsHeading.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } else if (previousScreen.current === "settings" && settingsReturn.current?.screen === screen) {
      settingsEntry.current?.focus({ preventScroll: true });
      window.scrollTo(0, settingsReturn.current.scrollY);
    }
    previousScreen.current = screen;
  }, [screen]);

  function openSettings(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!plainClick(event)) return;
    event.preventDefault();
    if (screen === "settings") return;
    guardProfileLeave(() => {
      window.history.pushState({ settingsReturn: { screen, scrollY: window.scrollY } }, "", "#settings");
      setScreen("settings");
    });
  }

  function openAssignmentReview(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!plainClick(event)) return;
    event.preventDefault();
    guardProfileLeave(() => {
      settingsReturn.current = null;
      window.history.pushState(null, "", "#bcourses");
      setScreen("bcourses");
    });
  }

  function backToWork() {
    if (settingsReturn.current) {
      window.history.back();
      return;
    }
    window.history.replaceState(null, "", "#plan");
    setScreen("plan");
    settingsEntry.current?.focus({ preventScroll: true });
  }

  function openTrack(taskId?: string) {
    guardProfileLeave(() => {
      if (taskId) {
        setTrackingTaskId(taskId);
        setTrackingRequest((current) => current + 1);
      }
      setScreen("track");
      if (window.location.hash !== "#track") window.location.hash = "track";
      timer.refresh();
    });
  }

  /** The plan knows the day it was read; read it again once this computer has moved to another one. */
  function checkDay() {
    const now = new Date();
    const local = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    if (planning.plan && planning.plan.today !== local && !planning.loading) void planning.refresh();
  }

  function openTodayFromInbox() {
    guardProfileLeave(() => {
      if (window.location.hash !== "#plan") window.location.hash = "plan";
      setScreen("plan");
      showBoard("today");
      requestAnimationFrame(() => document.getElementById("planning-heading")?.focus());
    });
  }

  function followNav(event: React.MouseEvent<HTMLAnchorElement>, hash: string) {
    if (!plainClick(event)) return;
    event.preventDefault();
    guardProfileLeave(() => {
      if (window.location.hash !== hash) window.location.hash = hash;
      setScreen(readScreen());
    });
  }

  function openTaskFromFeed(task: Task, date?: string) {
    const plan = planning.plan;
    const target = plan ? feedTargetDay(plan, task, date) : date ?? "";
    showBoard("week");
    if (target) planning.setSelectedDay(target);
    if (plan && target && (target < plan.week_start || target > plan.week_end)) {
      void planning.navigate(target);
    }
    setFeedFocus((current) => ({ taskId: task.id, date: target, nonce: (current?.nonce ?? 0) + 1 }));
    setScreen("plan");
    if (window.location.hash !== "#plan") window.location.hash = "plan";
  }

  // Counts project list requests and local changes, so an older answer cannot put back what a newer one or a save replaced.
  const projectsClock = useRef({ now: 0, shown: 0, changed: 0 });
  const changeProjects = useCallback((next: SetStateAction<Project[] | null>) => {
    projectsClock.current.changed = ++projectsClock.current.now;
    setProjects(next);
  }, []);

  /** A list from ChatGPT or Claude, a chat card or an Undo can add, finish or remove a project. New projects also reload every task. */
  const reloadLists = useCallback(async () => {
    const clock = projectsClock.current;
    for (;;) {
      const asked = ++clock.now;
      try {
        const loaded = await listProjects();
        if (asked < clock.shown) return true;
        if (asked < clock.changed) continue; // A project was saved here meanwhile: ask again.
        clock.shown = asked;
        setProjects(loaded);
        setSelectedId((current) => openSelection(loaded, current));
        return true;
      } catch (error) {
        if (asked < clock.shown) return true;
        setLoadError(errorMessage(error));
        return false;
      }
    }
  }, []);

  const loadProjects = useCallback(() => {
    setLoadError(null);
    return reloadLists();
  }, [reloadLists]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  /** After a change made outside the Projects screen: projects, every task and the plan. */
  function refreshLists() {
    // A failed load keeps its message and Try again, which a later task load would clear.
    void reloadLists().then((loaded) => { const current = selectedIdRef.current; if (loaded && current) void refreshTasks(current); });
    void planning.refresh();
  }

  function saveProject(saved: Project) {
    const next = (projectsRef.current ?? []).map((project) => project.id === saved.id ? saved : project);
    changeProjects(next);
    setSelectedId((current) => openSelection(next, current));
  }

  // Completion of a parent is derived from its subtasks, so after any change the
  // service is the only thing that knows the right answer. Always re-read.
  const refreshTasks = useCallback((projectId: string) => {
    taskRequest.current?.abort();
    const controller = new AbortController();
    taskRequest.current = controller;
    return listTasks(projectId, controller.signal)
      .then((loaded) => {
        // Drop a late response for a project the user has already left, or its tasks
        // would appear under another project's heading.
        if (controller.signal.aborted) return true;
        setTasksByProject((current) => ({ ...current, [projectId]: { tasks: loaded.tasks, progress: loaded.progress } }));
        if (selectedIdRef.current !== projectId) return true;
        setTasks(loaded.tasks);
        setProgress(loaded.progress);
        setLoadError(null);
        return true;
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoadError(errorMessage(error));
        return controller.signal.aborted;
      });
  }, []);

  // The Projects screen shows every project, so refresh them all, not only the chosen one.
  const projectsRef = useRef<Project[] | null>(null);
  projectsRef.current = projects;
  const allTasksRequest = useRef(0);
  const refreshAllTasks = useCallback(async (except?: string | null) => {
    const all = (projectsRef.current ?? []).map((project) => project.id);
    const ids = all.filter((id) => id !== except);
    const sequence = ++allTasksRequest.current;
    const results = await Promise.all(ids.map((id) => listTasks(id).then((loaded) => [id, loaded] as const).catch(() => null)));
    if (sequence !== allTasksRequest.current) return true;
    setTasksByProject((current) => {
      const next: Record<string, ProjectTasks> = {};
      for (const id of all) if (current[id]) next[id] = current[id];
      for (const result of results) if (result) next[result[0]] = { tasks: result[1].tasks, progress: result[1].progress };
      return next;
    });
    return results.every(Boolean);
  }, []);
  useEffect(() => { void refreshAllTasks(); }, [projects, refreshAllTasks]);

  // Either load can be the one that failed, and selecting the same project again does
  // not re-run the effect, so a retry has to refetch both.
  const retry = useCallback(async () => {
    await loadProjects();
    const current = selectedIdRef.current;
    if (current) await refreshTasks(current);
  }, [loadProjects, refreshTasks]);

  // A background Google sync can tick tasks done or bring new calendar events.
  useGoogleChanges(() => { void retry(); void planning.refresh(); });

  useEffect(() => {
    if (!selectedId) return;
    setTasks(null);
    setProgress(null);
    refreshTasks(selectedId);
    return () => taskRequest.current?.abort();
  }, [selectedId, refreshTasks]);

  async function run(work: () => Promise<unknown>, done: string) {
    setMutations((count) => count + 1);
    try {
      await work();
      const current = selectedIdRef.current;
      const refreshed = await Promise.all([current ? refreshTasks(current) : Promise.resolve(true), refreshAllTasks(current), planning.refresh()]);
      await timer.refresh();
      setStatus(refreshed.every(Boolean) ? done : "Saved. Some views could not refresh. Use the retry controls to see the saved changes.");
    } finally {
      setMutations((count) => count - 1);
    }
  }

  const taskDraftOpener = useRef<HTMLElement | null>(null);
  function openTaskDraftFor(projectId: string, opener?: HTMLElement | null) {
    taskDraftOpener.current = opener ?? null;
    setTaskDraftProjects((ids) => ids.includes(projectId) ? ids : [...ids, projectId]);
    setOpenTaskDraft(projectId);
  }
  function focusTaskDraftOpener(resolvedElsewhere: boolean) {
    const opener = taskDraftOpener.current;
    const usable = opener && opener.isConnected && !opener.closest("[hidden], [inert], [aria-hidden='true']");
    if (resolvedElsewhere) tasksHeading.current?.focus();
    else if (usable) opener.focus();
    else addTaskTrigger.current?.focus();
  }
  // Add task from Today or Week opens the capture dialog on the current board.
  // The dialog's Project field chooses the target. With no project yet, open
  // Projects so one can be added.
  function addTaskFromPlan(opener?: HTMLElement | null) {
    if ((projects?.length ?? 0) > 0 && selected && !loadError) {
      openTaskDraftFor(selected.id, opener ?? visiblePlanControl(".plan-add-task") ?? addTaskTrigger.current);
      return;
    }
    showProjects();
    requestAnimationFrame(() => requestAnimationFrame(() => addProjectTrigger.current?.focus()));
  }
  function addTaskInProjects() {
    if (!(selected && tasksByProject[selected.id] && !loadError)) {
      addProjectTrigger.current?.focus();
      return;
    }
    openTaskDraftFor(selected.id, addTaskTrigger.current);
  }

  // App-wide Ctrl shortcuts (user, Nov 14): Ctrl+N new task, Ctrl+T today, Ctrl+W week,
  // Ctrl+P projects, from any screen and while typing. On macOS Chrome these are free
  // (the browser uses Cmd); on Windows/Linux the browser keeps Ctrl+N/Ctrl+W, and the
  // plain-letter shortcuts on Today remain.
  const shortcutActions = useRef({ addTaskFromPlan, showBoard, showProjects });
  shortcutActions.current = { addTaskFromPlan, showBoard, showProjects };
  const screenRef = useRef(screen);
  screenRef.current = screen;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isMini()) return; // The mini window shows none of these screens.
      if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.defaultPrevented) return;
      const key = event.key.toLowerCase();
      if (!["n", "t", "w", "p"].includes(key) || document.querySelector(OPEN_DIALOG)) return;
      event.preventDefault();
      if (key === "p") { shortcutActions.current.showProjects(); return; }
      // New task keeps you on Projects when you are there; every other shortcut is a Plan one.
      if (!(key === "n" && screenRef.current === "projects")) {
        if (window.location.hash !== "#plan") window.location.hash = "plan";
        setScreen("plan");
      }
      if (key === "n") shortcutActions.current.addTaskFromPlan();
      else shortcutActions.current.showBoard(key === "t" ? "today" : "week");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // On Projects, N adds a task to the chosen project (as the drawer did).
  const projectsActions = useRef({ addTaskInProjects });
  projectsActions.current = { addTaskInProjects };
  useEffect(() => {
    if (screen !== "projects") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (document.querySelector(OPEN_DIALOG)) return;
      if (isTextEntry(event.target)) return;
      if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        projectsActions.current.addTaskInProjects();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [screen]);

  function viewSwitch() {
    return <GlassTabs
      aria-label="Plan view"
      className="plan-view-tabs"
      highlightClassName={GLASS_HIGHLIGHT}
      value={board}
      onValueChange={(next) => showBoard(next)}
      options={PLAN_VIEW_OPTIONS}
    />;
  }
  function addTaskButton() {
    return <GlassButton material="tinted" className={`plan-add-task ${GLASS_SURFACE}`} aria-haspopup="dialog"
      icon={<span className="icon icon-plus" aria-hidden="true" />} iconPosition="start"
      onClick={(event) => addTaskFromPlan(event.currentTarget)}><span className="plan-add-label">Add task</span></GlassButton>;
  }
  function planHeading() {
    const plan = planning.plan;
    // The day (or the week) is the page title; "Plan" stays in it for screen readers. The counts sit below.
    const week = board === "week";
    return <div className="plan-heading-block">
      <h2 id="planning-heading" className="plan-title plan-context-heading" tabIndex={-1}>
        <span className="visually-hidden">Plan: </span>
        <span id="planning-context" className="plan-context">
          {week
            ? plan ? <span className="week-range">{weekRange(plan.week_start, plan.week_end)}</span> : "Loading week…"
            : <>
              <span id="today-heading" className={plan ? "visually-hidden" : undefined}>Today </span>
              {plan ? <time dateTime={plan.today}>{planDateLabel.format(new Date(`${plan.today}T00:00:00Z`))}</time> : null}
            </>}
        </span>
      </h2>
      {plan ? <p className={week ? "sub plan-week-sub" : "sub"}>{week ? <><span>{weekSummary(plan)}</span><WeekProgress plan={plan} /></> : todaySummary(plan)}</p> : null}
    </div>;
  }
  function weekNavigation() {
    const plan = planning.plan;
    const onWeek = board === "week";
    return <nav className="week-navigation" aria-label="Week navigation" aria-hidden={onWeek ? undefined : true} inert={onWeek ? undefined : true}>
      <GlassButtonGroup aria-label="Change week" className={GLASS_SURFACE}>
        <GlassButtonGroupItem aria-label="Previous week" title="Previous week" disabled={!plan || planning.loading} onClick={() => { if (plan) void planning.navigate(addDays(plan.week_start, -7)); }}><span className="icon icon-chevron-left" aria-hidden="true" /></GlassButtonGroupItem>
        <GlassButtonGroupItem disabled={planning.loading || Boolean(plan && plan.week_start <= plan.today && plan.today <= plan.week_end)} onClick={() => void planning.navigate(undefined)}>This week</GlassButtonGroupItem>
        <GlassButtonGroupItem aria-label="Next week" title="Next week" disabled={!plan || planning.loading} onClick={() => { if (plan) void planning.navigate(addDays(plan.week_start, 7)); }}><span className="icon icon-chevron-right" aria-hidden="true" /></GlassButtonGroupItem>
      </GlassButtonGroup>
    </nav>;
  }

  function loadErrorNotice() {
    if (!loadError) return null;
    return (
      <p className="error-line panel project-notice load-error" role="alert">
        <span>{loadError}</span>
        <GlassButton material="tinted" className={GLASS_ACCENT_PALE} onClick={() => void retry()}>Try again</GlassButton>
      </p>
    );
  }

  function pendingSaveNotice() {
    if (!pendingCapture) return null;
    return <section className="panel project-notice pending-save" aria-label="Pending task save">
      <div className="error-line">
        <p role="status">A task save needs confirmation: {pendingCapture.title}.</p>
        <GlassButton material="tinted" className={GLASS_ACCENT_PALE} onClick={() => setReviewPendingCapture(value => !value)} aria-expanded={reviewPendingCapture}>Review pending task save</GlassButton>
      </div>
      {reviewPendingCapture ? <div className="pending-review">
        <h3>Review pending task save</h3>
        <p className="muted">{projects?.find(project => project.id === pendingCapture.project_id)?.name ?? "Project unavailable"}</p>
        <TaskCaptureForm key={pendingCapture.operation_id} projectId={pendingCapture.project_id!}
          onCancel={() => setReviewPendingCapture(false)}
          onSaved={() => { setReviewPendingCapture(false); void run(async () => {}, "Task added.").catch(() => setStatus("Task saved. Refresh your views to see it.")); }} />
      </div> : null}
    </section>;
  }

  // The page stays mounted behind the mini timer, so every screen keeps its choices. No screen counts
  // as visible then, which also turns its keys off.
  const shows = (id: typeof screen) => !mini && screen === id;

  return (
    <>
    {mini ? <MiniTimer timer={timer} /> : null}
    <main className="page" hidden={mini} inert={mini}>
      <AtelierScene />
      <header className="page-head">
        <div className="app-brand"><BrandMark /><h1>BearPlans</h1></div>
        <nav className="main-navigation" aria-label="Main navigation">
          <NavigationTrack current={navCurrent}>
            {NAV_DESTINATIONS.map(({ id, label }) => {
              const current = navCurrent === id;
              return <a key={id} href={`#${id}`} draggable={false} aria-current={current ? "page" : undefined}
                className={`main-navigation-tab relative${WIDE_ONLY.includes(id) ? " nav-wide-only" : ""}`}
                onClick={event => {
                  if (id !== "track") return followNav(event, `#${id}`);
                  if (plainClick(event)) { event.preventDefault(); openTrack(); }
                }}>
                <span className="relative z-20">{label}</span>
              </a>;
            })}
          </NavigationTrack>
          <GlassButton asChild size="sm" material="tinted" className={`more-entry ${MORE_SCREENS.includes(screen) ? GLASS_ACCENT_PALE : "bg-white/60 dark:bg-white/10 text-[var(--color-ink)]"}`}>
          <a href="#more" aria-current={MORE_SCREENS.includes(screen) ? "page" : undefined} onClick={event => followNav(event, "#more")}>More</a>
          </GlassButton>
          <GlassButton asChild size="sm" material="tinted" className={`settings-entry ${screen === "settings" || screen === "bcourses" ? GLASS_ACCENT_PALE : "bg-white/60 dark:bg-white/10 text-[var(--color-ink)]"}`}>
          <a ref={settingsEntry} href="#settings" aria-current={screen === "settings" || screen === "bcourses" ? "page" : undefined} onClick={openSettings} aria-label="Settings" title="Settings"><span className="icon icon-settings" aria-hidden="true" /></a>
          </GlassButton>
        </nav>
      </header>

      {timer.error ? <p role="alert" className="error timer-error">{timer.error}{" "}<button type="button" className="link" onClick={timer.refresh}>Refresh timer</button></p> : null}
      <LiveSlot timer={timer} action={assistantAction} pending={pendingActions} hidden={mini || screen === "track"} onOpen={() => openTrack()} />
      {screen === "feed" ? <Feed visible={!mini} plan={planning.plan} projects={projects ?? []} loading={planning.loading} error={planning.error} onRetry={() => planning.refresh()} onOpenTask={openTaskFromFeed} /> : null}
      <Inbox visible={shows("inbox")} projects={projects ?? []} selectedProjectId={selectedId} today={planning.plan?.today ?? null}
        tasks={Object.values(tasksByProject).flatMap((project) => project.tasks)} onOpenToday={openTodayFromInbox} onCheckDay={checkDay}
        onListsChanged={refreshLists}
        onChanged={() => { if (selectedId) void refreshTasks(selectedId); void refreshAllTasks(selectedId); void planning.refresh(); }} />
      <TrackScreen onPicked={setPickedTask} timer={timer} plan={planning.plan} projects={projects ?? []} requestedTaskId={trackingTaskId} requestToken={trackingRequest} visible={shows("track")} planError={planning.error} onRefreshTasks={() => void planning.refresh()}
        onTaskChanged={() => { void planning.refresh(); if (selectedId) void refreshTasks(selectedId); void refreshAllTasks(selectedId); }}
        onBackToToday={() => { if (window.location.hash !== "#plan") window.location.hash = "plan"; setScreen("plan"); showBoard("today"); }} />
      <More visible={shows("more")} onNavigate={(event, hash) => hash === "#settings" ? openSettings(event) : followNav(event, hash)} />
      <Statistics visible={shows("stats")} />
      <Study visible={shows("study")} />
      <Assistant visible={shows("assistant")} trackingTaskId={pickedTask} projectId={selectedId} projectName={selected?.name ?? null} date={planning.plan?.week_start} today={planning.plan?.today ?? null} onOpenSettings={openSettings}
        onPendingChanged={(operationId, proposal) => setPendingActions((current) => [
          ...current.filter((item) => item.operationId !== operationId), ...(proposal ? [{ operationId, proposal }] : []),
        ])}
        onChanged={(action) => { if (action && carriesCountdownMotion(action)) setAssistantAction(action); refreshLists(); void timer.refresh(); }}
        onNewProject={() => { showProjects(); setNewProjectRequest((count) => count + 1); }} />

      <SettingsScreen visible={shows("settings")} reviewVisible={shows("bcourses")} headingRef={settingsHeading}
        onBack={backToWork} onOpenSettings={openSettings} onReviewAssignments={openAssignmentReview}
        onChanged={() => { void retry(); void planning.refresh(); }} />

      <ProjectsScreen
        visible={shows("projects")}
        projects={projects}
        selected={selected}
        setProjects={changeProjects}
        setSelectedId={setSelectedId}
        onProjectSaved={saveProject}
        newProjectRequest={newProjectRequest}
        tasksByProject={tasksByProject}
        loadError={loadError}
        plan={planning.plan}
        planLoading={planning.loading}
        planError={planning.error}
        planRefresh={() => { void planning.refresh(); }}
        selectedDay={planning.selectedDay}
        mutations={mutations}
        onRun={run}
        onTrack={openTrack}
        onStatus={setStatus}
        hasDraft={Boolean(selected && taskDraftProjects.includes(selected.id))}
        draftProjects={taskDraftProjects}
        onAddTask={(opener) => { if (selected) openTaskDraftFor(selected.id, opener); }}
        addTaskRef={addTaskTrigger}
        addProjectRef={addProjectTrigger}
        tasksHeadingRef={tasksHeading}
        notices={screen === "projects" ? <>{loadErrorNotice()}{pendingSaveNotice()}</> : null}
      />

      <div hidden={screen !== "plan"}>

      <header className="plan-page-header" data-board={board}>
        <div className="plan-header-grid">
          <nav className="plan-navigation" aria-label="Plan views">
            {viewSwitch()}
            <div className="plan-header-actions">
              {addTaskButton()}
            </div>
          </nav>
          {planHeading()}
          {weekNavigation()}
        </div>
      </header>
      {screen === "plan" ? loadErrorNotice() : null}
      {screen === "plan" ? pendingSaveNotice() : null}
      <div className="plan-board" hidden={board !== "today"}>
      <Today onAddTask={() => addTaskFromPlan()} onShowWeek={() => showBoard("week")} onShowProjects={showProjects} visible={shows("plan") && board === "today"} lastSessionId={timer.state?.last_session?.id ?? null} activeSession={timer.active && timer.active.state !== "needs_review" ? { taskId: timer.active.task_id, remaining: formatRemaining(timer.remaining), paused: timer.active.state === "paused" } : null} plan={planning.plan} projects={projects ?? []} loading={planning.loading} error={planning.error} locked={mutations > 0 || planning.loading || Boolean(loadError) || Boolean(planning.error)} onRun={run} onTrack={openTrack} onRetry={() => void planning.refresh()} />
      </div>

      <div className="workspace plan-workspace" hidden={board !== "week"}>
        <WeeklyPlanner state={planning} projects={projects ?? []} onRun={run} locked={mutations > 0 || planning.loading || Boolean(loadError) || Boolean(planning.error)} onTrack={openTrack} focusFromFeed={feedFocus} />
      </div>

      </div>

      {taskDraftProjects.map((projectId) => (
        <TaskCaptureDialog key={projectId} projectId={projectId} open={!mini && openTaskDraft === projectId && selected?.id === projectId && (screen === "plan" || screen === "projects")} onKeep={() => {
          setOpenTaskDraft(null);
          queueMicrotask(() => focusTaskDraftOpener(false));
        }}>
          <TaskCaptureForm
            projectId={projectId}
            projects={projects ?? []}
            onKeepDraft={() => { setOpenTaskDraft(null); queueMicrotask(() => focusTaskDraftOpener(false)); }}
            onCancel={(resolvedElsewhere) => {
              setOpenTaskDraft(null);
              setTaskDraftProjects((ids) => ids.filter((id) => id !== projectId));
              if (resolvedElsewhere && selectedIdRef.current === projectId) {
                setTasks(null);
                setProgress(null);
                setTasksByProject((current) => { const { [projectId]: _stale, ...rest } = current; return rest; });
                void refreshTasks(projectId);
                void planning.refresh();
              }
              requestAnimationFrame(() => {
                if (selectedIdRef.current !== projectId) return;
                focusTaskDraftOpener(resolvedElsewhere);
              });
            }}
            onSaved={() => {
              setOpenTaskDraft(null);
              setTaskDraftProjects((ids) => ids.filter((id) => id !== projectId));
              if (selectedIdRef.current === projectId) {
                // The closing glass dialog can hand focus back to the page once more; settle on the opener afterwards.
                requestAnimationFrame(() => focusTaskDraftOpener(false));
                window.setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) focusTaskDraftOpener(false); }, 350);
              }
              void run(async () => {}, "Task added.").catch(() => setStatus("Task saved. Refresh your views to see it."));
            }}
          />
        </TaskCaptureDialog>
      ))}

      <p className="status" role="status" aria-live="polite">{status}</p>
    </main>
    </>
  );
}
