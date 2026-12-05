import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import {
  ApiError, applyAssistantAction, askAssistant, getAssistantStatus, undoAssistantAction,
  type AssistantActionResult, type AssistantProposal, type AssistantReply, type AssistantSource, type AssistantStatus,
} from "./api";
import { savedDuration } from "./savedTime";
import "./atelier-assistant.css";

const labels: Record<string, string> = {
  get_day_plan: "Day plan", get_week_plan: "Week plan", search_tasks: "Task search", list_tasks: "Task list",
  get_task: "Task details", get_time_summary: "Saved time and completion",
};

const SUGGESTIONS = ["What should I focus on today?", "What's due this week?", "Which task keeps slipping?"];

function Source({ source }: { source: AssistantSource }) {
  const data = source.data;
  const items = (data.items ?? data.tasks ?? (data.task ? [data.task] : [])) as Record<string, unknown>[];
  return <details className="assistant-source" open>
    <summary>{labels[source.tool] ?? "Saved records"}</summary>
    {typeof data.active_microseconds === "number" ? <>
      <p><strong>All-time saved active time: {savedDuration(data.active_microseconds)}</strong></p>
      <p>{String(data.session_count)} saved sessions · {String(data.timezone)}</p>
      <p>Current leaf completion: {String((data.completion as Record<string, unknown>).completed)} of {String((data.completion as Record<string, unknown>).total)}</p>
      <ul>{(data.days as Record<string, unknown>[]).map((day) => <li key={String(day.date)}>{String(day.date)}: {savedDuration(day.active_microseconds as number)}</li>)}</ul>
      {data.days_truncated ? <p>Showing the latest 31 dates; the total includes all saved dates.</p> : null}
    </> : <>
      {source.tool === "list_tasks" ? <p>{String(data.status) === "any" ? "All" : String(data.status)[0].toUpperCase() + String(data.status).slice(1)} · {String(data.level).replace("_", " ")}</p> : null}
      {source.tool === "search_tasks" || source.tool === "list_tasks" ? <p>Search scope: {data.scope_project_name ? String(data.scope_project_name) : "All projects"}</p> : null}
      {data.start_date ? <p>{String(data.start_date)}{data.end_date !== data.start_date ? ` – ${String(data.end_date)}` : ""} · {String(data.timezone)} · {data.historical ? "Frozen history" : "Current plan"}</p> : null}
      {typeof data.unique_leaf_total === "number" ? <p>{String(data.completed_leaf_total)} of {data.unique_leaf_total} unique planned work items complete</p> : null}
      <ul>{items.map((item, index) => <li key={`${String(item.task_id ?? item.id)}-${index}`}>
        <strong>{String(item.title)}</strong>
        <p>{String(item.project_name ?? "")}{item.parent_title ? ` / ${String(item.parent_title)}` : ""}</p>
        <p>{item.completed ? "Complete" : "Incomplete"}{item.planned_date ? ` · Planned ${String(item.planned_date)}` : ""} · Due {item.deadline ? String(item.deadline) : "not set"}</p>
        {item.notes ? <p>{String(item.notes)}{item.notes_truncated ? " (excerpt)" : ""}</p> : null}
      </li>)}</ul>
      {!items.length ? <p>No matching planned work or tasks.</p> : null}
      {data.truncated || data.next_offset != null ? <p>More records exist. Narrow your question or ask for the next page.</p> : null}
      {typeof data.total === "number" ? <p>{data.total} matches · Showing {items.length} from offset {String(data.offset)}</p> : null}
    </>}
  </details>;
}

interface CardState {
  phase: "ready" | "applying" | "applied" | "undoing" | "undone" | "dismissed";
  error?: string;
  // Keys persist across retries so a lost response replays instead of repeating.
  applyKey?: string;
  undoKey?: string;
  result?: AssistantActionResult;
}

const READY: CardState = { phase: "ready" };

