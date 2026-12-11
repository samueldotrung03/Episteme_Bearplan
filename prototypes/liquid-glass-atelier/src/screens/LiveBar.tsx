import { useLayoutEffect, useRef, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PauseIcon, PlayIcon } from "@hugeicons/core-free-icons";
import { GlassButton } from "@/components/liquid-glass";
import { clock } from "./Track";

/** The live bar's row in the page grid; it stays, empty, when there is no session. */
export function LiveSlot({ children }: { children?: ReactNode }) {
  return <div className="live-wrap">{children}</div>;
}

/**
 * The live focus bar: while a session runs it stays at the top of every page but Track, so you
 * always know what you're working on. `arriving` keeps it hidden while a flight lands in it.
 */
export type LiveBarState = { title: string; course: string; remaining: number; paused: boolean };

export function LiveBar({
  title,
  course,
  remaining,
  paused,
  arriving,
  leaving = false,
  onLeft,
  onPause,
  onResume,
  onOpen,
}: LiveBarState & {
  arriving: boolean;
  /** The session has ended: the bar draws in from both sides into a small pill, then pops and is gone. */
  leaving?: boolean;
  onLeft?: () => void;
  onPause: () => void;
  onResume: () => void;
  onOpen: () => void;
}) {
  const bar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = bar.current;
    if (!leaving || !node) return;
    const done = () => onLeft?.();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !node.animate) {
      const fade = node.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" });
      if (fade) fade.onfinish = done;
      else done();
      return () => fade?.cancel();
    }
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    // The words go first, so nothing is squashed as the sides draw in.
    const words = [...node.children].map((child) => (child as HTMLElement).animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" }));
    // Both sides draw in toward the middle (the bar is centred), down to a round pill…
    const squeeze = node.animate(
      [
        { width: `${width}px`, minWidth: `${height}px` },
        { width: `${height}px`, minWidth: `${height}px` },
      ],
      { duration: 380, delay: 60, easing: "cubic-bezier(0.5, 0, 0.2, 1)", fill: "forwards" },
    );
    // …which pops: a quick swell as it fades away.
    const pop = node.animate(
      [
        { transform: "scale(1)", opacity: 1 },
        { transform: "scale(1.3)", opacity: 0.6, offset: 0.45 },
        { transform: "scale(1.45)", opacity: 0 },
      ],
      { duration: 220, delay: 440, easing: "ease-out", fill: "forwards" },
    );
    pop.onfinish = done;
    // The celebration bursts out of the pill as it pops. It lives on the page, so it outlasts the bar.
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
  }, [leaving]);

  return (
    <section
      ref={bar}
      id={leaving ? undefined : "live-bar"}
      className={`live-bar${arriving ? " is-arriving" : ""}${paused ? " is-paused" : ""}${leaving ? " is-leaving" : ""}`}
      aria-label="Focus session"
      aria-hidden={leaving || undefined}
      inert={leaving || undefined}
    >
        <span className="live-dot" aria-hidden="true" />
        <span className="live-state">{paused ? "Paused" : "Focusing"}</span>
        <span className="live-task">
          <span className="live-title">{title}</span>
          <span className="live-course">{course}</span>
        </span>
        <span className="live-time" aria-label={`${clock(remaining)} left`}>
          {clock(remaining)}
        </span>
        <GlassButton
          size="sm"
          material="tinted"
          className="bg-lapis-pale text-lapis live-icon"
          aria-label={paused ? "Resume" : "Pause"}
          onClick={paused ? onResume : onPause}
        >
          <HugeiconsIcon icon={paused ? PlayIcon : PauseIcon} />
        </GlassButton>
        <GlassButton size="sm" material="tinted" className="bg-lapis text-white" onClick={onOpen}>
          Open Track
        </GlassButton>
      </section>
  );
}

/**
 * A suggestion lifting off its card and flying up into the live bar. It starts as the card's shape
 * and ends as the bar's; its words fade as it goes. Reduced motion skips straight to the end.
 */
export function Flight({ from, label, onDone }: { from: DOMRect; label: string; onDone: () => void }) {
  const ghost = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ghost.current;
    const bar = document.getElementById("live-bar");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!node || !bar || reduce || !node.animate) {
      onDone();
      return;
    }
    const to = bar.getBoundingClientRect();
    const frames = [
      { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, borderRadius: "16px", offset: 0 },
      // A small lift off the card before the climb.
      { left: `${from.left}px`, top: `${from.top - 10}px`, width: `${from.width}px`, height: `${from.height}px`, borderRadius: "20px", offset: 0.15 },
      { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px`, borderRadius: "999px", offset: 1 },
    ];
    const flight = node.animate(frames, { duration: 720, easing: "cubic-bezier(0.3, 0, 0.2, 1)", fill: "forwards" });
    node.querySelector("span")?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: 120, fill: "forwards" });
    flight.onfinish = onDone;
    return () => flight.cancel();
    // The flight runs once, from where the card was.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ghost} className="live-ghost" aria-hidden="true" style={{ left: from.left, top: from.top, width: from.width, height: from.height }}>
      <span>{label}</span>
    </div>
  );
}

/** The atelier's own colours: lapis, pale lapis and sepia, so the celebration stays calm. */
const CONFETTI = ["#1f4fb8", "#1f4fb8", "#7f9be0", "#b9c8ef", "#8b6b4a", "#c9ae8c"];

/**
 * A small celebration at (x, y): a soft ring spreads out, and confetti flies out in every direction,
 * then drifts down as it fades. About a second, then everything is removed.
 */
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
    const strip = i % 3 === 0;
    bit.className = `celebrate-bit${strip ? " is-strip" : ""}`;
    bit.style.background = CONFETTI[i % CONFETTI.length];
    layer.append(bit);
    // Spread evenly around the circle, with a little wobble so it doesn't look stamped.
    const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const distance = 46 + Math.random() * 58;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance * 0.75;
    const spin = (Math.random() - 0.5) * 540;
    const fall = 26 + Math.random() * 30;
    animations.push(
      bit.animate(
        [
          { transform: "translate(-50%, -50%) scale(0.6) rotate(0deg)", opacity: 1 },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${spin * 0.6}deg)`, opacity: 1, offset: 0.45 },
          { transform: `translate(calc(-50% + ${dx * 1.15}px), calc(-50% + ${dy + fall}px)) scale(0.7) rotate(${spin}deg)`, opacity: 0 },
        ],
        { duration: 820 + Math.random() * 280, easing: "cubic-bezier(0.15, 0.75, 0.35, 1)", fill: "forwards" },
      ),
    );
  }
  Promise.all(animations.map((animation) => animation.finished)).finally(() => layer.remove());
}
