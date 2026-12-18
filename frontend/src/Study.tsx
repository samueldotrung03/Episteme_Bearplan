import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ApiError, createStudyCard, getStudyQueue, listStudyCards, revealStudyAnswer, reviewStudyCard, updateStudyCard,
  type StudyCard, type StudyCardDraft, type StudyCardPatch, type StudyQueue, type StudyRating, type StudyReviewDraft,
} from "./api";
import { TintedButton } from "./TintedButton";
import "./study.css";

type Operation =
  | { kind: "create"; body: StudyCardDraft }
  | { kind: "edit"; id: string; body: StudyCardDraft & Pick<StudyCardPatch, "expected_revision"> }
  | { kind: "archive"; id: string; body: Pick<StudyCardPatch, "expected_revision" | "operation_id"> & {archived: boolean} }
  | { kind: "review"; id: string; body: StudyReviewDraft };
type Mode = "review" | "library";
const RECOVERY_KEY = "bearplans.study.pending.v1";
const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown, limit: number): v is string => typeof v === "string" && v.length <= limit && !!v.trim();
const isRating = (v: unknown): v is StudyRating => v === "again" || v === "hard" || v === "good" || v === "easy";
// Per-window recovery only. Parse at most the escaped maximum card payload, and replay only known fields.
function recoveredOperation(): Operation | null {
  try {
    const raw = sessionStorage.getItem(RECOVERY_KEY);
    if (!raw || raw.length > 32_000) return null;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || !isRecord(value.body)) return null;
    const {kind, id} = value;
    const {operation_id, expected_revision, front, back, archived, rating} = value.body;
    if (typeof operation_id !== "string" || !UUID_PATTERN.test(operation_id)) return null;
    if (kind === "create") return isText(front, 1000) && isText(back, 4000) ? {kind, body: {front, back, operation_id}} : null;
    if (!isText(id, 100) || typeof expected_revision !== "number" || !Number.isSafeInteger(expected_revision) || expected_revision < 1) return null;
    if (kind === "edit" && isText(front, 1000) && isText(back, 4000)) return {kind, id, body: {front, back, expected_revision, operation_id}};
    if (kind === "archive" && typeof archived === "boolean") return {kind, id, body: {archived, expected_revision, operation_id}};
    if (kind === "review" && isRating(rating)) return {kind, id, body: {rating, expected_revision, operation_id}};
    return null;
  } catch { return null; }
}
function forgetOperation() { try { sessionStorage.removeItem(RECOVERY_KEY); } catch { /* Rechecking an old receipt is safe. */ } }

