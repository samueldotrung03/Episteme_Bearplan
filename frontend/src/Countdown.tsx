import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ApiError, controlTimer, getTimer, recoverTimer, setTaskCompletion, startTimer, type Planning, type Project, type Task, type TimerState, type TreeSpecies } from "./api";
import { SessionTree, TreeArtwork } from "./Tree";
import { TreeShop, useShop } from "./Shop";
import { DailyStreak } from "./DailyStreak";
import "./atelier-track.css";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { TintedButton } from "./TintedButton";
import { OPEN_DIALOG } from "./openDialog";
import { GlassButton } from "@/components/liquid-glass";
import { GLASS_ACCENT, GLASS_ACCENT_PALE, GLASS_SURFACE } from "./glassTheme";

const message = (error: unknown) => error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
const PENDING_KEY = "bearplans.timer.pending";
interface PendingRequest { fingerprint: string; operationId: string; expectedRevision?: number }

function readPending(): PendingRequest | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "null");
    if (value && typeof value === "object" && "fingerprint" in value && "operationId" in value
      && typeof value.fingerprint === "string" && typeof value.operationId === "string"
      && (!("expectedRevision" in value) || typeof value.expectedRevision === "number" && Number.isInteger(value.expectedRevision) && value.expectedRevision > 0)) return value as PendingRequest;
  } catch { /* An unavailable browser store does not prevent tracking. */ }
  return null;
}

/** The service owns state and saves time. This hook only interpolates its display. */
export function useCountdown() {
  const [state, setState] = useState<TimerState | null>(null);
  const [sampledAt, setSampledAt] = useState(0);
  const [displayAt, setDisplayAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const pending = useRef<PendingRequest | null>(readPending());
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);

  const clearPending = useCallback(() => {
    pending.current = null;
    try { sessionStorage.removeItem(PENDING_KEY); } catch { /* See readPending. */ }
  }, []);

  const accept = useCallback((loaded: TimerState) => {
    const now = performance.now();
    setState(loaded);
    setSampledAt(now);
    setDisplayAt(now);
    setLoadError(null);
    // A lost Start response can be acknowledged by a later authoritative read.
    if (pending.current && [loaded.active_session, loaded.last_session].some((session) => session?.start_operation_id === pending.current?.operationId)) clearPending();
  }, [clearPending]);

  const refresh = useCallback(async () => {
    if (busyRef.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const current = ++generation.current;
    try {
      const loaded = await getTimer(controller.signal);
      if (!controller.signal.aborted && current === generation.current) accept(loaded);
    } catch (caught) {
      if (!controller.signal.aborted && current === generation.current) setLoadError(message(caught));
    }
  }, [accept]);

  useEffect(() => {
    void refresh();
    const poll = window.setInterval(() => void refresh(), 2000);
    const tick = window.setInterval(() => setDisplayAt(performance.now()), 250);
    const recheck = () => void refresh();
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
      request.current?.abort();
      generation.current += 1;
    };
  }, [refresh]);

  const active = state?.active_session ?? null;
  const remaining = active ? Math.max(0, active.remaining_seconds - (active.state === "running" ? Math.max(0, displayAt - sampledAt) / 1000 : 0)) : 0;
  // Reaching zero in a page never finalizes a session. Ask the service to resolve it.
  const expiredId = active?.state === "running" && remaining <= 0 ? active.id : null;
  useEffect(() => { if (expiredId) void refresh(); }, [expiredId, refresh]);

  async function mutate(fingerprint: string, work: (operationId: string, expectedRevision?: number) => Promise<TimerState>, expectedRevision?: number) {
    if (busyRef.current) return false;
    let saved = false;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    request.current?.abort();
    generation.current += 1;
    if (pending.current?.fingerprint !== fingerprint) {
      pending.current = { fingerprint, operationId: crypto.randomUUID(), ...(expectedRevision === undefined ? {} : { expectedRevision }) };
      try { sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending.current)); } catch { /* Retry remains safe within this page. */ }
    }
    try {
      accept(await work(pending.current.operationId, pending.current.expectedRevision));
      clearPending();
      saved = true;
    } catch (caught) {
      // A rejected request did not commit. The next deliberate attempt may use
      // refreshed state; an uncertain network/server failure must replay exactly.
      if (caught instanceof ApiError && caught.status !== undefined && caught.status >= 400 && caught.status < 500) clearPending();
      setActionError(`${message(caught)} Your inputs are kept. Refresh timer to check the saved state, or retry.`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    await refresh();
    return saved;
  }

  function start(taskId: string, minutes: number, species: TreeSpecies = "pine") {
    return mutate(JSON.stringify(["start", taskId, minutes, species]), (id) => startTimer(id, taskId, minutes, species));
  }

  function control(action: "pause" | "resume" | "finish", discardUncertain = false) {
    if (!active) return Promise.resolve();
    return mutate(JSON.stringify([action, active.id, active.state, discardUncertain]), (id, revision) => controlTimer(active.id, action, {
      operation_id: id, expected_revision: revision!, ...(discardUncertain ? { discard_uncertain: true } : {}),
    }), active.revision);
  }

  function recover(resolution: "resume" | "finish") {
    if (!active || active.state !== "needs_review") return Promise.resolve();
    return mutate(JSON.stringify(["recover", active.id, active.recovery?.id ?? active.checkpoint_at, resolution]), (id, revision) => recoverTimer(active.id, resolution, {
      operation_id: id, expected_revision: revision!,
    }), active.revision);
  }

  function retry() { setActionError(null); void refresh(); }
  return { state, active, remaining, busy, error: actionError ?? loadError, start, control, recover, refresh: retry };
}

