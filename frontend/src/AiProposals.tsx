import { useEffect, useId, useRef, useState } from "react";
import { ApiError, addAiProposal, dismissAiProposal, getAiProposals, undoAiProposal, type AiProposal, type AiProposedTask, type AiUndoable, type Project } from "./api";
import { dayLabel } from "./inboxModel";
import { isDefiniteRejection } from "./inboxRecovery";
import { syncedAt } from "./SettingsRows";
import { formatEstimate } from "./Projects";
import { TintedButton } from "./TintedButton";

type Press =
  | { kind: "add"; list: AiProposal; operationId: string; selected: number[]; projectId: string | null }
  | { kind: "dismiss" | "undo"; list: { id: string }; operationId: string };
/** Another window or app can send or decide a list while this page is in view. */
const REFRESH_MS = 15_000;
const NOTICE_MS = 4_000;

const message = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Try again.";
const count = (n: number) => `${n} ${n === 1 ? "task" : "tasks"}`;
const created = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** The year shows unless it is this one: an app can get it wrong. */
const dateLabel = (date: string) => date.startsWith(`${new Date().getFullYear()}-`) ? dayLabel(date) : `${dayLabel(date)}, ${date.slice(0, 4)}`;

function details(task: AiProposedTask) {
  return [task.planned_date ? `Plan for ${dateLabel(task.planned_date)}` : "", task.deadline ? `Due ${dateLabel(task.deadline)}` : "",
    task.estimate_minutes ? formatEstimate(task.estimate_minutes) : ""].filter(Boolean).join(" · ");
}

