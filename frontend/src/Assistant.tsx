import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import {
  ApiError, applyAssistantAction, askAssistant, getAssistantStatus, undoAssistantAction,
  type AssistantActionResult, type AssistantExchange, type AssistantFocus, type AssistantListedChange, type AssistantProposal, type AssistantReply, type AssistantSource, type AssistantStatus, type AssistantTurn,
} from "./api";
import { OpenTasks } from "./OpenTasks";
import { actionPresentation, afterwards, changeTitle, failureText, isUncertainFailure, undoneText, UNDO_UNVERIFIED, type AppliedAssistantAction } from "./assistantActionPresentation";
import { AssistantPlanCard, isPlanOpen, PLAN_READY, type PlanCardState } from "./AssistantPlanCard";
import { AssistantQuiz } from "./AssistantQuiz";
import { savedDuration } from "./savedTime";
import "./atelier-ask-screen.css";
import { GlassButton } from "@/components/liquid-glass";
import { GLASS_ACCENT, GLASS_ACCENT_PALE, GLASS_SURFACE } from "./glassTheme";
import { TintedButton } from "./TintedButton";
import { GlassInput } from "@/components/liquid-glass/glass-input";

const labels: Record<string, string> = {
  get_day_plan: "Day plan", get_week_plan: "Week plan", search_tasks: "Task search", list_tasks: "Task list",
  get_task: "Task details", get_time_summary: "Saved time and completion",
  get_study_due_summary: "Study review queue", get_timer: "Track", list_inbox: "Inbox", list_projects: "Projects", find_study_cards: "Study cards",
};

const SUGGESTIONS = [
  { label: "What should I focus on today?" },
  { label: "What's due this week?" },
  { label: "Study reviews and today's plan", prompt: "What's due in Study and how does it fit into today's plan?" },
];

/** The records a source lists; saved time and the Study queue are totals and list none. */
const sourceRecords = ({ data }: AssistantSource) => (data.lines ?? data.items ?? data.tasks ?? (data.task ? [data.task] : [])) as Record<string, unknown>[];

/** Saved time and the Study queue are totals, so having no records does not make them empty. */
const isEmptySource = (source: AssistantSource) => source.tool !== "get_study_due_summary"
  && typeof source.data.active_microseconds !== "number" && !sourceRecords(source).length;

/** Sources with nothing in them are left out beside one that has something. */
function usefulSources(sources: AssistantSource[]) {
  const filled = sources.filter((source) => !isEmptySource(source));
  return filled.length ? filled : sources;
}

function sourcesLabel(sources: AssistantSource[]) {
  const used = new Set(sources.flatMap((source) => sourceRecords(source).map((item) => String(item.task_id ?? item.id)))).size;
  return used ? `${used} ${used === 1 ? "record" : "records"} used` : `Sources used · ${sources.length}`;
}

