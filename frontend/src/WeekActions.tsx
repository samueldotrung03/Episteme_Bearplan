import { useEffect, useRef, useState } from "react";
import {
  ApiError, applyCarryover, closeWeek, getCarryover, previewCarryover, previewCloseWeek,
  type CarryoverOptions, type CarryoverPreview, type CarryoverSelection, type ClosePreview,
  type HistoricalTask, type Planning, type Task,
} from "./api";
import { GlassButton } from "@/components/liquid-glass";
import { GLASS_ACCENT, GLASS_ACCENT_PALE, GLASS_SURFACE } from "./glassTheme";

type Run = (work: () => Promise<unknown>, done: string) => Promise<void>;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const showDate = (date: string) => dateFormat.format(new Date(`${date}T00:00:00Z`));
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
const showTime = (time: string) => clock.format(new Date(`1970-01-01T${time}:00Z`));
const message = (error: unknown) => error instanceof ApiError ? error.message : "Something went wrong. Please try again.";

export function WeekTaskDetails({ task, context }: { task: Task; context: string }) {
  return <>
    <strong className="wk-detail-title">{task.title}</strong>
    <p className="wk-meta">{context}</p>
    {task.deadline ? <p className="wk-meta">Due {showDate(task.deadline)}</p> : null}
    {task.estimate_minutes ? <p className="wk-meta">{task.estimate_minutes} min estimated</p> : null}
    {task.notes ? <p className="wk-notes">{task.notes}</p> : null}
  </>;
}

export const historicalContext = (task: HistoricalTask) => [task.project_name, task.parent_title].filter(Boolean).join(" / ");

export function WeekActions({ plan, onRun, locked }: { plan: Planning; onRun: Run; locked: boolean }) {
  // Closing here opens the carryover choices next, so End Week is one review flow.
  const [justClosed, setJustClosed] = useState(false);
  return plan.closed_week
    ? <Carryover week={plan.week_start} onRun={onRun} locked={locked} openOnMount={justClosed} />
    : <EndWeek week={plan.week_start} onRun={onRun} locked={locked} onClosed={() => setJustClosed(true)} />;
}

function EndWeek({ week, onRun, locked, onClosed }: { week: string; onRun: Run; locked: boolean; onClosed: () => void }) {
  const endWeekTrigger = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<ClosePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function review() {
    if (busy || locked) return;
    setBusy(true);
    setError(null);
    try { setPreview(await previewCloseWeek(week)); }
    catch (caught) { setError(message(caught)); }
    finally { setBusy(false); }
  }
  async function close() {
    if (!preview || busy || locked) return;
    setBusy(true);
    setError(null);
    try {
      await onRun(() => closeWeek(week, preview.preview_token), "Week closed. Its plan and completion are preserved in history.");
      onClosed();
    } catch (caught) { setError(message(caught)); }
    finally { setBusy(false); }
  }
  const tasks = new Map(preview?.snapshot.tasks.map((task) => [task.id, task]));
  return <div className="wk-actions">
    <div className="wk-close-line">
      <span className="wk-close-text">Close the week to save its plan and completion as history.</span>
      <GlassButton material="tinted" ref={endWeekTrigger} className={GLASS_ACCENT_PALE} disabled={busy || locked} onClick={() => void review()}>{busy ? "Working…" : preview ? "Refresh end-week preview" : "End Week"}</GlassButton>
    </div>
    {preview ? <section className="panel wk-review" aria-label="End week preview">
      <h3>Review before closing</h3>
      <p>{showDate(preview.snapshot.week_start)} – {showDate(preview.snapshot.week_end)}</p>
      <p>{preview.snapshot.completed} of {preview.snapshot.total} work items complete ({preview.snapshot.total ? Math.round(preview.snapshot.completed / preview.snapshot.total * 100) : 0}%).</p>
      <p className="wk-review-note">Closing saves this plan and its completion as history; unfinished work counts as missed in Stats. Tasks stay unchanged. This build cannot reopen a closed week.</p>
      {preview.snapshot.total > preview.snapshot.completed ? <p>After closing, choose which unfinished tasks to carry to next week.</p> : null}
      {preview.snapshot.placements.length ? <ul className="list wk-review-items">{preview.snapshot.placements.map((placement) => {
        const task = tasks.get(placement.task_id);
        return task ? <li key={placement.id} className="wk-review-item">
          <WeekTaskDetails task={task} context={historicalContext(task)} />
          <p className="wk-meta">Planned {showDate(placement.planned_date)} · {task.completed ? "Complete" : "Unfinished"}</p>
        </li> : null;
      })}</ul> : <p>No planned work. This week will close with 0 of 0 complete (0%).</p>}
      <div className="wk-review-actions">
        <GlassButton material="tinted" className={GLASS_SURFACE} disabled={busy} onClick={() => { setPreview(null); setError(null); endWeekTrigger.current?.focus(); }}>Cancel</GlassButton>
        <GlassButton material="tinted" className={GLASS_ACCENT} disabled={busy || locked} onClick={() => void close()}>Close week</GlassButton>
      </div>
    </section> : null}
    {error ? <p role="alert" className="error wk-error">{error} Review the preview again if the week has changed.</p> : null}
  </div>;
}

