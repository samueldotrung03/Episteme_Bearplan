import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { GlassButton } from "@/components/liquid-glass";
import { formatRemaining, type Countdown } from "./Countdown";
import { GLASS_ACCENT } from "./glassTheme";
import { prefersReducedMotion } from "./motionPreference";
import { useRewardsHidden } from "./rewardVisibility";

/**
 * The live focus bar from the Atelier prototype, wired to the real countdown. While a session
 * exists it stays at the top of every page but Track. When the session ends away from Track it
 * draws in from both sides, pops and sends up a small celebration (a fade under Reduce Motion).
 */
type BarView = { title: string; project: string; remaining: number; state: "running" | "paused" | "needs_review" };

export function LiveSlot({ timer, hidden, onOpen }: { timer: Countdown; hidden: boolean; onOpen: () => void }) {
  const active = timer.active;
  const view: BarView | null = active
    ? { title: active.task_title, project: active.project_name, remaining: timer.remaining, state: active.state as BarView["state"] }
    : null;
  const [leaving, setLeaving] = useState<BarView | null>(null);
  const shown = useRef<BarView | null>(null);
  useEffect(() => {
    // The session ended while its bar was showing: play the exit. Back again first: drop it.
    if (shown.current && !view && !hidden) setLeaving(shown.current);
    else if (view && leaving) setLeaving(null);
    shown.current = view && !hidden ? view : null;
  });
  let bar: ReactNode = null;
  if (view && !hidden) bar = <LiveBar view={view} busy={timer.busy} onPause={() => void timer.control("pause")} onResume={() => void timer.control("resume")} onOpen={onOpen} />;
  else if (leaving) bar = <LiveBar view={leaving} busy leaving onLeft={() => setLeaving(null)} onPause={() => {}} onResume={() => {}} onOpen={() => {}} />;
  return <div className="live-wrap">{bar}</div>;
}

function LiveBar({ view, busy, leaving = false, onLeft, onPause, onResume, onOpen }: {
  view: BarView; busy: boolean; leaving?: boolean; onLeft?: () => void; onPause: () => void; onResume: () => void; onOpen: () => void;
}) {
  const bar = useRef<HTMLElement>(null);
  const rewardsHidden = useRewardsHidden();
  useLayoutEffect(() => {
    const node = bar.current;
    if (!leaving || !node) return;
    const done = () => onLeft?.();
    if (!node.animate || prefersReducedMotion() || rewardsHidden) {
      const fade = node.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" });
      if (fade) fade.onfinish = done;
      else done();
      return () => fade?.cancel();
    }
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    // The words go first, so nothing is squashed as the sides draw in.
    const words = [...node.children].map((child) => (child as HTMLElement).animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" }));
    const squeeze = node.animate(
      [{ width: `${width}px`, minWidth: `${height}px` }, { width: `${height}px`, minWidth: `${height}px` }],
      { duration: 380, delay: 60, easing: "cubic-bezier(0.5, 0, 0.2, 1)", fill: "forwards" },
    );
    const pop = node.animate(
      [{ transform: "scale(1)", opacity: 1 }, { transform: "scale(1.3)", opacity: 0.6, offset: 0.45 }, { transform: "scale(1.45)", opacity: 0 }],
      { duration: 220, delay: 440, easing: "ease-out", fill: "forwards" },
    );
    pop.onfinish = done;
    const burst = window.setTimeout(() => {
      const rect = node.getBoundingClientRect();
      celebrate(rect.left + rect.width / 2, rect.top + rect.height / 2);
    }, 470);
    return () => {
      window.clearTimeout(burst);
      [squeeze, pop, ...words].forEach((animation) => animation.cancel());
    };
    // It leaves once, from the size it had.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving, rewardsHidden]);

  const paused = view.state === "paused";
  const review = view.state === "needs_review";
  const label = review ? "Needs review" : paused ? "Paused" : "Focusing";
  return <aside ref={bar} className={`live-bar${paused ? " is-paused" : ""}${review ? " is-review" : ""}${leaving ? " is-leaving" : ""}`}
    aria-label={leaving ? undefined : "Active countdown"} aria-hidden={leaving || undefined} inert={leaving || undefined}>
    <span className="live-dot" aria-hidden="true" />
    <span className="live-state">{label}</span>
    <span className="live-task">
      <span className="live-title">{view.title}</span>
      <span className="live-course">{view.project}</span>
    </span>
    {review ? null : <span className="live-time" aria-label={`${formatRemaining(view.remaining)} left`}>{formatRemaining(view.remaining)}</span>}
    {review ? null : <GlassButton size="sm" material="tinted" className="live-icon bg-[var(--color-accent-pale)] text-[var(--color-accent-ink)] w-8 !px-0"
      aria-label={paused ? "Resume" : "Pause"} disabled={busy || (!paused && view.remaining <= 0)} onClick={paused ? onResume : onPause}>
      <span className={`icon ${paused ? "icon-play" : "icon-pause"}`} aria-hidden="true" />
    </GlassButton>}
    <GlassButton size="sm" material="tinted" className={GLASS_ACCENT} onClick={onOpen}>Open Track</GlassButton>
  </aside>;
}

const CONFETTI = ["#1f4fb8", "#1f4fb8", "#7f9be0", "#b9c8ef", "#8b6b4a", "#c9ae8c"];

/** A ring and a burst of lapis and sepia bits at a point on the page. It removes itself. */
export function celebrate(x: number, y: number) {
  const layer = document.createElement("div");
  layer.className = "celebrate";
  layer.setAttribute("aria-hidden", "true");
  layer.style.left = `${x}px`;
  layer.style.top = `${y}px`;
  document.body.append(layer);
  const ring = document.createElement("span");
  ring.className = "celebrate-ring";
  layer.append(ring);
  const animations = [ring.animate([{ transform: "translate(-50%, -50%) scale(0.4)", opacity: 0.7 }, { transform: "translate(-50%, -50%) scale(2.6)", opacity: 0 }], { duration: 560, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)", fill: "forwards" })];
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
    ], { duration: 820 + Math.random() * 280, easing: "cubic-bezier(0.15, 0.75, 0.35, 1)", fill: "forwards" }));
  }
  Promise.all(animations.map((animation) => animation.finished)).finally(() => layer.remove());
}