/** Lists ChatGPT and Claude sent. Nothing becomes a project or task before Add. */
export function AiProposals({ visible, projects, onChanged }: { visible: boolean; projects: Project[]; onChanged: () => void }) {
  const [lists, setLists] = useState<AiProposal[]>([]);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<Press | null>(null);
  /** The answer was lost: only the identical request may be sent again. */
  const [uncertain, setUncertain] = useState<Press | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [undoable, setUndoable] = useState<AiUndoable[]>([]);
  const [notice, setNotice] = useState("");
  const [noticeError, setNoticeError] = useState("");
  const turn = useRef(0);
  const sending = useRef(false);
  const status = useRef<HTMLDivElement>(null);
  const check = useRef<HTMLButtonElement>(null);
  const focusStatus = useRef(false);

  async function load() {
    const mine = ++turn.current;
    try {
      const next = await getAiProposals();
      if (mine === turn.current) { setLists(next.proposals); setUndoable(next.undoable); setLoadError(""); }
    } catch (error) { if (mine === turn.current) setLoadError(message(error)); }
  }
  useEffect(() => { if (visible && !sending.current) void load(); }, [visible]);
  useEffect(() => {
    if (!visible) return;
    // The user comes back here from ChatGPT or Claude.
    const onFocus = () => { if (!sending.current) void load(); };
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(onFocus, REFRESH_MS);
    return () => { window.removeEventListener("focus", onFocus); window.clearInterval(timer); };
  }, [visible]);
  useEffect(() => {
    if (!focusStatus.current || busy) return;
    focusStatus.current = false;
    // The pressed button went away with its card, so its focus is lost.
    if (visible && (!document.activeElement || document.activeElement.matches("body, :disabled"))) (check.current ?? status.current)?.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => {
      // The message may take its focus with it; the screen's title is the next safe place.
      if (document.activeElement === status.current) document.getElementById("inbox-heading")?.focus({ preventScroll: true });
      setNotice("");
    }, NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function send(press: Press) {
    if (sending.current) return;
    sending.current = true; turn.current += 1;
    const { id } = press.list;
    setBusy(press); setNoticeError(""); setErrors(({ [id]: _old, ...rest }) => rest);
    setNotice("");
    try {
      if (press.kind === "add") {
        const result = await addAiProposal(id, { operation_id: press.operationId, selected: press.selected, project_id: press.projectId });
        setUndoable((current) => [{ id, project_name: result.project.name, task_count: result.tasks.length }, ...current.filter((list) => list.id !== id)]);
      } else if (press.kind === "dismiss") {
        await dismissAiProposal(id, press.operationId);
        setNotice("List dismissed.");
      } else {
        await undoAiProposal(id, press.operationId);
        setUndoable((current) => current.filter((list) => list.id !== id));
        setNotice("Undone. Those tasks were removed.");
      }
      setUncertain(null); focusStatus.current = true;
      if (press.kind !== "undo") setLists((current) => current.filter((list) => list.id !== id));
      if (press.kind !== "dismiss") onChanged();
    } catch (error) {
      if (!isDefiniteRejection(error)) { setUncertain(press); focusStatus.current = true; }
      else {
        setUncertain(null);
        if (error instanceof ApiError && error.field === "project_id") onChanged(); // The projects changed elsewhere: read them again, so the card names the right one.
        const text = message(error);
        // Decided in another window: its card is about to go, so say it above the lists.
        if (press.kind === "undo" || (error instanceof ApiError && (error.status === 404 || error.field === "status"))) setNoticeError(text);
        else setErrors((current) => ({ ...current, [id]: text }));
      }
    } finally {
      sending.current = false; setBusy(null);
      void load();
    }
  }

  const locked = busy !== null || uncertain !== null;
  if (!lists.length && !undoable.length && !notice && !noticeError && !loadError && !uncertain) return null;
  return <section className="ai-lists" aria-label="Lists from ChatGPT and Claude">
    <div role="status" ref={status} tabIndex={-1} className="ai-done" hidden={!notice && !undoable.length}>
      {notice ? <p className="inbox-notice">{notice}</p> : null}
      {undoable.map((list) => {
        const what = `${count(list.task_count)} to ${list.project_name}`;
        return <div key={list.id} className="inbox-notice"><span className="inbox-text">Added {what}.</span>
          <button type="button" className="text-link" aria-label={`Undo adding ${what}`} disabled={locked}
            onClick={() => void send({ kind: "undo", list, operationId: crypto.randomUUID() })}>Undo</button></div>;
      })}
    </div>
    {noticeError ? <p className="panel inbox-alert inbox-text" role="alert">{noticeError}</p> : null}
    {uncertain ? <div className="panel inbox-alert" role="alert">
      <p>This save is not confirmed. Check it before making other changes here.</p>
      <TintedButton ref={check} tone="surface" disabled={busy !== null} onClick={() => void send(uncertain)}>{busy ? "Checking…" : "Check save"}</TintedButton>
    </div> : null}
    {loadError ? <div className="panel inbox-alert" role="alert">
      <p>Lists from ChatGPT and Claude could not load. {loadError}</p>
      <TintedButton tone="surface" onClick={() => void load()}>Retry</TintedButton>
    </div> : null}
    {lists.map((list) => <ProposalCard key={list.id} list={list} projects={projects} locked={locked} busy={busy?.list.id === list.id ? busy.kind : null} error={errors[list.id] ?? ""}
      onAdd={(selected, projectId) => void send({ kind: "add", list, operationId: crypto.randomUUID(), selected, projectId })}
      onDismiss={() => void send({ kind: "dismiss", list, operationId: crypto.randomUUID() })} />)}
  </section>;
}

function ProposalCard({ list, projects, locked, busy, error, onAdd, onDismiss }: {
  list: AiProposal; projects: Project[]; locked: boolean; busy: Press["kind"] | null; error: string;
  onAdd: (selected: number[], projectId: string | null) => void; onDismiss: () => void;
}) {
  const id = useId();
  const [off, setOff] = useState<ReadonlySet<number>>(() => new Set());
  const [chosen, setChosen] = useState("");
  const { project_matches: matches } = list;
  const selected = list.tasks.map((_, index) => index).filter((index) => !off.has(index));
  const ambiguous = matches.length > 1;
  const unnamed = list.project_name === null ? projects.find((project) => project.is_default) : undefined;
  // The project shown is sent too, so a default changed in another window cannot redirect the tasks.
  const projectId = ambiguous ? matches.find((project) => project.id === chosen)?.id ?? null : matches[0]?.id ?? unnamed?.id ?? null;
  const name = list.project_name === null ? unnamed?.name ?? "your default project" : matches[0]?.name ?? list.project_name;
  const isNew = list.project_name !== null && !matches.length;
  const toggle = (index: number) => setOff((current) => {
    const next = new Set(current);
    if (!next.delete(index)) next.add(index);
    return next;
  });
  return <article className="panel ai-list" aria-labelledby={id}>
    <p className="row-meta">From {list.client} · {syncedAt(list.created_at)}</p>
    <h3 id={id}><span className="ai-list-kind">{isNew ? "New project:" : "Add to:"}</span> {name}</h3>
    {ambiguous ? <div className="field ai-project">
      <label htmlFor={`${id}-project`}>Two projects have this name. Which one?</label>
      <select id={`${id}-project`} value={projectId ?? ""} disabled={locked} onChange={(event) => setChosen(event.target.value)}>
        <option value="" disabled>Choose a project</option>
        {matches.map((project) => <option key={project.id} value={project.id}>{project.name}, made {created.format(new Date(project.created_at))}</option>)}
      </select>
    </div> : null}
    <ul className="ai-tasks" aria-label="Tasks to add">{list.tasks.map((task, index) => <li key={index}><label>
      <input type="checkbox" checked={!off.has(index)} disabled={locked} onChange={() => toggle(index)} />
      <span className="ai-task"><span className="ai-task-title">{task.title}</span>
        {details(task) ? <>{" "}<span className="row-meta">{details(task)}</span></> : null}
        {task.notes ? <>{" "}<span className="ai-task-notes">{task.notes}</span></> : null}</span>
    </label></li>)}</ul>
    {error ? <p className="error" role="alert">{error}</p> : null}
    <div className="inbox-buttons">
      <TintedButton tone="surface" disabled={locked} onClick={onDismiss}>{busy === "dismiss" ? "Dismissing…" : "Dismiss"}</TintedButton>
      <TintedButton tone="ink" disabled={locked || !selected.length || (ambiguous && !projectId)} onClick={() => onAdd(selected, projectId)}>
        {busy === "add" ? "Adding…" : selected.length ? `Add ${count(selected.length)}` : "Add"}</TintedButton>
    </div>
  </article>;
}
