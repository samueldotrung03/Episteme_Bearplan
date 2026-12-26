import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { ESTIMATE_MAX_MINUTES, ESTIMATE_MIN_MINUTES } from "./api";
import type { Idea, IdeaDetail, IdeaDetails } from "./ideasApi";
import { errorMessage } from "./Projects";
import { MAX_TASK_LEVELS, type TaskIndex } from "./projectTreeMoves";
import { TintedButton } from "./TintedButton";

const MAIN_TASK = "main";
const underTask = (id: string) => `task:${id}`;
const NEEDED: Record<IdeaDetail, string> = { level: "a level", deadline: "a due date", estimate: "a time estimate" };

/** What an idea still needs, in words. */
export function needs({ missing }: Pick<Idea, "missing">): string {
  if (missing.length === 0) return "Ready to save";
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
const levelDetails = (level: string | null): IdeaDetails =>
  level === MAIN_TASK ? { top_level: true } : level ? { parent_id: level.slice(underTask("").length) } : { top_level: false, parent_id: null };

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
  const [error, setError] = useState<string | null>(null);
  // The task it was to go under can be finished, moved or removed meanwhile.
  const level = levels.some((option) => option.value === chosenLevel) ? chosenLevel : null;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const minutes = estimate.trim() === "" ? null : Number(estimate);
    const complete = level !== null && deadline !== "" && minutes !== null;
    const changed: IdeaDetails = {
      ...(level === savedLevel(idea) ? {} : levelDetails(level)),
      ...((deadline || null) === idea.deadline ? {} : { deadline: deadline || null }),
      ...(minutes === idea.estimate_minutes ? {} : { estimate_minutes: minutes }),
    };
    if (!complete && Object.keys(changed).length === 0) {
      // Nothing new to save: go to what is still missing.
      form.current?.querySelector<HTMLElement>(level === null ? "[role=combobox]" : deadline === "" ? "input[type=date]" : "input[type=number]")?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (complete) await onFinish(idea, { ...levelDetails(level), deadline, estimate_minutes: minutes });
      else await onSave(idea, changed);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally { setBusy(false); }
  }

  return <li className="mindmap-card" data-selected={selected || undefined} aria-current={selected || undefined} onFocusCapture={onSelect} onPointerDown={onSelect}>
    <form ref={form} noValidate aria-labelledby={cardHeadingId(idea.id)} onSubmit={save}>
      <h4 id={cardHeadingId(idea.id)} tabIndex={-1}>{idea.title}</h4>
      <p className="mindmap-needs"><AlertIcon />{needs(idea)}</p>
      <GlassSelect label="Level" className="mindmap-level" placeholder="Choose where it goes" value={level} options={levels} onValueChange={setLevel} />
      <div className="mindmap-fields">
        <div>
          <label htmlFor={`due-${uid}`}>Due date</label>
          <input id={`due-${uid}`} type="date" min={today} value={deadline} onChange={(event) => setDeadline(event.target.value)} />
        </div>
        <div>
          <label htmlFor={`time-${uid}`}>Time estimate<span className="visually-hidden"> in minutes</span></label>
          <div className="mindmap-minutes">
            <input id={`time-${uid}`} type="number" inputMode="numeric" min={ESTIMATE_MIN_MINUTES} max={ESTIMATE_MAX_MINUTES} placeholder="Add a time"
              value={estimate} onChange={(event) => setEstimate(event.target.value)} />
            <span aria-hidden="true">min</span>
          </div>
        </div>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {/* Not `disabled` while it saves, which would drop the focus it has. */}
      <TintedButton tone={selected ? "accent" : "surface"} className="w-full" type="submit" aria-disabled={busy || undefined}>{busy ? "Saving…" : "Save details"}</TintedButton>
    </form>
  </li>;
}

export const AlertIcon = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.5" /><path d="M8 4.7v4M8 11.2v.1" /></svg>;
