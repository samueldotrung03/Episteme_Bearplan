import { useEffect, useRef, useState } from "react";
import { ApiError, getStudyQueue, revealStudyAnswer, reviewStudyCard, type StudyQueue, type StudyRating } from "./api";
import { RATINGS } from "./Study";
import { TintedButton } from "./TintedButton";
import "./study.css";

const message = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Please try again.";

/** Due Study cards, one at a time, inside a chat reply. A rating is the user's own decision, so it saves at once. */
export function AssistantQuiz() {
  const [queue, setQueue] = useState<StudyQueue | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  // A rating whose result never arrived. Only that same rating, with the same ID, may be sent again.
  const [unconfirmed, setUnconfirmed] = useState<{ rating: StudyRating; id: string } | null>(null);
  const mounted = useRef(true);
  const lock = useRef(false);
  const focusNext = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const answer = useRef<HTMLHeadingElement>(null);
  const section = useRef<HTMLElement>(null);
  const card = queue?.cards[0];

  async function run(work: () => Promise<void>, failed: (caught: unknown) => void = () => undefined) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try { await work(); }
    catch (caught) { if (mounted.current) { setError(message(caught)); failed(caught); } }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  const load = () => run(async () => {
    const loaded = await getStudyQueue();
    if (mounted.current) { setQueue(loaded); setBack(null); setUnconfirmed(null); }
  });
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (back !== null) answer.current?.focus(); }, [back]);
  useEffect(() => { if (focusNext.current) { focusNext.current = false; heading.current?.focus(); } }, [queue]);

  // Cards and answers arrive after the chat has scrolled to its end; keep their buttons in view.
  useEffect(() => { if (queue) section.current?.scrollIntoView?.({ block: "nearest" }); }, [queue, back]);

  // The card changed or is gone: its answer and rating no longer apply.
  const stale = (caught: unknown) => { if (caught instanceof ApiError && [404, 409].includes(caught.status ?? 0)) { setQueue(null); setBack(null); setUnconfirmed(null); } };
  const reveal = () => card && run(async () => {
    const shown = await revealStudyAnswer(card.id, card.revision);
    if (mounted.current) { setNotice(""); setBack(shown.back); }
  }, stale);
  const rate = (rating: StudyRating) => {
    if (!card) return;
    const id = unconfirmed?.id ?? crypto.randomUUID();
    void run(async () => {
      const saved = await reviewStudyCard(card.id, { expected_revision: card.revision, operation_id: id, rating });
      if (!mounted.current) return;
      setNotice(`Saved. You'll see that card again ${new Date(saved.review.next_due_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.`);
      setBack(null); setUnconfirmed(null); focusNext.current = true;
      setQueue((old) => old && { ...old, cards: old.cards.slice(1), total_due: Math.max(0, old.total_due - 1) });
      const next = await getStudyQueue();
      if (mounted.current) setQueue(next);
    }, (caught) => {
      const status = caught instanceof ApiError ? caught.status : undefined;
      if (status === undefined || status >= 500 || status === 408) setUnconfirmed((old) => old ?? { rating, id });
      stale(caught);
    });
  };

  return <section ref={section} className="ask-quiz" aria-label="Study quiz" aria-busy={busy}>
    {notice ? <p role="status" className="ask-proposal-meta">{notice}</p> : null}
    {card ? <>
      <p className="ask-proposal-meta">{queue.total_due} {queue.total_due === 1 ? "card" : "cards"} left</p>
      <h3 ref={heading} tabIndex={-1} className="study-card-text">{card.front}</h3>
      {back === null ? <TintedButton tone="surface" disabled={busy} onClick={() => void reveal()}>{busy ? "Loading…" : "Reveal answer"}</TintedButton> : <>
        <div className="study-answer"><h4 ref={answer} tabIndex={-1}>Answer</h4><p className="study-card-text">{back}</p></div>
        <fieldset className="study-ratings" disabled={busy}><legend>How well did you recall it?</legend>
          {RATINGS.map(({ value, label, hint }) => <button key={value} type="button" aria-label={`${label}: ${hint}`}
            disabled={Boolean(unconfirmed && unconfirmed.rating !== value)} onClick={() => rate(value)}><strong>{label}</strong><span>{hint}</span></button>)}
        </fieldset>
      </>}
    </> : queue ? <h3 ref={heading} tabIndex={-1}>All caught up for now</h3> : !error ? <p role="status">Loading due cards…</p> : null}
    {error ? <div role="alert" className="error-line"><p>{unconfirmed ? "That rating could not be confirmed. Choose it again to check; it is never saved twice." : error}</p>
      {!queue ? <TintedButton tone="surface" disabled={busy} onClick={() => void load()}>Load due cards</TintedButton> : null}</div> : null}
  </section>;
}