function Source({ source }: { source: AssistantSource }) {
  const data = source.data;
  // Keep the timestamp's own offset, including a repeated hour after DST.
  const studyTime = typeof data.next_due_today === "string" ? data.next_due_today.slice(11) : "";
  const studyOffset = studyTime.match(/[+-].*$/)?.[0];
  const items = sourceRecords(source);
  return <details className="ask-source" open>
    <summary>{labels[source.tool] ?? "Saved records"}</summary>
    {source.tool === "get_study_due_summary" ? <>
      <p><strong>{String(data.due_now)} due now · {String(data.due_later_today)} more due later today</strong></p>
      <p>{String(data.today)} · {String(data.timezone)}</p>
      {studyOffset ? <p>Next later review: {studyTime.slice(0, 5)} (UTC{studyOffset})</p> : null}
    </> : Array.isArray(data.lines) ? <>
      {items.length ? <ul>{items.map((item) => <li key={String(item.id)}><strong>{String(item.title)}</strong><p>{String(item.detail)}</p></li>)}</ul> : <p>{String(data.empty)}</p>}
    </> : typeof data.active_microseconds === "number" ? <>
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
  uncertain?: boolean;
  undoUncertain?: boolean;
  // Keys persist across retries so a lost response replays instead of repeating.
  applyKey?: string;
  undoKey?: string;
  result?: AssistantActionResult;
  /** Rows of a list the person unticked. */
  left?: number[];
  /** What Apply sent. A retry sends exactly this, because the server refuses the same key with other content. */
  sent?: AssistantProposal;
  /** A later reply took this card's place. It matters only while the card is open; see `cardPhase`. */
  replaced?: boolean;
}

const READY: CardState = { phase: "ready" };

/** A replaced card closes, unless its change was saved, is being saved or may have been saved. */
const cardPhase = (state: CardState) => state.replaced && state.phase === "ready" && !state.uncertain ? "replaced" : state.phase;

/** The rows of a list card; null for a card with one change. */
function listedChanges(proposal: AssistantProposal): AssistantListedChange[] | null {
  if (proposal.kind !== "change_list") return null;
  return Array.isArray(proposal.arguments.changes) ? proposal.arguments.changes as AssistantListedChange[] : [];
}

/** Bring the newly focused completion status into view. The transcript scrolls inside its own
 * panel; the page itself scrolls only when the window is shorter than the screen's least height. */
function keepCompletionReceiptVisible(receipt: HTMLParagraphElement) {
  const box = receipt.getBoundingClientRect();
  const transcript = receipt.closest<HTMLElement>(".ask-transcript");
  if (document.activeElement !== receipt || !box.height || !transcript) return;
  // Leave room for the focus outline without snapping content already in view.
  const hidden = Math.max(0, Math.ceil(box.bottom + 8 - transcript.getBoundingClientRect().bottom));
  if (hidden) transcript.scrollTop += hidden;
  const below = Math.ceil(box.bottom + 8 - hidden - (window.visualViewport?.height ?? window.innerHeight));
  if (below > 0) window.scrollBy({ top: below, behavior: "instant" });
}

/** Show the end of the newest turn, unless that would hide its start: then show the start. */
function showTurn(turn: HTMLElement | null) {
  const transcript = turn?.closest<HTMLElement>(".ask-transcript");
  if (!turn || !transcript) return;
  const frame = transcript.getBoundingClientRect();
  const box = turn.getBoundingClientRect();
  transcript.scrollTop += Math.min(box.top - frame.top, Math.max(0, box.bottom - frame.bottom));
}

/** Called when Apply is pressed; the returned function receives the saved result. */
type ApplyStarted = (proposal: AssistantProposal) => (result: AssistantActionResult) => void;

/** A proposed change shown as the answer's task card. Its state lives in the parent so
 *  switching chats can never reset an applied card back to Apply. */
function Proposal({ proposal, state, update, onStart, onNewProject, onApplying, onChanged, onPendingChanged }: {
  proposal: AssistantProposal; state: CardState; update: (next: (current: CardState) => CardState) => void; /** Sends a message; absent while one can't be sent. */ onStart?: (text: string) => void; onNewProject?: () => void; onApplying: ApplyStarted; onChanged?: (action?: AppliedAssistantAction) => void; onPendingChanged?: (operationId: string, proposal: AssistantProposal | null) => void;
}) {
  const card = useRef<HTMLElement>(null);
  const outcome = useRef<HTMLParagraphElement>(null);
  const inFlight = useRef(false);
  const restoreFocus = useRef(false);
  const { alternative, ...first } = proposal;
  // Until one of two choices is pressed the card asks; after that it is about the one that was sent.
  const asking = Boolean(alternative && !state.sent);
  const shown = alternative && state.sent ? state.sent : proposal;
  const presentation = actionPresentation(shown);
  const changes = listedChanges(proposal);
  const ticked = changes?.filter((_, index) => !state.left?.includes(index)) ?? null;
  useEffect(() => {
    if (!restoreFocus.current || state.phase === "applying" || state.phase === "undoing") return;
    // Don't pull focus back if the person moved elsewhere while waiting.
    if (document.activeElement === document.body || card.current?.contains(document.activeElement)) {
      const receipt = outcome.current;
      (receipt ?? card.current)?.focus({ preventScroll: true });
      if (receipt && state.phase === "applied" && shown.kind === "complete_task"
        && shown.arguments.complete === true) keepCompletionReceiptVisible(receipt);
    }
    restoreFocus.current = false;
  }, [state.phase]);

  async function apply(choice: AssistantProposal = first) {
    if (inFlight.current || state.phase !== "ready" || ticked?.length === 0) return;
    inFlight.current = true;
    restoreFocus.current = true;
    const rect = card.current?.getBoundingClientRect();
    const origin = rect ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : undefined;
    const applyKey = state.applyKey ?? crypto.randomUUID();
    const sent = state.sent ?? (ticked ? { ...proposal, arguments: { ...proposal.arguments, changes: ticked } } : choice);
    onPendingChanged?.(applyKey, sent);
    const applied = onApplying(sent);
    update((current) => ({ ...current, phase: "applying", applyKey, sent, error: undefined }));
    try {
      const result = await applyAssistantAction(sent, applyKey);
      if (result.operation_id !== applyKey || result.kind !== sent.kind) {
        throw new Error("Unmatched action receipt");
      }
      update((current) => ({ ...current, phase: "applied", result, uncertain: false }));
      applied(result);
      onChanged?.({ proposal: sent, result, origin });
      onPendingChanged?.(applyKey, null);
    } catch (caught) {
      const uncertain = Boolean(state.uncertain || isUncertainFailure(caught));
      if (!uncertain) onPendingChanged?.(applyKey, null);
      // A clear refusal saved nothing, so a list's rows or the other choice can be sent as a new request.
      update((current) => ({ ...current, phase: "ready", uncertain, error: failureText(caught), ...((ticked || alternative) && !uncertain ? { applyKey: undefined, sent: undefined } : {}) }));
    } finally { inFlight.current = false; }
  }

  async function undo() {
    if (!state.result || inFlight.current) return;
    inFlight.current = true;
    restoreFocus.current = true;
    const result = state.result;
    const undoKey = state.undoKey ?? crypto.randomUUID();
    update((current) => ({ ...current, phase: "undoing", undoKey, error: undefined }));
    try {
      await undoAssistantAction(result.operation_id, undoKey);
      update((current) => ({ ...current, phase: "undone", undoUncertain: false }));
      onChanged?.();
    } catch (caught) {
      update((current) => ({ ...current, phase: "applied", undoUncertain: current.undoUncertain || isUncertainFailure(caught), error: failureText(caught) }));
    } finally { inFlight.current = false; }
  }

  const phase = cardPhase(state);
  const open = phase === "ready" || phase === "applying";
  const applied = phase === "applied" || phase === "undoing";
  const finished = (alternative?.preview.task as { title?: string } | undefined)?.title;
  const title = asking && open && finished ? `Did you finish "${finished}"?` : changeTitle(shown);
  // The rows that were saved, or all of them once the card closed without saving.
  const settled = state.result?.changes?.map((change) => change.summary) ?? (listedChanges(state.sent ?? proposal) ?? []).map(changeTitle);
  const reopened = proposal.kind === "complete_task" && proposal.arguments.complete === false && phase === "applied"
    ? state.result?.task?.title ?? (proposal.preview.task as { title?: string } | undefined)?.title : undefined;
  const nextProject = shown.kind === "finish_project" && phase === "applied" ? onNewProject : undefined;
  return <article ref={card} tabIndex={-1} className={`ask-proposal is-${phase}`} aria-label={`Proposed change: ${title}`}>
    <div className="ask-proposal-row">
      <span className="ask-proposal-tile" aria-hidden="true"><span className="icon icon-sparkle" /></span>
      <div className="ask-proposal-text">
        {changes ? <h3 className="ask-proposal-title">{open ? "Review these changes" : applied ? state.result?.summary ?? title : title}</h3>
          : <p className="ask-proposal-title">{title}</p>}
        {open ? <p className="ask-proposal-meta">{state.uncertain ? "Save result unverified. Retry this same action to check it. Cancel cannot undo a submitted request."
          : asking ? "Not applied yet. Mark complete finishes the task; Stop & save keeps it open. Both stop the countdown and save your time."
          : phase === "applying" ? `${presentation.pending} Waiting for BearPlans to confirm.`
          : ["Not applied yet", presentation.detail].filter(Boolean).join(". ")}{asking || shown.undoable ? "" : `${!state.uncertain && phase === "ready" && !presentation.detail ? "." : ""} ${afterwards(shown.kind).before}`}</p> : null}
        {applied ? <p ref={outcome} tabIndex={-1} className="ask-proposal-meta" role="status">{state.undoUncertain ? UNDO_UNVERIFIED : presentation.saved}{state.result?.undoable ? "" : ` ${afterwards(shown.kind).after}`}</p> : null}
        {phase === "undone" ? <p ref={outcome} tabIndex={-1} className="ask-proposal-meta" role="status">{undoneText(shown)}</p> : null}
        {phase === "dismissed" ? <p ref={outcome} tabIndex={-1} className="ask-proposal-meta" role="status">Cancelled. Nothing was changed.</p> : null}
        {phase === "replaced" ? <p className="ask-proposal-meta" role="status">Closed by your next message. Nothing was changed.</p> : null}
      </div>
      {open ? <div className={`ask-proposal-actions${asking ? " is-choice" : ""}`}>
        <TintedButton tone="surface" disabled={phase === "applying" || state.uncertain} onClick={() => { restoreFocus.current = true; update(() => ({ phase: "dismissed" })); }}>Cancel</TintedButton>
        {asking ? <TintedButton tone="surface" onClick={() => void apply()}>{presentation.confirm}</TintedButton> : null}
        <GlassButton material="tinted" className={GLASS_ACCENT} disabled={phase === "applying" || ticked?.length === 0} onClick={() => void apply(asking ? alternative : undefined)}>{phase === "applying" ? presentation.pending : asking && alternative ? actionPresentation(alternative).confirm : presentation.confirm}</GlassButton>
      </div> : null}
      {applied && (state.result?.undoable || (reopened && onStart) || nextProject) ? <div className="ask-proposal-actions">
        {state.result?.undoable ? <TintedButton tone="surface" disabled={phase === "undoing"} onClick={() => void undo()}>{phase === "undoing" ? "Undoing…" : "Undo"}</TintedButton> : null}
        {reopened && onStart ? <GlassButton material="tinted" className={`${GLASS_ACCENT_PALE} ask-long-button`} onClick={() => onStart(`Start ${reopened}`)}>{`Start ${reopened}`}</GlassButton> : null}
        {nextProject ? <GlassButton material="tinted" className={GLASS_ACCENT_PALE} onClick={nextProject}>Start a new project</GlassButton> : null}
      </div> : null}
    </div>
    {changes && open ? <div role="group" aria-label="Changes to save" className="ask-changes">
      {changes.map((change, index) => <label key={index}>
        <input type="checkbox" checked={!state.left?.includes(index)} disabled={Boolean(state.applyKey)} onChange={(event) => {
          const keep = event.currentTarget.checked;
          update((current) => current.applyKey ? current : { ...current, left: keep ? current.left?.filter((item) => item !== index) : [...current.left ?? [], index] });
        }} />
        <span>{changeTitle(change)}</span>
      </label>)}
      <p className="ask-proposal-meta" role="status">{ticked?.length} of {changes.length} selected</p>
    </div> : null}
    {changes && !open ? <ul className="ask-changes-saved" aria-label={applied ? "Saved changes" : "Changes in this list"}>{settled.map((summary, index) => <li key={index}>{summary}</li>)}</ul> : null}
    {proposal.kind === "carry_over_week" ? <CarryList items={proposal.preview.items} /> : null}
    {proposal.kind === "finish_project" && open ? <OpenTasks items={proposal.preview.items} /> : null}
    {state.error && phase !== "replaced" ? <p role="alert" className="error-line ask-proposal-error">{state.error}</p> : null}
  </article>;
}

/** One question and its reply. Chats live only in this page; nothing here is saved. */
interface Turn { id: string; question: string; reply?: AssistantReply }
interface Chat { id: string; created: number; turns: Turn[]; pending: Record<string, unknown> | null; recent: string[]; focus?: AssistantFocus | null; name?: string;
  /** Turns before this one are no longer sent back: Start over was pressed. */ since?: number }
interface Flight { chatId: string; turnId: string; newChat: boolean }
const CHAT_NAME_MAX = 80;
const HISTORY_MAX = 6;
const QUESTION_MAX = 2000;
const ANSWER_MAX = 4000;

/** Cut by whole characters, so an emoji is never split. */
const cut = (text: string, most: number) => text.length <= most ? text : [...text].slice(0, most).join("");

const cardKey = (turnId: string, index: number) => `${turnId}:${index}`;

/** The turns still in play, which are the answered ones since Start over. */
const currentTurns = (chat: Chat | null) => (chat?.turns.slice(chat.since ?? 0) ?? []).filter((turn) => turn.reply);

function chatHistory(chat: Chat | null): AssistantExchange[] {
  return currentTurns(chat).filter((turn) => turn.question.trim()).slice(-HISTORY_MAX)
    .map((turn) => ({ question: cut(turn.question, QUESTION_MAX), answer: cut(turn.reply!.answer, ANSWER_MAX) }));
}

/** The last reply's request, only while its card could still be applied for the first time or after a clear refusal. */
function openDraft(chat: Chat | null, cards: Record<string, CardState>): Record<string, unknown> | null {
  const turn = currentTurns(chat).at(-1);
  if (!turn?.reply?.draft || !turn.reply.proposals?.length) return null;
  const open = turn.reply.proposals.every((_, index) => {
    const state = cards[cardKey(turn.id, index)] ?? READY;
    return cardPhase(state) === "ready" && !state.uncertain;
  });
  return open ? turn.reply.draft : null;
}

/** The plan in the last reply, only while it could still be applied for the first time. */
function openPlan(chat: Chat | null, plans: Record<string, PlanCardState>): { turnId: string; card: string } | null {
  const turn = currentTurns(chat).at(-1);
  const card = turn?.reply?.card;
  return turn && card && isPlanOpen(plans[turn.id] ?? PLAN_READY) ? { turnId: turn.id, card: card.id } : null;
}

/** The goal whose question is the last reply, so a typed message can answer it. */
function askedGoal(chat: Chat | null): { run: string } | null {
  const reply = currentTurns(chat).at(-1)?.reply;
  return reply?.goal?.asks && reply.choices?.length ? { run: reply.goal.run } : null;
}

/** The one task an applied card changed. Week and countdown controls name none, so "it" keeps its meaning. */
function appliedTask(proposal: AssistantProposal, result: AssistantActionResult): string | undefined {
  if (proposal.kind === "create_task" || proposal.kind === "inbox_task") return result.task?.id;
  if (proposal.kind === "change_list") {
    const ids = new Set(result.changes?.map((change) => change.task?.id));
    return ids.size === 1 ? [...ids][0] : undefined;
  }
  return typeof proposal.arguments.task_id === "string" ? proposal.arguments.task_id : undefined;
}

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
  return <input className={`ask-chat-rename-field${className ? ` ${className}` : ""}`} value={value} maxLength={CHAT_NAME_MAX}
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
      <div className="ask-chat-item is-renaming">
        <RenameField value={draft} label={`Name for chat ${chatTitle(chat)}`} onChange={onDraft} onCommit={onCommit} onCancel={onCancel} />
      </div>
    </li>;
  }
  return <li>
    <div className={`ask-chat-item has-row-reveal${current ? " is-current" : ""}`}>
      <button type="button" className={`ask-chat-row${snippet ? " ask-chat-result" : ""}`} aria-current={current ? "true" : undefined} onClick={onOpen}>
        <span className="ask-chat-title">{title}</span>
        {snippet ? <span className="ask-chat-snippet">{snippet}</span> : null}
      </button>
      <button type="button" className="ask-chat-rename ask-rail-rename row-reveal" data-rename-chat={chat.id}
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

