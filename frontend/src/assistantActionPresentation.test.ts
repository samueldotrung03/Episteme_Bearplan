import type { AssistantProposal } from "./api";
import { actionPresentation, carriesCountdownMotion } from "./assistantActionPresentation";
const proposal: AssistantProposal = { kind: "complete_task", undoable: true, expected: { tasks: {}, session_id: null, session_revision: null }, preview: {}, summary: "Start now, Stop & save, fake model text", arguments: { complete: true } };
test.each([
  ["start_timer", "Start now"], ["finish_timer", "Stop & save"], ["pause_timer", "Pause now"],
  ["resume_timer", "Resume now"], ["complete_task", "Mark complete"], ["carry_over_week", "Apply"], ["unknown", "Apply"],
])("%s uses the validated kind, not generated summary", (kind, expected) => {
  expect(actionPresentation({ ...proposal, kind }).confirm).toBe(expected);
});
test("reopen is not completion and finish discloses it does not complete the task", () => {
  expect(actionPresentation({ ...proposal, kind: "complete_task", arguments: { complete: false } }).confirm).toBe("Reopen task");
  expect(actionPresentation({ ...proposal, kind: "finish_timer" }).detail).toContain("does not mark the task complete");
});

test("unrelated successful actions cannot replace a countdown completion receipt", () => {
  const matching = { proposal: { ...proposal, expected: { ...proposal.expected, session_id: "s1" } }, result: { operation_id: "c1", kind: "complete_task", summary: "Completed", applied_at: "now", undoable: true, replayed: false } };
  expect(carriesCountdownMotion(matching)).toBe(true);
  expect(carriesCountdownMotion({ ...matching, proposal })).toBe(false);
  for (const kind of ["create_task", "update_task", "finish_timer", "pause_timer", "resume_timer"]) {
    expect(carriesCountdownMotion({ ...matching, proposal: { ...matching.proposal, kind }, result: { ...matching.result, kind } })).toBe(false);
  }
});