const RATINGS: { value: StudyRating; label: string; hint: string }[] = [
  { value: "again", label: "Again", hint: "I did not recall it" },
  { value: "hard", label: "Hard", hint: "I recalled it with difficulty" },
  { value: "good", label: "Good", hint: "I recalled it" },
  { value: "easy", label: "Easy", hint: "I recalled it effortlessly" },
];
const message = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Please try again.";
const dateLabel = (date: string) => new Date(date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Manual cards only. Mounted across app navigation to retain drafts and uncertain receipts. */
export function Study({ visible }: { visible: boolean }) {
  const [recovery] = useState(recoveredOperation);
  const [mode, setMode] = useState<Mode>(recovery && recovery.kind !== "review" ? "library" : "review");
  const [queue, setQueue] = useState<StudyQueue | null>(null);
  const [cards, setCards] = useState<StudyCard[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState(recovery ? "An earlier save has not been confirmed. Retry the same request to check its receipt without creating a duplicate." : "");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Operation | null>(recovery);
  const [answer, setAnswer] = useState<{card_id: string; revision: number; back: string} | null>(null);
  const [staleReview, setStaleReview] = useState(false);
  const [front, setFront] = useState(recovery && "front" in recovery.body ? recovery.body.front ?? "" : "");
  const [back, setBack] = useState(recovery && "back" in recovery.body ? recovery.body.back ?? "" : "");
  const [editing, setEditing] = useState<Pick<StudyCard, "id" | "front" | "back" | "revision"> | null>(
    recovery?.kind === "edit" ? {id: recovery.id, front: recovery.body.front, back: recovery.body.back, revision: recovery.body.expected_revision} : null,
  );
  const [editConflict, setEditConflict] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const promptRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLTextAreaElement>(null);
  const answerRef = useRef<HTMLHeadingElement>(null);
  const libraryHeadingRef = useRef<HTMLHeadingElement>(null);
  const listEpoch = useRef(0);
  const actionLock = useRef(false);
  const mounted = useRef(true);
  const focusNext = useRef(false);
  const focusForm = useRef(false);
  const current = queue?.cards[0];
  const locked = busy || pending !== null;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; listEpoch.current += 1; }; }, []);
  async function refresh(target: Mode, focus = false) {
    const epoch = ++listEpoch.current;
    setLoading(true); setLoadError("");
    try {
      if (target === "review") {
        const result = await getStudyQueue();
        if (!mounted.current || epoch !== listEpoch.current) return;
        setQueue(result); setAnswer(null); setStaleReview(false); focusNext.current = focus;
      } else {
        const result = await listStudyCards();
        if (!mounted.current || epoch !== listEpoch.current) return;
        setCards(result);
      }
    } catch (error) {
      if (mounted.current && epoch === listEpoch.current) setLoadError(message(error));
    } finally {
      if (mounted.current && epoch === listEpoch.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (visible && !actionLock.current && !pending) void refresh(mode);
    // A mutation receipt owns its own refresh; don't fetch repeatedly when pending state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, mode]);
  useEffect(() => {
    if (visible && !loading && focusNext.current) {
      promptRef.current?.focus(); focusNext.current = false;
    }
  }, [visible, loading, current?.id]);
  useEffect(() => {
    if (visible && !locked && focusForm.current) {
      formRef.current?.focus(); focusForm.current = false;
    }
  }, [visible, locked]);
  useEffect(() => {
    // The desktop bar moves focus and navigates on each arrow. Keep its focused link
    // so the next arrow still works; phone More's own link disappears on navigation.
    if (visible && !document.activeElement?.matches('.main-navigation-track a[href="#study"]')) {
      headingRef.current?.focus({preventScroll: true});
    }
  }, [visible]);
  useEffect(() => { if (answer && visible) answerRef.current?.focus(); }, [answer, visible]);

  function resetForm() { setEditing(null); setFront(""); setBack(""); setEditConflict(false); }
  async function perform(operation: Operation) {
    if (actionLock.current) return;
    try { sessionStorage.setItem(RECOVERY_KEY, JSON.stringify(operation)); }
    catch { setActionError("The app cannot keep a recovery receipt in this window. Nothing was sent. Enable session storage before saving."); return; }
    actionLock.current = true; setBusy(true); setPending(operation); setActionError(""); setNotice("");
    // Invalidate pre-existing reads before a write so old responses cannot undo the receipt.
    listEpoch.current += 1; setLoading(false);
    try {
      let saved: StudyCard;
      if (operation.kind === "review") {
        const result = await reviewStudyCard(operation.id, operation.body);
        saved = result.card;
        setNotice(`Review saved. Next review: ${dateLabel(result.review.next_due_at)}.`);
        setAnswer(null);
        setQueue(old => old ? { ...old, cards: old.cards.filter(card => card.id !== operation.id), total_due: Math.max(0, old.total_due - 1) } : old);
      } else {
        saved = operation.kind === "create" ? await createStudyCard(operation.body) : await updateStudyCard(operation.id, operation.body);
        if (operation.kind !== "archive") resetForm();
        setNotice(operation.kind === "create" ? "Card created. It is ready to review." : operation.kind === "edit" ? "Card updated." : saved.archived ? "Card archived. Its review history is kept." : "Card restored.");
      }
      if (!mounted.current) return;
      setCards(old => old ? [saved, ...old.filter(card => card.id !== saved.id)] : old);
      forgetOperation(); setPending(null);
      // A failed refresh is not a failed save. The successful receipt remains visible.
      await refresh(operation.kind === "review" ? "review" : "library", operation.kind === "review");
      if (operation.kind === "create" || operation.kind === "edit") focusForm.current = true;
      if (operation.kind === "archive" && visible) libraryHeadingRef.current?.focus();
    } catch (error) {
      if (!mounted.current) return;
      const definite = error instanceof ApiError && error.status !== undefined && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;
      if (definite) {
        forgetOperation(); setPending(null);
        const conflict = error.status === 409;
        if (conflict && operation.kind === "edit") setEditConflict(true);
        if (conflict && operation.kind === "review") { setStaleReview(true); setAnswer(null); }
        setActionError(conflict ? "This card changed elsewhere. Nothing was overwritten. Refresh the saved version before continuing." : message(error));
      } else {
        // Retain the exact UUID and payload. The service may already have committed this operation.
        setActionError("The save could not be confirmed. Retry the same request to check its receipt without creating a duplicate. This window keeps the request for recovery after a reload. Resolve it before closing the window.");
      }
    } finally {
      actionLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function save(event: FormEvent) {
    event.preventDefault();
    if (locked || editConflict) return;
    const cleanFront = front.trim(), cleanBack = back.trim();
    if (!cleanFront || !cleanBack) { setActionError("Add both a question and an answer."); return; }
    if (cleanFront.length > 1000 || cleanBack.length > 4000) { setActionError("Use at most 1,000 characters for the question and 4,000 for the answer."); return; }
    const operation_id = crypto.randomUUID();
    void perform(editing ? { kind: "edit", id: editing.id, body: { front: cleanFront, back: cleanBack, expected_revision: editing.revision, operation_id } } : { kind: "create", body: { front: cleanFront, back: cleanBack, operation_id } });
  }
  async function reveal() {
    if (!current || locked || loading || staleReview || actionLock.current) return;
    actionLock.current = true; setBusy(true); setActionError(""); setNotice("");
    try {
      const result = await revealStudyAnswer(current.id, current.revision);
      if (mounted.current && result.card_id === current.id && result.revision === current.revision) setAnswer(result);
    } catch (error) {
      if (mounted.current) {
        setActionError(message(error));
        if (error instanceof ApiError && [404, 409].includes(error.status ?? 0)) setStaleReview(true);
      }
    } finally { actionLock.current = false; if (mounted.current) setBusy(false); }
  }
  async function reloadEdit() {
    if (!editing || locked) return;
    setBusy(true); setActionError("");
    try {
      const latest = await listStudyCards();
      const card = latest.find(item => item.id === editing.id);
      if (!card) { setActionError("This card is no longer available. Your draft is still here."); return; }
      setCards(latest); setEditing(card); setFront(card.front); setBack(card.back); setEditConflict(false);
      setNotice("Loaded the saved version. Review it before making changes."); focusForm.current = true;
    } catch (error) { setActionError(message(error)); }
    finally { setBusy(false); }
  }
  function startEditing(card: StudyCard) {
    if (front !== (editing?.front ?? "") || back !== (editing?.back ?? "")) {
      setActionError("Your current draft has unsaved changes. Save or clear it before opening another card.");
      formRef.current?.focus(); return;
    }
    setEditing(card); setFront(card.front); setBack(card.back); setEditConflict(false); setActionError(""); setNotice(""); formRef.current?.focus();
  }
  function changeMode(next: Mode) { if (!locked) { setMode(next); setActionError(""); setNotice(""); } }
  const libraryCards = (cards ?? []).filter(card => (showArchived || !card.archived) && `${card.front}\n${card.back}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const revealed = !!current && answer?.card_id === current.id && answer.revision === current.revision;

  return <section hidden={!visible} className="study-screen" aria-labelledby="study-heading">
    <header className="screen-head study-head">
      <div><h2 id="study-heading" ref={headingRef} tabIndex={-1}>Study</h2><p className="study-subtitle">A little recall, at the right time.</p></div>
      <div className="study-mode" role="group" aria-label="Study view">
        <TintedButton tone={mode === "review" ? "accent" : "surface"} aria-pressed={mode === "review"} disabled={locked} onClick={() => changeMode("review")}>Review</TintedButton>
        <TintedButton tone={mode === "library" ? "accent" : "surface"} aria-pressed={mode === "library"} disabled={locked} onClick={() => changeMode("library")}>Cards</TintedButton>
      </div>
    </header>
    <p className="study-local-note">Manual cards, saved in this app. No AI generation or external account is used.</p>
    <div role="status" aria-live="polite" className="study-status">{notice}</div>
    {actionError && <div role="alert" className="study-error"><p>{actionError}</p>
      {pending && !busy && <TintedButton onClick={() => void perform(pending)}>Retry same save</TintedButton>}
      {staleReview && !locked && <button onClick={() => { setActionError(""); void refresh("review", true); }}>Refresh due cards</button>}
    </div>}
    {loadError && <div role="alert" className="study-error"><p>{loadError}</p><button disabled={locked} onClick={() => void refresh(mode)}>Retry loading {mode === "review" ? "due cards" : "cards"}</button></div>}
    {mode === "review" ? <div className="study-review" aria-busy={loading || busy}>
      <div className="study-toolbar"><h3>Due now{queue ? ` · ${queue.total_due}` : ""}</h3><button disabled={locked || loading} onClick={() => { setActionError(""); void refresh("review"); }}>Refresh</button></div>
      {loading ? <p role="status">Loading due cards…</p> : current ? <article className="study-recall" aria-label="Current study card">
        <p className="study-eyebrow">Recall before you reveal</p>
        <h4 ref={promptRef} tabIndex={-1} className="study-card-text">{current.front}</h4>
        {!revealed ? <TintedButton disabled={locked || staleReview} onClick={() => void reveal()}>{busy ? "Revealing…" : "Reveal answer"}</TintedButton> : <>
          <div className="study-answer"><h5 ref={answerRef} tabIndex={-1}>Answer</h5><p className="study-card-text">{answer.back}</p></div>
          <fieldset className="study-ratings" disabled={locked || staleReview}><legend>How well did you recall it?</legend>
            {RATINGS.map(rating => <button key={rating.value} aria-label={`${rating.label}: ${rating.hint}`} onClick={() => void perform({kind: "review", id: current.id, body: {expected_revision: current.revision, operation_id: crypto.randomUUID(), rating: rating.value}})}><strong>{rating.label}</strong><span>{rating.hint}</span></button>)}
          </fieldset>
          <p className="study-caption">Your rating schedules the next review. It does not change your tasks, focus time, or rewards.</p>
        </>}
      </article> : queue && !loadError ? <div className="study-empty"><h4 ref={promptRef} tabIndex={-1}>All caught up for now</h4><p>Add a card, or come back when more are due.</p><TintedButton onClick={() => changeMode("library")}>Manage cards</TintedButton></div> : null}
      {queue && queue.total_due > queue.cards.length && <p className="study-caption">Showing up to 100 due cards at a time. More will load as you review.</p>}
    </div> : <div className="study-library">
      <form onSubmit={save} className="study-editor" aria-labelledby="study-editor-heading">
        <h3 id="study-editor-heading">{editing ? "Edit card" : "New card"}</h3>
        <p className="study-caption study-recovery-note">This window keeps the text from an unconfirmed save so you can safely retry after a reload.</p>
        <label htmlFor="study-front">Question <span className="study-caption">Up to 1,000 characters</span></label>
        <textarea ref={formRef} id="study-front" value={front} maxLength={1000} required rows={3} disabled={locked} onChange={event => setFront(event.target.value)} />
        <label htmlFor="study-back">Answer <span className="study-caption">Up to 4,000 characters</span></label>
        <textarea id="study-back" value={back} maxLength={4000} required rows={5} disabled={locked} onChange={event => setBack(event.target.value)} />
        {editConflict && <div className="study-error"><p>Your draft is preserved above. Loading the saved card will replace this draft. Copy any text you want to keep first.</p><button type="button" disabled={locked} onClick={() => void reloadEdit()}>Replace draft with saved card</button></div>}
        <div className="study-actions"><TintedButton type="submit" disabled={locked || editConflict}>{busy && pending?.kind !== "archive" ? "Saving…" : editing ? "Save changes" : "Create card"}</TintedButton>
          {(editing || front || back) && <button type="button" disabled={locked} onClick={() => { resetForm(); setActionError(""); setNotice("Draft cleared."); formRef.current?.focus(); }}>{editing ? "Cancel edit" : "Clear draft"}</button>}
        </div>
      </form>
      <div className="study-card-library" aria-busy={loading}>
        <div className="study-toolbar"><h3 ref={libraryHeadingRef} tabIndex={-1}>Saved cards{cards ? ` · ${cards.filter(card => !card.archived).length} active` : ""}</h3><button disabled={locked || loading} onClick={() => void refresh("library")}>Refresh</button></div>
        <label className="study-search">Find a card<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <label className="study-archived"><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)} />Show archived cards</label>
        {loading ? <p role="status">Loading cards…</p> : cards && libraryCards.length === 0 && <p>{query || showArchived || cards.length ? "No cards match this view." : "No cards yet. Start with one question you want to remember."}</p>}
        <ul className="study-card-list">{libraryCards.map(card => <li key={card.id}>
          <div><h4 className="study-card-text">{card.front}</h4><p className="study-caption">{card.archived ? "Archived" : `Next review: ${dateLabel(card.due_at)}`}</p></div>
          <div className="study-actions"><button aria-label={`Edit card: ${card.front}`} disabled={locked} onClick={() => startEditing(card)}>Edit</button>
            <button aria-label={`${card.archived ? "Restore" : "Archive"} card: ${card.front}`} disabled={locked} onClick={() => void perform({kind: "archive", id: card.id, body: {expected_revision: card.revision, operation_id: crypto.randomUUID(), archived: !card.archived}})}>{card.archived ? "Restore" : "Archive"}</button></div>
        </li>)}</ul>
      </div>
    </div>}
  </section>;
}
