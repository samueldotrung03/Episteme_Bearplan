import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useMemo, useState } from "react";
import { vi } from "vitest";
import { ApiError, type Placement, type Project, type Task } from "./api";
import type { Idea, IdeaDetails, ProjectIdeas } from "./ideasApi";
import { NO_REQUESTS, ProjectMindmap, type ProjectMindmapProps } from "./ProjectMindmap";
import { chooseRowAction } from "./test-rowMenu";

const at = "2026-12-25T12:00:00Z";
const project: Project = { id: "p", name: "History essay", is_default: false, completed_at: null, created_at: at, updated_at: at, revision: 1 };
function task(id: string, title: string, parent_id: string | null = null, over: Partial<Task> = {}): Task {
  return {
    id, title, parent_id, project_id: "p", notes: "", deadline: null, estimate_minutes: null, completed: false, completed_at: null,
    subtask_count: 0, completed_subtask_count: 0, created_at: at, updated_at: at, revision: 1, ...over,
  };
}
const idea = (id: string, title: string, over: Partial<Idea> = {}): Idea => ({
  id, title, project_id: "p", top_level: false, parent_id: null, deadline: null, estimate_minutes: null, missing: ["level", "deadline", "estimate"], created_at: at, updated_at: at, ...over,
});
const tasks = [
  task("research", "Research"),
  task("sources", "Find sources", "research"),
  task("library", "Library search", "sources", { completed: true }),
  task("ask", "Ask the TA", "sources"),
  task("draft", "Draft", null, { deadline: "2026-12-29", estimate_minutes: 90 }),
  task("submit", "Submit"),
];
const archives = idea("i1", "Compare two archives");
const friend = idea("i2", "Ask a friend");

const sent: { url: string; method: string; body: unknown }[] = [];
/** Refuses the next request with these words. */
let refusal: string | null = null;
/** Keeps the next request waiting until this is settled. */
let wait: Promise<void> | null = null;
function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => {
  sent.length = 0;
  refusal = null;
  wait = null;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    sent.push({ url: String(input), method: init?.method ?? "GET", body });
    const waiting = wait;
    wait = null;
    await waiting;
    if (refusal) {
      const message = refusal;
      refusal = null;
      return new Response(JSON.stringify({ error: { message } }), { status: 422 });
    }
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    const known = [archives, friend].find((item) => String(input).endsWith(`/${item.id}`));
    return new Response(JSON.stringify({ ...(known ?? idea("made", "")), ...body }), { status: 200 });
  });
});

function view({ ideas = [], ...over }: Partial<Omit<ProjectMindmapProps, "ideas">> & { ideas?: Idea[] } = {}) {
  const props = {
    project, tasks, progress: { completed: 1, total: 4 }, today: "2026-12-25", locked: false,
    onMove: vi.fn<ProjectMindmapProps["onMove"]>(async () => null), onAddTask: vi.fn(), onAddSubtask: vi.fn(), onEditTask: vi.fn(), onEditProject: vi.fn(),
    onFinishIdea: vi.fn(async (_idea: Idea, _details: IdeaDetails) => {}), onIdeasDone: vi.fn(), ...over,
  };
  /** The page's own buttons: Add idea, and a view that is locked while there are ideas. */
  function Page() {
    const [list, setList] = useState<readonly Idea[]>(ideas);
    const [requests, setRequests] = useState(NO_REQUESTS);
    const held = useMemo<ProjectIdeas>(() => ({ list, loading: false, error: null, retry: () => {}, change: setList }), [list]);
    return <>
      <button type="button" onClick={() => setRequests((current) => ({ ...current, add: current.add + 1 }))}>Add idea</button>
      <button type="button" onClick={() => setRequests((current) => ({ ...current, finish: current.finish + 1 }))}>Tree</button>
      <ProjectMindmap {...props} ideas={held} requests={requests} />
    </>;
  }
  render(<Page />);
  return props;
}
const node = (name: string | RegExp) => screen.getByRole("group", { name });
const ideaNode = (title: string) => screen.getByRole("button", { name: new RegExp(`^${title}, Needs details(, Selected)?$`) });
const panel = () => screen.getByRole("complementary", { name: "Finish these first" });

test("each node says what it is, where it is and how far it is", () => {
  view();
  expect(node("History essay, project, 1 of 4 done")).toBeInTheDocument();
  expect(node("Research, main task, 0 of 1 done")).toBeInTheDocument();
  expect(node("Find sources, subtask of Research, 1 of 2 done")).toBeInTheDocument();
  expect(node("Library search, subtask of Find sources, Done")).toBeInTheDocument();
  expect(node("Draft, main task, Dec 29 · 1 h 30 min")).toBeInTheDocument();
  expect(node("Submit, main task")).toBeInTheDocument();
});