function Carryover({ week, onRun, locked, openOnMount = false }: { week: string; onRun: Run; locked: boolean; openOnMount?: boolean }) {
  const [options, setOptions] = useState<CarryoverOptions | null>(null);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [review, setReview] = useState<{ preview: CarryoverPreview; selections: CarryoverSelection[]; operationId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  async function load() {
    if (busy || locked) return;
    setBusy(true);
    setError(null);
    try {
      const loaded = await getCarryover(week);
      setOptions(loaded);
      // Every eligible task starts selected on the same weekday next week; uncheck or change any.
      setSelected(Object.fromEntries(loaded.candidates.filter((c) => c.eligible)
        .map((c) => [c.task_id, c.suggested_date ?? loaded.destination_start])));
      setReview(null);
    }
    catch (caught) { setError(message(caught)); }
    finally { setBusy(false); }
  }
  const [autoOpened, setAutoOpened] = useState(false);
  useEffect(() => {
    // Opened right after End Week; the planner stays locked until its refresh finishes.
    if (openOnMount && !autoOpened && !locked) { setAutoOpened(true); void load(); }
  }, [openOnMount, autoOpened, locked]);  // eslint-disable-line react-hooks/exhaustive-deps
  function select(taskId: string, date: string | null) {
    setSelected((current) => {
      const next = { ...current };
      if (date === null) delete next[taskId];
      else next[taskId] = date;
      return next;
    });
    setReview(null);
    setError(null);
    setResult(null);
  }
  async function preview() {
    if (busy || locked || !Object.keys(selected).length) return;
    setBusy(true);
    setError(null);
    const selections = Object.entries(selected).map(([task_id, planned_date]) => ({ task_id, planned_date }));
    try { setReview({ preview: await previewCarryover(week, selections), selections, operationId: crypto.randomUUID() }); }
    catch (caught) { setError(message(caught)); }
    finally { setBusy(false); }
  }
  async function apply() {
    if (!review || busy || locked) return;
    setBusy(true);
    setError(null);
    try {
      await onRun(() => applyCarryover(week, review.operationId, review.preview.preview_token, review.selections), "Selected work carried over. The closed week is unchanged.");
      setResult(`Carried over ${review.selections.length} work item${review.selections.length === 1 ? "" : "s"}. The same tasks now have a plan in the following week.`);
      setReview(null);
      setSelected({});
      // The operation already succeeded. A read failure must not turn it into a
      // failed save or encourage the operator to apply a new operation blindly.
      try { setOptions(await getCarryover(week)); }
      catch { setOptions(null); }
    } catch (caught) { setError(message(caught)); }
    finally { setBusy(false); }
  }
  return <div className="wk-actions">
    <div className="wk-close-line">
      <span className="wk-close-text">Unfinished work can move to the following week.</span>
      <GlassButton material="tinted" className={GLASS_ACCENT_PALE} disabled={busy || locked} onClick={() => void load()}>{busy ? "Working…" : options ? "Refresh carryover choices" : "Carry unfinished work"}</GlassButton>
    </div>
    {options ? <section className="panel wk-review" aria-label="Carryover choices">
      <h3>Choose unfinished work to carry over</h3>
      <p>Destination: {showDate(options.destination_start)} – {showDate(options.destination_end)}.</p>
      <p className="wk-review-note">Each unfinished task starts on the same weekday next week. Uncheck any you don't want to carry or change its date, then review before applying. Carryover keeps the same task, deadline and notes; the closed week still counts it as missed. Currently completed work is excluded.</p>
      {options.candidates.length ? <ul className="list wk-review-items">{options.candidates.map((candidate) => {
        const task = candidate.task ?? candidate.snapshot_task;
        const checked = candidate.task_id in selected;
        return <li key={candidate.task_id} className="wk-review-item">
          <label className="wk-carry-choice">
            <input className="row-check" type="checkbox" checked={checked} disabled={!candidate.eligible || busy || locked} onChange={(event) => select(candidate.task_id, event.target.checked ? candidate.suggested_date ?? options.destination_start : null)} />
            <span>{task.title}</span>
          </label>
          <p className="wk-meta">{historicalContext(candidate.snapshot_task)}</p>
          {task.deadline ? <p className="wk-meta">Due {showDate(task.deadline)}</p> : null}
          {candidate.eligible && candidate.start_time ? <p className="wk-meta">Keeps its start time, {showTime(candidate.start_time)}</p> : null}
          {!candidate.eligible ? <p className="wk-meta">{candidate.reason ?? "This task is not available for carryover."}{candidate.existing_planned_date ? ` Existing plan: ${showDate(candidate.existing_planned_date)}.` : ""}</p> : null}
          {checked ? <div className="field wk-carry-date"><label htmlFor={`carry-date-${candidate.task_id}`}>Carry “{task.title}” to</label><input id={`carry-date-${candidate.task_id}`} type="date" value={selected[candidate.task_id]} min={options.destination_start} max={options.destination_end} required disabled={busy || locked} onChange={(event) => select(candidate.task_id, event.target.value)} /></div> : null}
        </li>;
      })}</ul> : <p>No unfinished work was recorded at closure.</p>}
      <div className="wk-review-actions">
        <GlassButton material="tinted" className={GLASS_SURFACE} disabled={busy} onClick={() => { setOptions(null); setSelected({}); setReview(null); setError(null); }}>Cancel carryover</GlassButton>
        <GlassButton material="tinted" className={GLASS_ACCENT_PALE} disabled={busy || locked || !Object.keys(selected).length || Object.values(selected).some((date) => date < options.destination_start || date > options.destination_end)} onClick={() => void preview()}>Review carryover</GlassButton>
      </div>
    </section> : null}
    {review ? <section className="panel wk-review" aria-label="Carryover preview">
      <h3>Review destination plans</h3>
      <p>The following tasks will be planned in the week immediately after this closed week.</p>
      <ul className="list wk-review-items">{review.preview.items.map((item) => <li key={item.task_id} className="wk-review-item">
        <WeekTaskDetails task={item.task} context={[item.project_name, item.parent_title].filter(Boolean).join(" / ")} />
        <p className="wk-meta">Planned {showDate(item.planned_date)}{item.start_time ? ` at ${showTime(item.start_time)}` : ""}</p>
      </li>)}</ul>
      <div className="wk-review-actions">
        <GlassButton material="tinted" className={GLASS_ACCENT} disabled={busy || locked} onClick={() => void apply()}>Apply carryover</GlassButton>
      </div>
    </section> : null}
    {error ? <p role="alert" className="error wk-error">{error} Your selections are kept. Retry, or refresh choices and review again if task status has changed.</p> : null}
    {result ? <p role="status" className="wk-result">{result}</p> : null}
  </div>;
}
