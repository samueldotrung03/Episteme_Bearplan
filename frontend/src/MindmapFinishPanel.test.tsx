import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { ApiError, type Task } from "./api";
import type { Idea, IdeaDetails } from "./ideasApi";
import { MindmapFinishPanel, needs } from "./MindmapFinishPanel";
import { indexTasks } from "./projectTreeMoves";

const at = "2026-12-25T12:00:00Z";
const task = (id: string, title: string, parent_id: string | null = null, completed = false): Task => ({
  id, title, parent_id, project_id: "p", notes: "", deadline: null, estimate_minutes: null, completed, completed_at: null,
  subtask_count: 0, completed_subtask_count: 0, created_at: at, updated_at: at, revision: 1,
});
const index = indexTasks([task("research", "Research"), task("sources", "Find sources", "research"), task("ask", "Ask the TA", "sources"), task("done", "Submit", null, true)]);
const bare: Idea = {
  id: "i", title: "Compare two archives", project_id: "p", top_level: false, parent_id: null, deadline: null, estimate_minutes: null,
  missing: ["level", "deadline", "estimate"], created_at: at, updated_at: at,
};

function view(idea: Idea = bare, over: { onSave?: () => Promise<void>; onFinish?: () => Promise<void> } = {}) {
  const onSave = vi.fn<(idea: Idea, details: IdeaDetails) => Promise<void>>(over.onSave ?? (async () => {}));
  const onFinish = vi.fn<(idea: Idea, details: IdeaDetails) => Promise<void>>(over.onFinish ?? (async () => {}));
  render(<MindmapFinishPanel ideas={[idea]} index={index} today="2026-12-25" open selectedId={null} onSelect={() => {}} onClose={() => {}} onSave={onSave} onFinish={onFinish} />);
  return { onSave, onFinish, user: userEvent.setup() };
}
const save = () => screen.getByRole("button", { name: "Save details" });
const level = () => screen.getByRole("combobox", { name: "Level" });
const due = () => screen.getByLabelText("Due date");
const time = () => screen.getByLabelText(/^Time estimate/);

test("what is missing is said in words", () => {
  expect(needs(bare)).toBe("Needs all 3 details");
  expect(needs({ missing: ["estimate"] })).toBe("Needs a time estimate");
  expect(needs({ missing: ["level", "deadline"] })).toBe("Needs a level and a due date");
  expect(needs({ missing: [] })).toBe("Ready. Save details to add it as a task.");
});

test("Level offers a main task and every task that can hold one, with its path", async () => {
  const { user } = view();
  await user.click(level());
  await screen.findByRole("option", { name: "Main task", hidden: true });
  expect(screen.getAllByRole("option", { hidden: true }).map((option) => option.textContent)).toEqual(["Main task", "Subtask of Research", "Subtask of Research / Find sources"]);
});

test("some of the details are saved as they are; only what changed is sent", async () => {
  const { user, onSave, onFinish } = view({ ...bare, parent_id: "research", missing: ["deadline", "estimate"] });
  await user.type(due(), "2027-01-13");
  await user.click(save());
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ id: "i" }), { deadline: "2027-01-13" });
  expect(onFinish).not.toHaveBeenCalled();
});

test("a chosen main task is saved as the level", async () => {
  const { user, onSave } = view();
  await user.click(level());
  await user.click(await screen.findByRole("option", { name: "Main task", hidden: true }));
  await user.click(save());
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.anything(), { top_level: true }));
});

test("with all three details the idea is finished", async () => {
  const { user, onSave, onFinish } = view({ ...bare, top_level: true, deadline: "2027-01-13", missing: ["estimate"] });
  await user.type(time(), "90");
  await user.click(save());
  expect(onFinish).toHaveBeenCalledWith(expect.objectContaining({ id: "i" }), { top_level: true, deadline: "2027-01-13", estimate_minutes: 90 });
  expect(onSave).not.toHaveBeenCalled();
});

test("with nothing new to save, focus goes to the first missing detail", async () => {
  const { user, onSave } = view({ ...bare, parent_id: "research", missing: ["deadline", "estimate"] });
  await user.click(save());
  expect(due()).toHaveFocus();
  expect(onSave).not.toHaveBeenCalled();
});

test("the service's refusal is shown on the card and what was typed stays", async () => {
  const { user } = view({ ...bare, top_level: true, estimate_minutes: 30, missing: ["deadline"] }, { onFinish: async () => { throw new ApiError("The due date is in the past."); } });
  await user.type(due(), "2020-01-01");
  await user.click(save());
  expect(await screen.findByRole("alert")).toHaveTextContent("The due date is in the past.");
  expect(due()).toHaveValue("2020-01-01");
  expect(save()).toBeInTheDocument();
});

