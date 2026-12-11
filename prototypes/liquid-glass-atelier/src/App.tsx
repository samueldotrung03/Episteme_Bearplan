import { useEffect, useRef, useState } from "react";
import { GlassTabs } from "@/components/liquid-glass";
import { GlassToaster, toast as kitToast } from "@/components/liquid-glass/glass-toast";
import "./toast-motion";
import { Scene } from "@/components/scene/Scene";
import { Sky } from "@/components/scene/Sky";
import { LAST_WEEK_START, SAMPLE_CLOSED_WEEKS, SAMPLE_TASKS, TODAY, WEEK_START, HISTORY_SESSIONS, addDays, dayName, snapshotWeek, type ClosedWeek, corrected, duration, estimateOf, projectsOf, stepsOf, withParents, type Correction, type FocusSession, type Task } from "./data";
import { Feed } from "./screens/Feed";
import { Projects, type ProjectsView } from "./screens/Projects";
import { DEFAULT_FILTER, Stats, type StatsFilter, type StatsView } from "./screens/Stats";
import { TaskEditor, draftFor, draftKey, type Draft } from "./screens/TaskEditor";
import { Today } from "./screens/Today";
import { Track } from "./screens/Track";
import { Week } from "./screens/Week";
import type { Drop } from "./reorder";
import { CarryoverDialog, EndWeekDialog } from "./screens/WeekClose";
import { Assistant } from "./screens/Assistant";
import { Flight, LiveBar, LiveSlot, type LiveBarState } from "./screens/LiveBar";
import { FIRST_EFFORTS, FIRST_MODELS, SOURCES, Settings, sourceLabel, type Appearance, type AssistantSource, type Connections, type SettingsSection } from "./screens/Settings";
import { SAMPLE_ANSWERS, SAMPLE_PROFILE, type Pairing } from "./screens/Profile";
import { HugeiconsIcon } from "@hugeicons/react";
import { Settings01Icon } from "@hugeicons/core-free-icons";
import { GlassButton } from "@/components/liquid-glass";
import { SAMPLE_CHATS, answer, type Chat, type Proposal, type Turn } from "./assistant";

/** Every toast here stays 4 s (the kit's default is 5 s). */
const TOAST_MS = 4000;
const toast = (title: string, options: Parameters<typeof kitToast>[1] = {}) => kitToast(title, { duration: TOAST_MS, ...options });

export type ScreenState = "sample" | "empty" | "loading" | "error";
type View = "feed" | "plan" | "track" | "projects" | "stats" | "assistant" | "settings";
type PlanView = "today" | "week";

