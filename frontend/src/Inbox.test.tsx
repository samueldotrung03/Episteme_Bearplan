import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import * as api from "./api";
import { Inbox } from "./Inbox";
import { INBOX_PENDING_KEY } from "./inboxRecovery";

// All service calls are mocks. This suite is UI evidence, not API or storage evidence.
const at = "2026-12-21T17:00:00Z";
const item = (id: string, text: string, over: Partial<api.InboxItem> = {}): api.InboxItem => ({
  id, text, original: text, parent_id: null, status: "open", until: null, task_id: null, evidence_id: null, evidence_revision: null,
  source_status: null, source_revision: null, opportunity: null, next_action: null, revision: 1, created_at: at, updated_at: at, ...over,
});
const task = (id: string, title: string, over: Partial<api.Task> = {}): api.Task => ({
  id, title, project_id: "math", parent_id: null, notes: "", deadline: null, estimate_minutes: null, completed: false, completed_at: null,
  subtask_count: 0, completed_subtask_count: 0, created_at: at, updated_at: at, revision: 1, ...over,
});
const projects: api.Project[] = [["math", "Math 55"], ["cs", "Computer science"]].map(([id, name]) => ({ id, name, is_default: id === "math", completed_at: null, created_at: at, updated_at: at, revision: 1 }));
const result = (saved: api.InboxItem, over: Partial<api.InboxDecisionResult> = {}): api.InboxDecisionResult => ({ item: saved, parts: [], task: null, placement: null, ...over });
const lost = () => new api.ApiError("Cannot reach the BearPlans service. Is it still running?");
const conflict = () => new api.ApiError("This item changed.", "expected_revision", 409, "week_conflict");
const thought = item("one", "Finish Q3, ask about lab, save coding idea");
let server: api.InboxItem[];

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_name: string, work: () => Promise<unknown>) => work() } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  server = [thought];
  vi.spyOn(api, "listInboxItems").mockImplementation(async () => server);
  vi.spyOn(api, "getAiProposals").mockResolvedValue({ proposals: [], undoable: [] });
  vi.spyOn(api, "listTasks").mockResolvedValue({ tasks: [], progress: { completed: 0, total: 0 } });
  vi.spyOn(api, "createInboxItem");
  vi.spyOn(api, "decideInboxItem");
});
function show(over: Partial<Parameters<typeof Inbox>[0]> = {}) {
  const props = { visible: true, projects, selectedProjectId: "cs", today: "2026-12-21", tasks: [], onChanged: vi.fn(), onListsChanged: vi.fn(), onOpenToday: vi.fn(), onCheckDay: vi.fn(), ...over };
  return { ...render(<Inbox {...props} />), props };
}
const box = () => screen.getByLabelText("New item");
const add = () => screen.getByRole("button", { name: "Add to Inbox" });
const makeTask = () => screen.findByRole("button", { name: /^Make a task: Finish Q3/ });
async function choose(name: string) {
  await userEvent.click(await screen.findByRole("button", { name: /^More: / }));
  await userEvent.click(await screen.findByRole("menuitem", { name, hidden: true }));
}

test("Enter saves once, clears and keeps the box; Shift+Enter makes a line; composing does not submit", async () => {
  vi.mocked(api.createInboxItem).mockResolvedValue(item("two", "a\nb"));
  show();
  await makeTask();
  await userEvent.type(box(), "a{Shift>}{Enter}{/Shift}b");
  expect(box()).toHaveValue("a\nb");
  fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
  expect(api.createInboxItem).not.toHaveBeenCalled();
  server = [item("two", "a\nb"), thought];
  await userEvent.keyboard("{Enter}");
  expect(await screen.findByText("Added to Inbox.")).toBeVisible();
  expect(api.createInboxItem).toHaveBeenCalledExactlyOnceWith({ operation_id: expect.any(String), text: "a\nb" });
  expect(box()).toHaveValue(""); expect(box()).toHaveFocus();
  expect(localStorage.getItem("bearplans.inbox.draft.v1")).toBeNull();
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("a b");
  expect(screen.getByText("2 to sort")).toBeVisible();
});

test("a second submit while saving sends nothing", async () => {
  let finish!: (value: api.InboxItem) => void;
  vi.mocked(api.createInboxItem).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  show();
  await userEvent.type(box(), "Once");
  const button = add();
  act(() => { fireEvent.click(button); fireEvent.click(button); fireEvent.keyDown(box(), { key: "Enter" }); });
  await waitFor(() => expect(api.createInboxItem).toHaveBeenCalledTimes(1));
  await act(async () => finish(item("two", "Once")));
  expect(api.createInboxItem).toHaveBeenCalledTimes(1);
});