test("a branch has its main task's mark, in the Tree's order", () => {
  view();
  expect([/^Research,/, /^Library search,/, /^Draft,/, /^Submit,/].map((name) => node(name).dataset.mark)).toEqual(["circle", "circle", "square", "diamond"]);
});

test("the menus edit, and add a subtask down to the second level", async () => {
  const user = userEvent.setup();
  const { onEditTask, onEditProject, onAddSubtask } = view();
  await chooseRowAction(user, "Draft", "Edit");
  expect(onEditTask).toHaveBeenCalledWith(tasks[4]);
  await chooseRowAction(user, "History essay", "Edit project");
  expect(onEditProject).toHaveBeenCalled();
  await chooseRowAction(user, "Find sources", "Add subtask");
  expect(onAddSubtask).toHaveBeenCalledWith(tasks[1]);
  await user.click(screen.getByRole("button", { name: "More actions for Ask the TA" }));
  expect(await screen.findByRole("menuitem", { name: "Move to…" })).toBeInTheDocument();
  expect(screen.queryByRole("menuitem", { name: "Add subtask" })).not.toBeInTheDocument();
});

describe('the "+" on a box', () => {
  const plus = (title: string) => screen.queryByRole("button", { name: `Add a subtask to ${title}` });
  const toProject = () => screen.getByRole("button", { name: "Add a task to History essay" });

  test("adds a subtask to its task, and a task to the project", async () => {
    const user = userEvent.setup();
    const { onAddTask, onAddSubtask } = view();
    await user.click(plus("Find sources")!);
    expect(onAddSubtask).toHaveBeenCalledWith(tasks[1]);
    plus("Draft")!.focus();
    await user.keyboard("{Enter}");
    expect(onAddSubtask).toHaveBeenLastCalledWith(tasks[4]);
    await user.click(toProject());
    expect(onAddTask).toHaveBeenCalledWith(toProject());
  });

  test("is only on tasks that can take a subtask", () => {
    const placement: Placement = { id: "x", task_id: "submit", planned_date: "2026-12-26", created_at: at, updated_at: at, revision: 1 };
    view({ tasks: [...tasks, task("old", "Pick a topic", null, { completed: true })], placements: [placement], ideas: [archives] });
    for (const title of ["Research", "Find sources", "Draft"]) expect(plus(title)).toBeInTheDocument();
    // Third level, finished, planned itself, and an idea.
    for (const title of ["Ask the TA", "Library search", "Pick a topic", "Submit", archives.title]) expect(plus(title)).not.toBeInTheDocument();
  });

  test("is on the side that faces away from the project", () => {
    view();
    const box = (name: RegExp) => ({ left: parseFloat(node(name).style.left), width: parseFloat(node(name).style.width) });
    const project = box(/^History essay,/);
    const sides = ["Research", "Find sources", "Draft", "Submit"].map((title) => {
      const { left } = box(new RegExp(`^${title},`));
      const side = plus(title)!.dataset.side;
      expect(side).toBe(left > project.left ? "right" : "left");
      return side;
    });
    expect(new Set(sides).size).toBe(2);
  });

  test("starts no drag of the box and no pan of the canvas", () => {
    const { onMove } = view();
    const map = node("Map");
    map.scrollLeft = 50;
    const pointer = (type: string, target: Element, x: number) => fireEvent(target, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 0 }));
    for (const button of [plus("Draft")!, toProject()]) {
      pointer("pointerdown", button, 0);
      pointer("pointermove", node(/^Research,/), 100);
      expect(node(/^Draft,/)).not.toHaveAttribute("data-dragged");
      pointer("pointerup", node(/^Research,/), 100);
    }
    expect(onMove).not.toHaveBeenCalled();
    expect(map.scrollLeft).toBe(50);
  });

  test("does nothing while the page is locked", async () => {
    const user = userEvent.setup();
    const { onAddTask, onAddSubtask } = view({ locked: true });
    for (const button of [plus("Draft")!, toProject()]) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      await user.click(button);
    }
    expect(onAddTask).not.toHaveBeenCalled();
    expect(onAddSubtask).not.toHaveBeenCalled();
  });
});

