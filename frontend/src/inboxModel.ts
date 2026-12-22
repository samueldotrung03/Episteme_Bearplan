import { INBOX_MAX_PARTS, TITLE_MAX_LENGTH, type InboxDecision, type InboxItem, type InboxItemDraft, type InboxStatus, type Task } from "./api";

export type InboxView = "open" | "aside" | "sorted";
export type InboxOperation = { kind: "item"; body: InboxItemDraft } | { kind: "decide"; id: string; body: InboxDecision };
export type FormKind = "create" | "split" | "link" | "defer" | "edit";
/** Only what the user changed. Anything missing still follows the item and the planning data. */
export interface FormDraft {
  /** The item revision these changes were made against, so a later edit elsewhere is refused, not overwritten. */
  base?: number;
  text?: string; parts?: string[]; task?: string; until?: string;
  title?: string; project?: string; day?: string; due?: string; estimate?: string;
}

const VIEWS: Record<InboxStatus, InboxView> = {
  open: "open", deferred: "aside", parked: "aside", dismissed: "aside", linked: "sorted", split: "sorted", opportunity: "sorted",
};
export const viewOf = (item: InboxItem): InboxView => VIEWS[item.status];

const clean = (parts: string[]) => parts.map((part) => part.trim()).filter(Boolean);
/** Suggested parts: lines, else semicolons, else commas. Past the limit, the last part keeps the rest. */
export function suggestParts(text: string): string[] {
  let joiner = "\n", parts = clean(text.split(/\r?\n/));
  if (parts.length < 2) { joiner = ";"; parts = clean(text.split(";")); }
  if (parts.length < 2) { joiner = ", "; parts = clean(text.split(/,\s+/).map((part, index) => index ? part.replace(/^\s*and\s+/i, "") : part)); }
  if (parts.length < 2) return [text.trim(), ""];
  if (parts.length <= INBOX_MAX_PARTS) return parts;
  return [...parts.slice(0, INBOX_MAX_PARTS - 1), parts.slice(INBOX_MAX_PARTS - 1).join(joiner)];
}

/** The item text on one line, cut to the task title limit. */
export function suggestTitle(text: string): { title: string; cut: boolean } {
  const letters = [...text.replace(/\s+/g, " ").trim()];
  return { title: letters.slice(0, TITLE_MAX_LENGTH).join("").trim(), cut: letters.length > TITLE_MAX_LENGTH };
}

export function shorten(text: string, limit = 60): string {
  const letters = [...text.replace(/\s+/g, " ").trim()];
  return letters.length > limit ? `${letters.slice(0, limit - 1).join("").trim()}…` : letters.join("");
}

export const linkableTasks = (tasks: Task[]) => tasks.filter((task) => !task.completed && task.subtask_count === 0);

/** A failed check gives the text back without replacing anything typed since. */
export function restoreDraft(draft: string, text: string): string {
  if (!draft.trim()) return text;
  return draft.trim() === text || draft.endsWith(`\n${text}`) ? draft : `${draft}\n${text}`;
}

/** The form values that produce this decision, or null when the action has no form. */
export function formOf(decision: InboxDecision): { kind: FormKind; draft: FormDraft } | null {
  switch (decision.action) {
    case "edit": return { kind: "edit", draft: { text: decision.text } };
    case "split": return { kind: "split", draft: { parts: decision.parts } };
    case "defer": return { kind: "defer", draft: { until: decision.until } };
    case "link": return { kind: "link", draft: { task: decision.task_id } };
    case "create": return { kind: "create", draft: {
      title: decision.title, day: decision.planned_date ?? "", due: decision.deadline ?? "",
      estimate: decision.estimate_minutes === undefined ? "" : String(decision.estimate_minutes),
      ...(decision.project_id === undefined ? {} : { project: decision.project_id }),
    } };
    default: return null;
  }
}

const day = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const dayLabel = (date: string, weekday = true) => (weekday ? day : shortDay).format(new Date(`${date}T00:00:00Z`));

/** What an unconfirmed save was doing, with the user's own words. */
export function describeOperation(operation: InboxOperation): { label: string; text: string } {
  if (operation.kind === "item") return { label: "New item", text: operation.body.text };
  const { body } = operation;
  switch (body.action) {
    case "edit": return { label: "Edited text", text: body.text };
    case "split": return { label: "Split into", text: body.parts.join("\n") };
    case "create": return { label: "New task", text: body.title };
    case "defer": return { label: "Set aside until", text: dayLabel(body.until) };
    case "link": return { label: "Link to a task", text: "" };
    case "refresh": return { label: "Mark source as reviewed", text: "" };
    case "park": return { label: "Park", text: "" };
    case "dismiss": return { label: "Dismiss", text: "" };
    case "reopen": return { label: "Move back", text: "" };
  }
}
