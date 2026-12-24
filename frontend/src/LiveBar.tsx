import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { GlassButton } from "@/components/liquid-glass";
import { formatRemaining, type Countdown } from "./Countdown";
import type { AppliedAssistantAction, PendingAssistantAction } from "./assistantActionPresentation";
import { ClockWatcher, flyClock, type ClockOrigin } from "./clockFlight";
import { GLASS_ACCENT } from "./glassTheme";
import { prefersReducedMotion, subscribeSystemMotion } from "./motionPreference";
import { useRewardsHidden } from "./rewardVisibility";
import { playSmoothly } from "./smoothStart";

type BarView = { id: string; taskId: string; title: string; project: string; remaining: number; state: "running" | "paused" | "needs_review" };
// Milliseconds. The user asked twice for these to be slow enough to follow; the second time (Dec 23)
// the rise, the two sides closing and the celebration each became half a second longer.
export const LIVE_MOTION = { rise: 950, clock: 950, close: 1160, closeWords: 260, ring: 1200, bit: 1525, bitSpread: 350 };
type Exit = { view: BarView; completed: boolean };

/** A disappearance alone never means success. Both the exact Apply receipt and the
 * authoritative closed session must agree before a completion can celebrate. */
function completedBy(action: AppliedAssistantAction | null | undefined, view: BarView, timer: Countdown) {
  return action?.result.kind === "complete_task" && action.proposal.kind === "complete_task"
    && action.proposal.arguments.complete === true && action.proposal.arguments.task_id === view.taskId
    && action.proposal.expected.session_id === view.id
    && timer.state?.last_session?.id === view.id && timer.state.last_session.state === "finished";
}

export function LiveSlot({ timer, hidden, onOpen, action, pending = [] }: {
  timer: Countdown; hidden: boolean; onOpen: () => void; action?: AppliedAssistantAction | null; pending?: PendingAssistantAction[];
}) {
  const active = timer.active;
  const view: BarView | null = active ? { id: active.id, taskId: active.task_id,
    title: active.task_title, project: active.project_name, remaining: timer.remaining,
    state: active.state as BarView["state"] } : null;
  const [leaving, setLeaving] = useState<Exit | null>(null);
  const [entry, setEntry] = useState<{ id: string; action: AppliedAssistantAction } | null>(null);
  const shown = useRef<BarView | null>(null);
  const consumed = useRef(new Set<string>());
  const slot = useRef<HTMLDivElement>(null);
  const clockFrom = useRef<ClockOrigin | null>(null);
  const clearExit = useCallback(() => setLeaving(null), []);
  const restoreFocus = useCallback(() => slot.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (entry && (hidden || !active || entry.id !== active.id)) setEntry(null);
    if (shown.current && !view && !hidden) {
      const completed = completedBy(action, shown.current, timer) && !consumed.current.has(action!.result.operation_id);
      if (completed) consumed.current.add(action!.result.operation_id);
      setLeaving({ view: shown.current, completed: Boolean(completed) });
    } else if ((view || hidden) && leaving) setLeaving(null);
    // A poll can beat the Apply response. Upgrade only this still-visible exact exit;
    // never resurrect an old bar, and never credit a later session for the same task.
    else if (leaving && !leaving.completed && completedBy(action, leaving.view, timer)
      && !consumed.current.has(action!.result.operation_id)) {
      consumed.current.add(action!.result.operation_id);
      setLeaving({ ...leaving, completed: true });
    }
    if (active && action?.result.kind === "start_timer" && action.proposal.kind === "start_timer"
      && action.proposal.arguments.task_id === active.task_id && active.start_operation_id === action.result.operation_id
      && !consumed.current.has(action.result.operation_id)) {
      consumed.current.add(action.result.operation_id);
      if (!hidden) setEntry({ id: active.id, action });
    }
    shown.current = view && !hidden ? view : null;
    clockFrom.current = null; // Only the bar shown by the same change of page may use it.
  });
  const waiting = Boolean(!view && leaving && !leaving.completed && pending.some((item) =>
    item.proposal.expected.session_id === leaving.view.id
      && (item.proposal.kind === "finish_timer" || (item.proposal.kind === "complete_task"
        && item.proposal.arguments.complete === true && item.proposal.arguments.task_id === leaving.view.taskId))));
  const displayed = !hidden && view ? view : !hidden ? leaving?.view : null;
  return <div ref={slot} tabIndex={-1} aria-label="Focus countdown" className={`live-wrap${displayed ? "" : " is-empty"}`}>
    <ClockWatcher hidden={hidden} onLeave={(origin) => { clockFrom.current = origin; }} />
    {displayed ? <LiveBar key={displayed.id} view={displayed} clockFrom={clockFrom} busy={timer.busy}
      leaving={!view} waiting={waiting} completed={Boolean(!view && leaving?.completed)}
      entry={view && entry?.id === view.id ? entry.action : null} onLeft={clearExit} onRestoreFocus={restoreFocus}
      onPause={() => void timer.control("pause")} onResume={() => void timer.control("resume")} onOpen={onOpen} /> : null}
  </div>;
}

