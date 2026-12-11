import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Search01Icon } from "@hugeicons/core-free-icons";
import { GlassButton } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import type { ScreenState } from "../App";
import { SUGGESTIONS, chatGroup, chatTitle, searchChats, type Chat, type Proposal, type Question, type Turn } from "../assistant";

type Props = {
  state: ScreenState;
  turns: Turn[];
  chats: Chat[];
  /** The open chat; null is a new chat. */
  chatId: string | null;
  onOpenChat: (id: string) => void;
  onRename: (id: string, title: string) => void;
  /** The local model chosen in Settings, named under each answer. */
  model: string;
  /** A frontier model in use, for example “Claude through Claude Code”; null when answers stay on this laptop. */
  via: string | null;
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

export function Assistant({ state, turns, chats, chatId, onOpenChat, onRename, model, via, busy, errors, onAsk, onStop, onApply, onUndo, onDismiss, onNewChat, onRetry }: Props) {
  const [prompt, setPrompt] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const last = turns[turns.length - 1];
  const pending = last?.reply?.question && !last.reply.question.answered ? last.reply.question : null;
  const ready = state === "sample" || state === "empty";
  const active = chats.find((chat) => chat.id === chatId) ?? null;
  const [query, setQuery] = useState("");
  // On narrow screens the chat list folds away behind Chats.
  const [railOpen, setRailOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const renameRef = useRef<HTMLInputElement>(null);

  function open(id: string | null) {
    if (id) onOpenChat(id);
    else onNewChat();
    setRailOpen(false);
    setRenaming(null);
    window.setTimeout(() => input.current?.focus({ preventScroll: true }), 50);
  }

  function beginRename() {
    if (!active) return;
    setRenaming(chatTitle(active));
    window.setTimeout(() => renameRef.current?.select(), 30);
  }

  function endRename(save: boolean) {
    if (save && active && renaming !== null) onRename(active.id, renaming.trim());
    setRenaming(null);
    window.setTimeout(() => document.querySelector<HTMLElement>(".ask-rename")?.focus(), 30);
  }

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
          <p className="sub">{via ? `${via} answers from your plan. Changes wait for you to apply them.` : "Answers come from your plan. Changes wait for you to apply them."}</p>
        </div>
        <div className="head-controls">
          <GlassButton material="tinted" className="ask-rail-toggle bg-lapis-pale text-lapis" aria-expanded={railOpen} aria-controls="ask-chats" onClick={() => setRailOpen((now) => !now)}>
            {railOpen ? "Hide Chats" : "Chats"}
          </GlassButton>
        </div>
      </div>

      <div className="ask-layout">
      <aside id="ask-chats" className={`panel ask-rail${railOpen ? " is-open" : ""}`} aria-label="Chats">
        <GlassButton material="tinted" className="bg-lapis-pale text-lapis w-full" disabled={!active} onClick={() => open(null)}>
          New Chat
        </GlassButton>
        <GlassInput
          type="search"
          size="sm"
          className="w-full"
          aria-label="Search chats"
          placeholder="Search chats"
          clearLabel="Clear search"
          start={<HugeiconsIcon icon={Search01Icon} />}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && query) {
              event.preventDefault();
              setQuery("");
            }
          }}
        />
        <ChatList chats={chats} query={query} current={chatId} onOpen={open} />
      </aside>
      <div className="ask-main">
      <section className="panel ask-panel" aria-label="Chat">
        {active && state !== "loading" && state !== "error" ? (
          <div className="ask-chat-head">
            {renaming !== null ? (
              <GlassInput
                ref={renameRef}
                size="sm"
                className="ask-rename-field"
                aria-label="Chat name"
                maxLength={80}
                value={renaming}
                onChange={(event) => setRenaming(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") endRename(true);
                  if (event.key === "Escape") {
                    event.preventDefault();
                    endRename(false);
                  }
                }}
                onBlur={() => endRename(true)}
              />
            ) : (
              <>
                <h2>{chatTitle(active)}</h2>
                <button type="button" className="text-link ask-rename" onClick={beginRename}>
                  Rename
                </button>
              </>
            )}
          </div>
        ) : null}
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
                {turn.reply ? null : <Receipt />}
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
                    <p className="ask-meta">
                      {turn.reply.model ?? model} ·{" "}
                      {!turn.reply.proposals?.length ? "Read only" : turn.reply.proposals.every((p) => p.past) ? "Suggested a change" : "Changes wait for Apply"}
                    </p>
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
      </div>
      </div>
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
  const ended = kind === "stop" || proposal.summary.endsWith("and end its focus session");
  const status =
    proposal.past ??
    (state === "applied" && kind === "start"
      ? "Applied. Your focus session is running in the bar at the top."
      : state === "applied" && ended
        ? `Applied. The focus session ended early, and its time is saved in Stats.`
        : state === "undone" && proposal.undoNote
          ? proposal.undoNote
          : state === "undone" && ended
            ? "Undone. The task is open again; its focus session stays saved."
          : STATUS[state]);
  return (
    <article data-proposal={proposal.id} className={`ask-proposal is-${state}`} aria-label={`Proposed change: ${proposal.summary}`}>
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
      {proposal.past ? null : state === "open" ? (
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

function ChatList({ chats, query, current, onOpen }: { chats: Chat[]; query: string; current: string | null; onOpen: (id: string) => void }) {
  if (query.trim()) {
    const results = searchChats(chats, query);
    if (!results.length) return <p className="muted ask-rail-note">No chats match “{query.trim()}”.</p>;
    return (
      <div className="ask-rail-list">
        <h3 role="status">
          {results.length} {results.length === 1 ? "result" : "results"}
        </h3>
        <ul>
          {results.map(({ chat, snippet }) => (
            <li key={chat.id}>
              <ChatRow chat={chat} current={chat.id === current} snippet={snippet} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (!chats.length) return <p className="muted ask-rail-note">Your chats will appear here.</p>;
  const groups: { label: string; chats: Chat[] }[] = [];
  for (const chat of chats) {
    const label = chatGroup(chat);
    const group = groups.find((item) => item.label === label);
    if (group) group.chats.push(chat);
    else groups.push({ label, chats: [chat] });
  }
  return (
    <div className="ask-rail-list">
      {groups.map((group) => (
        <section key={group.label} aria-label={group.label}>
          <h3>{group.label}</h3>
          <ul>
            {group.chats.map((chat) => (
              <li key={chat.id}>
                <ChatRow chat={chat} current={chat.id === current} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ChatRow({ chat, current, snippet, onOpen }: { chat: Chat; current: boolean; snippet?: string | null; onOpen: (id: string) => void }) {
  return (
    <button type="button" className="ask-chat-row" aria-current={current ? "page" : undefined} onClick={() => onOpen(chat.id)}>
      <span className="ask-chat-title">{chatTitle(chat)}</span>
      {snippet ? <span className="ask-chat-snippet">{snippet}</span> : null}
    </button>
  );
}

/**
 * Under the question that's waiting: “Sent” as it goes, then “Seen” once the model has picked it up.
 * It goes away when the reply arrives, as in a messaging app.
 */
function Receipt() {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSeen(true), 250);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <p className={`ask-receipt${seen ? " is-seen" : ""}`} aria-hidden="true">
      {seen ? "Seen" : "Sent"}
    </p>
  );
}
