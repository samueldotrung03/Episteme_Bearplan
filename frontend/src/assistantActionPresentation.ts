import { ApiError, type AssistantActionResult, type AssistantProposal, type StoppedCountdown } from "./api";

/** UI-only receipt. Never authority to perform another action. */
export interface AppliedAssistantAction {
  proposal: AssistantProposal;
  result: AssistantActionResult;
  origin?: { top: number; left: number; width: number; height: number };
}

export interface PendingAssistantAction {
  proposal: AssistantProposal;
  operationId: string;
}

/** "15:00" as "3:00 PM", the way the server words it. */
export function clockWords(value: string): string {
  const [, hours, minutes] = /^(\d\d):(\d\d)$/.exec(value) ?? [];
  if (!hours) return value;
  return `${Number(hours) % 12 || 12}:${minutes} ${Number(hours) >= 12 ? "PM" : "AM"}`;
}

const startTime = (args: Record<string, unknown>) => typeof args.start_time === "string" ? clockWords(args.start_time) : null;

/** The server's summary, naming the start time if it left it out. */
export function changeTitle({ arguments: args, summary }: Pick<AssistantProposal, "arguments" | "summary">): string {
  const time = startTime(args);
  return time && !summary.includes(time) ? `${summary}, starts at ${time}` : summary;
}

/** The countdown that finishing this project stops, if there is one. */
function stoppedCountdown({ kind, preview }: AssistantProposal): StoppedCountdown | null {
  return kind === "finish_project" ? (preview.countdown as StoppedCountdown | null | undefined) ?? null : null;
}

export const UNDONE = "Undone. The earlier saved state was restored.";
export const UNDO_UNVERIFIED = "Undo result unverified. Retry Undo to check the saved state.";

/** What to show when Apply or Undo failed. */
export function failureText(caught: unknown): string {
  if (!(caught instanceof ApiError)) return "The request could not finish. Try again.";
  return caught.status === undefined ? `${caught.message} Trying again safely repeats the same request; it is never applied twice.` : caught.message;
}

/** True when the change may have been saved even though the request failed. */
export function isUncertainFailure(caught: unknown): boolean {
  return !(caught instanceof ApiError) || caught.status === undefined || caught.status >= 500 || caught.status === 408;
}

/** The line after Undo. A stopped countdown stays stopped. */
export function undoneText(proposal: AssistantProposal): string {
  return stoppedCountdown(proposal) ? "Undone. The project and its tasks are open again. The countdown was not restarted."
    : UNDONE;
}

/** Route by validated kind, never model prose, summary, title, or button text. */
export function actionPresentation(proposal: AssistantProposal) {
  switch (proposal.kind) {
    case "start_timer": return { confirm: "Start now", pending: "Starting…", saved: "Focus started.", detail: "Starts only the named task for the duration shown. The task stays incomplete." };
    case "finish_timer": return { confirm: "Stop & save", pending: "Stopping…", saved: "Stopped. Confirmed time saved; the task stays incomplete.", detail: "Stops this countdown and saves confirmed time. It does not mark the task complete." };
    case "pause_timer": return { confirm: "Pause now", pending: "Pausing…", saved: "Countdown paused.", detail: "Keeps this countdown available to resume. The task stays incomplete." };
    case "resume_timer": return { confirm: "Resume now", pending: "Resuming…", saved: "Countdown resumed.", detail: "Resumes the reviewed countdown. The task stays incomplete." };
    case "complete_task": return proposal.arguments.complete === true
      ? { confirm: "Mark complete", pending: "Saving…", saved: "Task completed. Any matching active countdown was closed and confirmed time saved.", detail: "Marks this task complete and closes its matching countdown. Undo reopens the task only; saved time stays saved." }
      : { confirm: "Reopen task", pending: "Saving…", saved: "Task reopened. Saved time is unchanged.", detail: "Reopens this task only. It does not restart a countdown or remove saved time." };
    case "inbox_save": return { confirm: "Save note", pending: "Saving…", saved: "Saved to your Inbox.", detail: "Adds this note to your Inbox. It does not make a task." };
    case "inbox_task": return { confirm: "Make task", pending: "Saving…", saved: "Task added and linked to its Inbox item.", detail: "Adds one task and links the Inbox item to it." };
    case "inbox_defer": return { confirm: "Bring back", pending: "Saving…", saved: "Set aside until that day.", detail: "Sets this item aside until that day." };
    case "inbox_dismiss": return { confirm: "Dismiss", pending: "Saving…", saved: "Dismissed.", detail: "Sets this item aside without deleting it." };
    case "inbox_park": return { confirm: "Park", pending: "Saving…", saved: "Parked.", detail: "Sets this item aside with no day." };
    case "inbox_reopen": return { confirm: "Reopen", pending: "Saving…", saved: "Back in your open Inbox.", detail: "Returns this item to the open Inbox." };
    case "study_create": return { confirm: "Create card", pending: "Saving…", saved: "Card created. It is ready to review.", detail: "Adds this card to Study, ready to review now." };
    case "remove_from_day": return { confirm: "Remove from day", pending: "Saving…", saved: "Removed from that day. The task itself is still saved.", detail: "Takes the task off this one day. The task and its due date stay." };
    case "set_start_time": return { confirm: "Set time", pending: "Saving…", saved: `Start time set${startTime(proposal.arguments) ? ` to ${startTime(proposal.arguments)}` : ""}.`, detail: "Changes the start time on this one day." };
    case "create_project": return { confirm: "Create project", pending: "Creating…", saved: "Project created.", detail: "Adds an empty project." };
    case "finish_project": {
      const countdown = stoppedCountdown(proposal);
      return { confirm: "Finish project", pending: "Finishing…", saved: "Project finished. It is now in Projects › History.",
        detail: `Moves it to History.${countdown ? ` Undo does not restart the countdown on “${countdown.task_title}”.` : ""}` };
    }
    case "reopen_project": return { confirm: "Reopen project", pending: "Reopening…", saved: "Project reopened.", detail: "" };
    case "change_list": return { confirm: "Apply", pending: "Applying…", saved: "Saved together.", detail: "Saves the ticked changes together. Undo reverses them together." };
    default: return { confirm: "Apply", pending: "Applying…", saved: "Applied.", detail: "" };
  }
}

/** How to change an applied card that has no Undo here. */
export function afterwards(kind: string): { before: string; after: string } {
  if (kind === "inbox_task") return { before: "There is no Undo here; edit the task in Plan afterward.", after: "Edit the task in Plan if you need to." };
  if (kind.startsWith("inbox_")) return { before: "There is no Undo here; change it in Inbox afterward.", after: "You can change this in Inbox." };
  if (kind === "study_create") return { before: "There is no Undo here; edit or archive it in Study afterward.", after: "Edit or archive it in Study." };
  if (kind === "reopen_project") return { before: "There is no Undo here; finish the project again instead.", after: "Finish it again if you need to." };
  return { before: "Timer changes cannot be undone here; use Track afterward.", after: "Use Track to change this countdown." };
}

/** Only the current countdown's start/completion can replace its motion receipt.
 * Unrelated saved cards must not erase a completion while the timer refresh is in flight. */
export function carriesCountdownMotion(action: AppliedAssistantAction): boolean {
  const { proposal, result } = action;
  return result.kind === proposal.kind && (proposal.kind === "start_timer"
    || (proposal.kind === "complete_task" && proposal.arguments.complete === true && proposal.expected.session_id !== null));
}
