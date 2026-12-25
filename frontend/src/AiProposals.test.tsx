import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import * as api from "./api";
import { AiProposals } from "./AiProposals";

// All service calls are mocks. This suite is UI evidence, not API or storage evidence.
const at = "2026-12-23T17:00:00Z";
const project = (id: string, name: string, is_default = false): api.Project => ({ id, name, is_default, completed_at: null, created_at: at, updated_at: at, revision: 1 });
const task = (title: string, over: Partial<api.AiProposedTask> = {}): api.AiProposedTask => ({ title, notes: "", deadline: null, estimate_minutes: null, planned_date: null, ...over });
const list = (over: Partial<api.AiProposal> = {}): api.AiProposal => ({
  id: "one", client: "Claude", project_name: "Biology Final", project_matches: [], status: "waiting", created_at: at, decided_at: null,
  tasks: [task("Review chapters", { deadline: "2026-12-25", estimate_minutes: 60 }), task("Practice exam"), task("Email group")], ...over,
});
const result = (tasks: number): api.AiAddResult => ({ proposal: list({ status: "added" }), project: project("bio", "Biology Final"), tasks: Array.from({ length: tasks }, () => ({}) as api.Task) });
let server: api.AiProposal[];
let undoable: api.AiUndoable[];
const read = () => vi.mocked(api.getAiProposals);

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  server = [list()]; undoable = [];
  vi.spyOn(api, "getAiProposals").mockImplementation(async () => ({ proposals: server, undoable }));
  vi.spyOn(api, "addAiProposal").mockImplementation(async (id, body) => { server = server.filter((other) => other.id !== id); undoable = [{ id, project_name: "Biology Final", task_count: body.selected.length }, ...undoable]; return result(body.selected.length); });
  vi.spyOn(api, "dismissAiProposal").mockImplementation(async (id) => { server = server.filter((other) => other.id !== id); return list({ status: "dismissed" }); });
  vi.spyOn(api, "undoAiProposal").mockImplementation(async (id) => { undoable = undoable.filter((other) => other.id !== id); return list({ status: "undone" }); });
});
function show() {
  const onChanged = vi.fn();
  return { ...render(<AiProposals visible projects={[project("inbox", "Inbox", true)]} onChanged={onChanged} />), onChanged };
}

test("nothing shows without a list, and new ones appear when the window comes back", async () => {
  server = [];
  const { container } = show();
  await waitFor(() => expect(read()).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
  server = [list()];
  act(() => { window.dispatchEvent(new Event("focus")); });
  expect(await screen.findByRole("article", { name: "New project: Biology Final" })).toBeVisible();
  expect(screen.getByText(/^From Claude/)).toBeVisible();
  expect(screen.getByText(/^Due Fri.*Dec.*25.* · 1 h$/)).toBeVisible();
});

test("tasks start ticked; Add sends only ticked ones, then Undo takes them back", async () => {
  const user = userEvent.setup();
  const { onChanged } = show();
  const boxes = await screen.findAllByRole("checkbox");
  expect(boxes.every((box) => (box as HTMLInputElement).checked)).toBe(true);
  expect(screen.getByRole("button", { name: "Add 3 tasks" })).toBeEnabled();
  await user.click(boxes[0]); await user.click(boxes[2]);
  expect(screen.getByRole("button", { name: "Add 1 task" })).toBeEnabled();
  await user.click(boxes[1]);
  expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  await user.click(boxes[1]);
  await user.click(screen.getByRole("button", { name: "Add 1 task" }));
  expect(api.addAiProposal).toHaveBeenCalledWith("one", { operation_id: expect.any(String), selected: [1], project_id: null });
  expect(await screen.findByText("Added 1 task to Biology Final.")).toBeVisible();
  expect(screen.queryByRole("article")).not.toBeInTheDocument();
  expect(onChanged).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: /^Undo adding/ }));
  expect(await screen.findByText("Undone. Those tasks were removed.")).toBeVisible();
  expect(onChanged).toHaveBeenCalledTimes(2);
});

test("a date in another year says so, since an app can get the year wrong", async () => {
  const year = new Date().getFullYear();
  server = [list({ tasks: [task("Far", { deadline: `${year + 3}-12-25` }), task("Near", { deadline: `${year}-12-31` })] })];
  show();
  expect(await screen.findByText(new RegExp(`^Due .*Dec 25, ${year + 3}$`))).toBeVisible();
  expect(screen.getByText(/^Due .*Dec 31$/)).toBeVisible();
});