/** A proposed change shown as the answer's task card. Its state lives in the parent so
 *  switching chats can never reset an applied card back to Apply. */
function Proposal({ proposal, state, update, onChanged }: {
  proposal: AssistantProposal; state: CardState; update: (next: (current: CardState) => CardState) => void; onChanged?: () => void;
}) {
  const failure = (caught: unknown) => !(caught instanceof ApiError) ? "The request could not finish. Try again."
    : caught.status === undefined ? `${caught.message} Trying again safely repeats the same request; it is never applied twice.`
    : caught.message;

  async function apply() {
    const applyKey = state.applyKey ?? crypto.randomUUID();
    update((current) => ({ ...current, phase: "applying", applyKey, error: undefined }));
    try {
      const result = await applyAssistantAction(proposal, applyKey);
      update((current) => ({ ...current, phase: "applied", result }));
      onChanged?.();
    } catch (caught) {
      update((current) => ({ ...current, phase: "ready", error: failure(caught) }));
    }
  }

  async function undo() {
    if (!state.result) return;
    const result = state.result;
    const undoKey = state.undoKey ?? crypto.randomUUID();
    update((current) => ({ ...current, phase: "undoing", undoKey, error: undefined }));
    try {
      await undoAssistantAction(result.operation_id, undoKey);
      update((current) => ({ ...current, phase: "undone" }));
      onChanged?.();
    } catch (caught) {
      update((current) => ({ ...current, phase: "applied", error: failure(caught) }));
    }
  }

  const { phase } = state;
  const open = phase === "ready" || phase === "applying";
  const applied = phase === "applied" || phase === "undoing";
  return <article className={`assistant-proposal atelier-proposal atelier-proposal-${phase}`} aria-label={`Proposed change: ${proposal.summary}`}>
    <div className="assistant-proposal-row">
      <span className="assistant-proposal-tile" aria-hidden="true"><span className="icon icon-sparkle" /></span>
      <div className="assistant-proposal-text">
        <p className="assistant-proposal-title">{proposal.summary}</p>
        {open ? <p className="assistant-proposal-meta">Not applied. Review it, then choose Apply.{proposal.undoable ? "" : " Timer changes cannot be undone here; use Track afterward."}</p> : null}
        {applied ? <p className="assistant-proposal-meta" role="status">Applied.{state.result?.undoable ? "" : " Use Track to change this countdown."}</p> : null}
        {phase === "undone" ? <p className="assistant-proposal-meta" role="status">Undone. The earlier saved state was restored.</p> : null}
        {phase === "dismissed" ? <p className="assistant-proposal-meta">Dismissed. Nothing was changed.</p> : null}
      </div>
      {open ? <div className="assistant-proposal-actions">
        <button type="button" className="button-tertiary" disabled={phase === "applying"} onClick={() => update(() => ({ phase: "dismissed" }))}>Dismiss</button>
        <button type="button" className="button-primary" disabled={phase === "applying"} onClick={() => void apply()}>{phase === "applying" ? "Applying…" : "Apply"}</button>
      </div> : null}
      {applied && state.result?.undoable ? <div className="assistant-proposal-actions">
        <button type="button" className="button-secondary" disabled={phase === "undoing"} onClick={() => void undo()}>{phase === "undoing" ? "Undoing…" : "Undo"}</button>
      </div> : null}
    </div>
    {proposal.kind === "carry_over_week" ? <CarryList items={proposal.preview.items} /> : null}
    {state.error ? <p role="alert" className="error assistant-proposal-error">{state.error}</p> : null}
  </article>;
}

/** One question and its reply. Chats live only in this page; nothing here is saved. */
interface Turn { id: string; question: string; reply?: AssistantReply }
interface Chat { id: string; created: number; turns: Turn[]; pending: Record<string, unknown> | null; name?: string }
interface Flight { chatId: string; turnId: string; newChat: boolean }
const CHAT_NAME_MAX = 80;