test.each([
  ["parent_id", "That task is already planned.", level],
  ["deadline", "The due date is in the past.", due],
  ["estimate_minutes", "Add a time estimate.", time],
])("a refusal about %s is on its input", async (field, message, input) => {
  const { user } = view({ ...bare, top_level: true, deadline: "2027-01-13", estimate_minutes: 30, missing: [] }, { onFinish: async () => { throw Object.assign(new ApiError(message), { field }); } });
  await user.click(save());
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  for (const each of [level, due, time]) {
    if (each === input) {
      expect(each()).toHaveAttribute("aria-invalid", "true");
      expect(each()).toHaveAccessibleDescription(new RegExp(message));
    } else expect(each()).not.toHaveAccessibleDescription(new RegExp(message));
  }
});

test("a refused past date is said in the words of its input", async () => {
  const { user } = view({ ...bare, top_level: true, deadline: "2020-01-01", estimate_minutes: 30, missing: [] }, { onFinish: async () => { throw Object.assign(new ApiError("The deadline 2020-01-01 is before today (2026-12-25). Choose today or a later date."), { field: "deadline" }); } });
  await user.click(save());
  expect((await screen.findByRole("alert")).textContent).toBe("Choose today or a later date.");
  expect(due()).toHaveAccessibleDescription("Choose today or a later date.");
});

test("a refusal goes once its input is changed", async () => {
  const { user } = view({ ...bare, top_level: true, deadline: "2027-01-13", estimate_minutes: 30, missing: [] }, { onFinish: async () => { throw Object.assign(new ApiError("Too long."), { field: "estimate_minutes" }); } });
  await user.click(save());
  await screen.findByRole("alert");
  await user.type(time(), "0");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(time()).not.toHaveAttribute("aria-invalid");
});

test("a refusal about the project is for the whole card", async () => {
  const { user } = view({ ...bare, top_level: true, deadline: "2027-01-13", estimate_minutes: 30, missing: [] }, { onFinish: async () => { throw Object.assign(new ApiError("This project is finished."), { field: "project_id" }); } });
  await user.click(save());
  expect(await screen.findByRole("alert")).toHaveTextContent("This project is finished.");
  for (const input of [level, due, time]) expect(input()).not.toHaveAccessibleDescription(/This project is finished/);
});

test("a card with nothing missing says that saving adds the task", async () => {
  const { user } = view({ ...bare, top_level: true, deadline: "2027-01-13", missing: ["estimate"] });
  expect(screen.getByText("Needs a time estimate")).toBeInTheDocument();
  await user.type(time(), "90");
  expect(screen.getByText("Ready. Save details to add it as a task.")).toBeInTheDocument();
});

test("a parent that can no longer hold it counts as not chosen", async () => {
  const { user, onSave, onFinish } = view({ ...bare, parent_id: "done", deadline: "2027-01-13", estimate_minutes: 30, missing: [] });
  expect(level()).toHaveTextContent("Choose where it goes");
  expect(screen.getByText("Needs a level")).toBeInTheDocument();
  await user.click(save());
  expect(onFinish).not.toHaveBeenCalled();
  expect(onSave).not.toHaveBeenCalled();
  expect(level()).toHaveFocus();
});

test("saving a due date leaves a level that can no longer be offered as it was", async () => {
  const { user, onSave } = view({ ...bare, parent_id: "done", missing: ["deadline", "estimate"] });
  await user.type(due(), "2027-01-13");
  await user.click(save());
  expect(onSave).toHaveBeenCalledWith(expect.anything(), { deadline: "2027-01-13" });
});

test.each([
  ["a half-typed date", due, "Enter a date."],
  ["a number that cannot be read", time, "Enter minutes as a number."],
])("%s is an error on its input and does not clear the saved value", async (_what, input, message) => {
  const { user, onSave, onFinish } = view({ ...bare, deadline: "2027-01-13", estimate_minutes: 30, missing: ["level"] });
  await user.clear(input());
  // jsdom never reports unreadable text; a browser gives an empty value and this.
  Object.defineProperty(input(), "validity", { configurable: true, value: { badInput: true } });
  await user.click(save());
  expect(screen.getByRole("alert")).toHaveTextContent(message);
  expect(input()).toHaveAttribute("aria-invalid", "true");
  expect(input()).toHaveAccessibleDescription(message);
  expect(input()).toHaveFocus();
  expect(onSave).not.toHaveBeenCalled();
  expect(onFinish).not.toHaveBeenCalled();
});