describe("ideas", () => {
  test("Add idea opens a field that Enter saves at once", async () => {
    const user = userEvent.setup();
    view();
    expect(screen.queryByText("Ideas saved")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add idea" }));
    const field = await screen.findByRole("textbox", { name: "Idea" });
    await waitFor(() => expect(field).toHaveFocus());
    await user.type(field, "  Visit the museum {Enter}");
    expect(await screen.findByRole("button", { name: /^Visit the museum/ })).toBeInTheDocument();
    expect(sent).toEqual([{ url: "/api/projects/p/ideas", method: "POST", body: { title: "Visit the museum" } }]);
    expect(screen.queryByRole("textbox", { name: "Idea" })).not.toBeInTheDocument();
    expect(screen.getByText("Ideas saved")).toBeInTheDocument();
    expect(screen.getByText("1 idea needs details before Tree or Planner")).toBeInTheDocument();
  });

  test("Escape leaves an empty new idea, and nothing is sent", async () => {
    const user = userEvent.setup();
    view();
    await user.click(screen.getByRole("button", { name: "Add idea" }));
    await user.type(await screen.findByRole("textbox", { name: "Idea" }), "{Escape}");
    expect(screen.queryByRole("textbox", { name: "Idea" })).not.toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  test("a failed save says so, keeps the text and can be tried again", async () => {
    const user = userEvent.setup();
    view();
    await user.click(screen.getByRole("button", { name: "Add idea" }));
    refusal = "Could not save the idea.";
    await user.type(await screen.findByRole("textbox", { name: "Idea" }), "Visit the museum{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save the idea.");
    expect(screen.getByRole("textbox", { name: "Idea" })).toHaveValue("Visit the museum");
    expect(screen.getByText("Idea not saved")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /^Visit the museum/ })).toBeInTheDocument();
    expect(sent).toHaveLength(2);
  });

  test("after a failed save the text stays when the field is left, and corrected text is saved by leaving", async () => {
    const user = userEvent.setup();
    view();
    await user.click(screen.getByRole("button", { name: "Add idea" }));
    const field = await screen.findByRole("textbox", { name: "Idea" });
    refusal = "Could not save the idea.";
    await user.type(field, "Visit the museum{Enter}");
    await screen.findByRole("alert");
    await user.click(document.body);
    expect(field).toHaveValue("Visit the museum");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    await user.type(field, "s");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(field).not.toHaveAttribute("aria-invalid");
    await user.click(document.body);
    expect(await screen.findByRole("button", { name: /^Visit the museums/ })).toBeInTheDocument();
    expect(sent[1].body).toEqual({ title: "Visit the museums" });
  });

  test("a slow rename closes only its own field", async () => {
    const user = userEvent.setup();
    view({ ideas: [archives, friend] });
    await chooseRowAction(user, archives.title, "Rename");
    const first = await screen.findByRole("textbox", { name: "Rename Compare two archives" });
    await user.clear(first);
    const answer = deferred();
    wait = answer.promise;
    await user.type(first, "Compare archives{Enter}");
    await chooseRowAction(user, friend.title, "Rename");
    const second = await screen.findByRole("textbox", { name: "Rename Ask a friend" });
    await waitFor(() => expect(second).toHaveFocus());
    await user.clear(second);
    await user.type(second, "Ask a cousin");
    await act(async () => { answer.resolve(); });
    await waitFor(() => expect(ideaNode("Compare archives")).toBeInTheDocument());
    expect(second).toBeInTheDocument();
    expect(second).toHaveValue("Ask a cousin");
    expect(second).toHaveFocus();
  });

  test("a rename that was not saved keeps its field and text while another idea is renamed", async () => {
    const user = userEvent.setup();
    view({ ideas: [archives, friend] });
    await chooseRowAction(user, archives.title, "Rename");
    const first = await screen.findByRole("textbox", { name: "Rename Compare two archives" });
    await user.clear(first);
    refusal = "Could not save the idea.";
    await user.type(first, "Compare archives{Enter}");
    await screen.findByRole("alert");
    await chooseRowAction(user, friend.title, "Rename");
    const second = await screen.findByRole("textbox", { name: "Rename Ask a friend" });
    await waitFor(() => expect(second).toHaveFocus());
    await user.keyboard("{Escape}");
    expect(second).not.toBeInTheDocument();
    expect(first).toHaveValue("Compare archives");
    expect(screen.getByText("Idea not saved")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(ideaNode("Compare archives")).toBeInTheDocument());
    expect(screen.getByText("Ideas saved")).toBeInTheDocument();
  });

  test("Rename saves the new title, and Escape keeps the old one", async () => {
    const user = userEvent.setup();
    view({ ideas: [archives] });
    await chooseRowAction(user, archives.title, "Rename");
    let field = await screen.findByRole("textbox", { name: "Rename Compare two archives" });
    await user.clear(field);
    await user.type(field, "Other{Escape}");
    expect(ideaNode("Compare two archives")).toBeInTheDocument();
    expect(sent).toEqual([]);
    await chooseRowAction(user, archives.title, "Rename");
    field = await screen.findByRole("textbox", { name: "Rename Compare two archives" });
    await user.clear(field);
    await user.type(field, "Compare archives{Enter}");
    await waitFor(() => expect(ideaNode("Compare archives")).toBeInTheDocument());
    expect(sent).toEqual([{ url: "/api/ideas/i1", method: "PATCH", body: { title: "Compare archives" } }]);
  });

  test("Delete asks first, then removes the idea", async () => {
    const user = userEvent.setup();
    view({ ideas: [archives, friend] });
    await chooseRowAction(user, archives.title, "Delete");
    const dialog = await screen.findByRole("dialog", { name: "Delete “Compare two archives”?" });
    expect(sent).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Delete idea" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Compare two archives/ })).not.toBeInTheDocument());
    expect(sent).toEqual([{ url: "/api/ideas/i1", method: "DELETE", body: undefined }]);
    await waitFor(() => expect(ideaNode("Ask a friend")).toBeInTheDocument());
  });

  test("an idea is a button that says it needs details, and when it is selected", async () => {
    const user = userEvent.setup();
    // Even with nothing missing, it is an idea until it has become a task.
    view({ ideas: [{ ...archives, missing: [] }] });
    const button = screen.getByRole("button", { name: "Compare two archives, Needs details" });
    button.focus();
    await user.keyboard("{Enter}");
    expect(button).toHaveAccessibleName("Compare two archives, Needs details, Selected");
    expect(panel()).toBeInTheDocument();
  });
});

describe("Finish these first", () => {
  test("opens beside the canvas on the first idea, also when a locked view is pressed", async () => {
    const user = userEvent.setup();
    view({ ideas: [archives, friend] });
    expect(screen.getByText("2 ideas need details before Tree or Planner")).toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Finish these first" }));
    await waitFor(() => expect(within(panel()).getByRole("heading", { name: archives.title })).toHaveFocus());
    expect(ideaNode("Compare two archives")).toHaveAttribute("aria-pressed", "true");
    await user.click(within(panel()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tree" }));
    expect(panel()).toBeInTheDocument();
  });

  test("a card selects its node, and a node its card", async () => {
    const user = userEvent.setup();
    view({ ideas: [archives, friend] });
    await user.click(ideaNode("Ask a friend"));
    const card = (title: string) => within(panel()).getByRole("heading", { name: title }).closest("li")!;
    expect(card("Ask a friend")).toHaveAttribute("aria-current", "true");
    await user.click(within(card(archives.title)).getByLabelText("Due date"));
    expect(card(archives.title)).toHaveAttribute("aria-current", "true");
    expect(ideaNode("Compare two archives")).toHaveAttribute("aria-pressed", "true");
    expect(ideaNode("Ask a friend")).toHaveAttribute("aria-pressed", "false");
  });

  test("a finished idea leaves, focus goes to the next card, and after the last the page is told", async () => {
    const user = userEvent.setup();
    const ready = { parent_id: "research", deadline: "2027-01-13", missing: ["estimate" as const] };
    const { onFinishIdea, onIdeasDone } = view({ ideas: [{ ...archives, ...ready }, { ...friend, ...ready }] });
    await user.click(screen.getByRole("button", { name: "Finish these first" }));
    const finish = async (title: string) => {
      const card = within(within(panel()).getByRole("heading", { name: title }).closest("li")!);
      await user.type(card.getByLabelText(/^Time estimate/), "60");
      await user.click(card.getByRole("button", { name: "Save details" }));
    };
    await finish(archives.title);
    await waitFor(() => expect(within(panel()).getByRole("heading", { name: friend.title })).toHaveFocus());
    expect(onFinishIdea).toHaveBeenCalledWith(expect.objectContaining({ id: "i1" }), { parent_id: "research", deadline: "2027-01-13", estimate_minutes: 60 });
    expect(screen.queryByRole("button", { name: /^Compare two archives/ })).not.toBeInTheDocument();
    expect(screen.getByText("Compare two archives is now a task")).toBeInTheDocument();
    expect(onIdeasDone).not.toHaveBeenCalled();
    await finish(friend.title);
    await waitFor(() => expect(onIdeasDone).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.getByText("Ask a friend is now a task. Tree and Planner are open")).toBeInTheDocument();
  });

  describe("while an answer is awaited", () => {
    const ready = { top_level: true, deadline: "2027-01-13", estimate_minutes: 30, missing: [] };
    const heading = (title: string) => within(panel()).getByRole("heading", { name: title });
    const save = (user: ReturnType<typeof userEvent.setup>, title: string) => user.click(within(heading(title).closest("li")!).getByRole("button", { name: "Save details" }));

    test("two ideas finished together leave one after the other, and then the page is told", async () => {
      const user = userEvent.setup();
      const answers = { i1: deferred(), i2: deferred() };
      const { onIdeasDone } = view({ ideas: [{ ...archives, ...ready }, { ...friend, ...ready }], onFinishIdea: vi.fn((item: Idea) => answers[item.id as "i1" | "i2"].promise) });
      await user.click(screen.getByRole("button", { name: "Finish these first" }));
      await save(user, archives.title);
      await save(user, friend.title);
      const second = within(heading(friend.title).closest("li")!).getByRole("button", { name: "Saving…" });
      expect(second).toHaveFocus();
      await act(async () => { answers.i1.resolve(); });
      expect(within(panel()).queryByRole("heading", { name: archives.title })).not.toBeInTheDocument();
      // Already in a card that stays, so it stays there, also once the panel has settled.
      expect(second).toHaveFocus();
      await act(() => new Promise<void>((resolve) => { setTimeout(resolve, 400); }));
      expect(second).toHaveFocus();
      expect(onIdeasDone).not.toHaveBeenCalled();
      await act(async () => { answers.i2.resolve(); });
      expect(screen.getByText("Ask a friend is now a task. Tree and Planner are open")).toBeInTheDocument();
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
      expect(onIdeasDone).toHaveBeenCalledTimes(1);
    });

    test("an idea added during the last finish keeps the other views locked", async () => {
      const user = userEvent.setup();
      const answer = deferred();
      const { onIdeasDone } = view({ ideas: [{ ...archives, ...ready }], onFinishIdea: vi.fn(() => answer.promise) });
      await user.click(screen.getByRole("button", { name: "Finish these first" }));
      await save(user, archives.title);
      await user.click(screen.getByRole("button", { name: "Add idea" }));
      await user.type(await screen.findByRole("textbox", { name: "Idea" }), "Visit the museum{Enter}");
      // The new idea has the focus, on the map: that is somewhere else than in the card that goes.
      await waitFor(() => expect(ideaNode("Visit the museum")).toHaveFocus());
      await act(async () => { answer.resolve(); });
      expect(screen.getByText("Compare two archives is now a task")).toBeInTheDocument();
      expect(heading("Visit the museum")).toBeInTheDocument();
      await settled();
      expect(ideaNode("Visit the museum")).toHaveFocus();
      expect(onIdeasDone).not.toHaveBeenCalled();
    });

    /** Longer than a move of the focus goes on looking for it. */
    const settled = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 400); }));

    test("someone who has left the card keeps their place when its idea is finished", async () => {
      const user = userEvent.setup();
      const answer = deferred();
      view({ ideas: [{ ...archives, ...ready }, { ...friend, ...ready }], onFinishIdea: vi.fn(() => answer.promise) });
      await user.click(screen.getByRole("button", { name: "Finish these first" }));
      await save(user, archives.title);
      const zoom = screen.getByRole("button", { name: "Zoom in" });
      await user.click(zoom);
      expect(zoom).toHaveFocus();
      await act(async () => { answer.resolve(); });
      expect(within(panel()).queryByRole("heading", { name: archives.title })).not.toBeInTheDocument();
      await settled();
      expect(zoom).toHaveFocus();
    });

    test.each([
      { from: "the card", leave: () => {} },
      { from: "nothing", leave: () => (document.activeElement as HTMLElement).blur() },
      { from: "its box on the map", leave: () => ideaNode(archives.title).focus() },
    ])("the focus goes from $from to the next card", async ({ leave }) => {
      const user = userEvent.setup();
      const answer = deferred();
      view({ ideas: [{ ...archives, ...ready }, { ...friend, ...ready }], onFinishIdea: vi.fn(() => answer.promise) });
      await user.click(screen.getByRole("button", { name: "Finish these first" }));
      await save(user, archives.title);
      await settled();
      act(leave);
      await act(async () => { answer.resolve(); });
      await waitFor(() => expect(heading(friend.title)).toHaveFocus());
    });

    test.each([{ stays: true }, { stays: false }])("an open new-idea field takes the focus after the last finish only if it was in the card (elsewhere: $stays)", async ({ stays }) => {
      const user = userEvent.setup();
      const answer = deferred();
      view({ ideas: [{ ...archives, ...ready }], onFinishIdea: vi.fn(() => answer.promise) });
      await user.click(screen.getByRole("button", { name: "Finish these first" }));
      await user.click(screen.getByRole("button", { name: "Add idea" }));
      const field = await screen.findByRole("textbox", { name: "Idea" });
      // A title that could not be saved keeps its field when it is left.
      refusal = "Could not save the idea.";
      await user.type(field, "Visit{Enter}");
      await screen.findByRole("alert");
      await save(user, archives.title);
      await settled();
      const zoom = screen.getByRole("button", { name: "Zoom in" });
      if (stays) await user.click(zoom);
      await act(async () => { answer.resolve(); });
      expect(screen.getByText("Compare two archives is now a task")).toBeInTheDocument();
      await settled();
      expect(stays ? zoom : field).toHaveFocus();
    });

    test("an idea being written during the last finish keeps its field and the focus", async () => {
      const user = userEvent.setup();
      const answer = deferred();
      const { onIdeasDone } = view({ ideas: [{ ...archives, ...ready }], onFinishIdea: vi.fn(() => answer.promise) });
      await user.click(screen.getByRole("button", { name: "Finish these first" }));
      await save(user, archives.title);
      await user.click(screen.getByRole("button", { name: "Add idea" }));
      const field = await screen.findByRole("textbox", { name: "Idea" });
      await user.type(field, "Visit");
      await act(async () => { answer.resolve(); });
      expect(screen.getByText("Compare two archives is now a task")).toBeInTheDocument();
      expect(field).toHaveFocus();
      expect(field).toHaveValue("Visit");
      expect(onIdeasDone).not.toHaveBeenCalled();
    });
  });
});