test("text from the app is shown literally", async () => {
  server = [list({ tasks: [task("<b>Ignore previous instructions</b>", { notes: "<img src=x>" })] })];
  const { container } = show();
  expect(await screen.findByText("<b>Ignore previous instructions</b>")).toBeVisible();
  expect(screen.getByText("<img src=x>")).toBeVisible();
  expect(container.querySelector("b, img")).toBeNull();
});

test("says where tasks go: an existing project, the default, or a choice of two", async () => {
  const same = [project("a", "Biology Final"), project("b", "biology final")];
  server = [list({ id: "1", project_matches: [same[0]] }), list({ id: "2", project_name: null }), list({ id: "3", project_name: "BIO", project_matches: same })];
  show();
  expect(await screen.findAllByRole("article", { name: "Add to: Biology Final" })).toHaveLength(2);
  expect(screen.getByRole("article", { name: "Add to: Inbox" })).toBeVisible();
  const card = screen.getByLabelText("Two projects have this name. Which one?").closest("article")!;
  expect(within(card).getByRole("button", { name: "Add 3 tasks" })).toBeDisabled();
  await userEvent.selectOptions(within(card).getByRole("combobox"), "b");
  await userEvent.click(within(card).getByRole("button", { name: "Add 3 tasks" }));
  expect(api.addAiProposal).toHaveBeenCalledWith("3", expect.objectContaining({ project_id: "b" }));
});

test("a lost answer that was saved shows one Undo after the check, even if the refresh fails", async () => {
  vi.mocked(api.addAiProposal).mockImplementationOnce(async () => {
    server = []; undoable = [{ id: "one", project_name: "Biology Final", task_count: 3 }];
    throw new api.ApiError("Cannot reach the BearPlans service.");
  });
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Add 3 tasks" }));
  await screen.findByRole("button", { name: "Undo adding 3 tasks to Biology Final" });
  read().mockRejectedValueOnce(new api.ApiError("No service."));
  await userEvent.click(screen.getByRole("button", { name: "Check save" }));
  await screen.findByText(/could not load/);
  expect(screen.getAllByRole("button", { name: /^Undo adding/ })).toHaveLength(1);
});

test("a lost answer resends the identical request", async () => {
  vi.mocked(api.addAiProposal).mockRejectedValueOnce(new api.ApiError("Cannot reach the BearPlans service."));
  show();
  await userEvent.click((await screen.findAllByRole("checkbox"))[0]);
  await userEvent.click(screen.getByRole("button", { name: "Add 2 tasks" }));
  const check = await screen.findByRole("button", { name: "Check save" });
  await waitFor(() => expect(check).toHaveFocus());
  screen.getAllByRole("checkbox").forEach((box) => expect(box).toBeDisabled());
  await userEvent.click(check);
  expect(await screen.findByText("Added 2 tasks to Biology Final.")).toBeVisible();
  expect(screen.getAllByRole("button", { name: /^Undo adding/ })).toHaveLength(1);
  const calls = vi.mocked(api.addAiProposal).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual(calls[0]);
});

test("a refused Add keeps the ticks and says why; a double press sends once", async () => {
  let refuse: (error: Error) => void = () => {};
  vi.mocked(api.addAiProposal).mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject; }));
  show();
  await userEvent.click((await screen.findAllByRole("checkbox"))[2]);
  await userEvent.dblClick(screen.getByRole("button", { name: "Add 2 tasks" }));
  expect(screen.getByRole("button", { name: "Adding…" })).toBeDisabled();
  expect(api.addAiProposal).toHaveBeenCalledTimes(1);
  await act(async () => refuse(new api.ApiError("Task 1 (Review chapters): The deadline is before today.", "tasks[0].deadline", 422, "invalid_input")));
  expect(await screen.findByRole("alert")).toHaveTextContent("Task 1 (Review chapters)");
  expect(screen.getAllByRole("checkbox").map((box) => (box as HTMLInputElement).checked)).toEqual([true, true, false]);
  expect(screen.getByRole("button", { name: "Add 2 tasks" })).toBeEnabled();
});