export type Countdown = ReturnType<typeof useCountdown>;

/** Shared by current-task entry points; historical cards never offer this action. */
export function StartTrackingButton({ task, onTrack, disabled = false, label = "Start tracking", accessibleLabel }: { task: Task; onTrack: () => void; disabled?: boolean; label?: string; accessibleLabel?: string }) {
  if (task.subtask_count > 0) return null;
  return <div className="tracking-entry">
    <button type="button" className="link" aria-label={accessibleLabel} disabled={disabled || task.completed} onClick={onTrack}>{label}</button>
  </div>;
}

const stampFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A saved moment, to the minute: "Nov 14, 2026, 2:50 PM". */
export function formatStamp(iso: string): string {
  return stampFormat.format(new Date(iso));
}

/** Saved active time in whole minutes: "0 min", "25 min", "1 h 5 min". */
export function formatActive(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/** The live countdown keeps seconds. */
export function formatRemaining(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${String(minutes).padStart(2, "0")}:${rest}`;
}

function TimerControls({ timer, compact = false }: { timer: Countdown; compact?: boolean }) {
  const active = timer.active;
  if (!active) return null;
  if (active.state === "needs_review") return compact ? null : <>
    <div className="timer-recovery" role="status" aria-label="Session recovery">
      <p className="track-recovery-title"><span className="icon icon-alert" aria-hidden="true" />{active.recovery?.reason ?? active.review_reason ?? "This session was interrupted."}</p>
      <p>Confirmed active time: <strong>{formatActive(active.active_seconds)}</strong></p>
      <p className="muted">Time since the last saved checkpoint is excluded. Continue this countdown with the confirmed time, or save it and finish.</p>
      <p className="muted">Last confirmed: {formatStamp(active.recovery?.checkpoint_at ?? active.checkpoint_at)}</p>
    </div>
    <div className="form-actions">
      <TintedButton tone="accent" disabled={timer.busy} onClick={() => void timer.recover("resume")}>Continue with confirmed time</TintedButton>
      <TintedButton tone="surface" disabled={timer.busy} onClick={() => void timer.recover("finish")}>Save confirmed time and finish</TintedButton>
    </div>
  </>;
  return <div className="form-actions">
    <TintedButton tone="accent" disabled={timer.busy || active.state === "running" && timer.remaining <= 0} onClick={() => void timer.control(active.state === "running" ? "pause" : "resume")}>
      {active.state === "running" ? "Pause" : "Resume"}
    </TintedButton>
    <TintedButton tone="surface" disabled={timer.busy} onClick={() => void timer.control("finish")}>Finish early</TintedButton>
  </div>;
}

export function CompactTimer({ timer, onOpen }: { timer: Countdown; onOpen: () => void }) {
  if (!timer.active) return null;
  return <aside className={`compact-timer${timer.active.state === "needs_review" ? " is-review" : ""}`} aria-label="Active countdown">
    <div className="compact-summary">
      <strong>{timer.active.task_title}</strong>
      <span>{timer.active.state === "needs_review" ? "Needs review" : `${formatRemaining(timer.remaining)} · ${timer.active.state === "paused" ? "Paused" : "Running"}`}</span>
    </div>
    <TimerControls timer={timer} compact />
    <TintedButton tone="surface" onClick={onOpen}>Open Track</TintedButton>
  </aside>;
}


const clockTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const clamp01 = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

function estimateLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${Math.floor(minutes / 60)} h`;
}

function isField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  // The task picker's trigger and open list own their keys (typeahead, Enter, Esc).
  return target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)
    || target.closest('[role="combobox"], [role="listbox"]') !== null;
}