describe("moving a task", () => {
  /** jsdom has no PointerEvent; a MouseEvent carries the button and position. */
  const pointer = (type: string, target: Element, x: number, y = 0) => fireEvent(target, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }));
  const drag = (from: RegExp, to: RegExp) => {
    pointer("pointerdown", node(from), 0);
    pointer("pointermove", node(to), 100);
  };
  const drop = async (on: RegExp) => { await act(async () => { pointer("pointerup", node(on), 100); }); };

  test("dropping a node on another, or on the project, moves it there", async () => {
    const { onMove } = view();
    drag(/^Draft,/, /^Research,/);
    expect(node(/^Research,/)).toHaveAttribute("data-dropping");
    await drop(/^Research,/);
    expect(onMove).toHaveBeenLastCalledWith(tasks[4], "research", "");
    drag(/^Ask the TA,/, /^History essay,/);
    await drop(/^History essay,/);
    expect(onMove).toHaveBeenLastCalledWith(tasks[3], null, "");
  });

  test("a place that does not fit is refused", async () => {
    const { onMove } = view();
    // Under its own subtask, under a finished task, too deep, and where it already is.
    for (const [from, to] of [[/^Find sources,/, /^Ask the TA,/], [/^Submit,/, /^Library search,/], [/^Submit,/, /^Ask the TA,/], [/^Find sources,/, /^Research,/], [/^Submit,/, /^History essay,/]]) {
      drag(from, to);
      expect(node(to)).not.toHaveAttribute("data-dropping");
      expect(node(to)).toHaveAttribute("data-refused");
      await drop(to);
      expect(node(to)).not.toHaveAttribute("data-refused");
    }
    // Three levels tall, so it fits nowhere else and cannot be picked up at all.
    drag(/^Research,/, /^Draft,/);
    expect(node(/^Research,/)).not.toHaveAttribute("data-dragged");
    await drop(/^Draft,/);
    expect(onMove).not.toHaveBeenCalled();
  });

  test("the card that follows the pointer stays inside the window", () => {
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(300);
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(60);
    try {
      view();
      const at = () => document.querySelector<HTMLElement>(".mindmap-drag-card")!.style.translate;
      pointer("pointerdown", node(/^Draft,/), 0);
      pointer("pointermove", node(/^Research,/), 100, 50);
      expect(at()).toBe("112px 62px");
      // Over the same box, so nothing is rendered again.
      pointer("pointermove", node(/^Research,/), window.innerWidth - 5, window.innerHeight - 5);
      expect(at()).toBe(`${window.innerWidth - 312}px ${window.innerHeight - 72}px`);
      pointer("pointermove", node(/^Library search,/), window.innerWidth - 5, 50);
      expect(at()).toBe(`${window.innerWidth - 312}px 62px`);
      fireEvent.keyDown(window, { key: "Escape" });
    } finally { width.mockRestore(); height.mockRestore(); }
  });

  test("Escape and a small movement move nothing", async () => {
    const { onMove } = view();
    drag(/^Draft,/, /^Research,/);
    fireEvent.keyDown(window, { key: "Escape" });
    await drop(/^Research,/);
    pointer("pointerdown", node(/^Draft,/), 0);
    pointer("pointermove", node(/^Research,/), 3);
    await drop(/^Draft,/);
    expect(onMove).not.toHaveBeenCalled();
  });

  test("Move to… offers only places that fit, and Undo puts the task back", async () => {
    const user = userEvent.setup();
    const { onMove } = view({ onMove: vi.fn<ProjectMindmapProps["onMove"]>(async () => "sources") });
    await chooseRowAction(user, "Ask the TA", "Move to…");
    const dialog = await screen.findByRole("dialog", { name: "Move “Ask the TA” to" });
    const places = within(within(dialog).getByRole("list", { name: "Places" })).getAllByRole("button").map((item) => item.textContent);
    expect(places).toEqual(["Main task in History essay", "Subtask of Research", "Subtask of Draft", "Subtask of Submit"]);
    await user.click(within(dialog).getByRole("button", { name: "Subtask of Draft" }));
    expect(onMove).toHaveBeenLastCalledWith(tasks[3], "draft", "");
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(onMove).toHaveBeenLastCalledWith(tasks[3], "sources", "Moved Ask the TA back."));
  });

  const menu = (title: string) => screen.getByRole("button", { name: `More actions for ${title}` });

  test("Tab after a move reaches Undo, Shift+Tab goes back, and Tab goes on from there", async () => {
    const user = userEvent.setup();
    view();
    await chooseRowAction(user, "Ask the TA", "Move to…");
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Subtask of Draft" }));
    const undo = await screen.findByRole("button", { name: "Undo" });
    await waitFor(() => expect(menu("Ask the TA")).toHaveFocus());
    await user.tab();
    expect(undo).toHaveFocus();
    await user.tab({ shift: true });
    expect(menu("Ask the TA")).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(menu("Draft")).toHaveFocus();
  });

  test("a second move while Undo is showing makes it wait, with the reason, and then it is about that move", async () => {
    const answer = deferred();
    const onMove = vi.fn<ProjectMindmapProps["onMove"]>().mockResolvedValueOnce(null).mockImplementationOnce(async () => { await answer.promise; return "sources"; });
    view({ onMove });
    drag(/^Draft,/, /^Research,/);
    await drop(/^Research,/);
    expect(screen.getByText("Moved Draft.")).toBeInTheDocument();
    drag(/^Ask the TA,/, /^History essay,/);
    await drop(/^History essay,/);
    const undo = screen.getByRole("button", { name: "Undo" });
    expect(undo).toHaveAttribute("aria-disabled", "true");
    expect(undo).toHaveAccessibleDescription("Undo works again once the tasks are saved and up to date.");
    fireEvent.click(undo);
    expect(onMove).toHaveBeenCalledTimes(2);
    await act(async () => { answer.resolve(); });
    expect(screen.getByText("Moved Ask the TA.")).toBeInTheDocument();
    expect(screen.queryByText("Moved Draft.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo" })).not.toHaveAttribute("aria-disabled");
  });

  test("Undo does not put a task back under one that is now done", async () => {
    const user = userEvent.setup();
    const { onMove } = view({ onMove: vi.fn<ProjectMindmapProps["onMove"]>(async () => "library") });
    drag(/^Submit,/, /^Draft,/);
    await drop(/^Draft,/);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText("Can’t undo: Library search is now done.")).toBeInTheDocument();
    expect(onMove).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(menu("Submit")).toHaveFocus());
  });

  test("why a move was refused goes after a while", async () => {
    vi.useFakeTimers();
    try {
      view({ onMove: vi.fn<ProjectMindmapProps["onMove"]>().mockRejectedValue(new ApiError("That task is finished.")) });
      drag(/^Draft,/, /^Research,/);
      await drop(/^Research,/);
      expect(screen.getByRole("alert")).toHaveTextContent("That task is finished.");
      act(() => { vi.advanceTimersByTime(10_000); });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  test("a refused move says why", async () => {
    view({ onMove: vi.fn<ProjectMindmapProps["onMove"]>().mockRejectedValue(new ApiError("That task is finished.")) });
    drag(/^Draft,/, /^Research,/);
    await drop(/^Research,/);
    expect(await screen.findByRole("alert")).toHaveTextContent("That task is finished.");
  });
});

test("the zoom control goes in steps and back to 100%, and Ctrl with the wheel zooms too", async () => {
  const user = userEvent.setup();
  view();
  const reading = () => screen.getByRole("button", { name: /go back to 100%$/ });
  expect(reading()).toHaveTextContent("100%");
  expect([...reading().querySelectorAll("*"), reading()].flatMap((part) => [...part.childNodes]).filter((part) => part.nodeType === Node.TEXT_NODE).map((part) => part.textContent)).toEqual(["100%"]); // One piece, or the glass puts a gap in it.
  await user.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(reading()).toHaveTextContent("110%");
  await user.click(screen.getByRole("button", { name: "Zoom out" }));
  await user.click(screen.getByRole("button", { name: "Zoom out" }));
  expect(reading()).toHaveTextContent("90%");
  await user.click(reading());
  expect(reading()).toHaveTextContent("100%");
  const map = node("Map");
  fireEvent.wheel(map, { deltaY: -10 });
  expect(reading()).toHaveTextContent("100%");
  fireEvent.wheel(map, { deltaY: -10, ctrlKey: true });
  expect(reading()).toHaveTextContent("110%");
});

test("the map is fitted when it opens and when the panel comes or goes, and otherwise the zoom is the user's", async () => {
  // jsdom lays nothing out: a canvas far smaller than the map.
  const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(300);
  const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);
  try {
    const user = userEvent.setup();
    view({ ideas: [archives] });
    const reading = () => screen.getByRole("button", { name: /go back to 100%$/ });
    expect(reading()).toHaveTextContent("60%");
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    await user.click(screen.getByRole("button", { name: "Add idea" }));
    expect(screen.getByRole("textbox", { name: "Idea" })).toBeInTheDocument();
    expect(reading()).toHaveTextContent("70%");
    await user.click(ideaNode("Compare two archives"));
    expect(reading()).toHaveTextContent("60%");
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    await user.click(within(panel()).getByRole("button", { name: "Close" }));
    expect(reading()).toHaveTextContent("60%");
  } finally { width.mockRestore(); height.mockRestore(); }
});