const derivedTitle = (chat: Chat) => chat.turns[0]?.reply ? chat.turns[0].question : "New chat";
const chatTitle = (chat: Chat) => {
  const custom = chat.name?.trim();
  return custom ? custom : derivedTitle(chat);
};
const normalizeChatName = (value: string) => {
  const trimmed = value.trim().slice(0, CHAT_NAME_MAX);
  return trimmed || undefined;
};

const DAY = 86_400_000;
const monthGroup = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
function groupLabel(created: number, now: number) {
  const startOf = (time: number) => { const day = new Date(time); day.setHours(0, 0, 0, 0); return day.getTime(); };
  const days = Math.round((startOf(now) - startOf(created)) / DAY);
  if (days < 1) return "Today";
  if (days <= 7) return "Previous 7 days";
  if (days <= 30) return "Previous 30 days";
  return monthGroup.format(new Date(created));
}

function searchChats(chats: Chat[], query: string) {
  const needle = query.trim().toLowerCase();
  return chats.flatMap((chat) => {
    const title = chatTitle(chat);
    const texts = [title, derivedTitle(chat), ...chat.turns.flatMap((turn) => [turn.question, turn.reply?.answer ?? ""])];
    const hit = texts.find((text) => text.toLowerCase().includes(needle));
    if (hit === undefined) return [];
    const at = hit.toLowerCase().indexOf(needle);
    const start = Math.max(0, at - 32);
    const snippet = `${start > 0 ? "…" : ""}${hit.slice(start, at + needle.length + 48)}${at + needle.length + 48 < hit.length ? "…" : ""}`;
    return [{ chat, snippet: hit === title ? null : snippet }];
  });
}

function RenameField({ value, label, className, onChange, onCommit, onCancel }: {
  value: string; label: string; className?: string;
  onChange: (value: string) => void; onCommit: () => void; onCancel: () => void;
}) {
  return <input className={`assistant-chat-rename-field${className ? ` ${className}` : ""}`} value={value} maxLength={CHAT_NAME_MAX}
    aria-label={label} autoFocus onFocus={(event) => event.currentTarget.select()}
    onChange={(event) => onChange(event.target.value.slice(0, CHAT_NAME_MAX))}
    onBlur={onCommit}
    onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
      if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); onCommit(); }
    }} />;
}

function ChatRow({ chat, current, snippet, renaming, draft, onOpen, onBeginRename, onDraft, onCommit, onCancel }: {
  chat: Chat; current: boolean; snippet?: string | null; renaming: boolean; draft: string;
  onOpen: () => void; onBeginRename: () => void; onDraft: (value: string) => void; onCommit: () => void; onCancel: () => void;
}) {
  const title = renaming ? (draft || derivedTitle(chat)) : chatTitle(chat);
  if (renaming) {
    return <li>
      <div className="assistant-chat-item is-renaming">
        <RenameField value={draft} label={`Name for chat ${chatTitle(chat)}`} onChange={onDraft} onCommit={onCommit} onCancel={onCancel} />
      </div>
    </li>;
  }
  return <li>
    <div className={`assistant-chat-item${current ? " is-current" : ""}`}>
      <button type="button" className={`assistant-chat-row${snippet ? " assistant-chat-result" : ""}`} aria-current={current ? "true" : undefined} onClick={onOpen}>
        <span className="assistant-chat-title">{title}</span>
        {snippet ? <span className="assistant-chat-snippet">{snippet}</span> : null}
      </button>
      <button type="button" className="assistant-chat-rename assistant-rail-rename" data-rename-chat={chat.id}
        aria-label={`Rename chat ${title}`} title="Rename" onClick={onBeginRename}>
        <span className="icon icon-pencil" aria-hidden="true" />
      </button>
    </div>
  </li>;
}

