import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ApiError,
  ESTIMATE_MAX_MINUTES,
  ESTIMATE_MIN_MINUTES,
  NAME_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  createProject,
  createTask,
  listProjects,
  listTasks,
  renameProject,
  removeSubtask,
  setTaskCompletion,
  updateTask,
  type Project,
  type Task,
  type TaskEdit,
} from "./api";
import { TaskPlanning, WeeklyPlanner, addDays, usePlanning, weekRange } from "./WeeklyPlanner";
import { StartTrackingButton, TrackScreen, useCountdown } from "./Countdown";
import { Statistics } from "./Statistics";
import { Today } from "./Today";
import { Assistant } from "./Assistant";
import { Feed } from "./Feed";
import { feedTargetDay } from "./feedModel";
import { useGoogleChanges } from "./Google";
import { readSettingsPane, SettingsScreen } from "./Settings";
import { TaskCaptureForm } from "./TaskCaptureForm";
import { DoneView } from "./DoneView";
import { openBCoursesReview, TaskSourceBadges } from "./BCoursesBadges";
import { readPendingCapture } from "./taskCaptureRecovery";
import { guardProfileLeave, isProfileDirty } from "./profileLeave";
import { useResolvedAppearance } from "./appearance";
import { PRIMARY_BRAND_LOGOS } from "./assets/logos";
import "./atelier-projects-drawer.css";
import { AtelierScene } from "./AtelierScene";
import { LiveSlot } from "./LiveBar";
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassTabs } from "@/components/liquid-glass";
import { GLASS_HIGHLIGHT, GLASS_INK, GLASS_SURFACE } from "./glassTheme";
import { NavigationTrack } from "./NavigationTrack";
import { TintedButton } from "./TintedButton";
import { GlassTextField } from "./GlassTextField";

const NAV_DESTINATIONS = [
  { id: "feed", label: "Feed" }, { id: "plan", label: "Plan" }, { id: "track", label: "Track" },
  { id: "stats", label: "Stats" }, { id: "assistant", label: "Assistant" },
] as const;
const PLAN_VIEW_OPTIONS = [{ value: "today", label: "Today" }, { value: "week", label: "Week" }] as const;
const PROJECT_LIST_OPTIONS = [{ value: "active", label: "Active" }, { value: "done", label: "Done" }] as const;

const dueOn = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const planDateLabel = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}

/** A deadline is a plain date; parse it as UTC so it never shifts a day in local time. */
function formatDeadline(deadline: string): string {
  return dueOn.format(new Date(`${deadline}T00:00:00Z`));
}

function formatEstimate(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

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
    case "#plan": return "plan";
    case "#assistant": return "assistant";
    case "#track": return "track";
    case "#stats": return "stats";
    case "#bcourses": return "bcourses";
    default: return "feed";
  }
}

function BrandMark() {
  const theme = useResolvedAppearance();
  return <img className="app-brand-logo app-brand-mark" src={PRIMARY_BRAND_LOGOS[theme]} width={28} height={28} alt="" aria-hidden="true" />;
}

function TaskDraftDialog({ projectId, open, onKeep, children }: { projectId: string; open: boolean; onKeep: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) {
      node.showModal();
      node.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus();
    } else if (!open && node.open) node.close();
    return () => { if (node.open) node.close(); };
  }, [open]);
  return <dialog ref={dialog} className="task-capture-dialog" aria-labelledby={`capture-heading-${projectId}`} onCancel={(event) => {
    event.preventDefault();
    if (!dialog.current?.querySelector('[data-busy="true"]')) onKeep();
  }}>{children}</dialog>;
}