test("a rejected capture keeps the text and stays editable", async () => {
  vi.mocked(api.createInboxItem).mockRejectedValue(new api.ApiError("Text is not allowed.", "text", 422, "invalid_input"));
  show();
  await userEvent.type(box(), "Keep me{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("Text is not allowed.");
  expect(box()).toHaveValue("Keep me"); expect(box()).not.toHaveAttribute("readonly"); expect(add()).toBeEnabled();
  expect(localStorage.getItem(INBOX_PENDING_KEY)).toBeNull();
});

test("a lost response locks writes; after a reload Check save resends the identical request", async () => {
  vi.mocked(api.createInboxItem).mockRejectedValueOnce(lost()).mockResolvedValue(item("two", "Only once"));
  const first = show();
  await makeTask();
  await userEvent.type(box(), "Only once{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent(/not confirmed.*Only once/);
  expect(box()).toHaveValue("Only once"); expect(add()).toBeDisabled(); expect(await makeTask()).toBeDisabled();
  first.unmount();
  show();
  expect(screen.getByRole("alert")).toHaveTextContent(/not confirmed.*Only once/);
  expect(box()).toHaveValue("Only once");
  server = [item("two", "Only once"), thought];
  await userEvent.click(screen.getByRole("button", { name: "Check save" }));
  expect(await screen.findByText("Added to Inbox.")).toBeVisible();
  const { calls } = vi.mocked(api.createInboxItem).mock;
  expect(calls).toHaveLength(2); expect(calls[1]).toEqual(calls[0]);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument(); expect(box()).toHaveValue("");
});

test("a check that is rejected gives the text back below a different draft", async () => {
  localStorage.setItem(INBOX_PENDING_KEY, JSON.stringify({ kind: "item", body: { operation_id: "00000000-0000-4000-8000-000000000001", text: "Earlier" } }));
  localStorage.setItem("bearplans.inbox.draft.v1", "Newer");
  vi.mocked(api.createInboxItem).mockRejectedValue(new api.ApiError("Refused.", "text", 422, "invalid_input"));
  show();
  await userEvent.click(screen.getByRole("button", { name: "Check save" }));
  expect(await screen.findByText("Refused.")).toBeVisible();
  expect(box()).toHaveValue("Newer\nEarlier");
});

test("a rejected check of a decision reopens its form with the user's values", async () => {
  localStorage.setItem(INBOX_PENDING_KEY, JSON.stringify({ kind: "decide", id: "one", body: { action: "create", title: "My title", operation_id: "00000000-0000-4000-8000-000000000001", expected_revision: 1 } }));
  vi.mocked(api.decideInboxItem).mockRejectedValue(new api.ApiError("Refused.", "title", 422, "invalid_input"));
  show();
  await makeTask();
  await userEvent.click(screen.getByRole("button", { name: "Check save" }));
  const form = await screen.findByRole("form", { name: /^Make a task/ });
  expect(within(form).getByLabelText("Title")).toHaveValue("My title");
  expect(within(form).getByLabelText("Day")).toHaveValue("");
  expect(within(form).getByRole("alert")).toHaveTextContent("Refused.");
});

test("another window resolving the save clears the alert", async () => {
  vi.mocked(api.createInboxItem).mockRejectedValue(lost());
  show();
  await userEvent.type(box(), "Shared{Enter}");
  await screen.findByRole("button", { name: "Check save" });
  localStorage.removeItem(INBOX_PENDING_KEY);
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: INBOX_PENDING_KEY })); });
  expect(await screen.findByText(/checked in another window/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Check save" })).not.toBeInTheDocument();
});

