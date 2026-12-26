import { Fragment, useEffect, useId, useRef } from "react";
import { ApiError, applyAssistantCard, undoAssistantAction, type AssistantActionResult, type AssistantGoalCard, type AssistantGoalRow } from "./api";
import { failureText, isUncertainFailure, UNDONE, UNDO_UNVERIFIED } from "./assistantActionPresentation";
import { GlassButton } from "@/components/liquid-glass";
import { GLASS_ACCENT } from "./glassTheme";
import { TintedButton } from "./TintedButton";

export interface PlanCardState {
  /** "closed": the server refused this plan, so it cannot be applied any more. */
  phase: "ready" | "applying" | "applied" | "undoing" | "undone" | "closed";
  /** Indexes of the rows the person unticked. */
  left: number[];
  error?: string;
  /** Apply may have been saved although its reply was lost. */
  uncertain?: boolean;
  undoUncertain?: boolean;
  /** What Apply sent. A retry sends exactly this, so a lost reply is never applied twice. */
  sent?: { rows: number[]; key: string };
  undoKey?: string;
  result?: AssistantActionResult;
  /** A later plan took this one's place. It matters only while the card is open. */
  replaced?: boolean;
}

export const PLAN_READY: PlanCardState = { phase: "ready", left: [] };

/** The plan was not sent yet, or was clearly refused without closing it. */
export const isPlanOpen = (state: PlanCardState) => state.phase === "ready" && !state.uncertain && !state.replaced;

const longDay = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const dayText = (format: Intl.DateTimeFormat, day: string) => format.format(new Date(`${day}T00:00:00Z`));

function byDay(rows: AssistantGoalRow[]): [string, AssistantGoalRow[]][] {
  const days = new Map<string, AssistantGoalRow[]>();
  for (const row of rows) days.set(row.day, [...days.get(row.day) ?? [], row]);
  return [...days].sort(([a], [b]) => a.localeCompare(b));
}

function marks(row: AssistantGoalRow): string[] {
  return [
    row.suggested ? "Suggested" : "",
    row.no_estimate ? "No estimate, counted as 30 min" : row.minutes ? `${row.minutes} min` : "",
    row.overdue ? "Already late" : row.late ? "After its deadline" : "",
    row.moved_from ? `Moved from ${dayText(shortDay, row.moved_from)}` : "",
  ].filter(Boolean);
}

const changesText = (count: number) => `${count} ${count === 1 ? "change" : "changes"}`;

/** A goal's plan: tick the rows to keep, then save them together. Its state lives in the parent,
 *  so switching chats can never reset an applied plan back to Apply. */
