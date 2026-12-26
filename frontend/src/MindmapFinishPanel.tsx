import { useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { ApiError, ESTIMATE_MAX_MINUTES, ESTIMATE_MIN_MINUTES } from "./api";
import type { Idea, IdeaDetail, IdeaDetails } from "./ideasApi";
import { errorMessage } from "./Projects";
import { MAX_TASK_LEVELS, type TaskIndex } from "./projectTreeMoves";
import { TintedButton } from "./TintedButton";

const MAIN_TASK = "main";
const underTask = (id: string) => `task:${id}`;
const NEEDED: Record<IdeaDetail, string> = { level: "a level", deadline: "a due date", estimate: "a time estimate" };

/** The input each of the service's field names is about. A refusal about anything else, such as the project, is for the whole card. */
const INPUT_OF: Record<string, IdeaDetail> = { parent_id: "level", top_level: "level", deadline: "deadline", estimate_minutes: "estimate" };

/** What an idea still needs, in words. */
export function needs({ missing }: Pick<Idea, "missing">): string {
  if (missing.length === 0) return "Ready. Save details to add it as a task.";
  return missing.length === 3 ? "Needs all 3 details" : `Needs ${missing.map((detail) => NEEDED[detail]).join(" and ")}`;
}

/** The card's heading, which takes the focus when the card is next. */
export const cardHeadingId = (ideaId: string) => `idea-card-${ideaId}`;

/** Ideas that need details, one card each, beside the canvas. It stays in the page while closed, so what is typed is kept. */
export function MindmapFinishPanel({ ideas, index, today, open, selectedId, onSelect, onClose, onSave, onFinish }: {
  ideas: readonly Idea[];
  index: TaskIndex;
  today?: string;
  open: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
  /** Saves some of the details. */
  onSave: (idea: Idea, details: IdeaDetails) => Promise<void>;
  /** Makes the idea a task. */
  onFinish: (idea: Idea, details: IdeaDetails) => Promise<void>;
}) {
  const headingId = useId();
  // A finished task takes no subtasks, and neither does one on the lowest level.
  const levels = useMemo(() => [{ value: MAIN_TASK, label: "Main task" }, ...index.tasks
    .filter((task) => !task.completed && (index.level.get(task.id) ?? 1) < MAX_TASK_LEVELS)
    .map((task) => {
      const above = task.parent_id ? index.byId.get(task.parent_id) : undefined;
      return { value: underTask(task.id), label: `Subtask of ${above ? `${above.title} / ` : ""}${task.title}` };
    })], [index]);
  return <aside className="panel mindmap-side" aria-labelledby={headingId} hidden={!open}>
    <div className="mindmap-side-head">
      <h3 id={headingId}>Finish these first</h3>
      <button type="button" className="mindmap-close" aria-label="Close" onClick={onClose}>
        <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="m3 3 8 8M11 3l-8 8" /></svg>
      </button>
    </div>
    <ul>{ideas.map((idea) => <IdeaCard key={idea.id} idea={idea} levels={levels} today={today} selected={idea.id === selectedId}
      onSelect={() => onSelect(idea.id)} onSave={onSave} onFinish={onFinish} />)}</ul>
  </aside>;
}

const savedLevel = (idea: Idea) => (idea.top_level ? MAIN_TASK : idea.parent_id ? underTask(idea.parent_id) : null);
const levelDetails = (level: string): IdeaDetails => (level === MAIN_TASK ? { top_level: true } : { parent_id: level.slice(underTask("").length) });
/** What to say about text that the browser cannot read as a value. It reports such an input as empty. */
const UNREADABLE = [
  { detail: "deadline", input: "input[type=date]", message: "Enter a date." },
  { detail: "estimate", input: "input[type=number]", message: "Enter minutes as a number." },
] as const;

function IdeaCard({ idea, levels, today, selected, onSelect, onSave, onFinish }: {
  idea: Idea; levels: { value: string; label: string }[]; today?: string; selected: boolean; onSelect: () => void;
  onSave: (idea: Idea, details: IdeaDetails) => Promise<void>; onFinish: (idea: Idea, details: IdeaDetails) => Promise<void>;
}) {
  const uid = useId();
  const form = useRef<HTMLFormElement | null>(null);
  const [chosenLevel, setLevel] = useState(() => savedLevel(idea));
  const [deadline, setDeadline] = useState(idea.deadline ?? "");
  const [estimate, setEstimate] = useState(idea.estimate_minutes ? String(idea.estimate_minutes) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ on: IdeaDetail | null; message: string } | null>(null);
  // The task it was to go under can be finished, moved or removed meanwhile.
  const level = levels.some((option) => option.value === chosenLevel) ? chosenLevel : null;
  // From what the card shows, so that it is right before a save too.
  const missing: IdeaDetail[] = [...(level === null ? ["level" as const] : []), ...(deadline === "" ? ["deadline" as const] : []), ...(estimate.trim() === "" ? ["estimate" as const] : [])];

  const errorId = `error-${uid}`;
  const invalid = (detail: IdeaDetail) => (error?.on === detail ? { "aria-invalid": true, "aria-describedby": errorId } : {});
  const message = (detail: IdeaDetail | null) => (error?.on === detail ? <p id={errorId} className="error" role="alert">{error.message}</p> : null);
  /** A refusal goes once its input is changed. */
  const changed = (detail: IdeaDetail) => setError((current) => (current?.on === detail ? null : current));
  // Set on the kit's select itself, as the page does for its locked views.
  const levelRefused = error?.on === "level";
  useLayoutEffect(() => {
    const select = form.current?.querySelector("[role=combobox]");
    if (!levelRefused || !select) return;
    const described = select.getAttribute("aria-describedby");
    select.setAttribute("aria-invalid", "true");
    select.setAttribute("aria-describedby", described ? `${described} ${errorId}` : errorId);
    return () => {
      select.removeAttribute("aria-invalid");
      if (described) select.setAttribute("aria-describedby", described);
      else select.removeAttribute("aria-describedby");
    };
  }, [levelRefused, errorId]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    for (const { detail, input, message } of UNREADABLE) {
      const field = form.current?.querySelector<HTMLInputElement>(input);
      if (!field?.validity.badInput) continue;
      setError({ on: detail, message });
      field.focus();
      return;
    }
    const minutes = estimate.trim() === "" ? null : Number(estimate);
    const complete = level !== null && deadline !== "" && minutes !== null;
    const edits: IdeaDetails = {
      // A saved level that can no longer be offered shows as not chosen, but nobody cleared it.
      ...(level === null || level === savedLevel(idea) ? {} : levelDetails(level)),
      ...((deadline || null) === idea.deadline ? {} : { deadline: deadline || null }),
      ...(minutes === idea.estimate_minutes ? {} : { estimate_minutes: minutes }),
    };
    if (!complete && Object.keys(edits).length === 0) {
      // Nothing new to save: go to what is still missing.
      form.current?.querySelector<HTMLElement>(level === null ? "[role=combobox]" : deadline === "" ? "input[type=date]" : "input[type=number]")?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (complete) await onFinish(idea, { ...levelDetails(level), deadline, estimate_minutes: minutes });
      else await onSave(idea, edits);
    } catch (caught) {
      const on = (caught instanceof ApiError && INPUT_OF[caught.field ?? ""]) || null;
      // The service says "deadline" and writes dates as 2026-12-25; the input is called "Due date".
      const past = on === "deadline" && today && deadline && deadline < today;
      setError({ on, message: past ? "Choose today or a later date." : errorMessage(caught) });
    } finally { setBusy(false); }
  }

  return <li className="mindmap-card" data-selected={selected || undefined} aria-current={selected || undefined} onFocusCapture={onSelect} onPointerDown={onSelect}>
    <form ref={form} noValidate aria-labelledby={cardHeadingId(idea.id)} onSubmit={save}>
      <h4 id={cardHeadingId(idea.id)} tabIndex={-1}>{idea.title}</h4>
      <p className="mindmap-needs">{missing.length ? <AlertIcon /> : null}{needs({ missing })}</p>
      <GlassSelect label="Level" className="mindmap-level" placeholder="Choose where it goes" value={level} options={levels} onValueChange={(next) => { setLevel(next); changed("level"); }} />
      {message("level")}
      <div className="mindmap-fields">
        <div>
          <label htmlFor={`due-${uid}`}>Due date</label>
          <input id={`due-${uid}`} type="date" min={today} value={deadline} {...invalid("deadline")} onChange={(event) => { setDeadline(event.target.value); changed("deadline"); }} />
          {message("deadline")}
        </div>
        <div>
          <label htmlFor={`time-${uid}`}>Time estimate<span className="visually-hidden"> in minutes</span></label>
          <div className="mindmap-minutes">
            <input id={`time-${uid}`} type="number" inputMode="numeric" min={ESTIMATE_MIN_MINUTES} max={ESTIMATE_MAX_MINUTES} placeholder="Add a time"
              value={estimate} {...invalid("estimate")} onChange={(event) => { setEstimate(event.target.value); changed("estimate"); }} />
            <span aria-hidden="true">min</span>
          </div>
          {message("estimate")}
        </div>
      </div>
      {error ? message(null) : null}
      {/* Not `disabled` while it saves, which would drop the focus it has. */}
      <TintedButton tone={selected ? "accent" : "surface"} className={selected ? "w-full mindmap-steady" : "w-full"} type="submit" aria-disabled={busy || undefined}>{busy ? "Saving…" : "Save details"}</TintedButton>
    </form>
  </li>;
}

export const AlertIcon = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.5" /><path d="M8 4.7v4M8 11.2v.1" /></svg>;