export default function App() {
  const planning = usePlanning();
  const timer = useCountdown();
  const [screen, setScreen] = useState(readScreen);
  const navCurrent = NAV_DESTINATIONS.some((item) => item.id === screen) ? screen : null;
  const [board, setBoard] = useState<"today" | "week">("today");
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [feedFocus, setFeedFocus] = useState<{ taskId: string; date: string; nonce: number } | null>(null);
  const [projectListMode, setProjectListMode] = useState<"active" | "done">("active");
  // One header stays mounted for Today and Week. The drawer covers it while
  // open and has the only visible copy of these controls. Keep the page from
  // scrolling the header when a click or key switches views.
  const planNavFocused = useRef(false);
  const heldScroll = useRef<number | null>(null);
  const projectsOpenRef = useRef(false);
  const wasProjectsOpen = useRef(false);
  const focusAfterProjects = useRef<"projects-button" | "plan-control" | null>(null);
  const closeProjectsButton = useRef<HTMLButtonElement>(null);
  projectsOpenRef.current = projectsOpen;
  function showBoard(view: "today" | "week") {
    const active = document.activeElement;
    const inPlanNav = active instanceof HTMLElement && active.closest(".plan-navigation") !== null;
    const inLeavingBoard = active instanceof HTMLElement && active.closest(".plan-board, .plan-workspace") !== null;
    planNavFocused.current = inPlanNav || inLeavingBoard;
    if (view !== board || projectsOpenRef.current) heldScroll.current = window.scrollY;
    if (projectsOpenRef.current) focusAfterProjects.current = "plan-control";
    setBoard(view);
    setProjectsOpen(false);
  }
  function openProjects() {
    if (projectsOpenRef.current) return;
    setProjectsOpen(true);
  }
  function closeProjects() {
    if (!projectsOpenRef.current) return;
    focusAfterProjects.current = "projects-button";
    setProjectsOpen(false);
  }
  function toggleProjects() {
    if (projectsOpenRef.current) closeProjects();
    else openProjects();
  }
  useLayoutEffect(() => {
    const y = heldScroll.current;
    heldScroll.current = null;
    if (y !== null && y !== window.scrollY && typeof window.scrollTo === "function") window.scrollTo(0, y);
    const opened = projectsOpen && !wasProjectsOpen.current;
    const closed = !projectsOpen && wasProjectsOpen.current;
    wasProjectsOpen.current = projectsOpen;
    if (opened) {
      planNavFocused.current = false;
      focusPlanControl(closeProjectsButton.current);
      return;
    }
    if (closed && focusAfterProjects.current === "projects-button") {
      focusAfterProjects.current = null;
      planNavFocused.current = false;
      const projectsButton = [...document.querySelectorAll<HTMLElement>(".plan-navigation button")].find((button) =>
        (button.textContent ?? "").includes("Projects") && !button.closest("[hidden], [inert], [aria-hidden='true']"));
      focusPlanControl(projectsButton);
      return;
    }
    if (!(planNavFocused.current || focusAfterProjects.current === "plan-control")) return;
    planNavFocused.current = false;
    focusAfterProjects.current = null;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !active.closest("[hidden], [inert], [aria-hidden='true']")) return;
    focusPlanControl(visiblePlanControl(".plan-navigation [role='radio'][aria-checked='true']"));
  }, [projectsOpen, board]);
  const settingsEntry = useRef<HTMLAnchorElement>(null);
  const settingsHeading = useRef<HTMLHeadingElement>(null);
  const settingsReturn = useRef<{ screen: Exclude<ReturnType<typeof readScreen>, "settings">; scrollY: number } | null>(null);
  const previousScreen = useRef(screen);
  const [trackingTaskId, setTrackingTaskId] = useState<string | null>(null);
  const [trackingRequest, setTrackingRequest] = useState(0);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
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
  const [addingSubtaskTo, setAddingSubtaskTo] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [addingProject, setAddingProject] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const addProjectTrigger = useRef<HTMLButtonElement>(null);
  const focusSavedProject = useRef(false);
  useLayoutEffect(() => {
    if (focusSavedProject.current && !addingProject && !savingProject) {
      focusSavedProject.current = false;
      addProjectTrigger.current?.focus({ preventScroll: true });
    }
  }, [addingProject, savingProject]);
  const renameProjectTrigger = useRef<HTMLButtonElement>(null);
  const [mutations, setMutations] = useState(0);
  const taskRequest = useRef<AbortController | null>(null);
  // Handlers capture the project that was selected when they were created. A mutation
  // can resolve after the user has moved on, so the refresh needs the current project,
  // not the captured one.
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;

  const selected = projects?.find((p) => p.id === selectedId) ?? null;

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

  const loadProjects = useCallback(() => {
    setLoadError(null);
    return listProjects()
      .then((loaded) => {
        setProjects(loaded);
        setSelectedId((current) => current ?? loaded[0]?.id ?? null);
      })
      .catch((error: unknown) => setLoadError(errorMessage(error)));
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);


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
        if (controller.signal.aborted || selectedIdRef.current !== projectId) return true;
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
    // Any open form belongs to the project that was selected when it opened, so
    // close them here rather than in one button's handler.
    setEditing(null);
    setAddingSubtaskTo(null);
    setRenaming(false);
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
      const refreshed = await Promise.all([current ? refreshTasks(current) : Promise.resolve(true), planning.refresh()]);
      await timer.refresh();
      setStatus(refreshed.every(Boolean) ? done : "Saved. Some views could not refresh. Use the retry controls to see the saved changes.");
    } finally {
      setMutations((count) => count - 1);
    }
  }

  const parents = tasks?.filter((task) => task.parent_id === null) ?? [];
  const subtasksOf = (id: string) => tasks?.filter((task) => task.parent_id === id) ?? [];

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
    openProjects();
    requestAnimationFrame(() => addProjectTrigger.current?.focus());
  }
  function addTaskInProjects() {
    if (!(selected && tasks !== null && !loadError)) {
      addProjectTrigger.current?.focus();
      return;
    }
    openTaskDraftFor(selected.id, addTaskTrigger.current);
  }

  // App-wide Ctrl shortcuts (user, Nov 14): Ctrl+N new task, Ctrl+T today, Ctrl+W week,
  // Ctrl+P projects, from any screen and while typing. On macOS Chrome these are free
  // (the browser uses Cmd); on Windows/Linux the browser keeps Ctrl+N/Ctrl+W, and the
  // plain-letter shortcuts on Today remain.
  const shortcutActions = useRef({ addTaskFromPlan, showBoard, toggleProjects });
  shortcutActions.current = { addTaskFromPlan, showBoard, toggleProjects };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.defaultPrevented) return;
      const key = event.key.toLowerCase();
      if (!["n", "t", "w", "p"].includes(key) || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      if (window.location.hash !== "#plan") window.location.hash = "plan";
      setScreen("plan");
      if (key === "n") shortcutActions.current.addTaskFromPlan();
      else if (key === "p") shortcutActions.current.toggleProjects();
      else shortcutActions.current.showBoard(key === "t" ? "today" : "week");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const drawerActions = useRef({ closeProjects, addTaskInProjects });
  drawerActions.current = { closeProjects, addTaskInProjects };
  useEffect(() => {
    if (!projectsOpen || screen !== "plan") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (document.querySelector("dialog[open]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        drawerActions.current.closeProjects();
        return;
      }
      if (isTextEntry(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === "p") {
        event.preventDefault();
        drawerActions.current.closeProjects();
      } else if (key === "n") {
        event.preventDefault();
        drawerActions.current.addTaskInProjects();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [projectsOpen, screen]);

  // Alt+ArrowUp / Alt+ArrowDown reorder the focused open Today or week card.
  // The card handles the key first and marks it so this does not move it twice.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      if (document.querySelector("dialog[open]")) return;
      const target = event.target;
      if (!(target instanceof Element) || isTextEntry(target)) return;
      const card = target.closest(".today-task, .planned-card");
      if (!card || card.classList.contains("historical-card") || card.closest(".weekly-planner-closed, [hidden], [inert]")) return;
      const earlier = event.key === "ArrowUp";
      const button = [...card.querySelectorAll<HTMLButtonElement>("button.order-step")].find((item) => {
        const label = item.getAttribute("aria-label") ?? "";
        return earlier ? /earlier (today|on )/.test(label) : /later (today|on )/.test(label);
      });
      event.preventDefault();
      if (button && !button.disabled && button.getAttribute("aria-disabled") !== "true") button.click();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function viewSwitch() {
    return <GlassTabs
      aria-label="Plan view"
      className="plan-view-tabs"
      highlightClassName={GLASS_HIGHLIGHT}
      value={projectsOpen ? null : board}
      onValueChange={(next) => showBoard(next)}
      options={PLAN_VIEW_OPTIONS}
    />;
  }
  function projectsButton() {
    return <GlassButton material="tinted" className={GLASS_SURFACE} aria-pressed={projectsOpen} onClick={openProjects}
      icon={<span className="icon icon-folder" aria-hidden="true" />} iconPosition="start">Projects</GlassButton>;
  }
  function addTaskButton() {
    return <GlassButton material="tinted" className={`plan-add-task ${GLASS_INK}`} aria-haspopup="dialog"
      icon={<span className="icon icon-plus" aria-hidden="true" />} iconPosition="start"
      onClick={(event) => addTaskFromPlan(event.currentTarget)}>Add task</GlassButton>;
  }
  // Drawer copy. The page header is inert while the drawer is open, so this
  // stays the only visible Plan views navigation.
  function planControls() {
    return <>
      <nav className="plan-navigation" aria-label="Plan views">
        {viewSwitch()}
        {projectsButton()}
      </nav>
      {!projectsOpen ? addTaskButton() : null}
    </>;
  }
  function planHeading() {
    const plan = planning.plan;
    if (board === "week") {
      return <h2 id="planning-heading" className="plan-title plan-context-heading">
        {plan ? <span className="week-range">{weekRange(plan.week_start, plan.week_end)}</span> : "Loading week…"}
      </h2>;
    }
    return <h2 className="plan-title plan-context-heading">
      <span id="today-heading">Today</span>
      {plan ? <> <time dateTime={plan.today}>{planDateLabel.format(new Date(`${plan.today}T00:00:00Z`))}</time></> : null}
    </h2>;
  }
  function weekNavigation() {
    const plan = planning.plan;
    const onWeek = board === "week" && !projectsOpen;
    return <nav className="week-navigation" aria-label="Week navigation" aria-hidden={onWeek ? undefined : true} inert={onWeek ? undefined : true}>
      <GlassButtonGroup aria-label="Change week" className={GLASS_SURFACE}>
        <GlassButtonGroupItem aria-label="Previous week" title="Previous week" disabled={!plan || planning.loading} onClick={() => { if (plan) void planning.navigate(addDays(plan.week_start, -7)); }}><span className="icon icon-chevron-left" aria-hidden="true" /></GlassButtonGroupItem>
        <GlassButtonGroupItem disabled={planning.loading} onClick={() => void planning.navigate(undefined)}>Back to this week</GlassButtonGroupItem>
        <GlassButtonGroupItem aria-label="Next week" title="Next week" disabled={!plan || planning.loading} onClick={() => { if (plan) void planning.navigate(addDays(plan.week_start, 7)); }}><span className="icon icon-chevron-right" aria-hidden="true" /></GlassButtonGroupItem>
      </GlassButtonGroup>
    </nav>;
  }

  function loadErrorNotice() {
    if (!loadError) return null;
    return (
      <p className="error load-error" role="alert">
        {loadError}{" "}
        <button type="button" className="link" onClick={() => void retry()}>
          Try again
        </button>
      </p>
    );
  }

  function pendingSaveNotice() {
    if (!pendingCapture) return null;
    return <section aria-label="Pending task save"><p role="status">A task save needs confirmation: {pendingCapture.title}.</p>
      <button type="button" onClick={() => setReviewPendingCapture(value => !value)} aria-expanded={reviewPendingCapture}>Review pending task save</button>
      {reviewPendingCapture ? <div>
        <h2>Review pending task save</h2>
        <p className="muted">{projects?.find(project => project.id === pendingCapture.project_id)?.name ?? "Project unavailable"}</p>
        <TaskCaptureForm key={pendingCapture.operation_id} projectId={pendingCapture.project_id!}
          onCancel={() => setReviewPendingCapture(false)}
          onSaved={() => { setReviewPendingCapture(false); void run(async () => {}, "Task added.").catch(() => setStatus("Task saved. Refresh your views to see it.")); }} />
      </div> : null}
    </section>;
  }

  return (
    <main className="page">
      <AtelierScene />
      <header className="page-head">
        <div className="app-brand"><BrandMark /><h1>BearPlans</h1></div>
        <nav className="main-navigation" aria-label="Main navigation">
          <NavigationTrack current={navCurrent}>
            {NAV_DESTINATIONS.map(({ id, label }) => {
              const current = navCurrent === id;
              return <a key={id} href={`#${id}`} draggable={false} aria-current={current ? "page" : undefined}
                className="main-navigation-tab relative"
                onClick={event => {
                  if (id !== "track") return followNav(event, `#${id}`);
                  if (plainClick(event)) { event.preventDefault(); openTrack(); }
                }}>
                <span className="relative z-20">{label}</span>
              </a>;
            })}
          </NavigationTrack>
          <GlassButton asChild material="tinted" className={`settings-entry ${GLASS_SURFACE} w-10 !px-0`}>
          <a ref={settingsEntry} href="#settings" aria-current={screen === "settings" || screen === "bcourses" ? "page" : undefined} onClick={openSettings} aria-label="Settings" title="Settings"><span className="icon icon-settings" aria-hidden="true" /></a>
          </GlassButton>
        </nav>
      </header>

      {timer.error ? <p role="alert" className="error timer-error">{timer.error}{" "}<button type="button" className="link" onClick={timer.refresh}>Refresh timer</button></p> : null}
      <LiveSlot timer={timer} hidden={screen === "track"} onOpen={() => openTrack()} />
      {screen === "feed" ? <Feed visible plan={planning.plan} projects={projects ?? []} loading={planning.loading} error={planning.error} onRetry={() => planning.refresh()} onOpenTask={openTaskFromFeed} /> : null}
      <TrackScreen timer={timer} plan={planning.plan} projects={projects ?? []} requestedTaskId={trackingTaskId} requestToken={trackingRequest} visible={screen === "track"} planError={planning.error} onRefreshTasks={() => void planning.refresh()}
        onTaskChanged={() => { void planning.refresh(); if (selectedId) void refreshTasks(selectedId); }}
        onBackToToday={() => { if (window.location.hash !== "#plan") window.location.hash = "plan"; setScreen("plan"); showBoard("today"); }} />
      <Statistics visible={screen === "stats"} />
      <Assistant visible={screen === "assistant"} projectId={selectedId} projectName={selected?.name ?? null} date={planning.plan?.week_start} onOpenSettings={openSettings}
        onChanged={() => { if (selectedId) void refreshTasks(selectedId); void planning.refresh(); void timer.refresh(); }} />

      <SettingsScreen visible={screen === "settings"} reviewVisible={screen === "bcourses"} headingRef={settingsHeading}
        onBack={backToWork} onOpenSettings={openSettings} onReviewAssignments={openAssignmentReview}
        onChanged={() => { void retry(); void planning.refresh(); }} />

      <div hidden={screen !== "plan"}>

      <header className="plan-page-header" inert={projectsOpen ? true : undefined} aria-hidden={projectsOpen ? true : undefined}>
        <div className="plan-header-grid">
          <nav className="plan-navigation" aria-label="Plan views">
            {viewSwitch()}
            <div className="plan-header-actions">
              {projectsButton()}
              {addTaskButton()}
            </div>
          </nav>
          {planHeading()}
          {weekNavigation()}
        </div>
      </header>
      {!projectsOpen ? loadErrorNotice() : null}
      {!projectsOpen ? pendingSaveNotice() : null}
      <div className="plan-board" hidden={board !== "today"} inert={projectsOpen ? true : undefined} aria-hidden={projectsOpen ? true : undefined}>
      <Today onAddTask={() => addTaskFromPlan()} onShowWeek={() => showBoard("week")} onShowProjects={openProjects} visible={screen === "plan" && board === "today" && !projectsOpen} lastSessionId={timer.state?.last_session?.id ?? null} plan={planning.plan} projects={projects ?? []} loading={planning.loading} error={planning.error} locked={mutations > 0 || planning.loading || Boolean(loadError) || Boolean(planning.error)} onRun={run} onTrack={openTrack} onRetry={() => void planning.refresh()} />
      </div>

      <div className="workspace plan-workspace" hidden={board !== "week"} inert={projectsOpen ? true : undefined} aria-hidden={projectsOpen ? true : undefined}>
        <WeeklyPlanner state={planning} projects={projects ?? []} onRun={run} locked={mutations > 0 || planning.loading || Boolean(loadError) || Boolean(planning.error)} onTrack={openTrack} focusFromFeed={feedFocus} />
      </div>

      <div className="projects-drawer-root" hidden={!projectsOpen}>
        <div className="projects-drawer-scrim" aria-hidden="true" onClick={closeProjects} />
        <div className="projects-drawer">
          <header className="projects-drawer-header">
            <h2 id="projects-heading" className="plan-title">Projects</h2>
            <GlassButton ref={closeProjectsButton} material="tinted" className={GLASS_SURFACE} onClick={closeProjects}>Close projects</GlassButton>
            {planControls()}
          </header>
          <div className="projects-drawer-column">
            {projectsOpen ? loadErrorNotice() : null}
            {projectsOpen ? pendingSaveNotice() : null}
            <div className="work-list">
          <section className="projects" aria-labelledby="projects-heading">
            {projects === null && !loadError ? <p className="muted">Loading…</p> : null}
            {projects !== null ? (
              <>
                <ul className="project-list">
                  {projects.map((project) => (
                    <li key={project.id}>
                      <button
                        type="button"
                        className={project.id === selectedId ? "chip chip-on" : "chip"}
                        aria-current={project.id === selectedId ? "true" : undefined}
                        onClick={() => setSelectedId(project.id)}
                      >
                        {project.name}
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="project-actions">
                  {selected ? (
                    renaming ? (
                      <TextForm
                        key={`rename-${selected.id}-${selected.revision}`}
                        label={`Rename “${selected.name}”`}
                        placeholder="New name"
                        submitLabel="Save name"
                        initial={selected.name}
                        maxLength={NAME_MAX_LENGTH}
                        onCancel={() => { setRenaming(false); requestAnimationFrame(() => renameProjectTrigger.current?.focus()); }}
                        onSubmit={async (name) => {
                          const updated = await renameProject(selected.id, name);
                          setProjects((current) => (current ?? []).map((p) => (p.id === updated.id ? updated : p)));
                          setRenaming(false);
                          setStatus(`Renamed to “${updated.name}”.`);
                          requestAnimationFrame(() => renameProjectTrigger.current?.focus());
                        }}
                      />
                    ) : (
                      <button ref={renameProjectTrigger} type="button" className="button-tertiary" onClick={() => setRenaming(true)}>
                        Rename<span className="visually-hidden"> “{selected.name}”</span>
                      </button>
                    )
                  ) : null}
                  <TintedButton tone="surface" ref={addProjectTrigger} aria-expanded={addingProject} disabled={savingProject} onClick={() => setAddingProject((open) => !open)}
                    icon={<span className="icon icon-plus" aria-hidden="true" />} iconPosition="start"><span className="visually-hidden">+</span>{" "}Add project</TintedButton>
                  {addingProject ? <TextForm
                    label="New project"
                    placeholder="Add a project"
                    submitLabel="Add project"
                    maxLength={NAME_MAX_LENGTH}
                    onCancel={() => { setAddingProject(false); addProjectTrigger.current?.focus(); }}
                    onSubmit={async (name) => {
                      setSavingProject(true);
                      try {
                        const project = await createProject(name);
                        setProjects((current) => [...(current ?? []), project]);
                        setSelectedId(project.id);
                        focusSavedProject.current = true;
                        setAddingProject(false);
                        setStatus(`Added project “${project.name}”.`);
                      } finally {
                        setSavingProject(false);
                      }
                    }}
                  /> : null}
                </div>
              </>
            ) : null}
          </section>

          {selected ? (
            <section className="tasks-section" aria-labelledby="tasks-heading">
              <div className="tasks-header">
              <div className="tasks-heading-text">
              <h2 ref={tasksHeading} tabIndex={-1} id="tasks-heading">{selected.name}</h2>
              {progress ? <p className="muted">{progress.completed} of {progress.total} work items complete</p> : null}
              </div>
              <GlassTabs
                aria-label="Tasks to show"
                className="projects-task-filter"
                highlightClassName={GLASS_HIGHLIGHT}
                value={projectListMode}
                onValueChange={setProjectListMode}
                options={PROJECT_LIST_OPTIONS}
              />
              <GlassButton ref={addTaskTrigger} material="tinted" className={`projects-add-task ${GLASS_INK}`} aria-haspopup="dialog" disabled={tasks === null || Boolean(loadError)}
                icon={<span className="icon icon-plus" aria-hidden="true" />} iconPosition="start"
                onClick={() => openTaskDraftFor(selected.id, addTaskTrigger.current)}>{taskDraftProjects.includes(selected.id) ? "Continue task draft" : <><span className="visually-hidden">+</span>{" "}Add task</>}</GlassButton>
              </div>
              {projectListMode === "done" ? <ProjectsDone view={<DoneView
                doneWeeks={planning.plan?.done_weeks ?? []}
                doneCompleted={planning.plan?.done_completed ?? 0}
                doneUnplanned={planning.plan?.done_unplanned ?? []}
                today={planning.plan?.today ?? ""}
                loading={planning.loading && !planning.plan}
                error={planning.error}
                onRetry={() => { void planning.refresh(); }}
                onReopenTask={async (taskId) => { await run(() => setTaskCompletion(taskId, false), "Reopened."); }}
              />} /> : <>
              {tasks === null && !loadError ? <p className="muted">Loading…</p> : null}
              {tasks !== null && parents.length === 0 ? <p className="muted">No tasks in this project yet.</p> : null}

              <ul className="tasks" aria-label={`Tasks in ${selected.name}`}>
                {parents.map((task) => {
                  const children = subtasksOf(task.id);
                  const marker = planning.plan?.source_markers?.[task.id] ?? null;
                  return (
                    <li key={task.id} className="task">
                      <TaskRow
                        task={task}
                        source={marker ? <TaskSourceBadges marker={marker} taskTitle={task.title} onReviewChanges={openBCoursesReview} /> : null}
                        onToggle={(complete) =>
                          run(() => setTaskCompletion(task.id, complete), complete ? "Marked complete." : "Reopened.")
                        }
                        onEdit={() => setEditing(editing === task.id ? null : task.id)}
                        editing={editing === task.id}
                        locked={mutations > 0 || Boolean(loadError) || Boolean(planning.error)}
                        planning={<TaskPlanning task={task} plan={planning.plan} selectedDay={planning.selectedDay} onRun={run} />}
                        onTrack={() => openTrack(task.id)}
                        extra={
                          <button type="button" className="link task-action" onClick={() => setAddingSubtaskTo(addingSubtaskTo === task.id ? null : task.id)}>
                            {addingSubtaskTo === task.id ? "Cancel subtask" : "Add subtask"}
                          </button>
                        }
                      />

                      {editing === task.id ? (
                        <TaskForm
                          task={task}
                          submitLabel="Save changes"
                          onCancel={() => setEditing(null)}
                          onSubmit={async (edit) => {
                            await run(() => updateTask(task.id, edit), "Changes saved.");
                            setEditing((current) => current === task.id ? null : current);
                          }}
                        />
                      ) : null}

                      {addingSubtaskTo === task.id ? (
                        <TaskForm
                          submitLabel="Add subtask"
                          onCancel={() => setAddingSubtaskTo(null)}
                          onSubmit={async (edit) => {
                            await run(() => createTask({ ...edit, title: edit.title ?? "", parent_id: task.id }), "Subtask added.");
                            setAddingSubtaskTo(null);
                          }}
                        />
                      ) : null}

                      {children.length ? (
                        <ul className="subtasks">
                          {children.map((child) => {
                            const childMarker = planning.plan?.source_markers?.[child.id] ?? null;
                            return (
                            <li key={child.id} className="task">
                              <TaskRow
                                task={child}
                                source={childMarker ? <TaskSourceBadges marker={childMarker} taskTitle={child.title} onReviewChanges={openBCoursesReview} /> : null}
                                onToggle={(complete) =>
                                  run(() => setTaskCompletion(child.id, complete), complete ? "Marked complete." : "Reopened.")
                                }
                                onEdit={() => setEditing(editing === child.id ? null : child.id)}
                                editing={editing === child.id}
                                locked={mutations > 0 || Boolean(loadError) || Boolean(planning.error)}
                                planning={<TaskPlanning task={child} plan={planning.plan} selectedDay={planning.selectedDay} onRun={run} />}
                                onTrack={() => openTrack(child.id)}
                              />
                              {editing === child.id ? (
                                <TaskForm
                                  task={child}
                                  submitLabel="Save changes"
                                  onRemove={async () => {
                                    await run(() => removeSubtask(child.id), "Subtask removed.");
                                    setEditing(null);
                                  }}
                                  onCancel={() => setEditing(null)}
                                  onSubmit={async (edit) => {
                                    await run(() => updateTask(child.id, edit), "Changes saved.");
                                    setEditing((current) => current === child.id ? null : current);
                                  }}
                                />
                              ) : null}
                            </li>
                            );
                          })}
                        </ul>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              </>}
            </section>
          ) : null}
            </div>
          </div>
          <p className="projects-drawer-hint"><kbd>P</kbd>{"  close · "}<kbd>N</kbd>{"  add task here"}</p>
        </div>
      </div>

      {taskDraftProjects.map((projectId) => (
        <TaskDraftDialog key={projectId} projectId={projectId} open={openTaskDraft === projectId && selected?.id === projectId && screen === "plan"} onKeep={() => {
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
              if (selectedIdRef.current === projectId) requestAnimationFrame(() => focusTaskDraftOpener(false));
              void run(async () => {}, "Task added.").catch(() => setStatus("Task saved. Refresh your views to see it."));
            }}
          />
        </TaskDraftDialog>
      ))}

      </div>

      <p className="status" role="status" aria-live="polite">{status}</p>
    </main>
  );
}

function TaskRow({
  task,
  onToggle,
  onEdit,
  editing,
  extra,
  planning,
  source,
  locked,
  onTrack,
}: {
  task: Task;
  onToggle: (complete: boolean) => Promise<void>;
  onEdit: () => void;
  editing: boolean;
  extra?: ReactNode;
  planning?: ReactNode;
  source?: ReactNode;
  locked: boolean;
  onTrack: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkboxRef = useRef<HTMLInputElement>(null);
  const derived = task.subtask_count > 0;
  const compact = task.completed && !derived;
  const hint = derived
    ? `Complete when all ${task.subtask_count} subtasks are. ${task.completed_subtask_count} of ${task.subtask_count} done.`
    : undefined;

  return (
    <div className={["task-row", task.completed ? "task-done" : "", derived ? "task-parent" : ""].filter(Boolean).join(" ")}>
      <input
        type="checkbox"
        ref={checkboxRef}
        id={`done-${task.id}`}
        checked={task.completed}
        disabled={derived || (locked && !busy)}
        aria-disabled={busy || undefined}
        onClick={(event) => { if (busy) event.preventDefault(); }}
        title={hint}
        aria-describedby={derived ? `derived-${task.id}` : undefined}
        onChange={async (event) => {
          if (busy || locked) return;
          const restoreFocus = document.activeElement === event.currentTarget;
          setBusy(true);
          setError(null);
          try {
            await onToggle(event.target.checked);
          } catch (caught) {
            setError(errorMessage(caught));
          } finally {
            setBusy(false);
            if (restoreFocus) requestAnimationFrame(() => {
              if (document.activeElement === document.body) checkboxRef.current?.focus();
            });
          }
        }}
      />
      <div className="task-main">
        <label htmlFor={`done-${task.id}`} className="task-title">{task.title}</label>
        {source}
        {!compact ? <><p className="task-meta muted">
          {derived ? (
            <span id={`derived-${task.id}`}>{task.completed_subtask_count} of {task.subtask_count} subtasks done</span>
          ) : null}
          {task.deadline ? <span>Due {formatDeadline(task.deadline)}</span> : null}
          {task.estimate_minutes ? <span>{formatEstimate(task.estimate_minutes)}</span> : null}
        </p>
        {task.notes ? <p className="task-notes">{task.notes}</p> : null}
        {planning}</> : null}
        {error ? <p className="error" role="alert">{error}</p> : null}
      </div>
      {!compact ? <div className="task-actions">
        <StartTrackingButton task={task} onTrack={onTrack} disabled={busy || locked} />
        <button type="button" className="link task-action" onClick={onEdit}>{editing ? "Cancel" : "Edit"}</button>
        {extra}
      </div> : null}
    </div>
  );
}

/** Slot for the later Done view. `view` replaces the placeholder once DoneView is wired. */
function ProjectsDone({ view }: { view?: ReactNode }) {
  if (view) return view;
  return <p className="projects-done-placeholder muted">Completed tasks for this project will appear here.</p>;
}

/** Create or edit a task. Submits only the fields the form actually carries. */
function TaskForm({
  task,
  submitLabel,
  onSubmit,
  onCancel,
  onRemove,
  autoFocusTitle = false,
}: {
  task?: Task;
  submitLabel: string;
  onSubmit: (edit: TaskEdit & { title?: string }) => Promise<void>;
  onCancel?: () => void;
  onRemove?: () => Promise<void>;
  autoFocusTitle?: boolean;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [deadline, setDeadline] = useState(task?.deadline ?? "");
  const [estimate, setEstimate] = useState(task?.estimate_minutes ? String(task.estimate_minutes) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  // Several of these forms can be open at once, so ids must be unique per instance.
  const uid = useId();

  const trimmed = title.trim();
  // Count code points, as the service does, not the UTF-16 units maxLength would.
  const tooLong = [...trimmed].length > TITLE_MAX_LENGTH;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || tooLong || busy) return;
    setBusy(true);
    setError(null);
    try {
      const estimateText = estimate.trim();
      const estimateNumber = Number(estimateText);
      await onSubmit({
        title: trimmed,
        notes: notes.trim() || null,
        deadline: deadline.trim() || null,
        // Empty clears the field. Anything that is not a whole number is passed through
        // unchanged so the service rejects it by name, rather than becoming JSON null
        // here and silently clearing the estimate instead.
        estimate_minutes:
          estimateText === ""
            ? null
            : Number.isInteger(estimateNumber)
              ? estimateNumber
              : (estimateText as unknown as number),
      });
      if (!task) {
        setTitle("");
        setNotes("");
        setDeadline("");
        setEstimate("");
        titleRef.current?.focus();
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="task-form" onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor={`title-${uid}`}>Title</label>
        <GlassTextField
          className="w-full"
          clearLabel="Clear title"
          id={`title-${uid}`}
          autoFocus={autoFocusTitle}
          ref={titleRef}
          value={title}
          onValueChange={setTitle}
          aria-invalid={tooLong || error ? true : undefined}
          required
        />
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor={`deadline-${uid}`}>Deadline</label>
          <input
            id={`deadline-${uid}`}
            type="date"
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`estimate-${uid}`}>Estimate (minutes)</label>
          <input
            id={`estimate-${uid}`}
            type="number"
            inputMode="numeric"
            min={ESTIMATE_MIN_MINUTES}
            max={ESTIMATE_MAX_MINUTES}
            value={estimate}
            onChange={(event) => setEstimate(event.target.value)}
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor={`notes-${uid}`}>Notes</label>
        <textarea
          id={`notes-${uid}`}
          rows={2}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </div>
      {tooLong ? <p className="error">Keep the title to {TITLE_MAX_LENGTH} characters or fewer.</p> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="form-actions">
        {onRemove ? (
          <button type="button" className="link button-danger-text" disabled={busy} onClick={() => setConfirmRemoval(true)}>
            Remove subtask
          </button>
        ) : null}
        {onCancel ? <button type="button" className="link button-secondary" disabled={busy} onClick={onCancel}>Cancel</button> : null}
        <TintedButton tone="accent" type="submit" disabled={!trimmed || tooLong || busy}>{busy ? "Saving…" : submitLabel}</TintedButton>
      </div>
      {confirmRemoval && onRemove ? (
        <div className="confirm-removal">
          <p>Remove this subtask permanently? Removing the last subtask leaves its parent incomplete.</p>
          <button type="button" disabled={busy} onClick={async () => {
            setBusy(true);
            setError(null);
            try { await onRemove(); }
            catch (caught) { setError(errorMessage(caught)); }
            finally { setBusy(false); }
          }}>Confirm removal</button>{" "}
          <button type="button" className="link" disabled={busy} onClick={() => setConfirmRemoval(false)}>Keep subtask</button>
        </div>
      ) : null}
    </form>
  );
}

/** A one-field form, used for creating and renaming projects. */
function TextForm({
  label,
  placeholder,
  submitLabel,
  initial = "",
  maxLength,
  onSubmit,
  onCancel,
}: {
  label: string;
  placeholder: string;
  submitLabel: string;
  initial?: string;
  maxLength: number;
  onSubmit: (value: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = value.trim();
  const tooLong = [...trimmed].length > maxLength;
  const id = useId();

  return (
    <form
      className="text-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!trimmed || tooLong || busy) return;
        setBusy(true);
        setError(null);
        try {
          await onSubmit(trimmed);
          if (!initial) setValue("");
        } catch (caught) {
          setError(errorMessage(caught));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div className="field-row">
        <GlassTextField className="text-form-glass" clearLabel="Clear project name" autoFocus id={id} value={value} placeholder={placeholder} maxLength={maxLength * 2} onValueChange={setValue} />
        <TintedButton tone="ink" type="submit" disabled={!trimmed || tooLong || busy}>{submitLabel}</TintedButton>
        {onCancel ? <button type="button" className="link button-secondary" disabled={busy} onClick={onCancel}>Cancel</button> : null}
      </div>
      {tooLong ? <p className="error">Keep this to {maxLength} characters or fewer.</p> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </form>
  );
}
