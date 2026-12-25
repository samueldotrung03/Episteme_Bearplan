import type { AssistantProposal } from "./api";
import { actionPresentation, afterwards, carriesCountdownMotion, changeTitle, clockWords, undoneText } from "./assistantActionPresentation";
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

test("a planned day's removal and start time have their own wording; times read as 3:00 PM", () => {
  const day = { ...proposal, arguments: { task_id: "t1", placement_id: "p1" } };
  expect(actionPresentation({ ...day, kind: "remove_from_day" })).toMatchObject({ confirm: "Remove from day", saved: "Removed from that day. The task itself is still saved." });
  expect(actionPresentation({ ...day, kind: "set_start_time", arguments: { ...day.arguments, start_time: "15:00" } })).toMatchObject({ confirm: "Set time", saved: "Start time set to 3:00 PM." });
  expect(["00:05", "09:30", "12:00", "23:59"].map(clockWords)).toEqual(["12:05 AM", "9:30 AM", "12:00 PM", "11:59 PM"]);
});

test("a title names the start time once", () => {
  expect(changeTitle({ summary: 'Plan "Essay" on Fri 2026-12-25', arguments: { start_time: "15:00" } })).toBe('Plan "Essay" on Fri 2026-12-25, starts at 3:00 PM');
  expect(changeTitle({ summary: 'Plan "Essay" on Fri 2026-12-25 at 3:00 PM', arguments: { start_time: "15:00" } })).toBe('Plan "Essay" on Fri 2026-12-25 at 3:00 PM');
  expect(changeTitle({ summary: 'Create task "Quiz"', arguments: { start_time: null } })).toBe('Create task "Quiz"');
});

test("project cards add only what the title leaves out; a stopped countdown is not restarted by Undo", () => {
  const change = (kind: string, preview = {}) => ({ ...proposal, kind, arguments: {}, preview });
  const card = (kind: string, preview = {}) => actionPresentation(change(kind, preview));
  const running = { items: [], countdown: { task_id: "t1", task_title: "Draft intro" } };
  expect(card("create_project")).toMatchObject({ confirm: "Create project", saved: "Project created." });
  expect(card("finish_project", { items: [], countdown: null })).toMatchObject({ confirm: "Finish project", detail: "Moves it to History." });
  expect(card("finish_project", running).detail).toBe("Moves it to History. Undo does not restart the countdown on “Draft intro”.");
  expect(undoneText(change("finish_project", running))).toBe("Undone. The project and its tasks are open again. The countdown was not restarted.");
  expect(undoneText(change("finish_project", { items: [], countdown: null }))).toBe("Undone. The earlier saved state was restored.");
  expect(card("reopen_project")).toMatchObject({ confirm: "Reopen project", detail: "" });
  expect(afterwards("reopen_project").before).toContain("finish the project again");
});
