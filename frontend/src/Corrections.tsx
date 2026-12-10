import { formatStamp } from "./Countdown";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ApiError, applyCorrection, getSavedSessions, previewCorrection, type CorrectionDraft, type CorrectionPreview, type PendingCorrection, type SavedSession } from "./api";
import { EmptyState } from "./EmptyState";
import { TintedButton } from "./TintedButton";
import { savedDuration } from "./savedTime";
import { compactDuration } from "./statsModel";

const STORAGE = "bearplans-pending-correction-v1:";
const TOAST_MS = 10_000;
const signed = (value: number) => `${value > 0 ? "+" : ""}${value}`;
const message = (error: unknown) => error instanceof ApiError ? error.message : "Could not complete this request. Try again.";
const whenFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "Sun 1 · 10:05" in the browser's zone, like other saved-time stamps. */
function when(iso: string): string {
  const parts = Object.fromEntries(whenFormat.formatToParts(new Date(iso)).map((part) => [part.type, part.value]));
  return `${parts.weekday} ${parts.day} · ${parts.hour}:${parts.minute}`;
}

function restorePending(): PendingCorrection | null {
  try {
    for (const key of Object.keys(localStorage).filter((key) => key.startsWith(STORAGE)).sort()) {
      let value: PendingCorrection | null;
      try { value = JSON.parse(localStorage.getItem(key) ?? "null") as PendingCorrection | null; } catch { continue; }
      if (value && typeof value.session_id === "string" && typeof value.operation_id === "string" && typeof value.preview_token === "string"
        && typeof value.draft?.reason === "string" && Number.isInteger(value.draft?.expected_revision) && Array.isArray(value.draft?.intervals)
        && value.draft.intervals.every((row) => typeof row?.id === "string" && Number.isSafeInteger(row.active_microseconds))) return value;
    }
    return null;
  } catch { return null; }
}

/** True when a correction request is still waiting for a confirmed response. */
export const hasPendingCorrection = () => restorePending() !== null;

// Decimal parsing avoids binary rounding silently changing a microsecond.
function parseSeconds(value: string): number {
  if (!/^\d+(?:\.\d{1,6})?$/.test(value)) throw new Error("Use nonnegative seconds with at most six decimal places.");
  const [whole, fraction = ""] = value.split(".");
  const result = Number(whole) * 1_000_000 + Number(fraction.padEnd(6, "0"));
  if (!Number.isSafeInteger(result)) throw new Error("This duration is too large.");
  return result;
}

type Toast = { saved: string; title: string; coins: string | null; sessionId: string | null };