const NAV = [
  { value: "feed", label: "Feed" },
  { value: "plan", label: "Plan" },
  { value: "track", label: "Track" },
  { value: "projects", label: "Projects" },
  { value: "stats", label: "Stats" },
  { value: "assistant", label: "Assistant" },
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
  const [orderNote, setOrderNote] = useState("");
  const [closedWeeks, setClosedWeeks] = useState<ClosedWeek[]>(SAMPLE_CLOSED_WEEKS);
  const [closing, setClosing] = useState<ClosedWeek | null>(null);
  const [carrying, setCarrying] = useState<string | null>(null);
  const [statsFilter, setStatsFilter] = useState<StatsFilter>(DEFAULT_FILTER);
  // Sessions finished in this visit, added to the sample history in Stats.
  const [savedSessions, setSavedSessions] = useState<FocusSession[]>([]);
  // Corrections sit over the saved sessions, which keep the time the timer saved.
  const [corrections, setCorrections] = useState<Record<string, Correction>>({});
  // The assistant's chat stays while you move between sections.
  const [chats, setChats] = useState<Chat[]>(SAMPLE_CHATS);
  // The open chat; null is a new chat that starts with your first question.
  const [chatId, setChatId] = useState<string | null>(null);
  const turns = chats.find((chat) => chat.id === chatId)?.turns ?? [];
  const [asking, setAsking] = useState(false);
  const [applyErrors, setApplyErrors] = useState<Record<string, string>>({});
  const askTimer = useRef<number | null>(null);
  // A started suggestion on its way from its card up to the live bar.
  const [flight, setFlight] = useState<{ from: DOMRect; label: string } | null>(null);
  // The bar as it last looked, kept for its exit when the session ends.
  const [leavingBar, setLeavingBar] = useState<LiveBarState | null>(null);
  const shownBar = useRef<LiveBarState | null>(null);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("connections");
  // Both start connected, so Today's events and Feed's Sync have something to show.
  const [connections, setConnections] = useState<Connections>({ bcourses: true, google: true });
  const [models, setModels] = useState(FIRST_MODELS);
  const [efforts, setEfforts] = useState(FIRST_EFFORTS);
  const [assistantSource, setAssistantSource] = useState<AssistantSource>("local");
  const [appearance, setAppearance] = useState<Appearance>("system");
  // Profile: the saved details, the draft being edited (kept across sections and pages), answers, pairing.
  const [profile, setProfile] = useState(SAMPLE_PROFILE);
  const [profileDraft, setProfileDraft] = useState(SAMPLE_PROFILE);
  const [answers, setAnswers] = useState(SAMPLE_ANSWERS);
  const [pairing, setPairing] = useState<Pairing>("unpaired");

  // Dark is the .dark class on <html>; System follows the Mac and changes with it.
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", appearance === "dark" || (appearance === "system" && media.matches));
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [appearance]);
  const [statsView, setStatsView] = useState<StatsView>("dashboard");
  const [projectsView, setProjectsView] = useState<ProjectsView>("active");
  // The task editor: what it opened on, and unsaved changes kept per task ("new" for a new one).
  const [editing, setEditing] = useState<{ open: boolean; initial: Draft }>({ open: false, initial: draftFor(null) });
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const mainRef = useRef<HTMLElement>(null);

  // First use shows only tasks added in this visit (their ids start with "n").
  const shownTasks = withParents(state === "empty" ? tasks.filter((task) => task.id.startsWith("n")) : tasks);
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
    if (active && elapsed >= active.estimate) {
      finish(false);
      // Away from Track, the bar goes, so say the session ended.
      if (view !== "track")
        toast("Focus session complete", {
          description: tasks.find((task) => task.id === active.taskId)?.title,
          action: { label: "Open Track", onAction: () => go("track") },
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsed, active]);

  /** Moves an open task one place earlier or later among the open tasks planned for its day. */
  function reorder(id: string, direction: -1 | 1) {
    const task = shownTasks.find((item) => item.id === id);
    if (!task?.plannedDate || task.done) return;
    const peers = shownTasks.filter((item) => item.plannedDate === task.plannedDate && !item.done);
    const at = peers.findIndex((item) => item.id === id);
    const other = peers[at + direction];
    if (!other) return;
    setTasks((all) => {
      const next = [...all];
      const i = next.findIndex((item) => item.id === id);
      const j = next.findIndex((item) => item.id === other.id);
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setOrderNote(`${task.title} moved ${direction < 0 ? "earlier" : "later"}, now ${at + direction + 1} of ${peers.length}`);
    // Focus stays on what moved it: the Earlier or Later button, or the task's checkbox for Alt + arrows.
    const button = (document.activeElement as HTMLElement | null)?.dataset.order;
    refocus(id, button ? `[data-order="${button}"]` : '[role="checkbox"]', 0);
  }

  const shownClosed = state === "empty" ? closedWeeks.filter((week) => week.start >= LAST_WEEK_START) : closedWeeks;
  const closedOf = (start: string) => shownClosed.find((week) => week.start === start) ?? null;
  /** Unfinished work of a closed week that is still open and still planned in that week. */
  function carryCandidates(start: string) {
    const week = closedOf(start);
    if (!week) return [];
    return week.items
      .filter((item) => !item.done)
      .flatMap((item) => {
        const task = tasks.find((t) => t.id === item.taskId);
        return task && !task.done && task.plannedDate === item.planned ? [{ taskId: item.taskId, title: task.title, course: task.course, planned: item.planned }] : [];
      });
  }

  function closeWeek() {
    if (!closing) return;
    const week = closing;
    setClosedWeeks((all) => [...all.filter((item) => item.start !== week.start), week]);
    setClosing(null);
    toast("Week closed", { description: "Its plan and completion are saved in history." });
    window.setTimeout(() => document.querySelector<HTMLElement>("main h1")?.focus(), 300);
  }

  function carryOver(moves: { taskId: string; date: string }[]) {
    setTasks((all) => all.map((task) => {
      const move = moves.find((item) => item.taskId === task.id);
      return move ? { ...task, plannedDate: move.date } : task;
    }));
    setCarrying(null);
    toast(moves.length === 1 ? "1 task carried over" : `${moves.length} tasks carried over`, { description: "The closed week still counts them as missed." });
    window.setTimeout(() => document.querySelector<HTMLElement>("main h1")?.focus(), 300);
  }

  /** A task dropped by drag: same day, a new place in its order; another day, planned there instead. */
  function moveTask(drop: Drop) {
    const task = tasks.find((item) => item.id === drop.id);
    if (!task || task.done || task.hasSteps) return;
    const fromDate = task.plannedDate;
    const fromIndex = tasks.indexOf(task);
    const place = (all: Task[], moved: Task, targetId: string | null, after: boolean, date: string) => {
      const rest = all.filter((item) => item.id !== moved.id);
      let at = targetId ? rest.findIndex((item) => item.id === targetId) + (after ? 1 : 0) : -1;
      if (at < 0) {
        const last = rest.map((item) => item.plannedDate).lastIndexOf(date);
        at = last >= 0 ? last + 1 : rest.length;
      }
      rest.splice(at, 0, moved);
      return rest;
    };
    setTasks((all) => place(all, { ...task, plannedDate: drop.date }, drop.targetId, drop.after, drop.date));
    if (fromDate === drop.date) {
      setOrderNote(`${task.title} moved`);
      return;
    }
    toast(`Moved to ${dayName(drop.date)}`, {
      description: task.title,
      action: {
        label: "Undo",
        onAction: () => {
          setTasks((all) => {
            const rest = all.filter((item) => item.id !== task.id);
            rest.splice(Math.min(fromIndex, rest.length), 0, { ...task, plannedDate: fromDate });
            return rest;
          });
          refocus(task.id, '[role="checkbox"]');
        },
      },
    });
  }

  function updateTask(id: string, change: Partial<Task>) {
    // Checking a task off records the day; reopening it clears it.
    const dated = change.done === undefined ? change : { ...change, doneOn: change.done ? TODAY : undefined };
    setTasks((all) => all.map((task) => (task.id === id ? { ...task, ...dated } : task)));
  }

  /** Ends the running session; returns what Undo needs to start it again. */
  function finish(early: boolean): Proposal["resume"] {
    if (!active) return undefined;
    const seconds = Math.min(active.estimate, Math.round(elapsedOf(active, Date.now())));
    setSavedFocus((total) => total + seconds);
    const savedId = saveSession(active.taskId, seconds, active.estimate);
    setSession({ ...active, banked: seconds, since: null, finished: { seconds, early } });
    return { taskId: active.taskId, estimate: active.estimate, seconds, paused: active.since === null, savedId };
  }

  /** Saves a session and its tree: mature when it reached its planned time, otherwise unfinished. */
  function saveSession(taskId: string, seconds: number, planned: number): string | null {
    if (seconds <= 0) return null;
    const task = tasks.find((item) => item.id === taskId);
    const id = `l${Date.now()}`;
    setSavedSessions((all) => [
      ...all,
      {
        id,
        title: task?.title ?? "Task",
        course: task?.course ?? "",
        date: TODAY,
        seconds,
        planned,
        outcome: seconds >= planned ? "mature" : "unfinished",
        treeKey: taskId,
      },
    ]);
    return id;
  }

  /** Ends any open session quietly, keeping its time. */
  function settle() {
    if (!active) return;
    const seconds = Math.round(elapsedOf(active, Date.now()));
    setSavedFocus((total) => total + seconds);
    saveSession(active.taskId, seconds, active.estimate);
    setSession(null);
  }

  // After an Undo from a toast, give focus back to the task's row instead of the page.
  function refocus(id: string, selector: string, delay = 50) {
    window.setTimeout(() => document.querySelector<HTMLElement>(`[data-task="${id}"] ${selector}`)?.focus(), delay);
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
    const task = tasks.find((item) => item.id === id);
    const title = task?.title ?? "Task";
    // The last open step also completes its larger task: say so.
    const parent = task?.parentId ? tasks.find((item) => item.id === task.parentId) : undefined;
    const steps = parent ? stepsOf(tasks, parent.id) : [];
    const finishesParent = done && !!parent && steps.every((step) => step.id === id || step.done);
    if (done)
      toast(finishesParent ? `${parent!.title} is complete` : "Task complete", {
        description: finishesParent ? `All ${steps.length} steps are done.` : title,
        action: {
          label: "Undo",
          onAction: () => {
            updateTask(id, { done: false });
            refocus(id, '[role="checkbox"]');
          },
        },
      });
  }

  /** A larger task closed by hand: every open step closes with it, and Undo opens exactly those again. */
  function completeAll(parentId: string) {
    const parent = tasks.find((task) => task.id === parentId);
    const closed = stepsOf(tasks, parentId).filter((step) => !step.done).map((step) => step.id);
    if (active && closed.includes(active.taskId)) finish(true);
    setTasks((all) => all.map((task) => (closed.includes(task.id) ? { ...task, done: true, doneOn: TODAY } : task)));
    toast(`${parent?.title ?? "Task"} is complete`, {
      description: closed.length === 1 ? "Its last open step was completed too." : `Its ${closed.length} open steps were completed too.`,
      action: {
        label: "Undo",
        onAction: () => {
          setTasks((all) => all.map((task) => (closed.includes(task.id) ? { ...task, done: false, doneOn: undefined } : task)));
          refocus(parentId, '[role="checkbox"]');
        },
      },
    });
  }

  function openEditor(task: Task | null) {
    setEditing({ open: true, initial: draftFor(task) });
  }

  function openNewStep(parent: Task) {
    setEditing({ open: true, initial: draftFor(null, parent.course, parent.id) });
  }

  function saveTask(draft: Draft) {
    const change = {
      title: draft.title,
      course: draft.course ?? "",
      estimateMin: draft.hasSteps ? undefined : Number(draft.estimate),
      plannedDate: draft.hasSteps ? undefined : draft.planned || undefined,
      parentId: draft.parentId ?? undefined,
      hasSteps: draft.hasSteps || undefined,
      deadline: draft.deadline || undefined,
    };
    const id = draft.id ?? `n${Date.now()}`;
    if (draft.id) {
      updateTask(id, change);
      // A larger task moved to another project takes its steps along.
      if (draft.hasSteps) setTasks((all) => all.map((task) => (task.parentId === id ? { ...task, course: change.course } : task)));
    } else setTasks((all) => [...all, { id, done: false, ...change }]);
    setDrafts(({ [draftKey(draft)]: _gone, ...rest }) => rest);
    setEditing((current) => ({ ...current, open: false }));
    if (!draft.id) setProjectsView("active");
    toast(draft.id ? (draft.parentId ? "Step saved" : "Task saved") : draft.parentId ? "Step added" : "Task added", { description: draft.title });
    // Once the pane has gone, focus the task's row.
    refocus(id, "button", 300);
  }

  function closeEditor(draft: Draft | null) {
    const key = draftKey(editing.initial);
    setEditing((current) => ({ ...current, open: false }));
    if (draft) {
      setDrafts((all) => ({ ...all, [key]: draft }));
      toast("Changes kept as a draft", { description: "Open the task again to finish them." });
    }
  }

  const nav = () => <GlassTabs aria-label="Sections" value={view} onValueChange={(value) => go(value as View)} options={NAV} />;
  const planSwitcher = (
    <GlassTabs aria-label="Plan view" value={planView} onValueChange={(value) => setPlanView(value as PlanView)} options={PLAN_VIEWS} />
  );
  const allSessions = (state === "empty" ? savedSessions : [...HISTORY_SESSIONS, ...savedSessions]).map((item) => corrected(item, corrections[item.id]));

  function openConnections() {
    setSettingsSection("connections");
    go("settings");
  }

  /** Asks the sample assistant. A choice answers the question in the last reply. */
  function ask(text: string, choice?: { value: string; label: string }) {
    const lastTurn = turns[turns.length - 1];
    const pending = lastTurn?.reply?.question && !lastTurn.reply.question.answered ? lastTurn.reply.question : null;
    const id = `t${Date.now().toString(36)}`;
    // The first question starts a chat at the top of the list.
    const target = chatId ?? `c${Date.now().toString(36)}`;
    if (!chatId) {
      setChats((all) => [{ id: target, created: TODAY, turns: [] }, ...all]);
      setChatId(target);
    }
    setTurns(target, (all) => [
      ...all.map((turn) => (choice && turn === lastTurn && turn.reply?.question ? { ...turn, reply: { ...turn.reply, question: { ...turn.reply.question, answered: choice.value } } } : turn)),
      { id, question: choice ? choice.label : text, reply: null },
    ]);
    setAsking(true);
    // A short pause stands in for reading saved records.
    askTimer.current = window.setTimeout(() => {
      const runningTask = active ? shownTasks.find((task) => task.id === active.taskId) ?? null : null;
      const reply = { ...answer(text, shownTasks, allSessions, choice ? pending : null, choice?.value, runningTask), model: sourceLabel(assistantSource, models, efforts) };
      setTurns(target, (all) => all.map((turn) => (turn.id === id ? { ...turn, reply } : turn)));
      setAsking(false);
      askTimer.current = null;
    }, 700);
  }

  function stopAsking() {
    if (askTimer.current) window.clearTimeout(askTimer.current);
    askTimer.current = null;
    setTurns(null, (all) => all.map((turn) => (turn.reply ? turn : { ...turn, reply: { lines: ["Stopped. Nothing was changed."], readOnly: true, model: sourceLabel(assistantSource, models, efforts) } })));
    setAsking(false);
  }

  /** Changes one chat's turns, or every chat's when `target` is null (turn and proposal ids are unique). */
  function setTurns(target: string | null, change: (all: Turn[]) => Turn[]) {
    setChats((all) => all.map((chat) => (target === null || chat.id === target ? { ...chat, turns: change(chat.turns) } : chat)));
  }

  function setProposal(id: string, change: Partial<Proposal>) {
    setTurns(null, (all) =>
      all.map((turn) =>
        turn.reply?.proposals?.some((p) => p.id === id)
          ? { ...turn, reply: { ...turn.reply, proposals: turn.reply.proposals.map((p) => (p.id === id ? { ...p, ...change } : p)) } }
          : turn,
      ),
    );
  }

  function applyProposal(proposal: Proposal) {
    const task = tasks.find((item) => item.id === proposal.taskId);
    if (proposal.kind === "stop") {
      // The session may have ended, or another started, since the suggestion.
      if (active?.taskId !== proposal.taskId) {
        setApplyErrors((all) => ({ ...all, [proposal.id]: "That focus session has already ended, so nothing was changed." }));
        return;
      }
      setApplyErrors(({ [proposal.id]: _, ...rest }) => rest);
      setProposal(proposal.id, { state: "applied", resume: finish(true) });
      return;
    }
    // The plan may have changed since the suggestion: never apply over it.
    if (!task || task.done) {
      setApplyErrors((all) => ({ ...all, [proposal.id]: "This task changed since the suggestion, so nothing was applied. Ask again." }));
      return;
    }
    setApplyErrors(({ [proposal.id]: _, ...rest }) => rest);
    if (proposal.kind === "move") {
      setProposal(proposal.id, { state: "applied", before: { plannedDate: task.plannedDate } });
      updateTask(task.id, { plannedDate: proposal.date });
    } else if (proposal.kind === "complete") {
      // Done with the task it's focusing on ends that session early, as Track does; its time is kept.
      const resume = active?.taskId === task.id ? finish(true) : undefined;
      setProposal(proposal.id, { state: "applied", before: { done: false }, resume });
      updateTask(task.id, { done: true });
    } else {
      // The card lifts off and flies up into the live bar.
      const card = document.querySelector(`[data-proposal="${proposal.id}"]`);
      if (card) setFlight({ from: card.getBoundingClientRect(), label: task.title });
      setProposal(proposal.id, { state: "applied" });
      settle();
      setNow(Date.now());
      setSession({ taskId: task.id, estimate: estimateOf(task) * 60, banked: 0, since: Date.now(), finished: null });
    }
  }

  function undoProposal(proposal: Proposal) {
    if (proposal.before) updateTask(proposal.taskId, proposal.before);
    const resume = proposal.resume;
    if (!resume) {
      setProposal(proposal.id, { state: "undone" });
      return;
    }
    // A newer session started since: that one keeps running, and this one stays saved.
    if (active) {
      if (proposal.kind === "stop") {
        setApplyErrors((all) => ({ ...all, [proposal.id]: "A newer focus session is running now, so this one can't start again." }));
        return;
      }
      setProposal(proposal.id, { state: "undone", undoNote: "Undone. The task is open again. A newer focus session is running, so this one stays saved." });
      return;
    }
    // Start it again where it stopped: its saved time and tree are taken back, and the timer carries on.
    if (resume.savedId) {
      setSavedSessions((all) => all.filter((item) => item.id !== resume.savedId));
      setSavedFocus((total) => Math.max(0, total - resume.seconds));
    }
    setNow(Date.now());
    setSession({ taskId: resume.taskId, estimate: resume.estimate, banked: resume.seconds, since: resume.paused ? null : Date.now(), finished: null });
    setProposal(proposal.id, {
      state: "undone",
      undoNote: proposal.kind === "stop" ? "Undone. Your focus session is running again in the bar at the top." : "Undone. The task is open again, and its focus session is running again in the bar at the top.",
    });
  }

  const sessionTaskForBar = active ? tasks.find((task) => task.id === active.taskId) ?? null : null;
  const barState: LiveBarState | null =
    active && view !== "track" && sessionTaskForBar
      ? { title: sessionTaskForBar.title, course: sessionTaskForBar.course, remaining: Math.max(0, active.estimate - elapsed), paused: active.since === null }
      : null;
  // When the session ends while its bar is showing (done, stopped, time up), the bar plays its exit.
  useEffect(() => {
    if (shownBar.current && !active && view !== "track") setLeavingBar(shownBar.current);
    // Back again (Undo) before the exit finished: drop the exit.
    else if (barState && leavingBar) setLeavingBar(null);
    shownBar.current = barState;
  });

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
          <GlassButton
            size="sm"
            material="tinted"
            className={view === "settings" ? "settings-open bg-lapis-pale text-lapis" : "settings-open bg-white/60 dark:bg-white/10 text-[var(--ink)]"}
            aria-label="Settings"
            aria-current={view === "settings" ? "page" : undefined}
            onClick={() => go("settings")}
          >
            <HugeiconsIcon icon={Settings01Icon} />
          </GlassButton>
        </header>

        <LiveSlot>
          {barState && active ? (
            <LiveBar
              {...barState}
              arriving={!!flight}
              onPause={() => setSession({ ...active, banked: elapsedOf(active, Date.now()), since: null })}
              onResume={() => setSession({ ...active, since: Date.now() })}
              onOpen={() => go("track")}
            />
          ) : leavingBar ? (
            <LiveBar {...leavingBar} arriving={false} leaving onLeft={() => setLeavingBar(null)} onPause={() => {}} onResume={() => {}} onOpen={() => {}} />
          ) : null}
        </LiveSlot>
        {flight ? <Flight from={flight.from} label={flight.label} onDone={() => setFlight(null)} /> : null}

        <main ref={mainRef} key={view === "plan" ? `plan-${planView}` : view} className="screen">
          {view === "feed" ? (
            <Feed
              state={state}
              tasks={shownTasks}
              onRetry={() => changeState("sample")}
              onSynced={(task) => setTasks((all) => (all.some((t) => t.id === task.id) ? all : [...all, task]))}
              onOpen={openFromFeed}
              connections={connections}
              onOpenSettings={openConnections}
              onPlan={openEditor}
            />
          ) : view === "stats" ? (
            <Stats
              state={state}
              tasks={shownTasks}
              sessions={allSessions}
              closedWeeks={shownClosed}
              onCorrect={(id, fix) => {
                const saved = [...HISTORY_SESSIONS, ...savedSessions].find((item) => item.id === id);
                if (!saved) return;
                const restored = fix.seconds === saved.seconds;
                setCorrections(({ [id]: _old, ...rest }) => (restored ? rest : { ...rest, [id]: fix }));
                toast(restored ? "Session time restored" : "Session time corrected", {
                  description: `${saved.title} · ${duration(fix.seconds)}`,
                });
              }}
              liveSeconds={active ? elapsed : 0}
              liveCourse={active ? (tasks.find((task) => task.id === active.taskId)?.course ?? null) : null}
              growing={
                active && elapsed > 0
                  ? {
                      title: tasks.find((task) => task.id === active.taskId)?.title ?? "Task",
                      course: tasks.find((task) => task.id === active.taskId)?.course ?? "",
                      seconds: Math.round(elapsed),
                      planned: active.estimate,
                      treeKey: active.taskId,
                    }
                  : null
              }
              projects={projectsOf(tasks)}
              filter={statsFilter}
              onFilter={setStatsFilter}
              view={statsView}
              onView={setStatsView}
              onGoToday={() => {
                setPlanView("today");
                go("plan");
              }}
              onRetry={() => changeState("sample")}
            />
          ) : view === "settings" ? (
            <Settings
              section={settingsSection}
              onSection={setSettingsSection}
              connections={connections}
              onConnection={(service, on) => {
                setConnections((all) => ({ ...all, [service]: on }));
                const name = service === "bcourses" ? "bCourses" : "Google Calendar";
                toast(on ? `${name} connected` : `${name} disconnected`, {
                  description: on ? "Sync will include it from now on." : "Tasks already in your plan stay.",
                });
              }}
              models={models}
              onModel={(source, next) => setModels((all) => ({ ...all, [source]: next }))}
              efforts={efforts}
              onEffort={(source, next) => setEfforts((all) => ({ ...all, [source]: next }))}
              appearance={appearance}
              onAppearance={setAppearance}
              profile={{
                saved: profile,
                draft: profileDraft,
                onDraft: setProfileDraft,
                onSave: () => {
                  setProfile(profileDraft);
                  toast("Profile saved", { description: "The extension uses your new details from now on." });
                },
                onDiscard: () => {
                  setProfileDraft(profile);
                  toast("Changes discarded", { description: "Your details are back to what you last saved." });
                },
                answers,
                onAnswers: (next, message) => {
                  setAnswers(next);
                  toast(message);
                },
                pairing,
                onPairing: (next, message) => {
                  setPairing(next);
                  if (message) toast(message);
                },
              }}
              source={assistantSource}
              onSource={(next) => {
                setAssistantSource(next);
                toast(next === "local" ? "The Assistant uses this laptop again" : `The Assistant now uses ${SOURCES[next].name}`, {
                  description: next === "local" ? "Nothing you ask leaves this laptop." : `Through ${SOURCES[next].via}.`,
                });
              }}
            />
          ) : view === "assistant" ? (
            <Assistant
              state={state}
              turns={turns}
              chats={chats}
              chatId={chatId}
              onOpenChat={(id) => {
                setChatId(id);
                setApplyErrors({});
              }}
              onRename={(id, title) => setChats((all) => all.map((chat) => (chat.id === id ? { ...chat, title } : chat)))}
              model={sourceLabel(assistantSource, models, efforts)}
              via={assistantSource === "local" ? null : `${SOURCES[assistantSource].name}, through ${SOURCES[assistantSource].via},`}
              busy={asking}
              errors={applyErrors}
              onAsk={ask}
              onStop={stopAsking}
              onApply={applyProposal}
              onUndo={undoProposal}
              onDismiss={(proposal) => setProposal(proposal.id, { state: "dismissed" })}
              onNewChat={() => {
                setChatId(null);
                setApplyErrors({});
              }}
              onRetry={() => changeState("sample")}
            />
          ) : view === "projects" ? (
            <Projects
              state={state}
              tasks={shownTasks}
              view={projectsView}
              onView={setProjectsView}
              onAdd={() => openEditor(null)}
              onEdit={openEditor}
              onAddStep={openNewStep}
              onComplete={complete}
              onCompleteAll={completeAll}
              onReopen={(id) => {
                updateTask(id, { done: false });
                toast("Task reopened", {
                  description: tasks.find((task) => task.id === id)?.title,
                  action: {
                    label: "Undo",
                    onAction: () => {
                      updateTask(id, { done: true });
                      refocus(id, "button");
                    },
                  },
                });
              }}
              onRetry={() => changeState("sample")}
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
              onReorder={reorder}
              onMove={moveTask}
              onEdit={openEditor}
              closed={closedOf(weekStart)}
              canClose={!closedOf(weekStart) && addDays(weekStart, 6) < TODAY}
              lastWeekOpen={state !== "empty" && !closedOf(LAST_WEEK_START)}
              carryCount={carryCandidates(weekStart).length}
              onEndWeek={() => setClosing(snapshotWeek(shownTasks, weekStart))}
              onCarry={() => setCarrying(weekStart)}
              onRetry={() => changeState("sample")}
            />
          ) : (
            <Today
              state={state}
              calendarOn={connections.google}
              onOpenSettings={openConnections}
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
              onReorder={reorder}
              onMove={moveTask}
              onEdit={openEditor}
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
          {/* Six sections across a phone: the small size, a little tighter. */}
          <GlassTabs aria-label="Sections" size="sm" className="[&_[role=radio]]:!px-2" value={view} onValueChange={(value) => go(value as View)} options={NAV} />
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
      <TaskEditor
        open={editing.open}
        initial={editing.initial}
        recoveredDraft={drafts[draftKey(editing.initial)] ?? null}
        projects={projectsOf(tasks)}
        parentTitle={tasks.find((task) => task.id === editing.initial.parentId)?.title ?? null}
        onSave={saveTask}
        onClose={closeEditor}
        onDiscardDraft={() => setDrafts(({ [draftKey(editing.initial)]: _gone, ...rest }) => rest)}
      />
      <EndWeekDialog preview={closing} onConfirm={closeWeek} onClose={() => setClosing(null)} />
      <CarryoverDialog week={carrying} candidates={carrying ? carryCandidates(carrying) : []} onApply={carryOver} onClose={() => setCarrying(null)} />
      <p className="sr-only" role="status">
        {orderNote}
      </p>
      <GlassToaster aria-label="Notifications" />
    </>
  );
}
