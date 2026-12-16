import { useEffect, useState, type FormEvent } from "react";
import {
  ANSWER_QUESTION_MAX_LENGTH,
  ANSWER_TEXT_MAX_LENGTH,
  ApiError,
  createAnswer,
  deleteAnswer,
  listAnswers,
  updateAnswer,
  type SavedAnswer,
} from "./api";
import { ConnectionDialog } from "./ConnectionSetup";
import { SettingsButton as TintedButton } from "./SettingsRows";
import { formatTimestamp } from "./profileForm";

function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export function newestFirst(answers: SavedAnswer[]): SavedAnswer[] {
  return [...answers].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : a.id < b.id ? 1 : -1));
}

export function SavedAnswers({ visible }: { visible: boolean }) {
  const [answers, setAnswers] = useState<SavedAnswer[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ question?: string; answer?: string }>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editQuestion, setEditQuestion] = useState("");
  const [editAnswer, setEditAnswer] = useState("");
  const [editError, setEditError] = useState("");
  const [pendingDelete, setPendingDelete] = useState<SavedAnswer | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    setLoadError("");
    listAnswers(controller.signal).then((next) => {
      if (!controller.signal.aborted) setAnswers(newestFirst(next));
    }, (error) => {
      if (!controller.signal.aborted) setLoadError(messageOf(error, "Could not load saved answers."));
    });
    return () => controller.abort();
  }, [visible, attempt]);

  function validate(nextQuestion: string, nextAnswer: string): { question?: string; answer?: string } {
    const errors: { question?: string; answer?: string } = {};
    if (!nextQuestion.trim()) errors.question = "Enter a question.";
    else if (nextQuestion.length > ANSWER_QUESTION_MAX_LENGTH) errors.question = `Question is limited to ${ANSWER_QUESTION_MAX_LENGTH.toLocaleString()} characters.`;
    if (!nextAnswer.trim()) errors.answer = "Enter an answer.";
    else if (nextAnswer.length > ANSWER_TEXT_MAX_LENGTH) errors.answer = `Answer is limited to ${ANSWER_TEXT_MAX_LENGTH.toLocaleString()} characters.`;
    return errors;
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const errors = validate(question, answer);
    setFieldErrors(errors);
    if (errors.question || errors.answer || saving) return;
    setSaving(true);
    setFormError("");
    setStatus("");
    try {
      const created = await createAnswer(question, answer);
      setAnswers((current) => newestFirst([created, ...(current ?? [])]));
      setQuestion("");
      setAnswer("");
      setStatus("Answer saved.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        const key = error.field === "answer" ? "answer" : "question";
        setFieldErrors({ [key]: error.message });
      }
      setFormError(messageOf(error, "Could not save that answer. Your text is still here."));
    } finally {
      setSaving(false);
    }
  }

  function beginEdit(item: SavedAnswer) {
    setEditing(item.id);
    setEditQuestion(item.question);
    setEditAnswer(item.answer);
    setEditError("");
    setStatus("");
  }

  async function saveEdit(item: SavedAnswer) {
    const errors = validate(editQuestion, editAnswer);
    if (errors.question || errors.answer) {
      setEditError(errors.question ?? errors.answer ?? "");
      return;
    }
    setBusy(true);
    setEditError("");
    try {
      const updated = await updateAnswer(item.id, { question: editQuestion, answer: editAnswer });
      setAnswers((current) => newestFirst((current ?? []).map((entry) => entry.id === item.id ? updated : entry)));
      setEditing(null);
      setStatus("Answer updated.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        setAnswers((current) => (current ?? []).filter((entry) => entry.id !== item.id));
        setEditing(null);
        setStatus("");
        setFormError("That answer is no longer saved. The list has been refreshed.");
        return;
      }
      setEditError(messageOf(error, "Could not update that answer. Your edits are still here."));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setBusy(true);
    setDeleteError("");
    try {
      await deleteAnswer(pendingDelete.id);
      setAnswers((current) => (current ?? []).filter((entry) => entry.id !== pendingDelete.id));
      setPendingDelete(null);
      setStatus("Answer deleted.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        setAnswers((current) => (current ?? []).filter((entry) => entry.id !== pendingDelete.id));
        setPendingDelete(null);
        setFormError("That answer was already deleted.");
        return;
      }
      setDeleteError(messageOf(error, "Could not delete that answer."));
    } finally {
      setBusy(false);
    }
  }

  return <div className="profile-panel">
    <p className="profile-purpose">Answers you save here can be reused when the extension fills an application. They stay on this computer.</p>
    {status ? <p role="status" className="profile-hint">{status}</p> : null}
    {formError ? <p role="alert" className="profile-field-error">{formError}</p> : null}
    <form className="profile-form" onSubmit={(event) => void add(event)} noValidate>
      <div className="profile-card">
        <div className="profile-field">
          <label htmlFor="saved-answer-question">Question</label>
          <textarea id="saved-answer-question" value={question} maxLength={ANSWER_QUESTION_MAX_LENGTH}
            aria-invalid={fieldErrors.question ? true : undefined} aria-describedby={fieldErrors.question ? "saved-answer-question-error" : undefined}
            onChange={(event) => setQuestion(event.target.value)} />
          <p className="profile-count">{question.length.toLocaleString()} / {ANSWER_QUESTION_MAX_LENGTH.toLocaleString()}</p>
          {fieldErrors.question ? <p id="saved-answer-question-error" className="profile-field-error">{fieldErrors.question}</p> : null}
        </div>
        <div className="profile-field">
          <label htmlFor="saved-answer-answer">Answer</label>
          <textarea id="saved-answer-answer" value={answer} maxLength={ANSWER_TEXT_MAX_LENGTH}
            aria-invalid={fieldErrors.answer ? true : undefined} aria-describedby={fieldErrors.answer ? "saved-answer-answer-error" : undefined}
            onChange={(event) => setAnswer(event.target.value)} />
          <p className="profile-count">{answer.length.toLocaleString()} / {ANSWER_TEXT_MAX_LENGTH.toLocaleString()}</p>
          {fieldErrors.answer ? <p id="saved-answer-answer-error" className="profile-field-error">{fieldErrors.answer}</p> : null}
        </div>
        <div className="profile-actions">
          <TintedButton tone="accent" type="submit" disabled={saving}>{saving ? "Saving…" : "Save answer"}</TintedButton>
        </div>
      </div>
    </form>
    {loadError ? <div className="profile-callout profile-callout-error">
      <p role="alert">{loadError}</p>
      <div className="profile-actions"><TintedButton tone="surface" onClick={() => setAttempt((value) => value + 1)}>Retry</TintedButton></div>
    </div> : null}
    {answers && answers.length === 0 ? <p className="profile-purpose">No saved answers yet. Save a question and the reply you want to reuse.</p> : null}
    {answers && answers.length > 0 ? <ul className="profile-list" aria-label="Saved answers">
      {answers.map((item) => <li key={item.id} className="profile-answer">
        {editing === item.id ? <>
          <div className="profile-field">
            <label htmlFor={`edit-question-${item.id}`}>Question</label>
            <textarea id={`edit-question-${item.id}`} value={editQuestion} maxLength={ANSWER_QUESTION_MAX_LENGTH} onChange={(event) => setEditQuestion(event.target.value)} />
          </div>
          <div className="profile-field">
            <label htmlFor={`edit-answer-${item.id}`}>Answer</label>
            <textarea id={`edit-answer-${item.id}`} value={editAnswer} maxLength={ANSWER_TEXT_MAX_LENGTH} onChange={(event) => setEditAnswer(event.target.value)} />
          </div>
          {editError ? <p role="alert" className="profile-field-error">{editError}</p> : null}
          <div className="profile-actions">
            <TintedButton tone="ink" size="sm" disabled={busy} onClick={() => void saveEdit(item)}>{busy ? "Saving…" : "Save changes"}</TintedButton>
            <TintedButton tone="surface" size="sm" disabled={busy} onClick={() => setEditing(null)}>Cancel</TintedButton>
          </div>
        </> : <>
          <h4>{item.question}</h4>
          <p>{item.answer}</p>
          <p className="profile-hint">Saved {formatTimestamp(item.created_at)}</p>
          <div className="profile-actions">
            <TintedButton tone="surface" size="sm" onClick={() => beginEdit(item)}>Edit <span className="visually-hidden">{item.question}</span></TintedButton>
            <button type="button" className="profile-text-danger" onClick={() => { setDeleteError(""); setPendingDelete(item); }}>Delete <span className="visually-hidden">{item.question}</span></button>
          </div>
        </>}
      </li>)}
    </ul> : null}
    {answers === null && !loadError ? <p role="status">Loading saved answers…</p> : null}
    {pendingDelete ? <ConnectionDialog title="Delete this saved answer?" busy={busy} onDismiss={() => { if (!busy) setPendingDelete(null); }}>
      <p className="settings-dialog-lead">“{pendingDelete.question}” will no longer be reused by the extension. This cannot be undone.</p>
      {deleteError ? <p role="alert" className="error settings-callout">{deleteError}</p> : null}
      <div className="form-actions">
        <TintedButton tone="surface" autoFocus disabled={busy} onClick={() => setPendingDelete(null)}>Cancel</TintedButton>
        <button type="button" className="settings-danger" disabled={busy} onClick={() => void confirmDelete()}>{busy ? "Deleting…" : "Delete answer"}</button>
      </div>
    </ConnectionDialog> : null}
  </div>;
}
