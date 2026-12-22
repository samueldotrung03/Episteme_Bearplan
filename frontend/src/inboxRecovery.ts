import {
  ApiError, INBOX_MAX_PARTS, INBOX_MIN_PARTS, INBOX_TEXT_MAX_LENGTH, TITLE_MAX_LENGTH, createInboxItem, decideInboxItem,
  type InboxDecisionResult, type InboxItem,
} from "./api";
import type { InboxOperation } from "./inboxModel";

// One pending Inbox save, kept across reloads and app restarts until its receipt is known.
export const INBOX_PENDING_KEY = "bearplans.inbox.pending.v1";
const LOCK_NAME = "bearplans.inbox.v1";
/** Nothing was sent, or this window may not resolve the save. */
export class InboxRecoveryError extends Error {}

type Fields = Record<string, unknown>;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const isRecord = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (limit: number) => (v: unknown) => typeof v === "string" && !!v.trim() && [...v].length <= limit;
const isId = isText(200);
const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isCount = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const isParts = (v: unknown) => Array.isArray(v) && v.length >= INBOX_MIN_PARTS && v.length <= INBOX_MAX_PARTS && v.every(isText(INBOX_TEXT_MAX_LENGTH));
type Checks = Record<string, (value: unknown) => boolean>;
const ACTIONS: Record<string, { required: Checks; optional?: Checks }> = {
  edit: { required: { text: isText(INBOX_TEXT_MAX_LENGTH) } }, split: { required: { parts: isParts } }, defer: { required: { until: isDate } },
  create: { required: { title: isText(TITLE_MAX_LENGTH) }, optional: { deadline: isDate, estimate_minutes: isCount, project_id: isId, planned_date: isDate } },
  link: { required: { task_id: isId, task_revision: isCount } }, refresh: { required: { evidence_revision: isCount } },
  park: { required: {} }, dismiss: { required: {} }, reopen: { required: {} },
};

/** Exactly the known fields, all valid. An extra field would change the request, so it is refused. */
function matches(value: Fields, required: Checks, optional: Checks = {}): boolean {
  return Object.entries(required).every(([key, check]) => Object.hasOwn(value, key) && check(value[key]))
    && Object.entries(value).every(([key, field]) => Object.hasOwn(required, key) || (Object.hasOwn(optional, key) && optional[key](field)));
}
function parse(raw: string): InboxOperation | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!isRecord(value) || !isRecord(value.body)) return null;
  const { body } = value;
  const operation_id = (v: unknown) => typeof v === "string" && UUID.test(v);
  const known = (v: unknown) => v === body;
  if (value.kind === "item") {
    return matches(value, { kind: () => true, body: known }) && matches(body, { operation_id, text: isText(INBOX_TEXT_MAX_LENGTH) })
      ? value as InboxOperation : null;
  }
  if (value.kind !== "decide" || typeof body.action !== "string" || !Object.hasOwn(ACTIONS, body.action)) return null;
  const { required, optional } = ACTIONS[body.action];
  return matches(value, { kind: () => true, id: isId, body: known })
    && matches(body, { operation_id, expected_revision: isCount, action: () => true, ...required }, optional) ? value as InboxOperation : null;
}

export function readPendingInbox(): InboxOperation | null {
  let raw: string | null;
  try { raw = localStorage.getItem(INBOX_PENDING_KEY); }
  catch { throw new InboxRecoveryError("Browser storage is unavailable, so Inbox changes cannot be saved safely. Check your browser storage settings."); }
  if (raw === null) return null;
  const operation = parse(raw);
  if (!operation) throw new InboxRecoveryError("An earlier Inbox save could not be read. Its recovery data has been kept, and new Inbox changes are off.");
  return operation;
}

/** Fail closed when windows cannot take turns. */
async function locked<T>(work: () => Promise<T>): Promise<T> {
  if (!navigator.locks?.request) throw new InboxRecoveryError("This browser cannot safely coordinate Inbox saves between windows. Nothing was sent.");
  return navigator.locks.request(LOCK_NAME, work);
}

export const isDefiniteRejection = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.status !== undefined && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;

export type InboxOutcome =
  | { status: "saved"; operation: InboxOperation; item: InboxItem; decision: InboxDecisionResult | null }
  | { status: "rejected"; operation: InboxOperation; error: ApiError };

/** A check can meet a different service than the first send did, so only the Inbox's own refusal proves nothing was saved. */
const provesUnsaved = (error: unknown): error is ApiError =>
  error instanceof ApiError && ((error.status === 422 && error.code === "invalid_input") || (error.status === 409 && error.code === "week_conflict"));

async function send(operation: InboxOperation, raw: string, refused = isDefiniteRejection): Promise<InboxOutcome> {
  let outcome: InboxOutcome;
  try {
    if (operation.kind === "item") outcome = { status: "saved", operation, item: await createInboxItem(operation.body), decision: null };
    else {
      const decision = await decideInboxItem(operation.id, operation.body);
      outcome = { status: "saved", operation, item: decision.item, decision };
    }
  } catch (error) {
    if (!refused(error)) throw error;
    outcome = { status: "rejected", operation, error };
  }
  // If the record cannot be removed, checking it again only replays the same receipt.
  try { if (localStorage.getItem(INBOX_PENDING_KEY) === raw) localStorage.removeItem(INBOX_PENDING_KEY); } catch { /* Kept. */ }
  return outcome;
}

/** Persist the exact request, then send it. Any other error leaves the record in place. */
export function startInboxOperation(operation: InboxOperation): Promise<InboxOutcome> {
  return locked(async () => {
    if (readPendingInbox()) throw new InboxRecoveryError("Check the earlier Inbox save first. Nothing was sent.");
    const raw = JSON.stringify(operation);
    // A record that could not be read back would block every later save.
    if (!parse(raw)) throw new InboxRecoveryError("These details cannot be saved as entered. Nothing was sent. Check them and try again.");
    try { localStorage.setItem(INBOX_PENDING_KEY, raw); }
    catch { throw new InboxRecoveryError("Browser storage is unavailable. Nothing was sent. Check your browser storage settings and try again."); }
    return send(operation, raw);
  });
}

/** Resend the identical stored request. */
export function checkInboxOperation(expectedOperationId: string): Promise<InboxOutcome> {
  return locked(async () => {
    const pending = readPendingInbox();
    if (pending?.body.operation_id !== expectedOperationId) throw new InboxRecoveryError("This save was already checked in another window.");
    return send(pending, localStorage.getItem(INBOX_PENDING_KEY)!, provesUnsaved);
  });
}

/** The pending save once no window is in the middle of sending it. */
export const settledPendingInbox = () => locked(async () => readPendingInbox());