test("making a task sends only the filled fields and offers Today", async () => {
  const created = task("t1", "Finish Q3", { project_id: "cs" });
  vi.mocked(api.decideInboxItem).mockResolvedValue(result({ ...thought, status: "linked", task_id: "t1", revision: 2 }, {
    task: created, placement: { id: "p", task_id: "t1", planned_date: "2026-12-21", created_at: at, updated_at: at, revision: 1 },
  }));
  const { props } = show();
  await userEvent.click(await makeTask());
  const form = screen.getByRole("form", { name: /^Make a task/ });
  const title = within(form).getByLabelText("Title");
  expect(title).toHaveFocus(); expect(title).toHaveValue(thought.text);
  expect(within(form).getByLabelText("Project")).toHaveValue("cs");
  expect(within(form).getByLabelText("Day")).toHaveValue("2026-12-21");
  await userEvent.clear(title); await userEvent.type(title, "Finish Q3");
  await userEvent.click(within(form).getByRole("button", { name: "Add task" }));
  expect(await screen.findByText("Added to Today.")).toBeVisible();
  expect(api.decideInboxItem).toHaveBeenCalledExactlyOnceWith("one", {
    action: "create", title: "Finish Q3", project_id: "cs", planned_date: "2026-12-21", expected_revision: 1, operation_id: expect.any(String),
  });
  expect(props.onChanged).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "Open Today" }));
  expect(props.onOpenToday).toHaveBeenCalledTimes(1);
});

test("a cleared day means unplanned, and a conflict keeps the form and uses the new revision next", async () => {
  vi.mocked(api.decideInboxItem).mockRejectedValueOnce(conflict())
    .mockResolvedValue(result({ ...thought, status: "linked", task_id: "t1", revision: 6 }, { task: task("t1", "Mine", { project_id: "cs" }) }));
  show();
  await userEvent.click(await makeTask());
  const title = screen.getByLabelText("Title");
  await userEvent.clear(title); await userEvent.type(title, "Mine");
  fireEvent.change(screen.getByLabelText("Day"), { target: { value: "" } });
  server = [{ ...thought, revision: 5 }];
  await userEvent.click(screen.getByRole("button", { name: "Add task" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/changed elsewhere. This item changed/);
  expect(screen.getByLabelText("Title")).toHaveValue("Mine");
  await userEvent.click(screen.getByRole("button", { name: "Add task" }));
  expect(await screen.findByText("Task added to the Computer science project.")).toBeVisible();
  const [[, before], [, after]] = vi.mocked(api.decideInboxItem).mock.calls;
  expect(before).not.toHaveProperty("planned_date");
  expect([before.expected_revision, after.expected_revision]).toEqual([1, 5]);
  expect(after.operation_id).not.toBe(before.operation_id);
});

test("split suggests parts; Escape and Cancel send nothing and return focus", async () => {
  show();
  await makeTask();
  await choose("Split");
  expect(await screen.findByLabelText("Part 1")).toHaveValue("Finish Q3");
  expect(screen.getByLabelText("Part 3")).toHaveValue("save coding idea");
  expect(screen.getByRole("button", { name: "Split into 3 items" })).toBeEnabled();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByLabelText("Part 1")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^More: / })).toHaveFocus();
  await userEvent.click(await makeTask());
  await userEvent.keyboard("{Escape}");
  expect(await makeTask()).toHaveFocus();
  expect(api.decideInboxItem).not.toHaveBeenCalled();
});

test("opening another form keeps an edited one", async () => {
  show();
  await userEvent.click(await makeTask());
  await userEvent.type(screen.getByLabelText("Title"), "!");
  await choose("Edit");
  expect(await screen.findByLabelText("Text")).toHaveValue(thought.text);
  await userEvent.click(await makeTask());
  expect(screen.getByLabelText("Title")).toHaveValue(`${thought.text}!`);
});