export function Corrections({ visible, onApplied, onReveal, toastVisible = visible, title = "Recent sessions", emptyHint = "Finish a focus session to see it here.", include }: {
  visible: boolean; onApplied: () => void; onReveal?: () => void; toastVisible?: boolean;
  title?: string; emptyHint?: string; include?: (session: SavedSession) => boolean;
}) {
  const [sessions, setSessions] = useState<SavedSession[] | null>(null);
  const [selected, setSelected] = useState<SavedSession | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [review, setReview] = useState<{ draft: CorrectionDraft; preview: CorrectionPreview } | null>(null);
  const [pending, setPending] = useState<PendingCorrection | null>(restorePending);
  const [rejected, setRejected] = useState<PendingCorrection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const mounted = useRef(true);
  const sessionsRef = useRef<SavedSession[] | null>(null);
  const editor = useRef<HTMLFormElement>(null);
  sessionsRef.current = sessions;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refresh = useCallback(async () => {
    if (!visibleRef.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const loaded = await getSavedSessions(controller.signal);
      if (!controller.signal.aborted) {
        setSessions(loaded); setError(null); setReview(null);
        setSelected((current) => current ? loaded.find((session) => session.id === current.id) ?? null : null);
      }
    } catch (caught) {
      if (!controller.signal.aborted) setError(caught instanceof ApiError && caught.status === 404
        ? "Saved session corrections need the updated local service. Restart BearPlans, then refresh saved sessions." : message(caught));
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    if (visible) void refresh();
    return () => request.current?.abort();
  }, [visible, refresh]);
  useEffect(() => {
    if (!rejected || !sessions) return;
    const session = sessions.find((row) => row.id === rejected.session_id);
    if (!session) return;
    setSelected(session);
    setValues(Object.fromEntries(rejected.draft.intervals.map((row) => [row.id, String(row.active_microseconds / 1_000_000)])));
    setReason(rejected.draft.reason);
    setRejected(null);
  }, [rejected, sessions]);

  function edit(session: SavedSession, reverse = false) {
    setSelected(session); setReview(null); setError(null); setToast(null);
    const intervals = reverse ? session.history[0].before : session.intervals;
    setValues(Object.fromEntries(intervals.map((row) => [row.id, String(row.active_microseconds / 1_000_000)])));
    setReason(reverse ? `Reversal of correction ${session.history[0].operation_id}` : "");
  }

  function cancel() { setSelected(null); setReview(null); }

  async function preview(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setError(null); setBusy(true); setReview(null);
    try {
      const draft: CorrectionDraft = { expected_revision: selected.revision, reason,
        intervals: selected.intervals.map((row) => ({ id: row.id, active_microseconds: parseSeconds(values[row.id] ?? "") })) };
      const loaded = await previewCorrection(selected.id, draft);
      if (mounted.current) setReview({ draft, preview: loaded });
    } catch (caught) { if (mounted.current) setError(caught instanceof Error ? caught.message : message(caught)); }
    finally { if (mounted.current) setBusy(false); }
  }

  async function save(packet: PendingCorrection) {
    setBusy(true); setError(null);
    try {
      const result = await applyCorrection(packet);
      localStorage.removeItem(STORAGE + packet.operation_id);
      onApplied();
      if (mounted.current) {
        const title = sessionsRef.current?.find((row) => row.id === packet.session_id)?.task_title ?? "this session";
        setPending(restorePending()); setReview(null); setSelected(null);
        setToast({ saved: compactDuration(result.active_microseconds), title,
          coins: result.coin_delta ? signed(result.coin_delta) : null, sessionId: packet.session_id });
        await refresh();
      }
    } catch (caught) {
      if (!mounted.current) return;
      // Definite validation/conflict rejection made no change; a new preview is safe.
      // Unknown/network/storage outcomes retain the exact operation until retried.
      if (caught instanceof ApiError && (caught.status === 409 || caught.status === 422)) {
        localStorage.removeItem(STORAGE + packet.operation_id); setPending(restorePending()); setReview(null);
        setRejected(packet);
      }
      setError(message(caught));
    } finally { if (mounted.current) setBusy(false); }
  }

  function applyReviewed() {
    if (!review || !selected) return;
    const packet: PendingCorrection = { session_id: selected.id, draft: review.draft, preview_token: review.preview.preview_token, operation_id: crypto.randomUUID() };
    try { localStorage.setItem(STORAGE + packet.operation_id, JSON.stringify(packet)); }
    catch { setError("The retry request could not be saved in this browser. Allow local storage, then apply again."); return; }
    setPending(packet);
    void save(packet);
  }

  // Undo never applies directly: it prepares the reviewed reversal of the latest correction.
  function undo() {
    const session = sessions?.find((row) => row.id === toast?.sessionId);
    setToast(null);
    if (!session?.history.length) return;
    onReveal?.();
    edit(session, true);
  }

  // Opening the editor (pencil, reversal or Undo) moves focus to the first interval field.
  const selectedId = selected?.id ?? null;
  useEffect(() => {
    if (selectedId) editor.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [selectedId]);

  const editing = Boolean(selected || review);
  const shown = sessions?.filter((session) => include?.(session) ?? true);
  return <section hidden={!visible} className="session-corrections atelier-sessions" aria-label="Saved session corrections">
    <div className="atelier-sessions-head">
      <div><h3>{title}</h3><p>{editing ? "Enter reviews · Esc cancels" : "Correct a time here and Stats updates."}</p></div>
      <TintedButton tone="surface" size="sm" type="button" className="atelier-sessions-refresh" aria-label="Refresh saved sessions" disabled={busy || loading} onClick={() => void refresh()}>Refresh</TintedButton>
    </div>
    {loading ? <p role="status" className="atelier-sessions-note">Loading saved sessions…</p> : null}
    {error ? <p role="alert" className="error atelier-sessions-note">{error} Your inputs are kept. Refresh saved sessions to review current records.</p> : null}
    {pending ? <div className="correction-review atelier-sessions-pending" role="region" aria-label="Pending correction">
      <p>A correction request is awaiting a confirmed response. Retry this exact request to check its saved result, including after reload.</p>
      <TintedButton tone="accent" type="button" className="atelier-stats-button atelier-stats-button-primary" disabled={busy} onClick={() => void save(pending)}>Retry correction</TintedButton>
    </div> : null}
    {shown && shown.length === 0 && !loading ? <EmptyState hint={emptyHint} /> : null}
    {shown && shown.length > 0 ? <ul className="atelier-sessions-list" aria-label="Saved sessions">{shown.map((session) => {
      const open = !pending && selected?.id === session.id;
      const locked = busy || Boolean(pending) || Boolean(selected) || Boolean(session.blocked_reason);
      const started = session.intervals[0]?.started_at ?? session.finished_at;
      return <li key={session.id} className={`atelier-session${open ? " is-editing" : ""}`}>
        <div className="atelier-session-row">
          <time className="atelier-session-when" dateTime={started}>{when(started)}</time>
          <span className="atelier-session-title" title={`${session.project_name}${session.parent_title ? ` / ${session.parent_title}` : ""} / ${session.task_title}`}>{session.task_title}</span>
          <span className="atelier-session-minutes" title={savedDuration(session.active_microseconds)}>{compactDuration(session.active_microseconds)}</span>
          <button type="button" className="icon-button atelier-session-edit" aria-label="Correct saved time" title={`Correct saved time for ${session.task_title}`}
            disabled={locked} onClick={() => edit(session)}><span className="icon icon-pencil" aria-hidden="true" /></button>
        </div>
        {session.blocked_reason ? <p className="atelier-session-detail">{session.blocked_reason}</p> : null}
        {session.history.length ? <details className="atelier-session-history"><summary>Correction history ({session.history.length})</summary>
          <ul>{session.history.map((entry) => <li key={entry.operation_id}><p>{entry.reason}</p>
            <time dateTime={entry.created_at}>{formatStamp(entry.created_at)}</time>
            <p>{savedDuration(entry.before.reduce((total, row) => total + row.active_microseconds, 0))} → {savedDuration(entry.after.reduce((total, row) => total + row.active_microseconds, 0))}</p>
          </li>)}</ul>
          <TintedButton tone="surface" size="sm" type="button" className="atelier-stats-button atelier-stats-button-secondary atelier-stats-button-sm" disabled={locked} onClick={() => edit(session, true)}>Prepare reversal of latest correction</TintedButton>
        </details> : null}
        {open && selected ? <form ref={editor} className="atelier-session-editor" onSubmit={(event) => void preview(event)} aria-label="Edit saved session"
          onKeyDown={(event) => { if (event.key === "Escape" && !busy) { event.preventDefault(); cancel(); } }}>
          <h4>{selected.project_name} / {selected.task_title}</h4>
          <p className="atelier-sessions-note">Correct recorded active time or restore previously reduced time, up to each interval's original confirmed maximum. Dates and gaps stay fixed. Review changes before applying; the audit is permanent. Purchases stay yours if your coin balance becomes negative; new purchases wait until it recovers.</p>
          <fieldset className="atelier-stats-fieldset" disabled={busy || Boolean(review)}><legend>Saved active intervals</legend>
            {selected.intervals.map((row, index) => <label className="correction-interval atelier-stats-field" key={row.id}>
              Interval {index + 1} active seconds
              <span className="muted">{row.started_at} → {row.ended_at} · Original maximum: {savedDuration(row.maximum_microseconds)}</span>
              <input type="text" inputMode="decimal" required value={values[row.id] ?? ""} onChange={(event) => setValues((current) => ({ ...current, [row.id]: event.target.value }))} />
            </label>)}
            <label className="atelier-stats-field">Reason for correction<textarea required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          </fieldset>
          <div className="atelier-stats-actions">
            {!review ? <TintedButton tone="accent" type="submit" className="atelier-stats-button atelier-stats-button-primary" disabled={busy}>Review correction</TintedButton> : null}
            <TintedButton tone="surface" type="button" className="atelier-stats-button atelier-stats-button-secondary" disabled={busy} onClick={cancel}>Cancel correction</TintedButton>
          </div>
        </form> : null}
        {open && review ? <section className="correction-review atelier-stats-review" aria-label="Correction preview" data-correction-review=""
          onKeyDown={(event) => { if (event.key === "Escape" && !busy) { event.preventDefault(); setReview(null); } }}>
          <h4>Review this correction</h4>
          <p>Saved time: {savedDuration(review.preview.before_microseconds)} → {savedDuration(review.preview.after_microseconds)}</p>
          <p>Coin adjustment: {signed(review.preview.coin_delta)} · Balance: {review.preview.balance_before} → {review.preview.balance_after}</p>
          {review.preview.coin_contribution_after === null ? <p>This session has no coin enrollment; no coins will be backfilled.</p> : null}
          <p>Tree: {review.preview.tree_before ?? "Not enrolled"} → {review.preview.tree_after ?? "Not enrolled"}</p>
          {review.preview.balance_after < 0 ? <p className="error">The corrected balance is negative. Owned species stay yours; new purchases are blocked.</p> : null}
          <ul aria-label="Corrected session dates">{review.preview.days.map((day) => <li key={day.date}>
            <strong>{day.date}</strong>: session {savedDuration(day.before_microseconds)} → {savedDuration(day.after_microseconds)}
            <p>Day total: {savedDuration(day.day_total_before_microseconds)} → {savedDuration(day.day_total_after_microseconds)} ·
              Streak goal: {day.qualified_before ? "Qualified" : "Below goal"} → {day.qualified_after ? "Qualified" : "Below goal"}</p>
          </li>)}</ul>
          <p className="muted">Dates use {review.preview.timezone}. Reports and streaks use these corrected intervals. Task completion and closed-week history stay as saved. Reverse through another reviewed correction; the audit and initial award remain.</p>
          <div className="atelier-stats-actions">
            <TintedButton tone="accent" type="button" className="atelier-stats-button atelier-stats-button-primary" disabled={busy} onClick={applyReviewed}>Apply correction</TintedButton>
            <TintedButton tone="surface" type="button" className="atelier-stats-button atelier-stats-button-secondary" disabled={busy} onClick={() => setReview(null)}>Back to editing</TintedButton>
          </div>
        </section> : null}
      </li>;
    })}</ul> : null}
    {toast && toastVisible ? createPortal(<div className="atelier-stats-toast" role="status">
      <p>Saved {toast.saved} for “{toast.title}”{toast.coins ? <span> · Coin adjustment: {toast.coins}</span> : null}</p>
      {toast.sessionId ? <button type="button" className="atelier-stats-toast-action" disabled={busy || Boolean(pending) || Boolean(selected)} onClick={undo}>Undo</button> : null}
    </div>, document.body) : null}
  </section>;
}