/** First sentence as the answer's lead line, the rest as body text, when that reads naturally. */
function splitAnswer(answer: string): [string | null, string | null] {
  const text = answer.trim();
  const match = /^([^\n]{1,110}?[.!?])\s+([\s\S]+)$/.exec(text);
  if (match) return [match[1], match[2]];
  return text.length <= 110 && !text.includes("\n") ? [text, null] : [null, text];
}

const rangeDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
function weekRange(start: string) {
  const first = new Date(`${start}T00:00:00Z`);
  if (Number.isNaN(first.getTime())) return start;
  return `${rangeDay.format(first)} – ${rangeDay.format(new Date(first.getTime() + 6 * DAY))}`;
}

export function Assistant({ visible, projectId, date, projectName, onChanged, onOpenSettings }: {
  visible: boolean; projectId: string | null; date?: string; projectName?: string | null; onChanged?: () => void;
  onOpenSettings?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [statusError, setStatusError] = useState<{ message: string; code?: string } | null>(null);
  const [model, setModel] = useState("");
  const [prompt, setPrompt] = useState("");
  const [askError, setAskError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const [query, setQuery] = useState("");
  const [railOpen, setRailOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameSource, setRenameSource] = useState<"rail" | "heading">("rail");
  const request = useRef<AbortController | null>(null);
  const statusRequest = useRef<AbortController | null>(null);
  const flight = useRef<Flight | null>(null);
  const newChatButton = useRef<HTMLButtonElement | null>(null);
  const railToggle = useRef<HTMLButtonElement | null>(null);
  const lastTurn = useRef<HTMLDivElement | null>(null);
  const renameSession = useRef<{ id: string; draft: string; source: "rail" | "heading" } | null>(null);

  const active = chats.find((chat) => chat.id === activeId) ?? null;
  const pending = active?.pending ?? null;

  async function refresh() {
    statusRequest.current?.abort();
    const controller = new AbortController();
    statusRequest.current = controller;
    setLoading(true); setStatusError(null);
    try {
      const loaded = await getAssistantStatus(controller.signal);
      if (controller.signal.aborted) return;
      setStatus(loaded);
      setModel((current) => loaded.models.some((m) => m.name === current) ? current
        : loaded.models.find((m) => m.name === "qwen3:8b")?.name
          ?? loaded.models.find((m) => m.name === "qwen3:4b")?.name ?? "");
    } catch (caught) {
      if (!controller.signal.aborted) {
        setStatus(null);
        setStatusError(caught instanceof ApiError ? { message: caught.message, code: caught.code }
          : { message: "Could not reach the local assistant. Try again." });
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  /** Stops the question in flight. Its question goes back to the composer, unanswered. */
  function stop() {
    request.current?.abort();
    request.current = null;
    const current = flight.current;
    flight.current = null;
    if (current) {
      setChats((list) => list.flatMap((chat) => {
        if (chat.id !== current.chatId) return [chat];
        const turns = chat.turns.filter((turn) => turn.id !== current.turnId);
        return turns.length ? [{ ...chat, turns }] : [];
      }));
      if (current.newChat) setActiveId((id) => id === current.chatId ? null : id);
    }
    setBusy(false);
  }

  useEffect(() => {
    if (visible) void refresh();
    else { stop(); statusRequest.current?.abort(); setLoading(false); setRailOpen(false); }
  }, [visible]);

  useEffect(() => () => { request.current?.abort(); statusRequest.current?.abort(); }, []);

  useEffect(() => {
    if (!visible || !busy) return;
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) stop(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [visible, busy]);

  const turnCount = active?.turns.length ?? 0;
  useEffect(() => { lastTurn.current?.scrollIntoView?.({ block: "nearest" }); }, [turnCount, activeId]);

  async function send(text: string, options: { choice?: { slot: string; value: string }; label?: string; fromComposer?: boolean } = {}) {
    if (busy || !model) return;
    const turn: Turn = { id: crypto.randomUUID(), question: options.label ?? text };
    const chatId = active?.id ?? crypto.randomUUID();
    const carried = active?.pending ?? null;
    flight.current = { chatId, turnId: turn.id, newChat: !active };
    if (active) setChats((list) => list.map((chat) => chat.id === chatId ? { ...chat, turns: [...chat.turns, turn] } : chat));
    else {
      setChats((list) => [{ id: chatId, created: Date.now(), turns: [turn], pending: null }, ...list]);
      setActiveId(chatId);
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setAskError(null); setQuery("");
    try {
      const result = await askAssistant(model, text, { project_id: projectId, date: date ?? null }, controller.signal, { pending: carried, choice: options.choice });
      if (!controller.signal.aborted) {
        flight.current = null;
        // The service returns pending state only while a change still needs details.
        setChats((list) => list.map((chat) => chat.id !== chatId ? chat : {
          ...chat, pending: result.clarification?.pending ?? null,
          turns: chat.turns.map((item) => item.id === turn.id ? { ...item, reply: result } : item),
        }));
        if (options.fromComposer) setPrompt("");
      }
    } catch (caught) {
      if (!controller.signal.aborted) {
        stop();
        setAskError(caught instanceof ApiError ? caught.message : "The question could not finish. Your input is kept; try again.");
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const ready = Boolean(status && model && !loading);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (prompt.trim() && ready) void send(prompt.trim(), { fromComposer: true });
  }

  function composerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  function startOver() {
    setChats((list) => list.map((chat) => chat.id === activeId ? { ...chat, pending: null } : chat));
    setAskError(null);
  }

  function closeRail() {
    setRailOpen(false);
    if (railToggle.current?.offsetParent) railToggle.current.focus();
  }

  function openChat(id: string | null) {
    setActiveId(id);
    setAskError(null);
    setRailOpen(false);
  }

  function applyRename(id: string, draft: string) {
    const name = normalizeChatName(draft);
    setChats((list) => list.map((chat) => chat.id === id ? { ...chat, name } : chat));
  }

  function endRename(save: boolean) {
    const session = renameSession.current;
    if (!session) return;
    renameSession.current = null;
    if (save) applyRename(session.id, session.draft);
    setRenamingId(null);
    const selector = session.source === "heading"
      ? `.assistant-pane-head-rename[data-rename-chat="${session.id}"]`
      : `.assistant-rail-rename[data-rename-chat="${session.id}"]`;
    window.setTimeout(() => (document.querySelector(selector) as HTMLElement | null)?.focus(), 0);
  }

  function beginRename(chat: Chat, source: "rail" | "heading") {
    if (renameSession.current && renameSession.current.id !== chat.id) applyRename(renameSession.current.id, renameSession.current.draft);
    const draft = (renameSession.current?.id === chat.id ? renameSession.current.draft : chat.name) ?? derivedTitle(chat);
    renameSession.current = { id: chat.id, draft, source };
    setRenamingId(chat.id);
    setRenameSource(source);
    setRenameDraft(draft);
    setActiveId(chat.id);
    setAskError(null);
  }

  function updateRenameDraft(value: string) {
    const next = value.slice(0, CHAT_NAME_MAX);
    setRenameDraft(next);
    if (renameSession.current) renameSession.current.draft = next;
  }

  useEffect(() => { if (railOpen) newChatButton.current?.focus(); }, [railOpen]);

  const updateCard = (key: string) => (next: (current: CardState) => CardState) =>
    setCards((current) => ({ ...current, [key]: next(current[key] ?? READY) }));

  const projectLabel = projectName?.trim() ? projectName.trim() : projectId ? "selected project" : "all projects";
  const context = `Context: ${projectLabel} · ${date ? `plan for ${weekRange(date)}` : "this week's plan"}`;
  const offline = statusError?.code === "ollama_unavailable";
  const noModels = Boolean(status && !status.models.length);

  const now = Date.now();
  const groups: { label: string; chats: Chat[] }[] = [];
  for (const chat of chats) {
    const label = groupLabel(chat.created, now);
    const group = groups.find((item) => item.label === label);
    if (group) group.chats.push(chat); else groups.push({ label, chats: [chat] });
  }
  const results = query.trim() ? searchChats(chats, query) : null;

  const settingsLink = <a className="button-tertiary" href="#settings" onClick={onOpenSettings}>Open Settings</a>;

  return <section hidden={!visible} className={`assistant atelier-assistant${railOpen ? " is-rail-open" : ""}`} aria-label="Local assistant">
    <aside id="assistant-chats" className="assistant-rail" aria-label="Chats"
      onKeyDown={(event) => { if (event.key === "Escape" && railOpen) { event.preventDefault(); event.stopPropagation(); closeRail(); } }}>
      <div className="assistant-rail-top">
        <button type="button" ref={newChatButton} className="assistant-new-chat" onClick={() => openChat(null)}>
          <span className="icon icon-plus" aria-hidden="true" />New chat
        </button>
        <label className="assistant-search">
          <span className="icon icon-search" aria-hidden="true" />
          <input type="search" aria-label="Search chats" placeholder="Search chats" value={query} onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape" && query) { event.preventDefault(); event.stopPropagation(); setQuery(""); } }} />
        </label>
      </div>
      <div className="assistant-rail-list">
        {results ? <>
          {results.length ? <>
            <h3 className="assistant-rail-group">{results.length} {results.length === 1 ? "result" : "results"}</h3>
            <ul>{results.map(({ chat, snippet }) => <ChatRow key={chat.id} chat={chat} current={chat.id === activeId} snippet={snippet}
              renaming={renamingId === chat.id && renameSource === "rail"} draft={renameDraft}
              onOpen={() => openChat(chat.id)} onBeginRename={() => beginRename(chat, "rail")}
              onDraft={updateRenameDraft} onCommit={() => endRename(true)} onCancel={() => endRename(false)} />)}</ul>
          </> : <p className="assistant-rail-note">No chats match “{query.trim()}”. Search looks at chat titles and messages in this window.</p>}
        </> : chats.length ? groups.map((group) => <div key={group.label} className="assistant-rail-section">
          <h3 className="assistant-rail-group">{group.label}</h3>
          <ul>{group.chats.map((chat) => <ChatRow key={chat.id} chat={chat} current={chat.id === activeId}
            renaming={renamingId === chat.id && renameSource === "rail"} draft={renameDraft}
            onOpen={() => openChat(chat.id)} onBeginRename={() => beginRename(chat, "rail")}
            onDraft={updateRenameDraft} onCommit={() => endRename(true)} onCancel={() => endRename(false)} />)}</ul>
        </div>) : <p className="assistant-rail-note">Your chats will appear here.</p>}
      </div>
    </aside>
    <div className="assistant-scrim" aria-hidden="true" onClick={closeRail} />

    <div className="assistant-pane">
      <div className="assistant-column">
        <header className={`assistant-pane-head${active ? "" : " is-empty"}`}>
          <button type="button" ref={railToggle} className="icon-button assistant-rail-toggle" aria-controls="assistant-chats" aria-expanded={railOpen}
            aria-label={railOpen ? "Hide chats" : "Show chats"} title={railOpen ? "Hide chats" : "Show chats"} onClick={() => railOpen ? closeRail() : setRailOpen(true)}>
            <span className="icon icon-sidebar" aria-hidden="true" />
          </button>
          {active && renamingId === active.id && renameSource === "heading"
            ? <RenameField value={renameDraft} label={`Name for chat ${chatTitle(active)}`} onChange={updateRenameDraft}
              onCommit={() => endRename(true)} onCancel={() => endRename(false)} />
            : <>
              <h2 className={active ? undefined : "visually-hidden"}>{active ? (renamingId === active.id ? renameDraft : chatTitle(active)) : "New chat"}</h2>
              {active ? <button type="button" className="assistant-chat-rename assistant-pane-head-rename" data-rename-chat={active.id}
                aria-label={`Rename chat ${chatTitle(active)}`} title="Rename" onClick={() => beginRename(active, "heading")}>
                <span className="icon icon-pencil" aria-hidden="true" />
              </button> : null}
            </>}
        </header>
        <p className="assistant-context">{context}</p>

        {statusError || noModels ? <div className="assistant-banner" role="alert">
          <span className="icon icon-alert" aria-hidden="true" />
          <p>{noModels ? "No local models are installed. Add a tools-capable model in Ollama, then try again. BearPlans does not download models automatically." : statusError?.message}</p>
          <div className="assistant-banner-actions">
            {settingsLink}
            <button type="button" className="button-tertiary" disabled={loading} onClick={() => void refresh()}>Try again</button>
          </div>
        </div> : null}

        {active ? <div className="assistant-transcript" aria-live="polite">
          {active.turns.map((turn, index) => {
            const last = index === active.turns.length - 1;
            return <div key={turn.id} className="assistant-turn" ref={last ? lastTurn : undefined}>
              <div className="assistant-question"><p>{turn.question}</p></div>
              {turn.reply ? <Reply reply={turn.reply} turnId={turn.id} open={last && Boolean(active.pending)} busy={busy} cards={cards} updateCard={updateCard}
                onChanged={onChanged} onChoice={(slot, value, label) => void send("", { choice: { slot, value }, label })} />
                : <p className="assistant-thinking" role="status">Reading saved records… You can still use Plan, Track and Stats.</p>}
            </div>;
          })}
        </div> : statusError || noModels ? null : <div className="assistant-suggestions">
          <p>Ask about your plan, your deadlines or what to do next. For example:</p>
          <div className="assistant-pills">
            {SUGGESTIONS.map((text) => <button type="button" key={text} className="assistant-pill" disabled={!ready || busy} onClick={() => void send(text)}>{text}</button>)}
          </div>
        </div>}

        {askError ? <p role="alert" className="error assistant-ask-error">{askError}</p> : null}

        <div className="assistant-dock">
          {pending ? <p className="assistant-pending">A change is waiting for details. <button type="button" className="link" disabled={busy} onClick={startOver}>Start over</button></p> : null}
          <form onSubmit={(event) => void submit(event)} className={`assistant-form atelier-assistant-composer${busy ? " is-answering" : ""}`}>
            <label htmlFor="assistant-question" className="visually-hidden">Question</label>
            <textarea id="assistant-question" rows={1} maxLength={2000} disabled={busy} value={busy ? "" : prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={composerKey}
              placeholder={busy ? "Answering… press Esc to stop" : pending ? "Answer the question above, or ask something new." : "Ask about your work…"} />
            <p className="assistant-privacy">Sees your tasks, calendar events, goals and bCourses due dates. Nothing leaves this laptop.</p>
            <div className="assistant-composer-footer">
              {loading ? <p className="assistant-model" role="status"><span className="icon icon-check" aria-hidden="true" />Checking local models…</p>
                : status && status.models.length ? <p className="assistant-model">
                  <span className="icon icon-check" aria-hidden="true" />
                  <select aria-label="Local model" value={model} disabled={busy} onChange={(event) => setModel(event.target.value)}>
                    {!model ? <option value="">Choose a local model</option> : null}
                    {status.models.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
                  </select>
                  <span>· {busy ? "thinking on this laptop" : "runs on this laptop"}</span>
                </p>
                : <p className="assistant-model is-offline"><span className="icon icon-alert" aria-hidden="true" />{noModels ? "Local model isn’t installed" : offline ? "Local model isn’t running" : "Local assistant unavailable"}</p>}
              {busy ? <button type="button" className="assistant-send is-stop" aria-label="Stop answering" title="Stop answering" onClick={stop}>
                <span className="icon icon-close" aria-hidden="true" />
              </button> : <button type="submit" className="assistant-send" aria-label="Ask" title="Ask" disabled={!ready || !prompt.trim()}>
                <span className="icon icon-arrow-up" aria-hidden="true" />
              </button>}
            </div>
          </form>
          <p className="assistant-footnote">Answers come from the model on this laptop. Your plans never leave it. Chats stay in this window until you reload, and each question is answered on its own.</p>
        </div>
      </div>
    </div>
  </section>;
}

function Reply({ reply, turnId, open, busy, cards, updateCard, onChanged, onChoice }: {
  reply: AssistantReply; turnId: string; open: boolean; busy: boolean; cards: Record<string, CardState>;
  updateCard: (key: string) => (next: (current: CardState) => CardState) => void; onChanged?: () => void;
  onChoice: (slot: string, value: string, label: string) => void;
}) {
  const [lead, body] = reply.kind !== "clarify" ? splitAnswer(reply.answer) : [null, null];
  const questions = reply.clarification?.questions ?? [];
  return <div className="assistant-reply">
    {lead || body ? <div className="assistant-answer">
      {lead ? <p className="assistant-answer-lead">{lead}</p> : null}
      {body ? <p className="assistant-answer-body">{body}</p> : null}
    </div> : null}
    {questions.length ? open ? <div className="assistant-clarify" aria-label="Details needed">
      <h3>Details needed</h3>
      <ul>{questions.map((question) => <li key={question}>{question}</li>)}</ul>
      {Object.entries(reply.clarification?.choices ?? {}).map(([slot, options]) => <div key={slot} className="assistant-pills assistant-choices">
        {options.map((option) => <button type="button" className="assistant-pill" key={option.value} disabled={busy} onClick={() => onChoice(slot, option.value, option.label)}>{option.label}</button>)}
      </div>)}
    </div> : <div className="assistant-answer"><p className="assistant-answer-body">{questions.join(" ")}</p></div> : null}
    {reply.proposals?.map((proposal, index) => {
      const key = `${turnId}:${index}`;
      return <Proposal key={key} proposal={proposal} state={cards[key] ?? READY} update={updateCard(key)} onChanged={onChanged} />;
    })}
    {!reply.kind || reply.kind === "answer" ? reply.sources.length ? <details className="assistant-sources">
      <summary><span className="icon icon-chevron" aria-hidden="true" />Sources used · {reply.sources.length}</summary>
      <p className="assistant-sources-note">These values come directly from BearPlans. Check them when a model's wording is unclear.</p>
      {reply.sources.map((source, index) => <Source key={index} source={source} />)}
    </details> : <div className="assistant-sources-none">
      <p className="assistant-sources-label">Sources · none matched</p>
      <p>No saved records were read for this reply.</p>
    </div> : null}
    <p className="assistant-meta">{reply.model} · {reply.elapsed_seconds} s · {reply.proposals?.length ? "Changes wait for Apply" : "Read only"}{reply.route ? ` · ${reply.route.agents.join(" → ")}` : ""}</p>
  </div>;
}

type CarryItem = { task_id: string; title: string; project_name: string; parent_title: string | null; planned_date: string; deadline: string | null };
const carryDay = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const showCarryDay = (value: string) => carryDay.format(new Date(`${value}T00:00:00Z`));

/** Each carried task, its new same-weekday date and its unchanged deadline. */
function CarryList({ items }: { items: unknown }) {
  if (!Array.isArray(items)) return null;
  return <ul className="assistant-carry" aria-label="Tasks to carry over">{(items as CarryItem[]).map((item) => <li key={item.task_id}>
    <span>{item.title}</span>
    <span className="muted">{[item.project_name, item.parent_title].filter(Boolean).join(" / ")}</span>
    <span>→ {showCarryDay(item.planned_date)}{item.deadline ? ` · due ${showCarryDay(item.deadline)} (unchanged)` : ""}</span>
  </li>)}</ul>;
}
