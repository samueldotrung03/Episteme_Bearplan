import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { GlassButton } from "@/components/liquid-glass";
import type { ScreenState } from "../App";
import { SUGGESTIONS, type Proposal, type Question, type Turn } from "../assistant";

type Props = {
  state: ScreenState;
  turns: Turn[];
  /** The local model chosen in Settings, named under each answer. */
  model: string;
  busy: boolean;
  /** A proposal whose Apply failed, by id, with what to say. */
  errors: Record<string, string>;
  onAsk: (text: string, choice?: { value: string; label: string }) => void;
  onStop: () => void;
  onApply: (proposal: Proposal) => void;
  onUndo: (proposal: Proposal) => void;
  onDismiss: (proposal: Proposal) => void;
  onNewChat: () => void;
  onRetry: () => void;
};

export function Assistant({ state, turns, model, busy, errors, onAsk, onStop, onApply, onUndo, onDismiss, onNewChat, onRetry }: Props) {
  const [prompt, setPrompt] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const last = turns[turns.length - 1];
  const pending = last?.reply?.question && !last.reply.question.answered ? last.reply.question : null;
  const ready = state === "sample" || state === "empty";

  // Keep the newest answer in view.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [turns.length, last?.reply]);
  // When an answer arrives, the question box is ready for the next one.
  useEffect(() => {
    if (!busy) input.current?.focus({ preventScroll: true });
  }, [busy]);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const text = prompt.trim();
    if (!text || busy || !ready) return;
    onAsk(text);
    setPrompt("");
  }

  function key(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
    if (event.key === "Escape" && busy) onStop();
  }

  return (
    <>
      <div className="screen-head">
        <div>
          <h1 tabIndex={-1}>Assistant</h1>
          <p className="sub">Answers come from your plan. Changes wait for you to apply them.</p>
        </div>
        <div className="head-controls">
          <GlassButton material="tinted" className="bg-lapis-pale text-lapis" disabled={!turns.length || busy} onClick={onNewChat}>
            New Chat
          </GlassButton>
        </div>
      </div>

      <section className="panel ask-panel" aria-label="Chat">
        {state === "loading" ? (
          <p className="ask-thinking" role="status" aria-busy="true">
            Getting the assistant ready…
          </p>
        ) : state === "error" ? (
          <div className="error-line" role="alert">
            <span>The assistant can’t read your plan right now. Your saved work is safe.</span>
            <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={onRetry}>
              Retry
            </GlassButton>
          </div>
        ) : turns.length ? (
          <div className="ask-transcript" aria-live="polite">
            {turns.map((turn) => (
              <div key={turn.id} className="ask-turn">
                <p className="ask-question">{turn.question}</p>
                {turn.reply ? (
                  <div className="ask-reply">
                    {turn.reply.lines.map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                    {turn.reply.list ? (
                      <ul className="ask-list">
                        {turn.reply.list.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    ) : null}
                    {turn.reply.question ? <Choices question={turn.reply.question} busy={busy} onPick={(choice) => onAsk("", choice)} /> : null}
                    {turn.reply.proposals?.map((proposal) => (
                      <ProposalCard key={proposal.id} proposal={proposal} error={errors[proposal.id]} onApply={onApply} onUndo={onUndo} onDismiss={onDismiss} />
                    ))}
                    <p className="ask-meta">{model} · {turn.reply.proposals?.length ? "Changes wait for Apply" : "Read only"}</p>
                  </div>
                ) : (
                  <p className="ask-thinking" role="status">
                    Reading your plan…
                  </p>
                )}
              </div>
            ))}
            <div ref={end} />
          </div>
        ) : (
          <div className="ask-start">
            <p>Ask about your plan, your deadlines or what to do next. For example:</p>
            <div className="ask-pills">
              {SUGGESTIONS.map((text) => (
                <GlassButton key={text} material="tinted" className="bg-lapis-pale text-lapis" disabled={!ready} onClick={() => onAsk(text)}>
                  {text}
                </GlassButton>
              ))}
            </div>
          </div>
        )}
      </section>

      <form className="ask-form" onSubmit={submit}>
        <label htmlFor="ask-input" className="sr-only">
          Question
        </label>
        <textarea
          id="ask-input"
          ref={input}
          rows={1}
          maxLength={2000}
          value={busy ? "" : prompt}
          disabled={busy || !ready}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={key}
          placeholder={busy ? "Answering… press Esc to stop" : pending ? "Choose an answer above, or ask something new" : "Ask about your work…"}
        />
        {busy ? (
          <GlassButton type="button" material="tinted" className="bg-lapis-pale text-lapis" onClick={onStop}>
            Stop
          </GlassButton>
        ) : (
          <GlassButton type="submit" material="tinted" className="bg-lapis text-white" disabled={!prompt.trim() || !ready}>
            Ask
          </GlassButton>
        )}
      </form>
    </>
  );
}

function Choices({ question, busy, onPick }: { question: Question; busy: boolean; onPick: (choice: { value: string; label: string }) => void }) {
  if (question.answered) return null;
  return (
    <div className="ask-choices" role="group" aria-label={question.text}>
      {question.choices.map((choice) => (
        <GlassButton key={choice.value} material="tinted" className="bg-lapis-pale text-lapis" disabled={busy} onClick={() => onPick(choice)}>
          {choice.label}
        </GlassButton>
      ))}
    </div>
  );
}

const STATUS: Record<Proposal["state"], string> = {
  open: "Not applied yet. Review it, then choose Apply.",
  applied: "Applied.",
  undone: "Undone. Your plan is back as it was.",
  dismissed: "Dismissed. Nothing was changed.",
};

function ProposalCard({ proposal, error, onApply, onUndo, onDismiss }: { proposal: Proposal; error?: string; onApply: (p: Proposal) => void; onUndo: (p: Proposal) => void; onDismiss: (p: Proposal) => void }) {
  const { state, kind } = proposal;
  const status = state === "applied" && kind === "start" ? "Applied. The timer is running in Track." : STATUS[state];
  return (
    <article className={`ask-proposal is-${state}`} aria-label={`Proposed change: ${proposal.summary}`}>
      <div className="ask-proposal-text">
        <p className="ask-proposal-title">{proposal.summary}</p>
        <p className="ask-proposal-meta" role={state === "open" ? undefined : "status"}>
          {status}
        </p>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {state === "open" ? (
        <div className="ask-proposal-actions">
          <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={() => onDismiss(proposal)}>
            Dismiss
          </GlassButton>
          <GlassButton material="tinted" className="bg-lapis text-white" onClick={() => onApply(proposal)}>
            Apply
          </GlassButton>
        </div>
      ) : state === "applied" && kind !== "start" ? (
        <div className="ask-proposal-actions">
          <GlassButton material="tinted" className="bg-lapis-pale text-lapis" onClick={() => onUndo(proposal)}>
            Undo
          </GlassButton>
        </div>
      ) : null}
    </article>
  );
}