test.each([300, 800, 1200])("opening the panel moves no box on a canvas %i wide", async (size) => {
  const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(size);
  const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
  try {
    const user = userEvent.setup();
    view({ ideas: [archives, friend] });
    const places = () => [...document.querySelectorAll<HTMLElement>(".mindmap-node")].map(({ id, style }) => [id, style.left, style.top]);
    const before = places();
    width.mockReturnValue(size - 200);
    await user.click(screen.getByRole("button", { name: "Finish these first" }));
    expect(panel()).toBeInTheDocument();
    expect(places()).toEqual(before);
  } finally { width.mockRestore(); height.mockRestore(); }
});

test("a map too large for the canvas opens with the project in the middle", () => {
  const spies = (["offsetWidth", "offsetHeight", "clientWidth", "clientHeight"] as const).map((name) =>
    vi.spyOn(name.startsWith("offset") ? HTMLElement.prototype : Element.prototype, name as "clientWidth", "get").mockReturnValue(200));
  try {
    view();
    expect(screen.getByRole("button", { name: /go back to 100%$/ })).toHaveTextContent("60%");
    const [map, { style }] = [node("Map"), node(/^History essay,/)];
    const middle = (start: string, size: string) => (parseFloat(start) + parseFloat(size) / 2) * 0.6 - 100;
    expect(map.scrollLeft).toBeCloseTo(middle(style.left, style.width), 0);
    expect(map.scrollTop).toBeCloseTo(middle(style.top, style.height), 0);
  } finally { spies.forEach((spy) => spy.mockRestore()); }
});

test("dragging the background moves the canvas", () => {
  view();
  const map = node("Map");
  map.scrollLeft = 50;
  const at = (type: string, x: number) => fireEvent(map, new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 0 }));
  at("pointerdown", 100);
  at("pointermove", 80);
  expect(map.scrollLeft).toBe(70);
  at("pointerup", 80);
  at("pointermove", 10);
  expect(map.scrollLeft).toBe(70);
});

test("a press inside a node's open menu does not move the canvas", async () => {
  const user = userEvent.setup();
  view();
  const map = node("Map");
  await user.click(screen.getByRole("button", { name: "More actions for Draft" }));
  const item = await screen.findByRole("menuitem", { name: "Edit" });
  map.scrollLeft = 50;
  fireEvent(item, new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 0 }));
  fireEvent(item, new MouseEvent("pointermove", { bubbles: true, button: 0, clientX: 80, clientY: 0 }));
  expect(map.scrollLeft).toBe(50);
  expect(map).not.toHaveAttribute("data-panning");
});
