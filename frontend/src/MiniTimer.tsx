import { useEffect, useRef, useState } from "react";
import { GlassButton } from "@/components/liquid-glass";
import { formatRemaining, type Countdown } from "./Countdown";
import { GLASS_ACCENT, GLASS_SURFACE } from "./glassTheme";
import { setMini } from "./macWindow";

const OUTCOME = { completed: "Countdown finished", finished_early: "Finished early", interrupted: "Session interrupted" };

async function expand() {
  await setMini(false);
  // The page is shown again at full size. Put the keyboard back on Track.
  requestAnimationFrame(() => document.getElementById("track-heading")?.focus({ preventScroll: true }));
}

/** The whole page while the Mac window is the small always-on-top timer. */
export function MiniTimer({ timer }: { timer: Countdown }) {
  const { active, state, remaining, busy } = timer;
  const view = useRef<HTMLElement>(null);
  // An outcome is news only for a session that was running here; an older saved one is not.
  const [seenId, setSeenId] = useState(active?.id ?? null);
  if (active && active.id !== seenId) setSeenId(active.id);
  // The Mini window button that had the focus is gone.
  useEffect(() => { view.current?.focus({ preventScroll: true }); }, []);

  const last = state?.last_session ?? null;
  const finished = !active && last && last.id === seenId ? last : null;
  const counting = active !== null && active.state !== "needs_review";
  const paused = active?.state === "paused";
  const words = active ? active.state === "needs_review" ? "Needs review" : paused ? "Paused" : "Focusing"
    : finished ? finished.outcome ? OUTCOME[finished.outcome] : "Session saved"
    : state ? "No countdown running" : "Loading timer…";
  const title = (active ?? finished)?.task_title;

  return <main ref={view} className="mini-timer" aria-label="Mini timer" tabIndex={-1}>
    <div className="mini-actions">
      {counting ? <GlassButton size="sm" material="tinted" className={GLASS_ACCENT} disabled={busy || (!paused && remaining <= 0)}
        onClick={() => void timer.control(paused ? "resume" : "pause")}
        icon={<span className={`icon ${paused ? "icon-play" : "icon-pause"}`} aria-hidden="true" />} iconPosition="start">{paused ? "Resume" : "Pause"}</GlassButton> : null}
      <GlassButton size="sm" material="tinted" className={GLASS_SURFACE} onClick={() => void expand()}>Expand</GlassButton>
    </div>
    {counting ? <p className="mini-time">{formatRemaining(remaining)}</p> : null}
    <p role="status" className={counting ? "visually-hidden" : "mini-words"}>{words}</p>
    {timer.error ? <p key="error" role="alert" className="mini-task is-error">Timer problem. Expand for details</p>
      : title ? <p key="task" className="mini-task">{title}</p> : null}
  </main>;
}
