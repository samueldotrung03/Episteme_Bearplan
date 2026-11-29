import { useEffect, useId, useRef, useState } from "react";
import "./atelier-done-badges.css";

export type SourceMarker = {
  source: "bcourses";
  label: string;
  due_changed: boolean;
};

function estimateNote(remaining: number): string {
  if (remaining === 1) return " 1 still needs an estimate.";
  return ` ${remaining} still need an estimate.`;
}

/** Opens the bCourses screen. The app shell reads the hash and shows that review. */
export function openBCoursesReview() {
  if (window.location.hash !== "#bcourses") window.location.hash = "bcourses";
}

export function TaskSourceBadges({ marker, taskTitle, onReviewChanges }: {
  marker: SourceMarker | null;
  taskTitle: string;
  onReviewChanges: () => void;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || buttonRef.current?.closest(".bcourses-badges")?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  if (!marker) return null;
  const courseLabel = marker.label.trim();

  return <div className="bcourses-badges" data-source={marker.source}>
    <div className="bcourses-badge-row">
      <span className="bcourses-source">
        <span>bCourses</span>
        {courseLabel && courseLabel !== "bCourses" ? <span className="atelier-sr-only">{courseLabel}</span> : null}
      </span>
      {marker.due_changed ? <span className="bcourses-change">
        <button
          ref={buttonRef}
          type="button"
          className="bcourses-changed"
          aria-expanded={open}
          aria-controls={popoverId}
          aria-label={`Changed in bCourses for ${taskTitle}`}
          onClick={() => setOpen((value) => !value)}
        >
          Changed in bCourses
        </button>
      </span> : null}
    </div>
    {marker.due_changed && open ? <div id={popoverId} className="bcourses-change-popover" role="dialog" aria-labelledby={titleId}>
      <p id={titleId}>The instructor changed “{taskTitle}” in bCourses. Your saved task stays as it is until you review it. BearPlans does not overwrite it automatically.</p>
      <button type="button" className="bcourses-popover-action" onClick={onReviewChanges}>Review in bCourses</button>
    </div> : null}
  </div>;
}

export function NewFromBCoursesBanner({ count, remainingWithoutEstimate, onReview }: {
  count: number;
  remainingWithoutEstimate?: number;
  onReview: () => void;
}) {
  if (count <= 0) return null;
  const extra = remainingWithoutEstimate != null && remainingWithoutEstimate > 0
    ? estimateNote(remainingWithoutEstimate)
    : "";
  return <aside className="bcourses-banner" aria-label="New from bCourses">
    <p>{count} new from bCourses. Add estimates to plan them.{extra}</p>
    <button type="button" className="bcourses-banner-review" onClick={onReview}>Review</button>
  </aside>;
}