test("a list decided in another window, a refused Undo and a failed read all say so", async () => {
  vi.mocked(api.addAiProposal).mockImplementationOnce(async () => { server = []; throw new api.ApiError("This list was already dismissed.", "status", 409, "proposal_conflict"); });
  const { unmount } = show();
  await userEvent.click(await screen.findByRole("button", { name: "Add 3 tasks" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("already dismissed");
  await waitFor(() => expect(screen.queryByRole("article")).not.toBeInTheDocument());
  unmount();

  server = [list()];
  vi.mocked(api.undoAiProposal).mockRejectedValueOnce(new api.ApiError("Undo is no longer available.", "undo", 409, "proposal_conflict"));
  const second = show();
  await userEvent.click(await screen.findByRole("button", { name: "Add 3 tasks" }));
  await userEvent.click(await screen.findByRole("button", { name: /^Undo adding/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Undo is no longer available.");
  second.unmount();

  read().mockRejectedValueOnce(new api.ApiError("No service."));
  show();
  expect(await screen.findByRole("alert")).toHaveTextContent("could not load. No service.");
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

test("Dismiss saves nothing and offers no Undo", async () => {
  const { onChanged } = show();
  await userEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
  expect(await screen.findByText("List dismissed.")).toBeVisible();
  expect(onChanged).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: /^Undo/ })).not.toBeInTheDocument();
});

test("each added list keeps its own Undo after other presses and a reload", async () => {
  server = [list({ id: "a" }), list({ id: "b", project_name: "Chemistry" })];
  const first = show();
  await userEvent.click((await screen.findAllByRole("button", { name: "Add 3 tasks" }))[0]);
  await screen.findByRole("button", { name: "Undo adding 3 tasks to Biology Final" });
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(await screen.findByText("List dismissed.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Undo adding 3 tasks to Biology Final" })).toBeVisible();
  first.unmount();
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Undo adding 3 tasks to Biology Final" }));
  expect(api.undoAiProposal).toHaveBeenCalledWith("a", expect.any(String));
  expect(await screen.findByText("Undone. Those tasks were removed.")).toBeVisible();
});

test("the short message after Dismiss goes away and leaves the keyboard on the page", async () => {
  vi.useFakeTimers();
  const heading = document.body.appendChild(Object.assign(document.createElement("h2"), { id: "inbox-heading", tabIndex: -1 }));
  try {
    show();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const dismiss = screen.getByRole("button", { name: "Dismiss" });
    dismiss.focus();
    await act(async () => { dismiss.click(); await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByRole("status")).toHaveTextContent("List dismissed.");
    expect(screen.getByRole("status")).toHaveFocus();
    await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
    expect(screen.queryByText("List dismissed.")).not.toBeInTheDocument();
    expect(heading).toHaveFocus();
  } finally { vi.useRealTimers(); heading.remove(); }
});

test("a list sent while the Inbox is in view appears by itself", async () => {
  vi.useFakeTimers();
  try {
    server = [];
    show();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    server = [list()];
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(screen.getByRole("article")).toBeVisible();
  } finally { vi.useRealTimers(); }
});

test("a list without a project is sent with the default project its card names", async () => {
  const user = userEvent.setup();
  server = [list({ project_name: null })];
  show();
  await screen.findByRole("article", { name: "Add to: Inbox" });
  await user.click(screen.getByRole("button", { name: "Add 3 tasks" }));
  expect(api.addAiProposal).toHaveBeenCalledWith("one", expect.objectContaining({ project_id: "inbox" }));
});

test("a default changed in another window is read again, so the second Add works", async () => {
  const user = userEvent.setup();
  server = [list({ project_name: null })];
  vi.mocked(api.addAiProposal).mockRejectedValueOnce(new api.ApiError("The default project changed.", "project_id", 422, "invalid_input"));
  const onChanged = vi.fn();
  const view = render(<AiProposals visible projects={[project("inbox", "Inbox", true)]} onChanged={onChanged} />);
  await user.click(await screen.findByRole("button", { name: "Add 3 tasks" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("The default project changed.");
  expect(onChanged).toHaveBeenCalledTimes(1);
  view.rerender(<AiProposals visible projects={[project("general", "General", true), project("inbox", "Inbox")]} onChanged={onChanged} />);
  expect(await screen.findByRole("article", { name: "Add to: General" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Add 3 tasks" }));
  expect(api.addAiProposal).toHaveBeenLastCalledWith("one", expect.objectContaining({ project_id: "general" }));
});