test("Park acts at once and Undo reopens it", async () => {
  const parked = { ...thought, status: "parked" as const, revision: 2 };
  vi.mocked(api.decideInboxItem).mockImplementation(async (_id, { action }) => {
    server = [action === "park" ? parked : { ...thought, revision: 3 }];
    return result(server[0]);
  });
  show();
  await choose("Park");
  expect(await screen.findByText("Parked.")).toBeVisible();
  expect(screen.getByText("Nothing to sort")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(await screen.findByText("Moved back to To sort.")).toBeVisible();
  expect(api.decideInboxItem).toHaveBeenLastCalledWith("one", { action: "reopen", expected_revision: 2, operation_id: expect.any(String) });
  expect(await makeTask()).toBeVisible();
});

test("linking offers only unfinished leaf tasks and sends the task's revision", async () => {
  vi.mocked(api.listTasks).mockResolvedValue({ progress: { completed: 1, total: 2 }, tasks: [
    task("leaf", "Lab report", { revision: 7 }), task("done", "Old lab", { completed: true }), task("parent", "Lab project", { subtask_count: 1 }),
  ] });
  vi.mocked(api.decideInboxItem).mockResolvedValue(result({ ...thought, status: "linked", task_id: "leaf", revision: 2 }));
  show();
  await makeTask();
  await choose("Link to a task");
  const form = await screen.findByRole("form", { name: /^Link to a task/ });
  await userEvent.click(await within(form).findByRole("radio", { name: /Lab report/ }));
  expect(within(form).getAllByRole("radio")).toHaveLength(1);
  await userEvent.click(within(form).getByRole("button", { name: "Link task" }));
  expect(await screen.findByText("Linked to the task.")).toBeVisible();
  expect(api.decideInboxItem).toHaveBeenCalledWith("one", { action: "link", task_id: "leaf", task_revision: 7, expected_revision: 1, operation_id: expect.any(String) });
});

test("a changed source blocks new tasks until it is refreshed", async () => {
  const source = { evidence_id: "e", evidence_revision: 1, source_revision: 2 };
  server = [{ ...thought, ...source, source_status: "changed" }];
  const current = { ...thought, ...source, evidence_revision: 2, source_status: "current" as const, revision: 2 };
  vi.mocked(api.decideInboxItem).mockImplementation(async () => { server = [current]; return result(current); });
  show();
  expect(await makeTask()).toBeDisabled();
  expect(screen.getByText(/Check this text against the source/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: /^Mark as reviewed: / }));
  await waitFor(async () => expect(await makeTask()).toBeEnabled());
  expect(api.decideInboxItem).toHaveBeenCalledWith("one", { action: "refresh", evidence_revision: 2, expected_revision: 1, operation_id: expect.any(String) });
});

test("set-aside and sorted items say where they went", async () => {
  server = [
    item("a", "Later", { status: "deferred", until: "2030-01-04" }), item("b", "Linked", { status: "linked", task_id: "t1" }),
    item("c", "Orphan", { status: "linked" }), item("d", "Whole", { status: "split" }),
  ];
  show({ tasks: [task("t1", "Lab report")] });
  expect(await screen.findByText("Nothing to sort")).toBeVisible();
  await userEvent.click(screen.getByRole("radio", { name: "Set aside" }));
  expect(screen.getByText("Back on Jan 4")).toBeVisible();
  expect(screen.getByRole("button", { name: "Move back: Later" })).toBeEnabled();
  await userEvent.click(screen.getByRole("radio", { name: "Sorted" }));
  expect(screen.getByText("Task: Lab report")).toBeVisible();
  expect(screen.getByText("The linked task was removed")).toBeVisible();
  expect(screen.getAllByRole("button", { name: /^Move back: / })).toHaveLength(1);
});

test("an older service without the Inbox is named plainly, and Retry works", async () => {
  vi.mocked(api.listInboxItems).mockRejectedValueOnce(new api.ApiError("Not found", undefined, 404));
  show();
  expect(await screen.findByRole("alert")).toHaveTextContent(/does not have the Inbox yet. Update BearPlans and restart it/);
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await makeTask()).toBeVisible();
});

test("a failed refresh is not reported as a failed save", async () => {
  vi.mocked(api.createInboxItem).mockResolvedValue(item("two", "Safe"));
  show();
  await makeTask();
  vi.mocked(api.listInboxItems).mockRejectedValue(lost());
  await userEvent.type(box(), "Safe{Enter}");
  expect(await screen.findByText("Added to Inbox.")).toBeVisible();
  expect(await screen.findByRole("alert")).toHaveTextContent(/list could not refresh/);
  expect(box()).toHaveValue("");
});

test("a value the service would refuse as unreadable is never stored, so the Inbox keeps working", async () => {
  vi.mocked(api.createInboxItem).mockResolvedValue(item("two", "Buy film"));
  show();
  await choose("Bring back later");
  const date = screen.getByLabelText("Bring back on");
  expect(date).toHaveAttribute("max", "9999-12-24");
  fireEvent.change(date, { target: { value: "202612-01-04" } });
  fireEvent.submit(date.closest("form")!);
  expect(api.decideInboxItem).not.toHaveBeenCalled();
  expect(localStorage.getItem(INBOX_PENDING_KEY)).toBeNull();
  await userEvent.type(box(), "Buy film{Enter}");
  expect(api.createInboxItem).toHaveBeenCalledTimes(1);
});

