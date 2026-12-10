import { useEffect, useRef, useState, type FormEvent } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassInput, GlassInputError } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { DEFAULT_ESTIMATE_MIN, TODAY, WEEK_START, dayName, dayOfMonth, weekDates, type Task } from "../data";

/** The editor's working copy. Empty strings mean "none". */
export type Draft = {
  id: string | null; // null = a new task
  title: string;
  course: string | null;
  estimate: string;
  planned: string;
  deadline: string;
};

export const draftKey = (id: string | null) => id ?? "new";

export function draftFor(task: Task | null, course: string | null = null): Draft {
  return task
    ? {
        id: task.id,
        title: task.title,
        course: task.course,
        estimate: String(task.estimateMin ?? DEFAULT_ESTIMATE_MIN),
        planned: task.plannedDate ?? "",
        deadline: task.deadline ?? "",
      }
    : { id: null, title: "", course, estimate: String(DEFAULT_ESTIMATE_MIN), planned: TODAY, deadline: "" };
}

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

const NONE = "none";
const dayOptions = (noneLabel: string) => [
  { value: NONE, label: noneLabel },
  ...weekDates(WEEK_START).map((date) => ({ value: date, label: `${dayName(date)} ${dayOfMonth(date)}${date === TODAY ? " (today)" : ""}` })),
];

/**
 * One editor for a task: title, project, estimate, planned day and deadline, saved together.
 * Closing with changes keeps them as a draft; opening the same task again brings them back.
 */
export function TaskEditor({
  open,
  initial,
  recoveredDraft,
  projects,
  onSave,
  onClose,
  onDiscardDraft,
}: {
  open: boolean;
  /** The task as saved (or a blank new task). */
  initial: Draft;
  /** Unsaved changes kept from an earlier opening, if any. */
  recoveredDraft: Draft | null;
  projects: string[];
  onSave: (draft: Draft) => void;
  /** Closed without saving: the draft if it has changes, else null. */
  onClose: (draft: Draft | null) => void;
  onDiscardDraft: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(recoveredDraft ?? initial);
  const [showRecovered, setShowRecovered] = useState(!!recoveredDraft);
  const [errors, setErrors] = useState<{ course?: string; dates?: string }>({});
  const saved = useRef(false);

  // Each opening starts from what the parent hands in.
  useEffect(() => {
    if (!open) return;
    setDraft(recoveredDraft ?? initial);
    setShowRecovered(!!recoveredDraft);
    setErrors({});
    saved.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: typeof errors = {};
    if (!draft.course) next.course = "Choose a project.";
    if (draft.planned && draft.deadline && draft.planned > draft.deadline) next.dates = "The planned day is after the deadline. Plan it earlier, or move the deadline.";
    setErrors(next);
    if (next.course || next.dates) return;
    saved.current = true;
    onSave({ ...draft, title: draft.title.trim() });
  }

  return (
    <GlassDialog
      open={open}
      onOpenChange={(isOpen) => {
        if (isOpen || saved.current) return;
        onClose(same(draft, initial) ? null : draft);
      }}
    >
      <GlassDialogContent className="task-editor">
        <GlassDialogTitle>{initial.id ? "Edit Task" : "New Task"}</GlassDialogTitle>
        <GlassDialogDescription>Saving updates the task in Projects, Today and Week.</GlassDialogDescription>

        {showRecovered ? (
          <p className="recovered" role="status">
            Your unsaved changes are back.{" "}
            <button
              type="button"
              className="link"
              onClick={() => {
                onDiscardDraft();
                setDraft(initial);
                setErrors({});
                setShowRecovered(false);
              }}
            >
              Start over
            </button>
          </p>
        ) : null}

        <form className="editor-form" onSubmit={submit} noValidate={false}>
          <Field name="title">
            <FieldLabel className="field-label">Title</FieldLabel>
            <GlassInput
              className="w-full"
              required
              autoComplete="off"
              placeholder="What needs doing"
              clearLabel="Clear title"
              value={draft.title}
              onValueChange={(value) => set({ title: value })}
            />
            <GlassInputError match="valueMissing">Enter a title.</GlassInputError>
          </Field>

          <div>
            <GlassSelect
              label="Project"
              className="w-full"
              placeholder="Choose a project"
              value={draft.course}
              onValueChange={(value) => {
                set({ course: value });
                setErrors((current) => ({ ...current, course: undefined }));
              }}
              options={projects.map((name) => ({ value: name, label: name }))}
            />
            {errors.course ? (
              <p className="form-error" role="alert">
                {errors.course}
              </p>
            ) : null}
          </div>

          <Field name="estimate">
            <FieldLabel className="field-label">Estimate in minutes</FieldLabel>
            <GlassInput
              className="w-full"
              type="number"
              inputMode="numeric"
              min={5}
              max={240}
              step={5}
              required
              clearable={false}
              value={draft.estimate}
              onValueChange={(value) => set({ estimate: value })}
            />
            <GlassInputError match="valueMissing">Enter minutes from 5 to 240.</GlassInputError>
            <GlassInputError match="rangeUnderflow">Enter at least 5 minutes.</GlassInputError>
            <GlassInputError match="rangeOverflow">Enter at most 240 minutes.</GlassInputError>
            <GlassInputError match="stepMismatch">Use steps of 5 minutes.</GlassInputError>
          </Field>

          <div className="editor-pair">
            <GlassSelect
              label="Planned day"
              className="w-full"
              value={draft.planned || NONE}
              onValueChange={(value) => {
                set({ planned: !value || value === NONE ? "" : value });
                setErrors((current) => ({ ...current, dates: undefined }));
              }}
              options={dayOptions("Not planned")}
            />
            <GlassSelect
              label="Deadline"
              className="w-full"
              value={draft.deadline || NONE}
              onValueChange={(value) => {
                set({ deadline: !value || value === NONE ? "" : value });
                setErrors((current) => ({ ...current, dates: undefined }));
              }}
              options={dayOptions("No deadline")}
            />
          </div>
          {errors.dates ? (
            <p className="form-error" role="alert">
              {errors.dates}
            </p>
          ) : null}

          <GlassDialogFooter>
            <GlassDialogClose>Cancel</GlassDialogClose>
            {/* The one main action, in lapis instead of the kit's system blue */}
            <GlassDialogClose type="submit" variant="solid" className="!bg-lapis">
              Save
            </GlassDialogClose>
          </GlassDialogFooter>
        </form>
      </GlassDialogContent>
    </GlassDialog>
  );
}