function LiveBar({ view, clockFrom, busy, leaving, waiting, completed, entry, onLeft, onRestoreFocus, onPause, onResume, onOpen }: {
  view: BarView; /** Set only when this bar appears because Track was left. */ clockFrom: RefObject<ClockOrigin | null>; busy: boolean; leaving: boolean; waiting: boolean; completed: boolean; entry: AppliedAssistantAction | null;
  onLeft: () => void; onRestoreFocus: () => void; onPause: () => void; onResume: () => void; onOpen: () => void;
}) {
  const bar = useRef<HTMLElement>(null);
  const rewardsHidden = useRewardsHidden();
  const reduced = useSyncExternalStore(subscribeSystemMotion, prefersReducedMotion, () => true);
  const entryPlayed = useRef<string | null>(null);
  useLayoutEffect(() => {
    const node = bar.current;
    if (!node) return;
    if (leaving) {
      if (node.contains(document.activeElement)) onRestoreFocus();
      if (waiting) return;
      if (!node.animate || reduced) { onLeft(); return; }
      // Clip the two edges toward their center without scaling readable text.
      const words = [...node.children].map((child) => (child as HTMLElement).animate(
        [{ opacity: 1 }, { opacity: 0 }], { duration: LIVE_MOTION.closeWords, fill: "forwards" }));
      const close = node.animate([
        { clipPath: "inset(0 0% round 26px)", opacity: 1 },
        { clipPath: "inset(0 49% round 26px)", opacity: 1, offset: 0.85 },
        { clipPath: "inset(0 50% round 26px)", opacity: 0 },
      ], { duration: LIVE_MOTION.close, easing: "cubic-bezier(0.5, 0, 0.2, 1)", fill: "forwards" });
      close.onfinish = () => {
        if (completed && !rewardsHidden && !prefersReducedMotion()) {
          const rect = node.getBoundingClientRect();
          celebrate(rect.left + rect.width / 2, rect.top + rect.height / 2);
        }
        onLeft();
      };
      const stopWaiting = playSmoothly([close, ...words]);
      return () => { stopWaiting(); close.onfinish = null; [close, ...words].forEach((animation) => animation.cancel()); };
    }
    if (!entry || entryPlayed.current === entry.result.operation_id) return;
    entryPlayed.current = entry.result.operation_id;
    if (!node.animate || reduced) return;
    // The approved card's task identity rises into the persistent live position.
    // Bound travel so a long answer cannot throw a bar across an entire screen.
    const rect = node.getBoundingClientRect();
    const distance = Math.max(24, Math.min(140, (entry.origin?.top ?? rect.top + 40) - rect.top));
    const flight = node.animate([
      { transform: `translateY(${distance}px)`, opacity: 0 },
      { transform: "translateY(0px)", opacity: 1 },
    ], { duration: LIVE_MOTION.rise, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    const stopWaiting = playSmoothly([flight]);
    return () => { stopWaiting(); flight.cancel(); };
  }, [leaving, waiting, completed, entry, reduced, rewardsHidden, onLeft, onRestoreFocus]);

  const clock = useRef<ReturnType<typeof flyClock>>(null);
  const still = reduced || leaving;
  useLayoutEffect(() => {
    const node = bar.current;
    const from = clockFrom.current;
    if (!node?.animate || !from || still) return;
    clock.current = flyClock(node, from, LIVE_MOTION.clock, node.querySelector(".live-time")?.textContent ?? "");
    return () => { clock.current?.stop(); clock.current = null; };
  }, [clockFrom, still]);
  useLayoutEffect(() => { clock.current?.say(formatRemaining(view.remaining)); }, [view.remaining]);

  useLayoutEffect(() => () => {
    if (bar.current?.contains(document.activeElement)) onRestoreFocus();
  }, [onRestoreFocus]);
  const paused = view.state === "paused";
  const review = view.state === "needs_review";
  const label = waiting ? "Checking saved result…" : review ? "Needs review" : paused ? "Paused" : "Focusing";
  return <aside ref={bar} className={`live-bar${waiting ? " is-confirming" : ""}${paused ? " is-paused" : ""}${review ? " is-review" : ""}${leaving ? " is-leaving" : ""}`}
    data-exit={leaving ? waiting ? "pending" : completed ? "complete" : "quiet" : undefined}
    aria-label={waiting ? "Countdown confirmation" : leaving ? undefined : "Active countdown"} aria-hidden={(leaving && !waiting) || undefined} inert={(leaving && !waiting) || undefined}>
    <span className="live-dot" aria-hidden="true" />
    <span className="live-state" role="status">{label}</span>
    <span className="live-task"><span className="live-title">{view.title}</span><span className="live-course">{view.project}</span></span>
    {review || waiting ? null : <span className="live-time" aria-label={`${formatRemaining(view.remaining)} left`}>{formatRemaining(view.remaining)}</span>}
    {review || waiting ? null : <GlassButton size="sm" material="tinted" className="live-icon bg-[var(--color-accent-pale)] text-[var(--color-accent-ink)] w-8 !px-0"
      aria-label={paused ? "Resume" : "Pause"} disabled={busy || (!paused && view.remaining <= 0)} onClick={paused ? onResume : onPause}>
      <span className={`icon ${paused ? "icon-play" : "icon-pause"}`} aria-hidden="true" />
    </GlassButton>}
    <GlassButton size="sm" material="tinted" className={GLASS_ACCENT} onClick={onOpen}>Open Track</GlassButton>
  </aside>;
}

const CONFETTI = ["#1f4fb8", "#1f4fb8", "#7f9be0", "#b9c8ef", "#8b6b4a", "#c9ae8c"];

/** A ring and a burst of lapis and sepia bits at a point on the page. It removes itself. */
export function celebrate(x: number, y: number) {
  if (prefersReducedMotion() || !Element.prototype.animate) return;
  const layer = document.createElement("div");
  layer.className = "celebrate";
  layer.setAttribute("aria-hidden", "true");
  layer.style.left = `${x}px`;
  layer.style.top = `${y}px`;
  document.body.append(layer);
  const ring = document.createElement("span");
  ring.className = "celebrate-ring";
  layer.append(ring);
  const animations = [ring.animate([{ transform: "translate(-50%, -50%) scale(0.4)", opacity: 0.7 }, { transform: "translate(-50%, -50%) scale(2.6)", opacity: 0 }], { duration: LIVE_MOTION.ring, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)", fill: "forwards" })];
  const count = 22;
  for (let i = 0; i < count; i += 1) {
    const bit = document.createElement("span");
    bit.className = `celebrate-bit${i % 3 === 0 ? " is-strip" : ""}`;
    bit.style.background = CONFETTI[i % CONFETTI.length];
    layer.append(bit);
    const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const distance = 46 + Math.random() * 58;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance * 0.75;
    const spin = (Math.random() - 0.5) * 540;
    const fall = 26 + Math.random() * 30;
    animations.push(bit.animate([
      { transform: "translate(-50%, -50%) scale(0.6) rotate(0deg)", opacity: 1 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${spin * 0.6}deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(calc(-50% + ${dx * 1.15}px), calc(-50% + ${dy + fall}px)) scale(0.7) rotate(${spin}deg)`, opacity: 0 },
    ], { duration: LIVE_MOTION.bit + Math.random() * LIVE_MOTION.bitSpread, easing: "cubic-bezier(0.15, 0.75, 0.35, 1)", fill: "forwards" }));
  }
  const stopWaiting = playSmoothly(animations);
  const remove = () => { stopWaiting(); unsubscribe(); layer.remove(); };
  const unsubscribe = subscribeSystemMotion(() => {
    if (prefersReducedMotion()) { animations.forEach((animation) => animation.cancel()); remove(); }
  });
  // Cancelled Web Animations reject `finished`; cancellation is expected, not an error.
  void Promise.allSettled(animations.map((animation) => animation.finished)).then(remove);
}