export function AssistantPlanCard({ card, today, state, update, onChanged }: {
  card: AssistantGoalCard; /** The service's today, YYYY-MM-DD. Without it no day is marked as today. */ today?: string | null;
  state: PlanCardState; update: (next: (current: PlanCardState) => PlanCardState) => void; onChanged?: () => void;
}) {
  const id = useId();
  const article = useRef<HTMLElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const outcome = useRef<HTMLParagraphElement>(null);
  const inFlight = useRef(false);
  const restoreFocus = useRef(false);
  const { phase, uncertain } = state;
  const replaced = Boolean(state.replaced && phase === "ready" && !uncertain);
  const open = !replaced && (phase === "ready" || phase === "applying");
  const applied = phase === "applied" || phase === "undoing";
  const kept = card.rows.filter((row) => !state.left.includes(row.index)).map((row) => row.index);

  useEffect(() => {
    if (!restoreFocus.current || phase === "applying" || phase === "undoing") return;
    restoreFocus.current = false;
    // Don't pull focus back if the person moved elsewhere while waiting.
    if (document.activeElement !== document.body && !article.current?.contains(document.activeElement)) return;
    (actions.current?.querySelector("button") ?? outcome.current ?? article.current)?.focus({ preventScroll: true });
  }, [phase]);

  async function apply() {
    if (inFlight.current || !open || phase !== "ready" || !kept.length) return;
    inFlight.current = true;
    restoreFocus.current = true;
    const sent = state.sent ?? { rows: kept, key: crypto.randomUUID() };
    update((current) => ({ ...current, phase: "applying", sent, error: undefined }));
    try {
      const result = await applyAssistantCard(card.id, sent.rows, sent.key);
      if (result.operation_id !== sent.key || result.kind !== "change_list") throw new Error("Unmatched action receipt");
      update((current) => ({ ...current, phase: "applied", result, uncertain: false }));
      onChanged?.();
    } catch (caught) {
      const error = failureText(caught);
      if (caught instanceof ApiError && caught.status === 409 && caught.field === "row") {
        // One row can no longer be saved. The service checks this before saving anything, so an earlier
        // unsure try was not saved either: the rows open again and the next Apply is a new request.
        update((current) => ({ ...current, phase: "ready", uncertain: false, error, sent: undefined }));
      } else if (caught instanceof ApiError && (caught.status === 409 || caught.status === 422)) {
        update((current) => ({ ...current, phase: "closed", error }));
      } else {
        const unsure = Boolean(uncertain || isUncertainFailure(caught));
        // Another clear refusal saved nothing, so the rows can be changed and sent as a new request.
        update((current) => ({ ...current, phase: "ready", uncertain: unsure, error, sent: unsure ? current.sent : undefined }));
      }
    } finally { inFlight.current = false; }
  }

  async function undo() {
    if (inFlight.current || !state.result) return;
    inFlight.current = true;
    restoreFocus.current = true;
    const operationId = state.result.operation_id;
    const undoKey = state.undoKey ?? crypto.randomUUID();
    update((current) => ({ ...current, phase: "undoing", undoKey, error: undefined }));
    try {
      await undoAssistantAction(operationId, undoKey);
      update((current) => ({ ...current, phase: "undone", undoUncertain: false }));
      onChanged?.();
    } catch (caught) {
      update((current) => ({ ...current, phase: "applied", undoUncertain: current.undoUncertain || isUncertainFailure(caught), error: failureText(caught) }));
    } finally { inFlight.current = false; }
  }

  const line = replaced ? "Closed by your next message. Nothing was changed."
    : phase === "applied" || phase === "undoing" ? state.undoUncertain ? UNDO_UNVERIFIED : `${changesText(state.sent?.rows.length ?? 0)} saved together.`
    : phase === "undone" ? UNDONE
    : phase === "closed" ? uncertain ? "This plan is closed. Check Plan to see if your first try was saved." : "This plan is closed."
    : uncertain ? "Save result unverified. Press Apply again to check it."
    : kept.length < card.rows.length ? `${kept.length} of ${card.rows.length} selected` : "";
  const lists = [
    { title: "Already late", items: card.notes.late },
    { title: "Over the weekly budget", items: card.notes.over_budget },
    { title: "Did not fit", items: card.notes.did_not_fit },
    { title: "Left as it is", items: card.notes.left },
  ].filter((list) => list.items?.length);
  const more = card.notes.more ?? [];

  return <article ref={article} tabIndex={-1} className={`ask-proposal is-${replaced ? "replaced" : phase}`} aria-label={`Proposed plan: ${card.title}`}>
    <div className="ask-proposal-row">
      <span className="ask-proposal-tile" aria-hidden="true"><span className="icon icon-sparkle" /></span>
      <div className="ask-proposal-text"><h3 className="ask-proposal-title">{card.title}</h3></div>
    </div>
    <div className="ask-changes">
      {byDay(card.rows).map(([day, rows]) => <div key={day} role="group" aria-labelledby={`${id}-${day}`} className="ask-plan-day">
        <h4 id={`${id}-${day}`}>{day === today ? "Today · " : ""}{dayText(longDay, day)}</h4>
        {rows.map((row) => {
          const about = [row.project_name, ...marks(row)].some(Boolean);
          return <label key={row.index} className="ask-plan-row">
            <input type="checkbox" checked={!state.left.includes(row.index)} disabled={!open || Boolean(state.sent)}
              aria-labelledby={`${id}-row-${row.index}`} aria-describedby={about ? `${id}-about-${row.index}` : undefined}
              onChange={(event) => {
                const keep = event.currentTarget.checked;
                update((current) => current.sent ? current : { ...current, left: keep ? current.left.filter((index) => index !== row.index) : [...current.left, row.index] });
              }} />
            <span className="ask-plan-text">
              <span id={`${id}-row-${row.index}`}>{row.title || row.summary}</span>
              {about ? <span id={`${id}-about-${row.index}`} className="ask-plan-about">
                {row.project_name ? <span>{row.project_name}</span> : null}
                {/* The space keeps the words apart for screen readers; the flex row draws none. */}
                {marks(row).map((mark) => <Fragment key={mark}>{" "}<span className="ask-plan-mark">{mark}</span></Fragment>)}
              </span> : null}
            </span>
          </label>;
        })}
      </div>)}
    </div>
    {lists.map(({ title, items }) => <div key={title} className="ask-plan-note">
      <h4 id={`${id}-${title}`.replaceAll(" ", "-")}>{title}</h4>
      <ul aria-labelledby={`${id}-${title}`.replaceAll(" ", "-")}>{items!.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </div>)}
    {card.notes.google ? <p className="ask-proposal-meta">New tasks are also sent to Google.</p> : null}
    {card.notes.undo ? <p className="ask-proposal-meta">{card.notes.undo}</p> : null}
    {more.length ? <div className="ask-plan-note">
      <h4 id={`${id}-more`}>Not shown</h4>
      <p className="ask-proposal-meta">{more.length} more. Apply this plan, then ask again.</p>
      <ul aria-labelledby={`${id}-more`}>{more.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </div> : null}
    {state.error && !replaced ? <p role="alert" className="error-line ask-proposal-error">{state.error}</p> : null}
    <div className="ask-plan-foot">
      <p ref={outcome} tabIndex={-1} className="ask-proposal-meta" role="status">{line}</p>
      {open ? <div ref={actions} className="ask-proposal-actions">
        <GlassButton material="tinted" className={GLASS_ACCENT} disabled={phase === "applying" || !kept.length} onClick={() => void apply()}>
          {phase === "applying" ? "Applying…" : `Apply ${changesText(kept.length)}`}
        </GlassButton>
      </div> : applied && state.result?.undoable ? <div ref={actions} className="ask-proposal-actions">
        <TintedButton tone="surface" disabled={phase === "undoing"} onClick={() => void undo()}>{phase === "undoing" ? "Undoing…" : "Undo"}</TintedButton>
      </div> : null}
    </div>
  </article>;
}
