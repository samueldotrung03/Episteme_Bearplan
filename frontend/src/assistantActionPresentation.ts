import type { AssistantActionResult, AssistantProposal } from "./api";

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
    default: return { confirm: "Apply", pending: "Applying…", saved: "Applied.", detail: "" };
  }
}

/** Only the current countdown's start/completion can replace its motion receipt.
 * Unrelated saved cards must not erase a completion while the timer refresh is in flight. */
export function carriesCountdownMotion(action: AppliedAssistantAction): boolean {
  const { proposal, result } = action;
  return result.kind === proposal.kind && (proposal.kind === "start_timer"
    || (proposal.kind === "complete_task" && proposal.arguments.complete === true && proposal.expected.session_id !== null));
}
