import { useEffect, useRef } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PauseIcon, PlayIcon } from "@hugeicons/core-free-icons";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import type { Task } from "../data";
import { SPECIES_NAME, TreeArt, speciesOf, stageOf, treeName, treeOf, type Tree } from "../trees";
import type { ScreenState, Session } from "../App";
import { Skeleton } from "./Skeleton";

export const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const spoken = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return m ? `${m} min ${s % 60} s` : `${s} s`;
};

/** Track: one focus session counting down from the task's estimate. */
export function Track({
  state,
  session,
  task,
  elapsed,
  onPause,
  onResume,
  onFinish,
  onComplete,
  onBack,
  onRetry,
}: {
  state: ScreenState;
  session: Session | null;
  task: Task | null;
  elapsed: number;
  onPause: () => void;
  onResume: () => void;
  onFinish: () => void;
  onComplete: () => void;
  onBack: () => void;
  onRetry: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const phase = !session ? "none" : session.finished ? "finished" : session.since === null ? "paused" : "running";

  // The card's buttons change with the phase: keep keyboard focus on its main button.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (phase !== "running") return;
    }
    // A frame later: the glass button settles its new colour first.
    const frame = requestAnimationFrame(() => card.current?.querySelector<HTMLButtonElement>("button")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [phase, task?.done]);

  const total = session ? session.estimate : 0;
  const remaining = Math.max(0, total - elapsed);
  const progress = total ? Math.min(1, elapsed / total) : 0;
  const R = 92;
  const C = 2 * Math.PI * R;

  const head = (
    <div className="screen-head">
      <div>
        <p className="crumb">Track</p>
        <h1 tabIndex={-1}>{task && phase !== "none" ? task.title : "Focus"}</h1>
        {task && phase !== "none" ? <p className="sub">{task.course}</p> : null}
      </div>
    </div>
  );

  if (state === "loading" || state === "error") {
    return (
      <>
        {head}
        <section className="panel track-panel" aria-busy={state === "loading"}>
          {state === "loading" ? (
            <Skeleton />
          ) : (
            <div className="error-line" role="alert">
              <span>The timer could not load. Time you already saved is safe.</span>
              <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={onRetry}>
                Retry
              </GlassButton>
            </div>
          )}
        </section>
      </>
    );
  }

  if (!session || !task) {
    return (
      <>
        {head}
        <div ref={card} className="track-wrap">
          <GlassCard live className="track-card" role="group" aria-label="No focus session">
            <p className="track-status">No focus session yet</p>
            <p className="muted track-copy">Pick a task in Today and press Start. The timer counts down from its estimate.</p>
            <div className="track-actions">
              <GlassButton material="tinted" size="lg" className="bg-lapis text-white" onClick={onBack}>
                Go to Today
              </GlassButton>
            </div>
          </GlassCard>
        </div>
      </>
    );
  }

  const finished = session.finished;
  const status = finished
    ? finished.early
      ? "Finished early"
      : "Time is up"
    : phase === "paused"
      ? "Paused"
      : "Focusing";

  // The session's tree grows with the share of the planned time focused; stopping early leaves it unfinished.
  const tree: Tree = finished
    ? treeOf({ id: task.id, title: task.title, course: task.course, date: "", seconds: finished.seconds, planned: total, outcome: finished.seconds >= total ? "mature" : "unfinished", treeKey: task.id })
    : { species: speciesOf(task.id), stage: stageOf(progress), unfinished: false, progress };
  const kind = SPECIES_NAME[tree.species].toLowerCase();

  return (
    <>
      {head}
      <div ref={card} className="track-wrap">
        <GlassCard live className="track-card" role="group" aria-label="Focus session">
          <p className="track-status" aria-live="polite">
            {status}
          </p>

          <div className="dial">
            <svg viewBox="0 0 220 220" aria-hidden="true">
              <circle cx="110" cy="110" r={R} className="dial-track" />
              <circle
                cx="110"
                cy="110"
                r={R}
                className="dial-fill"
                strokeDasharray={C}
                strokeDashoffset={C * (1 - progress)}
                transform="rotate(-90 110 110)"
              />
            </svg>
            <div className="dial-center">
              <div className="dial-tree" role="img" aria-label={treeName(tree)}>
                <TreeArt tree={tree} />
              </div>
              {finished ? (
                <>
                  <span className="dial-time">{clock(finished.seconds)}</span>
                  <span className="dial-label">focused</span>
                </>
              ) : (
                <>
                  {/* role=timer is not announced every second; the label says it once */}
                  <span className="dial-time" role="timer" aria-label={`${spoken(remaining)} left`}>
                    {clock(remaining)}
                  </span>
                  <span className="dial-label">left of {Math.round(total / 60)} min</span>
                </>
              )}
            </div>
          </div>

          {finished ? (
            <>
              <p className="muted track-copy">
                {spoken(finished.seconds)} added to today's focus time.{" "}
                {tree.unfinished ? `An unfinished ${kind} ${tree.stage} joins your forest.` : `A mature ${kind} joins your forest.`}
                {task.done ? " The task is complete." : ""}
              </p>
              <div className="track-actions">
                {!task.done ? (
                  <GlassButton material="tinted" size="lg" className="bg-lapis text-white" onClick={onComplete}>
                    Mark complete
                  </GlassButton>
                ) : null}
                <GlassButton
                  material="tinted"
                  size="lg"
                  className={task.done ? "bg-lapis text-white" : "bg-lapis-pale text-lapis"}
                  onClick={onBack}
                >
                  Back to Today
                </GlassButton>
              </div>
            </>
          ) : (
            <div className="track-actions">
              <GlassButton
                material="tinted"
                size="lg"
                className="bg-lapis text-white"
                icon={<HugeiconsIcon icon={phase === "paused" ? PlayIcon : PauseIcon} />}
                iconPosition="start"
                onClick={phase === "paused" ? onResume : onPause}
              >
                {phase === "paused" ? "Resume" : "Pause"}
              </GlassButton>
              <GlassButton material="tinted" size="lg" className="bg-lapis-pale text-lapis" onClick={onFinish}>
                Finish early
              </GlassButton>
            </div>
          )}
        </GlassCard>
        <p className="note track-caption">time counts only while the timer runs</p>
      </div>
    </>
  );
}