test("an edit started before another window's change is refused once, then saved on the version shown", async () => {
  const { rerender, props } = show();
  await choose("Edit");
  await userEvent.type(screen.getByLabelText("Text"), " tomorrow");
  server = [item("one", "Changed elsewhere", { revision: 2 })];
  rerender(<Inbox {...props} visible={false} />); rerender(<Inbox {...props} visible />);
  await screen.findByText("Changed elsewhere");
  vi.mocked(api.decideInboxItem).mockRejectedValueOnce(conflict()).mockResolvedValue(result(item("one", "x", { revision: 3 })));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(vi.mocked(api.decideInboxItem).mock.calls[0][1]).toMatchObject({ expected_revision: 1 });
  expect(await screen.findByText(/This changed elsewhere/)).toBeVisible();
  expect(screen.getByLabelText("Text")).toHaveValue(`${thought.text} tomorrow`);
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(vi.mocked(api.decideInboxItem).mock.calls[1][1]).toMatchObject({ expected_revision: 2, text: `${thought.text} tomorrow` });
});

test("a refused save whose item is gone still shows the message and the typed words", async () => {
  show();
  await choose("Edit");
  await userEvent.type(screen.getByLabelText("Text"), " tomorrow");
  server = [];
  vi.mocked(api.decideInboxItem).mockRejectedValueOnce(conflict());
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(`${thought.text} tomorrow`);
});

test("focus reaches the list after Park", async () => {
  vi.mocked(api.decideInboxItem).mockImplementation(async () => { server = [{ ...thought, status: "parked", revision: 2 }]; return result(server[0]); });
  show();
  await choose("Park");
  await screen.findByText("Parked.");
  await waitFor(() => expect(document.activeElement).toHaveAttribute("id", "inbox-list-heading"));
});

test("your own edit does not make another draft of that item look changed elsewhere", async () => {
  const { props } = show();
  await userEvent.click(await makeTask());
  expect(props.onCheckDay).toHaveBeenCalledTimes(2);
  await userEvent.type(screen.getByLabelText("Title"), "!");
  await choose("Edit");
  await userEvent.type(screen.getByLabelText("Text"), " soon");
  server = [item("one", `${thought.text} soon`, { revision: 2 })];
  vi.mocked(api.decideInboxItem).mockResolvedValue(result(server[0]));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText("Saved.");
  await userEvent.click(await makeTask());
  expect(screen.getByLabelText("Title")).toHaveValue(`${thought.text}!`);
  await userEvent.click(screen.getByRole("button", { name: "Add task" }));
  expect(vi.mocked(api.decideInboxItem).mock.calls[1][1]).toMatchObject({ action: "create", expected_revision: 2 });
});

test("an email suggestion shows its source as text and fills the due date", async () => {
  const mail: api.InboxMail = { mailbox: "berkeley", subject: "<b>Lab 3</b>", sender: "berkeley.edu", received: "2026-12-20", quote: "Submit the lab report by Friday",
    due: "2026-12-25", link: "https://mail.google.com/mail/?authuser=x#all/m1" };
  server = [item("m", "Submit the lab report", { mail }), item("old", "Old one", { mail: { ...mail, due: "2026-12-18", link: null } })];
  vi.mocked(api.decideInboxItem).mockResolvedValue(result(item("m", "Submit the lab report", { status: "linked", task_id: "t", mail })));
  show();
  expect(await screen.findByText(/Due Fri, Dec 25 · <b>Lab 3<\/b> · berkeley\.edu · Dec 20/)).toBeVisible();
  expect(screen.getAllByRole("link", { name: "Open in Gmail" })).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Make a task: Old one" }));
  expect(screen.getByLabelText("Due date (optional)")).toHaveValue("");
  await userEvent.click(screen.getByRole("button", { name: "Make a task: Submit the lab report" }));
  expect(screen.getByLabelText("Due date (optional)")).toHaveValue("2026-12-25");
  await userEvent.click(screen.getByRole("button", { name: "Add task" }));
  expect(api.decideInboxItem).toHaveBeenCalledWith("m", expect.objectContaining({ action: "create", title: "Submit the lab report", deadline: "2026-12-25" }));
});

test("the project picker leaves out a finished project", async () => {
  show({ projects: [{ ...projects[0], completed_at: at }, projects[1]], selectedProjectId: null });
  await userEvent.click(await makeTask());
  const picker = within(screen.getByRole("form", { name: /^Make a task/ })).getByLabelText("Project");
  expect(within(picker).getAllByRole("option").map((option) => option.textContent)).toEqual(["Computer science"]);
  expect(picker).toHaveValue("cs");
});
