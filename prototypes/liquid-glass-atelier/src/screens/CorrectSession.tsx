import { useEffect, useState, type FormEvent } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassInput, GlassInputError } from "@/components/liquid-glass/glass-input";
import { corrected, dayName, duration, type Correction, type FocusSession } from "../data";
import { treeName, treeOf } from "../trees";

/**
 * Corrects a saved session's time, as the live app does: a reason is required, the time can only be
 * lowered or brought back up to what the timer saved, and the change is previewed before saving.
 */
export function CorrectSession({
  session,
  dayTotal,
  onSave,
  onClose,
}: {
  /** The session as shown, with any earlier correction applied; null when closed. */
  session: FocusSession | null;
  /** That day's focus time, every session included. */
  dayTotal: number;
  onSave: (id: string, fix: Correction) => void;
  onClose: () => void;
}) {
  const saved = session?.original ?? session?.seconds ?? 0;
  const ceiling = Math.max(1, Math.ceil(saved / 60));
  const [minutes, setMinutes] = useState("");
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!session) return;
    setMinutes(String(Math.max(1, Math.round(session.seconds / 60))));
    setReason("");
  }, [session]);

  const value = Number(minutes);
  const valid = minutes !== "" && Number.isInteger(value) && value >= 1 && value <= ceiling;
  const next = valid ? Math.min(value * 60, saved) : null;
  const changed = !!session && next !== null && next !== session.seconds;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !changed || !reason.trim()) return;
    onSave(session.id, { seconds: next!, reason: reason.trim() });
  }

  const before = session ? treeName(treeOf(session)) : "";
  const after = session && changed ? treeName(treeOf(corrected({ ...session, seconds: saved, original: undefined }, { seconds: next!, reason }))) : "";

  return (
    <GlassDialog open={!!session} onOpenChange={(open) => (open ? undefined : onClose())}>
      {session ? (
        <GlassDialogContent className="task-editor">
          <GlassDialogTitle>Correct Session Time</GlassDialogTitle>
          <GlassDialogDescription>
            {session.title} on {dayName(session.date)}. You can lower the time, or bring it back up to the {duration(saved)} the timer saved.
          </GlassDialogDescription>

          <form className="editor-form" onSubmit={submit}>
            <Field name="minutes">
              <FieldLabel className="field-label">Minutes focused</FieldLabel>
              <GlassInput
                className="w-full"
                type="number"
                inputMode="numeric"
                min={1}
                max={ceiling}
                step={1}
                required
                clearable={false}
                value={minutes}
                onValueChange={setMinutes}
              />
              <GlassInputError match="valueMissing">Enter the minutes you focused.</GlassInputError>
              <GlassInputError match="rangeUnderflow">Enter at least 1 minute.</GlassInputError>
              <GlassInputError match="rangeOverflow">{`Enter at most ${ceiling} minutes, the time the timer saved.`}</GlassInputError>
              <GlassInputError match="stepMismatch">Enter whole minutes.</GlassInputError>
            </Field>

            <Field name="reason">
              <FieldLabel className="field-label">Reason</FieldLabel>
              <GlassInput
                className="w-full"
                required
                autoComplete="off"
                placeholder="For example, timer left running"
                clearLabel="Clear reason"
                value={reason}
                onValueChange={setReason}
              />
              <GlassInputError match="valueMissing">Enter a reason.</GlassInputError>
            </Field>

            <div className="correction-preview" role="status">
              {changed ? (
                <>
                  <p>
                    This session goes from {duration(session.seconds)} to {duration(next!)}.
                  </p>
                  <p>
                    Focus on {dayName(session.date)} goes from {duration(dayTotal)} to {duration(dayTotal - session.seconds + next!)}.
                  </p>
                  {after !== before ? (
                    <p>
                      Its tree changes from {before} to {after}.
                    </p>
                  ) : null}
                </>
              ) : value > ceiling ? (
                <p>{`A correction can't add time. The most is ${duration(saved)}, the time the timer saved.`}</p>
              ) : (
                <p className="muted">Change the minutes to see what the correction does.</p>
              )}
            </div>

            <GlassDialogFooter>
              <GlassDialogClose>Cancel</GlassDialogClose>
              <GlassDialogClose type="submit" variant="solid" className="!bg-lapis" disabled={!changed}>
                Save Correction
              </GlassDialogClose>
            </GlassDialogFooter>
          </form>
        </GlassDialogContent>
      ) : null}
    </GlassDialog>
  );
}
