import { useEffect, useState } from "react";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { addDays, dayName, dayOfMonth, dayShort, weekRange, type ClosedWeek } from "../data";

const LAPIS = "#1F4FB8";
const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/** End Week: shows the plan and completion that closing will save, then closes it. */
export function EndWeekDialog({
  preview,
  onConfirm,
  onClose,
}: {
  /** What closing will save; null when the dialog is shut. */
  preview: ClosedWeek | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const done = preview?.items.filter((item) => item.done).length ?? 0;
  const total = preview?.items.length ?? 0;
  return (
    <GlassDialog open={!!preview} onOpenChange={(open) => (open ? undefined : onClose())}>
      {preview ? (
        <GlassDialogContent className="task-editor week-review">
          <GlassDialogTitle>Review Before Closing</GlassDialogTitle>
          <GlassDialogDescription>
            {weekRange(preview.start)}.{" "}
            {total ? `${done} of ${total} planned tasks are complete (${percent(done, total)}%).` : "No planned work. This week will close with 0 of 0 complete."}
          </GlassDialogDescription>
          {total ? (
            <ul className="list review-items" aria-label="Planned this week">
              {preview.items.map((item) => (
                <li key={item.taskId} className="review-item">
                  <span className="row-title">{item.title}</span>
                  <span className="row-meta">
                    {item.course} · Planned {dayName(item.planned)} · {item.done ? "Complete" : "Unfinished"}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="muted review-note">
            Closing saves this plan and its completion as history. Unfinished work counts as missed in Stats. Your tasks stay as they are, and a closed week can't be reopened.
          </p>
          <GlassDialogFooter>
            <GlassDialogClose>Cancel</GlassDialogClose>
            <GlassDialogClose variant="solid" className="!bg-lapis" onClick={onConfirm}>
              Close Week
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      ) : null}
    </GlassDialog>
  );
}

export type CarryCandidate = { taskId: string; title: string; course: string; planned: string };

/** Carryover: unfinished work from a closed week moves to the same weekday of the week after it. */
export function CarryoverDialog({
  week,
  candidates,
  onApply,
  onClose,
}: {
  /** The closed week's start; null when the dialog is shut. */
  week: string | null;
  candidates: CarryCandidate[];
  onApply: (moves: { taskId: string; date: string }[]) => void;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  useEffect(() => {
    if (week) setChosen(candidates.map((item) => item.taskId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week]);
  const target = (date: string) => addDays(date, 7);
  const moves = candidates.filter((item) => chosen.includes(item.taskId)).map((item) => ({ taskId: item.taskId, date: target(item.planned) }));

  return (
    <GlassDialog open={!!week} onOpenChange={(open) => (open ? undefined : onClose())}>
      {week ? (
        <GlassDialogContent className="task-editor week-review">
          <GlassDialogTitle>Carry Unfinished Work</GlassDialogTitle>
          <GlassDialogDescription>
            Each task moves to the same weekday in {weekRange(addDays(week, 7))}. Untick any you'd rather plan yourself. The closed week still counts them as missed.
          </GlassDialogDescription>
          <ul className="list review-items" aria-label="Unfinished tasks">
            {candidates.map((item) => (
              <li key={item.taskId} className="review-item carry-item">
                <Checkbox
                  label={item.title}
                  description={`${item.course} · to ${dayShort(target(item.planned))} ${dayOfMonth(target(item.planned))}`}
                  checked={chosen.includes(item.taskId)}
                  color={LAPIS}
                  onChange={(checked) =>
                    setChosen((list) => (checked ? [...list, item.taskId] : list.filter((id) => id !== item.taskId)))
                  }
                />
              </li>
            ))}
          </ul>
          <GlassDialogFooter>
            <GlassDialogClose>Cancel</GlassDialogClose>
            <GlassDialogClose variant="solid" className="!bg-lapis" disabled={!moves.length} onClick={() => onApply(moves)}>
              {moves.length === 1 ? "Carry 1 Task" : `Carry ${moves.length} Tasks`}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      ) : null}
    </GlassDialog>
  );
}