type TrackView = "no-task" | "ready" | "running" | "waiting" | "paused" | "recovery" | "failed" | "finished";


export function TrackScreen({ timer, plan, projects, requestedTaskId, requestToken = 0, visible, planError, onRefreshTasks, onTaskChanged, onBackToToday }: {
  timer: Countdown; plan: Planning | null; projects: Project[]; requestedTaskId: string | null; requestToken?: number; visible: boolean;
  planError?: string | null; onRefreshTasks?: () => void;
  /** A task was completed or reopened here; Plan views should re-read. */
  onTaskChanged?: () => void;
  onBackToToday?: () => void;
}) {
  const [taskId, setTaskId] = useState("");
  const [minutes, setMinutes] = useState("25");
  const [species, setSpecies] = useState<TreeSpecies>("pine");
  // The finished card stays until the user moves on to another task.
  const [dismissedSessionId, setDismissedSessionId] = useState<string | null>(null);
  const [failedFinishId, setFailedFinishId] = useState<string | null>(null);
  const [completion, setCompletion] = useState<{ id: string; done: boolean } | null>(null);
  const [completing, setCompleting] = useState(false);
  const [completionError, setCompletionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: string; title: string } | null>(null);
  const [panels, setPanels] = useState({ streak: false, shop: false });
  const shop = useShop(visible, timer.state?.last_session?.id ?? null);
  const heading = useRef<HTMLHeadingElement>(null);
  const card = useRef<HTMLElement | null>(null);
  const setCard = (node: HTMLElement | null) => { card.current = node; };
  const focusStart = useRef(false);
  const startButton = useRef<HTMLButtonElement>(null);
  const eligibleTasks = plan?.tasks.filter((task) => task.subtask_count === 0 && !task.completed) ?? [];
  const lastSession = timer.state?.last_session ?? null;
  const dismissFinished = () => setDismissedSessionId(lastSession?.id ?? null);
  const chooseTask = (id: string) => {
    setTaskId(id);
    // A task with an estimate sets the duration; otherwise the current duration stays.
    const estimate = plan?.tasks.find((task) => task.id === id)?.estimate_minutes;
    if (estimate) setMinutes(String(Math.min(180, Math.max(1, estimate))));
  };
  const pickTask = (id: string, moveFocus = false) => {
    chooseTask(id);
    dismissFinished();
    focusStart.current = moveFocus;
  };
  // Start from Plan: the countdown defaults to the task's estimate. A later
  // request from Plan also moves past a finished session.
  useEffect(() => {
    if (!requestedTaskId) return;
    chooseTask(requestedTaskId);
    if (requestToken > 0) dismissFinished();
  }, [requestedTaskId, requestToken]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (visible) heading.current?.focus({ preventScroll: true }); }, [visible]);
  const selectedTask = eligibleTasks.find((task) => task.id === taskId);
  const validDuration = /^\d+$/.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= 180;
  const active = timer.active;
  const finished = !active && lastSession && lastSession.id !== dismissedSessionId ? lastSession : null;
  const finishedTask = finished ? plan?.tasks.find((task) => task.id === finished.task_id) : undefined;
  const finishedDone = finishedTask ? (completion?.id === finishedTask.id ? completion.done : finishedTask.completed) : false;
  const waiting = Boolean(active && active.state === "running" && timer.remaining <= 0);

  const view: TrackView = active
    ? active.state === "needs_review" ? "recovery"
      : failedFinishId === active.id ? "failed"
      : active.state === "paused" ? "paused"
      : waiting ? "waiting" : "running"
    : finished ? "finished" : selectedTask ? "ready" : "no-task";

  // Once the plan agrees with a completion made here, the plan is the record again.
  useEffect(() => {
    if (completion && plan?.tasks.find((task) => task.id === completion.id)?.completed === completion.done) setCompletion(null);
  }, [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setCompletionError(null); }, [finished?.id]);

  // Today's order, then the rest, for "Up next" and Next task.
  const contextOf = (task: Task) => {
    const project = projects.find((item) => item.id === task.project_id);
    const parent = plan?.tasks.find((item) => item.id === task.parent_id);
    return [project?.name, parent?.title].filter(Boolean).join(" · ");
  };
  const todayIds = plan ? [...plan.placements].filter((placement) => placement.planned_date === plan.today)
    .sort((a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER)).map((placement) => placement.task_id) : [];
  const upNext = [...new Set(todayIds)].map((id) => eligibleTasks.find((task) => task.id === id)).filter((task): task is Task => Boolean(task));
  const nextTask = (() => {
    if (!finished) return undefined;
    const after = todayIds.indexOf(finished.task_id);
    const ordered = after >= 0 ? [...todayIds.slice(after + 1), ...todayIds.slice(0, after)] : todayIds;
    return ordered.map((id) => eligibleTasks.find((task) => task.id === id)).find((task) => task && task.id !== finished.task_id)
      ?? eligibleTasks.find((task) => task.id !== finished.task_id);
  })();

  async function begin(task: Task, duration: number) {
    if (timer.busy || active || timer.state === null) return;
    // Another tab may have completed this task since the choices were loaded.
    // Refresh after a rejected Start while retaining the chosen duration.
    if (!await timer.start(task.id, duration, species)) onRefreshTasks?.();
  }

  function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!selectedTask || !validDuration) return;
    void begin(selectedTask, Number(minutes));
  }

  function startFromRow(task: Task) {
    pickTask(task.id);
    const estimate = task.estimate_minutes ? Math.min(180, Math.max(1, task.estimate_minutes)) : validDuration ? Number(minutes) : 25;
    void begin(task, estimate);
  }

  async function finishSession() {
    if (!active || timer.busy) return;
    const id = active.id;
    const saved = await timer.control("finish");
    setFailedFinishId(saved === false ? id : null);
  }

  async function setDone(id: string, title: string, done: boolean) {
    if (completing) return;
    setCompleting(true);
    setCompletionError(null);
    try {
      await setTaskCompletion(id, done);
      setCompletion({ id, done });
      setToast(done ? { id, title } : null);
      onTaskChanged?.();
    } catch (caught) {
      setCompletionError(`${message(caught)} The task was not changed. Try again.`);
    } finally {
      setCompleting(false);
    }
  }

  function markDone() {
    if (finished && finishedTask && !finishedDone) void setDone(finishedTask.id, finished.task_title, true);
  }

  function undoDone() {
    if (toast) void setDone(toast.id, toast.title, false);
  }

  function goNext() {
    if (nextTask) pickTask(nextTask.id, true);
  }

  // The toast is a 5 s confirmation; it stays while focus or the pointer is on it.
  const [toastHeld, setToastHeld] = useState(false);
  useEffect(() => {
    if (!toast || toastHeld) return;
    const timeout = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [toast, toastHeld]);
  useEffect(() => { if (!visible) setToast(null); }, [visible]);

  // Focus follows the card when the control that held it is replaced.
  useEffect(() => {
    if (!visible) return;
    if (focusStart.current && startButton.current) {
      focusStart.current = false;
      startButton.current.focus();
      return;
    }
    if (document.activeElement === document.body || document.activeElement === null) {
      card.current?.querySelector<HTMLButtonElement>(".track-actions button:not(:disabled)")?.focus({ preventScroll: true });
    }
  }, [view, visible]);

  // Track shortcuts. Native activation keeps Enter and Space on focused controls.
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keys.current = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.metaKey || document.querySelector(OPEN_DIALOG)) return;
    if (isField(event.target)) return;
    if (event.ctrlKey) {
      if (!event.shiftKey && event.key.toLowerCase() === "z" && toast) { event.preventDefault(); undoDone(); }
      return;
    }
    const onControl = event.target instanceof Element && event.target.closest("button, a[href], summary") !== null;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key === "Escape" || (key === "t" && view === "no-task")) {
      if (!onBackToToday) return;
      event.preventDefault();
      onBackToToday();
      return;
    }
    if (timer.busy) return;
    if (key === "Enter" && !onControl) {
      if (view === "ready") { event.preventDefault(); submit(); }
      else if (view === "finished" && !finishedDone) { event.preventDefault(); markDone(); }
      else if (view === "recovery") { event.preventDefault(); void timer.recover("finish"); }
      else if (view === "failed") { event.preventDefault(); void finishSession(); }
    } else if (key === " " && !onControl) {
      if (view === "running") { event.preventDefault(); void timer.control("pause"); }
      else if (view === "paused") { event.preventDefault(); void timer.control("resume"); }
      else if (view === "recovery") { event.preventDefault(); void timer.recover("resume"); }
    } else if (key === "n" && view === "finished" && nextTask) {
      event.preventDefault();
      goNext();
    }
  };
  useEffect(() => {
    if (!visible) return;
    const onKey = (event: KeyboardEvent) => keys.current(event);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [visible]);

  function moveInList(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const rows = [...(event.currentTarget.closest("ul")?.querySelectorAll<HTMLButtonElement>(".track-next-choose") ?? [])];
    const next = rows[rows.indexOf(event.currentTarget) + (event.key === "ArrowDown" ? 1 : -1)];
    event.preventDefault();
    next?.focus();
  }

  // ---- Card content per state ----
  const session = active ?? finished;
  const context = session ? [session.project_name, session.parent_title].filter(Boolean).join(" · ") : selectedTask ? contextOf(selectedTask) : "Nothing selected";
  const title = session ? session.task_title : selectedTask ? selectedTask.title : "Pick a task to start";
  const status = {
    "no-task": "No task", ready: "Ready", running: "Focusing", waiting: "Saving…", paused: "Paused",
    recovery: "Session interrupted · Focused", failed: "Not saved yet", finished: "Saved",
  }[view];
  const recovery = active?.state === "needs_review" ? active.recovery ?? null : null;
  const checkpoint = recovery?.checkpoint_at ?? active?.checkpoint_at ?? null;
  const gapSeconds = recovery ? recovery.measured_sleep_seconds ?? Math.max(0, (Date.parse(recovery.detected_at) - Date.parse(recovery.checkpoint_at)) / 1000) : 0;
  const sleepPaused = active?.state === "paused" && active.recovery?.kind === "sleep" && !active.recovery.resolved_at;

  // The prototype's dial: a ring that fills with the countdown, the session's tree in the middle.
  let time: string;
  let progress: number;
  let excluded = 0;
  let dialLabel: string;
  if (active && view === "recovery") {
    time = formatActive(active.active_seconds);
    progress = active.active_seconds / active.requested_seconds;
    excluded = gapSeconds / active.requested_seconds;
    dialLabel = "confirmed";
  } else if (active) {
    time = formatRemaining(timer.remaining);
    progress = 1 - timer.remaining / active.requested_seconds;
    dialLabel = `left of ${active.duration_minutes} min`;
  } else if (finished) {
    time = formatActive(finished.active_seconds);
    progress = finished.active_seconds / finished.requested_seconds;
    dialLabel = "focused";
  } else {
    time = validDuration ? formatRemaining(Number(minutes) * 60) : "--:--";
    progress = 0;
    dialLabel = validDuration ? "countdown" : "1 to 180 min";
  }
  const tree = active?.tree ?? finished?.tree ?? null;

  const outcome = finished ? finished.outcome === "completed" ? "Countdown completed" : finished.outcome === "interrupted" ? "Interrupted · uncertain time excluded" : "Finished early" : "";

  const R = 92;
  const C = 2 * Math.PI * R;
  const fill = clamp01(progress);
  const gap = Math.min(clamp01(excluded), 1 - fill);
  const cardBody = <>
    {/* The page head shows the task; the card names it too, for screen readers moving by region. */}
    <p className="visually-hidden">{title} · {context}</p>
    <p className="track-status">
      {view === "failed" ? <span className="icon icon-alert" aria-hidden="true" /> : null}
      {status}
      {active && view !== "recovery" ? <span className="visually-hidden">{" · "}{active.duration_minutes} minute countdown{active.state === "paused" ? " · paused time is excluded" : ""}</span> : null}
    </p>
    <div className={`dial is-${view}`}>
      <svg viewBox="0 0 220 220" aria-hidden="true">
        <circle cx="110" cy="110" r={R} className="dial-track" />
        {gap > 0 ? <circle cx="110" cy="110" r={R} className="dial-excluded" strokeDasharray={`${C * gap} ${C}`} strokeDashoffset={-C * fill} transform="rotate(-90 110 110)" /> : null}
        <circle cx="110" cy="110" r={R} className="dial-fill" strokeDasharray={C} strokeDashoffset={C * (1 - fill)} transform="rotate(-90 110 110)" />
      </svg>
      <div className="dial-center">
        {tree ? <div className="dial-tree"><TreeArtwork tree={tree} /></div> : null}
        {active && view !== "recovery"
          ? <p className="dial-time" role="timer" aria-label="Time remaining">{time}</p>
          : <p className="dial-time" aria-label={view === "recovery" ? "Confirmed focus" : finished ? "Saved focus" : "Countdown length"}>{time}</p>}
        <span className="dial-label" aria-hidden="true">{dialLabel}</span>
      </div>
    </div>
    {view === "recovery" && active ? <div className="track-copy timer-recovery" role="status" aria-label="Session recovery">
      <p>{formatActive(active.active_seconds)} focused · {gapSeconds >= 60 ? `${formatActive(gapSeconds)} excluded` : "uncertain time excluded"}{recovery ? ` (${clockTime.format(new Date(recovery.checkpoint_at))} – ${clockTime.format(new Date(recovery.detected_at))})` : ""}</p>
      <p>{recovery?.reason ?? active.review_reason ?? "This session was interrupted."} Only confirmed active time counts.</p>
      {checkpoint ? <p className="visually-hidden">Last confirmed: {formatStamp(checkpoint)}</p> : null}
    </div> : null}
    {sleepPaused ? <p className="track-copy track-sleep" role="status">Paused after sleep. Sleep time is excluded. Resume when you are ready.</p> : null}
    {view === "failed" ? <p className="track-copy track-failed">BearPlans couldn't save this finish yet. The session is still open, so no confirmed time is lost. Try again to save it.</p> : null}
    {finished ? <div className="track-copy track-outcome">
      <p>{outcome} · {formatActive(finished.active_seconds)} active time of {finished.duration_minutes} {finished.duration_minutes === 1 ? "minute" : "minutes"}.</p>
      {finished.coin_award !== null && finished.coin_award !== undefined ? <p className="session-coins">Earned {finished.coin_award} {finished.coin_award === 1 ? "coin" : "coins"} from confirmed active time.</p> : null}
      <p className="visually-hidden">Started {formatStamp(finished.started_at)}{finished.finished_at ? ` · Finished ${formatStamp(finished.finished_at)}` : ""}.</p>
    </div> : null}
    <div className="track-actions">{actions()}</div>
    {!active && !finished ? choices() : null}
    {!active && !finished && !validDuration ? <p className="track-hint is-error" aria-hidden="true">Whole minutes from 1 to 180.</p> : null}
    {completionError ? <p className="error track-hint" role="alert">{completionError}</p> : null}
    {active ? active.tree ? <div className="track-tree-note">
      <SessionTree tree={active.tree} state={active.state} art={false} />
      <p className="track-species-note">This countdown keeps its chosen species. Choose a different tree before your next countdown.</p>
    </div> : <p className="track-tree-note track-legacy-note">This session began before trees were available. Your next countdown can grow a tree.</p>
      : finished?.tree ? <div className="track-tree-note"><SessionTree tree={finished.tree} state={finished.state} art={false} /></div> : null}
  </>;

  // Countdown length and species for the next session, under its Start button.
  function choices() {
    return <div className="track-choices">
      <div className="track-duration">
        <label htmlFor="tracking-duration"><span className="icon icon-clock" aria-hidden="true" /><span className="visually-hidden">Duration (minutes)</span></label>
        <input id="tracking-duration" type="number" inputMode="numeric" min="1" max="180" step="1" required value={minutes} disabled={timer.busy}
          onChange={(event) => setMinutes(event.target.value)} aria-describedby="duration-hint" aria-invalid={!validDuration || undefined} />
        <span className="track-duration-unit" aria-hidden="true">min</span>
        <span id="duration-hint" className="visually-hidden">Whole minutes from 1 to 180.</span>
      </div>
      <div className="track-species">
        <label htmlFor="tracking-species"><span className="icon icon-tree" aria-hidden="true" /><span className="visually-hidden">Tree species</span></label>
        <select id="tracking-species" value={species} disabled={timer.busy || shop.loading} onChange={(event) => setSpecies(event.target.value as TreeSpecies)} aria-describedby="species-hint">
          {shop.state ? shop.state.species.filter((item) => item.owned).map((item) => <option key={item.id} value={item.id}>{item.name}{item.price === 0 ? " · Free" : ""}</option>) : <option value="pine">Pine · Free</option>}
        </select>
        <span id="species-hint" className="visually-hidden">Your choice stays with this countdown. Unlock more species in the tree shop.</span>
      </div>
    </div>;
  }

  function actions() {
    if (active) {
      if (view === "recovery") return <>
        <GlassButton material="tinted" size="lg" className={GLASS_ACCENT} disabled={timer.busy} onClick={() => void timer.recover("finish")} icon={<span className="icon icon-check" aria-hidden="true" />} iconPosition="start">Save {formatActive(active.active_seconds)}</GlassButton>
        <GlassButton material="tinted" size="lg" className={GLASS_ACCENT_PALE} disabled={timer.busy} onClick={() => void timer.recover("resume")} icon={<span className="icon icon-play" aria-hidden="true" />} iconPosition="start">Resume · {formatActive(Math.ceil(Math.max(0, active.remaining_seconds) / 60) * 60)} left</GlassButton>
      </>;
      if (view === "failed") return <>
        <GlassButton material="tinted" size="lg" className={GLASS_ACCENT} disabled={timer.busy} onClick={() => void finishSession()}>{timer.busy ? "Saving…" : "Try again"}</GlassButton>
        {onBackToToday ? <GlassButton material="tinted" size="lg" className={GLASS_ACCENT_PALE} onClick={onBackToToday}>Back to Today</GlassButton> : null}
      </>;
      const running = active.state === "running";
      return <>
        <GlassButton material="tinted" size="lg" className={GLASS_ACCENT} disabled={timer.busy || waiting} onClick={() => void timer.control(running ? "pause" : "resume")}
          icon={<span className={`icon ${running ? "icon-pause" : "icon-play"}`} aria-hidden="true" />} iconPosition="start">{running ? "Pause" : "Resume"}</GlassButton>
        <GlassButton material="tinted" size="lg" className={GLASS_ACCENT_PALE} disabled={timer.busy} onClick={() => void finishSession()}>Finish early</GlassButton>
      </>;
    }
    if (finished) return <>
      {finishedTask ? finishedDone
        ? <GlassButton material="tinted" size="lg" className={GLASS_ACCENT_PALE} disabled icon={<span className="icon icon-check" aria-hidden="true" />} iconPosition="start">Marked done</GlassButton>
        : <GlassButton material="tinted" size="lg" className={GLASS_ACCENT} disabled={completing} onClick={markDone} icon={<span className="icon icon-check" aria-hidden="true" />} iconPosition="start">{completing ? "Marking done…" : "Mark task done"}</GlassButton> : null}
      {nextTask ? <GlassButton material="tinted" size="lg" className={finishedDone || !finishedTask ? GLASS_ACCENT : GLASS_ACCENT_PALE} onClick={goNext}
        icon={<span className="icon icon-chevron" aria-hidden="true" />} iconPosition="start">{finishedDone ? `Next: ${nextTask.title}` : "Next task"}</GlassButton> : null}
      {/* Another session on the same unfinished task. */}
      {finishedTask && !finishedDone && eligibleTasks.some((task) => task.id === finishedTask.id)
        ? <GlassButton material="tinted" size="lg" className={GLASS_ACCENT_PALE} onClick={() => pickTask(finishedTask.id, true)}>Focus again</GlassButton> : null}
    </>;
    return <>
      <GlassButton material="tinted" size="lg" className={GLASS_ACCENT} ref={startButton} type="submit" disabled={!selectedTask || !validDuration || timer.busy || timer.state === null} icon={<span className="icon icon-play" aria-hidden="true" />} iconPosition="start">{timer.busy ? "Starting…" : "Start focus"}
      </GlassButton>
    </>;
  }

  // An uncertain purchase keeps the shop open, including after it resolves.
  const shopOpen = panels.shop || Boolean(shop.pending);
  useEffect(() => { if (shop.pending) setPanels((current) => current.shop ? current : { ...current, shop: true }); }, [shop.pending]);
  const toggle = (name: keyof typeof panels) => setPanels((current) => ({ ...current, [name]: !current[name] }));

  // Stay mounted so the chosen task and duration survive a trip to Plan,
  // but don't keep the card in the DOM (and in every other screen's render) while hidden.
  if (!visible) return null;

  return <section className="track-screen track-page" aria-label="Track">
    <div className="screen-head track-head">
      <div>
        <p className="crumb" aria-hidden="true">Track</p>
        <h2 id="track-heading" className="track-heading" ref={heading} tabIndex={-1}>{session || selectedTask ? title : "Focus"}</h2>
        {(session || selectedTask) && context ? <p className="sub">{context}</p> : null}
      </div>
    </div>
    {timer.state === null ? <p className="muted track-loading" role="status">Loading timer…</p> : null}
    <div className="track-wrap">
      {active ? <section ref={setCard} className={`track-card is-${view}`} aria-label="Current session" aria-busy={timer.busy}>{cardBody}</section>
        : finished ? <section ref={setCard} className={`track-card is-${view}`} aria-label="Saved session outcome">{cardBody}</section>
        : <form ref={setCard} className={`track-card is-${view}`} aria-label="New focus session" onSubmit={submit} aria-busy={timer.busy}>{cardBody}</form>}
      <p className="note track-caption">time counts only while the timer runs</p>
    </div>

    {!active ? <section className="panel track-choose" aria-label="Choose a task">
      {view === "no-task" && upNext.length ? <>
        <h3 className="track-choose-heading">Up next on Today</h3>
        <ul className="list track-next-list">
          {upNext.map((task) => <li key={task.id} className="row track-next">
            <button type="button" className="track-next-choose row-main" disabled={timer.busy} onClick={() => pickTask(task.id, true)} onKeyDown={moveInList}>
              <span className="row-title">{task.title}</span>
              <span className="row-meta">{[contextOf(task), task.estimate_minutes ? estimateLabel(task.estimate_minutes) : null].filter(Boolean).join(" · ")}</span>
            </button>
            <GlassButton material="tinted" className={GLASS_ACCENT_PALE} aria-label={`Start focus on ${task.title}`} disabled={timer.busy || timer.state === null} onClick={() => startFromRow(task)}
              icon={<span className="icon icon-play" aria-hidden="true" />} iconPosition="start">Start</GlassButton>
          </li>)}
        </ul>
      </> : null}
      <div className="track-picker-field">
        <GlassSelect label="Task to track" className="track-task-select" placeholder="Choose a task or subtask"
          value={selectedTask ? taskId : null} disabled={timer.busy || !plan || eligibleTasks.length === 0} onValueChange={(value) => pickTask(value ?? "")}
          options={[{ value: "", label: "Choose a task or subtask" }, ...eligibleTasks.map((task) => {
            const project = projects.find((item) => item.id === task.project_id);
            const parent = plan?.tasks.find((item) => item.id === task.parent_id);
            return { value: task.id, label: [project?.name, parent?.title, task.title].filter(Boolean).join(" / ") };
          })]} />
        {onRefreshTasks ? <GlassButton material="tinted" size="lg" className={`refresh-task-choices ${GLASS_SURFACE}`} disabled={timer.busy} onClick={onRefreshTasks}>Refresh task choices</GlassButton> : null}
      </div>
      {planError ? <p role="alert" className="error">{planError} Refresh task choices to try again.</p> : null}
      {!plan ? <p className="muted">Load the plan to select a task.</p> : eligibleTasks.length === 0 ? <p className="muted">No incomplete tasks to track. Add a task or reopen a completed task in Plan. For a task with subtasks, track an incomplete subtask.</p> : taskId && !selectedTask && !finished ? <p className="error">This task is no longer available for a new session. Choose an incomplete task or reopen it in Plan.</p> : null}
    </section> : null}

    <div className="track-more" role="group" aria-label="More on Track">
      <button type="button" className="text-link" aria-expanded={panels.streak} aria-controls="track-panel-streak" onClick={() => toggle("streak")}>Streak details</button>
      <button type="button" className="text-link" aria-expanded={shopOpen} aria-controls="track-panel-shop" disabled={Boolean(shop.pending)} onClick={() => toggle("shop")}>Tree shop</button>
    </div>
    <div id="track-panel-streak" className="track-panel" hidden={!panels.streak}>{panels.streak ? <DailyStreak visible={visible} lastSessionId={lastSession?.id ?? null} /> : null}</div>
    <div id="track-panel-shop" className="track-panel" hidden={!shopOpen}>{shopOpen ? <TreeShop shop={shop} /> : null}</div>

    {toast ? <div className="track-toast" role="status" onFocus={() => setToastHeld(true)} onBlur={() => setToastHeld(false)} onPointerEnter={() => setToastHeld(true)} onPointerLeave={() => setToastHeld(false)}>
      <span>“{toast.title}” marked done</span>
      <button type="button" className="button-tertiary" disabled={completing} onClick={undoDone}><span className="icon icon-undo" aria-hidden="true" />Undo</button>
    </div> : null}
  </section>;
}