const PROJECT_CARDS = ["create_project", "finish_project", "reopen_project"];
const REVIEW_LINE = "Review it, then choose Apply. Nothing has changed yet.";

/** The answer beside a project card without what the card itself says, so a name already taken or a part left out stays readable. */
function besideCard(answer: string, proposals: AssistantProposal[]): string {
  return proposals.reduce((text, { summary }) => text.replace(`Ready to apply: ${summary}.`, () => ""), answer).replace(REVIEW_LINE, () => "").trim();
}

/** A plan's answer without its "Ready to review" sentence. The pattern is only for a reply that does not name the sentence. */
function withoutReady(answer: string, ready?: string): string {
  if (!ready) return answer.replace(/^Ready to review:[^.\n]*\.\s*/, "");
  return answer.startsWith(ready) ? answer.slice(ready.length) : answer;
}

export function Assistant({ visible, projectId, date, today, trackingTaskId, onChanged, onPendingChanged, onNewProject, onOpenSettings }: {
  visible: boolean; projectId: string | null; date?: string; /** The service's today, YYYY-MM-DD; `date` is the shown week's first day. */ today?: string | null; trackingTaskId?: string | null; projectName?: string | null; onChanged?: (action?: AppliedAssistantAction) => void; onPendingChanged?: (operationId: string, proposal: AssistantProposal | null) => void;
  /** Opens the Add project form on Projects. */
  onNewProject?: () => void;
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
  /** Goal cards by turn ID; a reply has at most one. */
  const [plans, setPlans] = useState<Record<string, PlanCardState>>({});
  const [query, setQuery] = useState("");
  const [railOpen, setRailOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameSource, setRenameSource] = useState<"rail" | "heading">("rail");
  const request = useRef<AbortController | null>(null);
  const statusRequest = useRef<AbortController | null>(null);
  const flight = useRef<Flight | null>(null);
  // When each chat's "it" was last decided. An Apply that started before that no longer changes it.
  const moment = useRef(0);
  const decided = useRef<Record<string, number>>({});
  const decideSubject = (chatId: string) => { decided.current[chatId] = ++moment.current; };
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
  const answered = Boolean(active?.turns.at(-1)?.reply);
  useEffect(() => { showTurn(lastTurn.current); }, [turnCount, activeId]);
  // An answer is followed only if its question is still in view, so reading further up is not interrupted.
  // The answer grows below the question, so the turn's top is where it was before the answer came.
  useEffect(() => {
    const frame = lastTurn.current?.closest(".ask-transcript")?.getBoundingClientRect();
    if (answered && frame && lastTurn.current!.getBoundingClientRect().top < frame.bottom) showTurn(lastTurn.current);
  }, [answered]);

  async function send(text: string, options: { choice?: { slot: string; value: string }; goal?: AssistantTurn["goal"]; label?: string; fromComposer?: boolean } = {}) {
    if (busy || !model) return;
    const turn: Turn = { id: crypto.randomUUID(), question: options.label ?? text };
    const chatId = active?.id ?? crypto.randomUUID();
    const carried = active?.pending ?? null;
    flight.current = { chatId, turnId: turn.id, newChat: !active };
    const sent = active?.recent ?? [];
    const history = chatHistory(active);
    const draft = carried || options.choice ? null : openDraft(active, cards);
    const plan = carried || options.choice || options.goal ? null : openPlan(active, plans);
    const goal = options.goal ?? (plan ? { card: plan.card } : options.fromComposer ? askedGoal(active) : null);
    const earlier = active?.turns.filter((item) => item.reply?.proposals?.length).at(-1);
    if (active) setChats((list) => list.map((chat) => chat.id === chatId ? { ...chat, turns: [...chat.turns, turn] } : chat));
    else {
      setChats((list) => [{ id: chatId, created: Date.now(), turns: [turn], pending: null, recent: [] }, ...list]);
      setActiveId(chatId);
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setAskError(null); setQuery("");
    try {
      const result = await askAssistant(model, text, { project_id: projectId, date: date ?? null }, controller.signal, { pending: carried, choice: options.choice, recent: sent, focus: active?.focus, tracking: trackingTaskId, history, draft, goal });
      if (!controller.signal.aborted) {
        flight.current = null;
        // The same tasks as were sent means the reply named none, so an Apply that finished meanwhile still counts.
        const about = result.recent ?? [];
        const named = about.length !== sent.length || about.some((id, index) => id !== sent[index]);
        // An Inbox reply decides what "it" means too, even when no task was remembered before it.
        if (named || result.focus) decideSubject(chatId);
        // The service returns pending state only while a change still needs details.
        setChats((list) => list.map((chat) => chat.id !== chatId ? chat : {
          ...chat, pending: result.clarification?.pending ?? null, recent: named || result.focus ? about : chat.recent,
          focus: result.focus ?? null,
          turns: chat.turns.map((item) => item.id === turn.id ? { ...item, reply: result } : item),
        }));
        // The plan that was sent along is the one this reply replaces.
        if (plan && result.replaces) setPlans((current) => ({ ...current, [plan.turnId]: { ...(current[plan.turnId] ?? PLAN_READY), replaced: true } }));
        // A new plan closes every older plan in this chat, also one that a question or another message came after.
        if (result.card) setPlans((current) => ({ ...current, ...Object.fromEntries((active?.turns ?? []).filter((item) => item.reply?.card).map((item) =>
          [item.id, { ...(current[item.id] ?? PLAN_READY), replaced: true }])) }));
        // An ordinary change card closes too when the reply that takes its place belongs to a goal.
        if (result.replaces && (!goal || result.goal) && earlier) setCards((current) => ({ ...current, ...Object.fromEntries(earlier.reply!.proposals!.map((_, index) => {
          const key = cardKey(earlier.id, index);
          return [key, { ...(current[key] ?? READY), replaced: true }];
        })) }));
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
    if (activeId) decideSubject(activeId);
    setChats((list) => list.map((chat) => chat.id === activeId ? { ...chat, pending: null, recent: [], focus: null, since: chat.turns.length } : chat));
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
      ? `.ask-head-rename[data-rename-chat="${session.id}"]`
      : `.ask-rail-rename[data-rename-chat="${session.id}"]`;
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

  const updatePlan = (turnId: string) => (next: (current: PlanCardState) => PlanCardState) =>
    setPlans((current) => ({ ...current, [turnId]: next(current[turnId] ?? PLAN_READY) }));

  /** "It" becomes the applied task unless a reply, Start over or a newer applied change decided it after this Apply started. */
  const rememberApplied = (chatId: string): ApplyStarted => (proposal) => {
    const started = ++moment.current;
    return (result) => {
      const taskId = appliedTask(proposal, result);
      if ((!taskId && !result.focus) || (decided.current[chatId] ?? 0) > started) return;
      decided.current[chatId] = started;
      setChats((list) => list.map((chat) => chat.id === chatId ? { ...chat, recent: taskId ? [taskId] : [], focus: taskId ? null : result.focus } : chat));
    };
  };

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

  const settingsLink = <a className="text-link" href="#settings" onClick={onOpenSettings}>Open Settings</a>;
  const unavailable = Boolean(statusError || noModels);
  const heading = active ? (renamingId === active.id ? renameDraft : chatTitle(active)) : "";

  return <section hidden={!visible} className={`ask-screen${railOpen ? " is-rail-open" : ""}`} aria-label="Local assistant">
    <div className="screen-head ask-head">
      <div>
        <h2 className="ask-title">Assistant</h2>
      </div>
      <div className="head-controls">
        <TintedButton ref={railToggle} tone="surface" className="ask-rail-toggle" aria-controls="assistant-chats" aria-expanded={railOpen}
          aria-label={railOpen ? "Hide chats" : "Show chats"} title={railOpen ? "Hide chats" : "Show chats"} onClick={() => railOpen ? closeRail() : setRailOpen(true)}>
          {railOpen ? "Hide Chats" : "Chats"}
        </TintedButton>
      </div>
    </div>

    <div className="ask-layout">
      <aside id="assistant-chats" className="panel ask-rail" aria-label="Chats"
        onKeyDown={(event) => { if (event.key === "Escape" && railOpen) { event.preventDefault(); event.stopPropagation(); closeRail(); } }}>
        <TintedButton ref={newChatButton} tone="surface" className="ask-new-chat" icon={<span className="icon icon-plus" aria-hidden="true" />} iconPosition="start" onClick={() => openChat(null)}>New chat</TintedButton>
        {chats.length || query ? <GlassInput className="ask-search w-full" size="sm" start={<span className="icon icon-search" aria-hidden="true" />} clearLabel="Clear search"
          type="search" aria-label="Search chats" placeholder="Search chats" value={query} onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Escape" && query) { event.preventDefault(); event.stopPropagation(); setQuery(""); } }} /> : null}
        <div className="ask-rail-list">
          {results ? <>
            {results.length ? <>
              <h3>{results.length} {results.length === 1 ? "result" : "results"}</h3>
              <ul>{results.map(({ chat, snippet }) => <ChatRow key={chat.id} chat={chat} current={chat.id === activeId} snippet={snippet}
                renaming={renamingId === chat.id && renameSource === "rail"} draft={renameDraft}
                onOpen={() => openChat(chat.id)} onBeginRename={() => beginRename(chat, "rail")}
                onDraft={updateRenameDraft} onCommit={() => endRename(true)} onCancel={() => endRename(false)} />)}</ul>
            </> : <p className="muted ask-rail-note">No chats match “{query.trim()}”. Search looks at chat titles and messages in this window.</p>}
          </> : chats.length ? groups.map((group) => <div key={group.label} className="ask-rail-section">
            <h3>{group.label}</h3>
            <ul>{group.chats.map((chat) => <ChatRow key={chat.id} chat={chat} current={chat.id === activeId}
              renaming={renamingId === chat.id && renameSource === "rail"} draft={renameDraft}
              onOpen={() => openChat(chat.id)} onBeginRename={() => beginRename(chat, "rail")}
              onDraft={updateRenameDraft} onCommit={() => endRename(true)} onCancel={() => endRename(false)} />)}</ul>
          </div>) : <p className="note ask-rail-note">your chats will appear here</p>}
        </div>
      </aside>

      <div className="ask-main">
        <section className="panel ask-panel" aria-label="Chat">
          {active ? <header className="ask-chat-head">
            {renamingId === active.id && renameSource === "heading"
              ? <RenameField value={renameDraft} label={`Name for chat ${chatTitle(active)}`} onChange={updateRenameDraft}
                onCommit={() => endRename(true)} onCancel={() => endRename(false)} />
              : <>
                <h2>{heading}</h2>
                <TintedButton tone="surface" size="sm" className="ask-head-rename" data-rename-chat={active.id}
                  aria-label={`Rename chat ${chatTitle(active)}`} onClick={() => beginRename(active, "heading")}>Rename</TintedButton>
              </>}
          </header> : null}

          {unavailable ? <div className="error-line ask-banner" role="alert">
            <span>{noModels ? "No local models are installed. Add a tools-capable model in Ollama, then try again. BearPlans does not download models automatically." : statusError?.message}</span>
            <div className="ask-banner-actions">
              {settingsLink}
              <GlassButton material="tinted" className={GLASS_ACCENT_PALE} disabled={loading} onClick={() => void refresh()}>Try again</GlassButton>
            </div>
          </div> : null}

          {active ? <div className="ask-transcript" aria-live="polite" role="region" aria-label="Conversation" tabIndex={0}>
            {active.turns.map((turn, index) => {
              const last = index === active.turns.length - 1;
              return <div key={turn.id} className="ask-turn" ref={last ? lastTurn : undefined}>
                <p className="ask-question">{turn.question}</p>
                {turn.reply ? <Reply reply={turn.reply} today={today} turnId={turn.id} last={last} open={last && Boolean(active.pending)} busy={busy} cards={cards} updateCard={updateCard} plan={plans[turn.id] ?? PLAN_READY} updatePlan={updatePlan(turn.id)}
                  onGoalAnswer={(run, answer, label) => void send(label, { goal: { run, answer } })}
                  onApplying={rememberApplied(active.id)} onChanged={onChanged} onPendingChanged={onPendingChanged} onNewProject={onNewProject} onChoice={(slot, value, label) => void send("", { choice: { slot, value }, label })} onSend={ready && !busy ? (text) => void send(text) : undefined} />
                  : <p className="ask-thinking" role="status">Reading saved records… You can still use Plan, Track and Stats.</p>}
              </div>;
            })}
          </div> : unavailable ? null : <div className="ask-start">
            <h3>What do you want to know?</h3>
            <div className="ask-pills">
              {SUGGESTIONS.map(({ label, prompt }) => <GlassButton key={label} material="tinted" className={GLASS_ACCENT_PALE} disabled={!ready || busy} onClick={() => void send(prompt ?? label)}>{label}</GlassButton>)}
            </div>
          </div>}
        </section>

        {askError ? <p role="alert" className="error-line ask-ask-error">{askError}</p> : null}
        {pending ? <p className="ask-pending">A change is waiting for details. <button type="button" className="text-link" disabled={busy} onClick={startOver}>Start over</button></p> : null}

        <form onSubmit={(event) => void submit(event)} className={`ask-form${busy ? " is-answering" : ""}`}>
          <label htmlFor="assistant-question" className="visually-hidden">Question</label>
          <textarea id="assistant-question" rows={1} maxLength={2000} disabled={busy} value={busy ? "" : prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={composerKey}
            placeholder={busy ? "Answering… press Esc to stop" : pending ? "Answer the question above, or ask something new." : "Ask about your work…"} />
          <div className="ask-form-foot">
            {loading ? <p className="ask-model" role="status">Checking local models…</p>
              : status && status.models.length ? <p className="ask-model">
                <span className="ask-model-picker">
                  <select aria-label="Local model" value={model} disabled={busy} onChange={(event) => setModel(event.target.value)}>
                    {!model ? <option value="">Choose a local model</option> : null}
                    {status.models.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
                  </select>
                  <span className="icon icon-chevron ask-model-chevron" aria-hidden="true" />
                </span>
              </p>
              : <p className="ask-model is-offline"><span className="icon icon-alert" aria-hidden="true" />{noModels ? "Local model isn’t installed" : offline ? "Local model isn’t running" : "Local assistant unavailable"}</p>}
            {busy ? <GlassButton key="stop" type="button" material="tinted" className={GLASS_SURFACE} aria-label="Stop answering" title="Stop answering" onClick={stop}>Stop</GlassButton>
              : <GlassButton key="ask" type="submit" material="tinted" className={GLASS_ACCENT} disabled={!ready || !prompt.trim()}>Ask</GlassButton>}
          </div>
        </form>
      </div>
    </div>
  </section>;
}

function Reply({ reply, today, turnId, last, open, busy, cards, updateCard, plan, updatePlan, onGoalAnswer, onApplying, onChanged, onPendingChanged, onNewProject, onChoice, onSend }: {
  reply: AssistantReply; today?: string | null; turnId: string; last: boolean; open: boolean; busy: boolean; cards: Record<string, CardState>;
  updateCard: (key: string) => (next: (current: CardState) => CardState) => void; onApplying: ApplyStarted; onChanged?: (action?: AppliedAssistantAction) => void; onPendingChanged?: (operationId: string, proposal: AssistantProposal | null) => void;
  onNewProject?: () => void;
  plan: PlanCardState; updatePlan: (next: (current: PlanCardState) => PlanCardState) => void;
  onGoalAnswer: (run: string, answer: string, label: string) => void;
  onChoice: (slot: string, value: string, label: string) => void;
  /** Sends an ordinary message; absent while one can't be sent. */
  onSend?: (text: string) => void;
}) {
  // The validated action card owns the instruction and live outcome. Do not keep
  // a frozen model/pipeline instruction saying "Apply / nothing changed" above it.
  const typedAction = reply.proposals?.some((p) => ["start_timer", "pause_timer", "resume_timer", "finish_timer", "complete_task", "study_create"].includes(p.kind) || p.kind.startsWith("inbox_"));
  // One of several requests: the answer also names the parts that were left out.
  const partial = reply.route?.intent === "multiple";
  const projectCard = reply.proposals?.some((p) => PROJECT_CARDS.includes(p.kind));
  const goalCard = reply.card?.kind === "goal_card" ? reply.card : null;
  const { goal } = reply;
  // Once the plan was sent or closed, "Ready to review" and "Nothing has changed yet" may no longer be true.
  const answer = goalCard && !isPlanOpen(plan) ? withoutReady(reply.answer, goal?.ready).replace("Nothing has changed yet.", "").trim()
    : projectCard ? besideCard(reply.answer, reply.proposals!) : typedAction && !partial ? "" : reply.answer;
  const [lead, body] = reply.kind !== "clarify" || goal ? splitAnswer(answer) : [null, null];
  const questions = reply.clarification?.questions ?? [];
  const sources = usefulSources(reply.sources);
  const suggestions = last ? reply.suggestions ?? [] : [];
  const isAnswer = !goal && !goalCard && (!reply.kind || reply.kind === "answer");
  const meta = <p className="ask-meta">{reply.model} · {reply.elapsed_seconds} s · {reply.proposals?.length || goalCard ? "Action cards" : "Read only"}{reply.route ? ` · ${reply.route.agents.join(" → ")}` : ""}</p>;
  return <div className="ask-reply">
    {lead || body ? <div className="ask-answer">
      {lead ? <p className="ask-answer-lead">{lead}</p> : null}
      {body ? <p className="ask-answer-body">{body}</p> : null}
    </div> : null}
    {questions.length ? open ? <div className="ask-clarify" aria-label="Details needed">
      <h3>Details needed</h3>
      <ul>{questions.map((question) => <li key={question}>{question}</li>)}</ul>
      {Object.entries(reply.clarification?.choices ?? {}).map(([slot, options]) => <div key={slot} className="ask-choices">
        {options.map((option) => <GlassButton material="tinted" className={GLASS_ACCENT_PALE} key={option.value} disabled={busy} onClick={() => onChoice(slot, option.value, option.label)}>{option.label}</GlassButton>)}
      </div>)}
    </div> : <div className="ask-answer"><p className="ask-answer-body">{questions.join(" ")}</p></div> : null}
    {goal && last && reply.choices?.length ? <div role="group" aria-label="Answers" className="ask-choices">
      {reply.choices.map(({ label, goal_answer }) => <GlassButton material="tinted" className={`${GLASS_ACCENT_PALE} ask-long-button`} key={goal_answer} disabled={!onSend} onClick={() => onGoalAnswer(goal.run, goal_answer, label)}>{label}</GlassButton>)}
    </div> : null}
    {goalCard ? <AssistantPlanCard card={goalCard} today={today} state={plan} update={updatePlan} onChanged={onChanged} /> : null}
    {reply.proposals?.map((proposal, index) => {
      const key = cardKey(turnId, index);
      return <Proposal key={key} proposal={proposal} state={cards[key] ?? READY} update={updateCard(key)} onStart={last ? onSend : undefined} onApplying={onApplying} onChanged={onChanged} onPendingChanged={onPendingChanged} onNewProject={onNewProject} />;
    })}
    {reply.quiz ? last ? <AssistantQuiz /> : <p className="ask-meta">This quiz has ended. Say “quiz me” to start again.</p> : null}
    {isAnswer ? reply.sources.length ? <details className="ask-sources">
      <summary><span className="icon icon-chevron" aria-hidden="true" />{sourcesLabel(sources)}</summary>
      <p className="ask-sources-note">These values come directly from BearPlans. Check them when a model's wording is unclear.</p>
      {sources.map((source, index) => <Source key={index} source={source} />)}
      {meta}
    </details> : <div className="ask-sources-none">
      <p className="ask-sources-label">Sources · none matched</p>
      <p>No saved records were read for this reply.</p>
    </div> : null}
    {isAnswer && reply.sources.length ? null : meta}
    {suggestions.length ? <div role="group" aria-label="Suggested messages" className="ask-pills">
      {suggestions.map(({ label, prompt }, index) => <GlassButton key={index} material="tinted" className={`${GLASS_ACCENT_PALE} ask-long-button`} disabled={!onSend} onClick={() => onSend?.(prompt)}>{label}</GlassButton>)}
    </div> : null}
  </div>;
}

type CarryItem = { task_id: string; title: string; project_name: string; parent_title: string | null; planned_date: string; deadline: string | null };
const carryDay = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const showCarryDay = (value: string) => carryDay.format(new Date(`${value}T00:00:00Z`));

/** Each carried task, its new same-weekday date and its unchanged deadline. */
function CarryList({ items }: { items: unknown }) {
  if (!Array.isArray(items)) return null;
  return <ul className="ask-carry" aria-label="Tasks to carry over">{(items as CarryItem[]).map((item) => <li key={item.task_id}>
    <span>{item.title}</span>
    <span className="muted">{[item.project_name, item.parent_title].filter(Boolean).join(" / ")}</span>
    <span>→ {showCarryDay(item.planned_date)}{item.deadline ? ` · due ${showCarryDay(item.deadline)} (unchanged)` : ""}</span>
  </li>)}</ul>;
}
