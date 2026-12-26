import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { createRef, useState } from "react";
import { vi } from "vitest";
import type { Planning, Project, Task } from "./api";
import type { Idea } from "./ideasApi";
import { ProjectPage, type ProjectPageView } from "./ProjectPage";
import { ProjectsScreen, type ProjectsScreenProps } from "./Projects";
import { ProjectTree } from "./ProjectTree";
import { chooseRowAction } from "./test-rowMenu";

const at = "2026-12-25T12:00:00Z";
const essay: Project = { id: "p1", name: "Essay", is_default: true, completed_at: null, starting_view: "tree", created_at: at, updated_at: at, revision: 1 };
const lab: Project = { ...essay, id: "p2", name: "Lab", is_default: false, starting_view: "planner" };

function task(id: string, title: string, parent_id: string | null = null, over: Partial<Task> = {}): Task {
  return {
    id, title, parent_id, project_id: "p1", notes: "", deadline: null, estimate_minutes: null, completed: false, completed_at: null,
    subtask_count: 0, completed_subtask_count: 0, created_at: at, updated_at: at, revision: 1, ...over,
  };
}
const tasks = [
  task("a", "Research", null, { subtask_count: 1 }),
  task("b", "Find sources", "a", { subtask_count: 1 }),
  task("c", "Library search", "b"),
];

const sent: { url: string; method: string; body: unknown }[] = [];
const idea: Idea = {
  id: "i", title: "Compare two archives", project_id: "p1", top_level: true, parent_id: null, deadline: "2027-01-13", estimate_minutes: null,
  missing: ["estimate"], created_at: at, updated_at: at,
};
/** The ideas the service has. Reading them is part of opening a page, so it is not in `sent`. */
let served: Idea[] = [];
let readFails = false;
const isIdeasRead = (input: unknown, init?: RequestInit) => String(input).endsWith("/ideas") && !init?.method;
const ideasAnswer = () => readFails ? new Response(JSON.stringify({ error: { message: "Not now." } }), { status: 500 }) : new Response(JSON.stringify({ ideas: served }), { status: 200 });
beforeEach(() => {
  sent.length = 0;
  served = [];
  readFails = false;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (isIdeasRead(input, init)) return ideasAnswer();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    sent.push({ url: String(input), method: init?.method ?? "GET", body });
    const base = String(input).endsWith("/p2") ? lab : init?.method === "POST" ? { ...essay, id: "p3", is_default: false } : essay;
    return new Response(JSON.stringify({ ...base, ...body }), { status: 200, headers: { "Content-Type": "application/json" } });
  });
});

const onAddTask = vi.fn();
function Screen(over: Partial<ProjectsScreenProps>) {
  const [projects, setProjects] = useState<Project[] | null>([essay, lab]);
  const [selectedId, setSelectedId] = useState("p1");
  const [refs] = useState(() => ({ add: createRef<HTMLButtonElement>(), project: createRef<HTMLButtonElement>(), heading: createRef<HTMLHeadingElement>() }));
  return <ProjectsScreen
    visible projects={projects} selected={projects?.find((item) => item.id === selectedId) ?? null} setProjects={setProjects} setSelectedId={setSelectedId}
    onProjectSaved={() => {}} newProjectRequest={0} loadError={null} plan={null} planLoading={false} planError={null} planRefresh={() => {}}
    tasksByProject={{ p1: { tasks, progress: { completed: 0, total: 1 } }, p2: { tasks: [], progress: { completed: 0, total: 0 } } }}
    selectedDay="2026-12-25" mutations={0} onRun={async (work) => { await work(); }} onTrack={() => {}} onStatus={() => {}}
    hasDraft={false} draftProjects={[]} onAddTask={onAddTask} addTaskRef={refs.add} addProjectRef={refs.project} tasksHeadingRef={refs.heading} notices={null}
    {...over}
  />;
}
const openButton = (name: string) => screen.getByRole("button", { name: new RegExp(`^Open\\s?“${name}”$`) });
/** Opens a project's page and waits for its view, which shows once its ideas are read. */
async function openPage(user: UserEvent, name: string) {
  await user.click(openButton(name));
  await waitFor(() => expect(screen.queryByText("Loading…")).not.toBeInTheDocument());
}
const renameButton = (name: string) => screen.getByRole("button", { name: new RegExp(`^Rename\\s?“${name}”$`) });

test("a project opens on its own page, and Back returns to its Open button", async () => {
  const user = userEvent.setup();
  render(<Screen />);
  await openPage(user, "Lab");
  expect(screen.getByRole("heading", { name: "Lab" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Essay" })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Lab" })).toHaveFocus());
  await user.click(screen.getByRole("button", { name: /Projects$/ }));
  expect(screen.getByRole("heading", { name: "Projects" })).toBeInTheDocument();
  await waitFor(() => expect(openButton("Lab")).toHaveFocus());
});

test("Add task on the page uses the shared task dialog", async () => {
  const user = userEvent.setup();
  render(<Screen />);
  await openPage(user, "Essay");
  await user.click(screen.getByRole("button", { name: "Add task" }));
  expect(onAddTask).toHaveBeenCalledWith(expect.any(HTMLElement));
});

test("a tree row's Edit opens the task editor, which will not remove a subtask that has subtasks", async () => {
  const user = userEvent.setup();
  render(<Screen />);
  await openPage(user, "Essay");
  await chooseRowAction(user, "Find sources", "Edit");
  const editor = await screen.findByRole("dialog", { name: "Edit subtask" });
  expect(within(editor).getByLabelText("Title")).toHaveValue("Find sources");
  expect(within(editor).queryByRole("button", { name: "Remove subtask" })).not.toBeInTheDocument();
  expect(within(editor).getByText("To remove this subtask, first remove the subtasks under it.")).toBeInTheDocument();
});

describe("removing a subtask that ideas are set to go under", () => {
  /** Answers the removal reading with `answer`; everything else as usual. Returns how often the ideas were read. */
  function serveRemoval(answer: () => Response | Promise<Response>, onDelete = () => {}) {
    const reads = { ideas: 0 };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (isIdeasRead(input, init)) { reads.ideas += 1; return ideasAnswer(); }
      if (String(input) === "/api/tasks/c/removal") return answer();
      sent.push({ url: String(input), method: init?.method ?? "GET", body: undefined });
      if (init?.method === "DELETE") onDelete();
      return new Response(JSON.stringify(tasks[1]), { status: 200 });
    });
    return reads;
  }
  const info = (ideas_under: number, idea_titles: string[]) => () => new Response(JSON.stringify({ ideas_under, idea_titles }), { status: 200 });
  async function askRemoval(user: UserEvent) {
    render(<Screen />);
    await openPage(user, "Essay");
    await chooseRowAction(user, "Library search", "Edit");
    const editor = within(await screen.findByRole("dialog", { name: "Edit subtask" }));
    await user.click(editor.getByRole("button", { name: "Remove subtask" }));
    return editor;
  }
  const removed = { url: "/api/tasks/c", method: "DELETE", body: undefined };

  test.each([
    { count: 1, titles: ["Compare two archives"], words: "1 idea in the Mindmap is set to go under this subtask (“Compare two archives”). It will need a new level." },
    { count: 4, titles: ["One", "Two", "Three"], words: "4 ideas in the Mindmap are set to go under this subtask. They will need a new level." },
  ])("the confirmation warns about $count, and removal stays allowed", async ({ count, titles, words }) => {
    const user = userEvent.setup();
    serveRemoval(info(count, titles));
    const editor = await askRemoval(user);
    expect(await editor.findByText(words)).toBeInTheDocument();
    expect(sent).toEqual([]);
    await user.click(editor.getByRole("button", { name: "Confirm removal" }));
    await waitFor(() => expect(sent).toEqual([removed]));
  });

  test.each([
    { name: "no ideas", answer: info(0, []) },
    { name: "a failed reading", answer: () => new Response(JSON.stringify({ error: { message: "Not now." } }), { status: 500 }) },
    { name: "a reading that has not come back", answer: () => new Promise<Response>(() => {}) },
  ])("with $name the confirmation says nothing extra and still removes", async ({ answer }) => {
    const user = userEvent.setup();
    const asked = vi.fn(answer);
    serveRemoval(asked);
    const editor = await askRemoval(user);
    await waitFor(() => expect(asked).toHaveBeenCalled());
    await act(() => new Promise<void>((resolve) => { setTimeout(resolve, 0); }));
    expect(editor.queryByText(/in the Mindmap/)).not.toBeInTheDocument();
    expect(editor.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(editor.getByRole("button", { name: "Confirm removal" }));
    await waitFor(() => expect(sent).toEqual([removed]));
  });

  test("the confirmation's buttons are brought into view when it opens, and again when its warning arrives", async () => {
    const into = vi.fn<(this: Element, options?: ScrollIntoViewOptions | boolean) => void>();
    const before = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: into });
    try {
      let reply!: (response: Response) => void;
      serveRemoval(() => new Promise((resolve) => { reply = resolve; }));
      const editor = await askRemoval(userEvent.setup());
      const actions = editor.getByRole("button", { name: "Confirm removal" }).closest(".form-actions");
      const calls = () => into.mock.calls.filter((_, index) => into.mock.contexts[index] === actions);
      expect(calls()).toEqual([[{ block: "nearest", behavior: "instant" }]]);
      await waitFor(() => expect(reply).toBeDefined());
      await act(async () => { reply(info(1, ["Compare two archives"])()); });
      expect(await editor.findByText(/^1 idea in the Mindmap/)).toBeInTheDocument();
      expect(calls()).toHaveLength(2);
    } finally {
      if (before) Object.defineProperty(Element.prototype, "scrollIntoView", before);
      else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  test("from the Mindmap it is the same confirmation, and the ideas are read again after it", async () => {
    const user = userEvent.setup();
    const under: Idea = { ...idea, top_level: false, parent_id: "c", estimate_minutes: 60, missing: [] };
    served = [under];
    const reads = serveRemoval(info(1, [under.title]), () => { served = [{ ...under, parent_id: null, missing: ["level"] }]; });
    const editor = await askRemoval(user);
    expect(await editor.findByText(/^1 idea in the Mindmap/)).toBeInTheDocument();
    expect(reads.ideas).toBe(1);
    await user.click(editor.getByRole("button", { name: "Confirm removal" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(reads.ideas).toBe(2));
    await act(() => new Promise<void>((resolve) => { setTimeout(resolve, 0); }));
    await user.click(screen.getByRole("button", { name: "Finish these first" }));
    const panel = within(await screen.findByRole("complementary", { name: "Finish these first" }));
    expect(await panel.findByText("Needs a level")).toBeInTheDocument();
  });
});

test("ticking a task on the page sends its completion", async () => {
  const user = userEvent.setup();
  render(<Screen />);
  await openPage(user, "Essay");
  await user.click(screen.getByRole("checkbox", { name: "Library search" }));
  await waitFor(() => expect(sent).toContainEqual({ url: "/api/tasks/c/completion", method: "PUT", body: { complete: true } }));
});

test("a move on the page is sent to the server, and Undo sends the previous parent", async () => {
  const user = userEvent.setup();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (isIdeasRead(input, init)) return ideasAnswer();
    sent.push({ url: String(input), method: init?.method ?? "GET", body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ task: tasks[2], previous_parent_id: "b" }), { status: 200 });
  });
  render(<Screen />);
  await openPage(user, "Essay");
  await chooseRowAction(user, "Library search", "Make main task");
  await user.click(await screen.findByRole("button", { name: "Undo" }));
  await waitFor(() => expect(sent).toEqual([
    { url: "/api/tasks/c/move", method: "POST", body: { parent_id: null } },
    { url: "/api/tasks/c/move", method: "POST", body: { parent_id: "b" } },
  ]));
});

test("a tree row's Add subtask opens the subtask form", async () => {
  const user = userEvent.setup();
  render(<Screen />);
  await openPage(user, "Essay");
  await chooseRowAction(user, "Find sources", "Add subtask");
  expect(await screen.findByRole("dialog", { name: "New subtask" })).toHaveTextContent("A subtask of Find sources.");
});

test("the list shows the third level and offers Add subtask down to the second", async () => {
  const user = userEvent.setup();
  render(<Screen />);
  expect(within(screen.getByRole("list", { name: "Subtasks of Find sources" })).getByRole("checkbox", { name: "Library search" })).toBeInTheDocument();
  // Without a plan, a lowest-level task has no other actions, so it has no menu at all.
  expect(screen.queryByRole("button", { name: "More actions for Library search" })).not.toBeInTheDocument();
  await chooseRowAction(user, "Find sources", "Add subtask");
  expect(await screen.findByRole("dialog", { name: "New subtask" })).toHaveTextContent("A subtask of Find sources.");
});

test("Rename saves the name and Opens in together, in one request", async () => {
  const user = userEvent.setup();
  render(<Screen />);
  await user.click(renameButton("Lab"));
  const choice = screen.getByRole("radiogroup", { name: "Opens in" });
  expect(within(choice).getByRole("radio", { name: "Planner" })).toBeChecked();
  const field = screen.getByLabelText("Rename “Lab”");
  await user.clear(field);
  await user.type(field, "Lab 2");
  await user.click(within(choice).getByRole("radio", { name: "Mindmap" }));
  await user.click(screen.getByRole("button", { name: "Save name" }));
  expect(await screen.findByRole("heading", { name: "Lab 2" })).toBeInTheDocument();
  expect(sent).toEqual([{ url: "/api/projects/p2", method: "PATCH", body: { name: "Lab 2", starting_view: "mindmap" } }]);
});

test("only what changed is sent, and saving without a change just closes", async () => {
  const user = userEvent.setup();
  render(<Screen />);
  await user.click(renameButton("Lab"));
  await user.click(screen.getByRole("button", { name: "Save name" }));
  await waitFor(() => expect(screen.queryByLabelText("Rename “Lab”")).not.toBeInTheDocument());
  expect(sent).toEqual([]);

  await user.click(renameButton("Lab"));
  await user.type(screen.getByLabelText("Rename “Lab”"), " 2");
  await user.click(screen.getByRole("button", { name: "Save name" }));
  expect(await screen.findByRole("heading", { name: "Lab 2" })).toBeInTheDocument();
  expect(sent).toEqual([{ url: "/api/projects/p2", method: "PATCH", body: { name: "Lab 2" } }]);

  sent.length = 0;
  await openPage(user, "Essay");
  await chooseRowAction(user, "Essay", "Edit project");
  const dialog = await screen.findByRole("dialog", { name: "Edit project" });
  await user.click(within(dialog).getByRole("radio", { name: "Mindmap" }));
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent).toEqual([{ url: "/api/projects/p1", method: "PATCH", body: { starting_view: "mindmap" } }]));
});

test("a rename being typed survives a visit to another project", async () => {
  const user = userEvent.setup();
  render(<Screen />);
  await user.click(renameButton("Lab"));
  await user.type(screen.getByLabelText("Rename “Lab”"), " report");
  await openPage(user, "Essay");
  await user.click(screen.getByRole("button", { name: /Projects$/ }));
  expect(screen.getByLabelText("Rename “Lab”")).toHaveValue("Lab report");
});

test("a kept rename does not undo a rename made elsewhere", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Screen projects={[essay, lab]} />);
  await user.click(renameButton("Lab"));
  await user.click(screen.getByRole("radio", { name: "Mindmap" }));
  rerender(<Screen projects={[essay, { ...lab, name: "Physics lab" }]} />);
  expect(screen.getByLabelText("Rename “Physics lab”")).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Mindmap" })).toBeChecked();
  await user.click(screen.getByRole("button", { name: "Save name" }));
  await waitFor(() => expect(sent).toEqual([{ url: "/api/projects/p2", method: "PATCH", body: { starting_view: "mindmap" } }]));
});

test("the page edits the project's name and Opens in in one dialog and one request", async () => {
  const user = userEvent.setup();
  render(<Screen />);
  await openPage(user, "Essay");
  await chooseRowAction(user, "Essay", "Edit project");
  const dialog = await screen.findByRole("dialog", { name: "Edit project" });
  await user.type(within(dialog).getByLabelText("Project name"), " two");
  await user.click(within(dialog).getByRole("radio", { name: "Planner" }));
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("heading", { name: "Essay two" })).toBeInTheDocument();
  expect(sent).toEqual([{ url: "/api/projects/p1", method: "PATCH", body: { name: "Essay two", starting_view: "planner" } }]);
});

test("a new project is created with the view it opens in", async () => {
  const user = userEvent.setup();
  render(<Screen />);
  await user.click(screen.getByRole("button", { name: "+ Add project" }));
  await user.type(screen.getByLabelText("New project"), "Thesis");
  await user.click(screen.getByRole("radio", { name: "Mindmap" }));
  await user.click(screen.getByRole("button", { name: "Add project" }));
  expect(await screen.findByRole("heading", { name: "Thesis" })).toBeInTheDocument();
  expect(sent).toEqual([{ url: "/api/projects", method: "POST", body: { name: "Thesis", starting_view: "mindmap" } }]);
});

describe("views", () => {
  const planner: ProjectPageView = { id: "planner", label: "Planner", render: () => <p>Planner here</p> };
  const tree: ProjectPageView = { id: "tree", label: "Tree", render: () => <p>Tree here</p> };
  const page = (project: Project, views?: readonly ProjectPageView[]) => render(<ProjectPage
    project={project} entry={{ tasks, progress: { completed: 0, total: 1 } }} loading={false} locked={false} hasDraft={false} views={views}
    onBack={() => {}} onAddTask={() => {}} onToggle={async () => {}} onMove={async () => null} onAddSubtask={() => {}} onEditTask={() => {}} onEditProject={() => {}} />);

  test("with one view there is no switcher, and a project set to another opens in it", () => {
    page(lab, [{ id: "tree", label: "Tree", render: (props) => <ProjectTree {...props} /> }]);
    expect(screen.queryByRole("radiogroup")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Library search" })).toBeInTheDocument();
  });

  test("a project without a saved view opens in Tree", () => {
    page({ ...essay, starting_view: undefined }, [planner, tree]);
    expect(screen.getByText("Tree here")).toBeInTheDocument();
  });

  test("with more views the switcher shows, starting on the project's own", async () => {
    const user = userEvent.setup();
    page(lab, [tree, planner]);
    expect(screen.getByText("Planner here")).toBeInTheDocument();
    await user.click(within(screen.getByRole("radiogroup", { name: "View" })).getByRole("radio", { name: "Tree" }));
    expect(screen.getByText("Tree here")).toBeInTheDocument();
  });

  test("the page offers Tree, Planner and Mindmap, and a project set to Planner opens there", async () => {
    const user = userEvent.setup();
    render(<ProjectPage
      project={lab} entry={{ tasks: [task("n", "Report", null, { project_id: "p2", deadline: "2026-12-28" })], progress: { completed: 0, total: 1 } }}
      loading={false} locked={false} today="2026-12-25" hasDraft={false} projects={[essay, lab]} tasksByProject={{ p1: { tasks, progress: { completed: 0, total: 1 } } }}
      onBack={() => {}} onAddTask={() => {}} onToggle={async () => {}} onMove={async () => null} onAddSubtask={() => {}} onEditTask={() => {}} onEditProject={() => {}} />);
    const switcher = screen.getByRole("radiogroup", { name: "View" });
    expect(within(switcher).getAllByRole("radio").map((item) => item.textContent)).toEqual(["Tree", "Planner", "Mindmap"]);
    expect(within(switcher).getByRole("radio", { name: "Planner" })).toBeChecked();
    expect(screen.getByRole("heading", { name: "December 2026" })).toBeInTheDocument();

    // The month and Month or Year outlast a look at the Tree.
    await user.click(screen.getByRole("button", { name: "Next month" }));
    await user.click(within(switcher).getByRole("radio", { name: "Tree" }));
    expect(screen.queryByRole("heading", { name: "January 2027" })).not.toBeInTheDocument();
    await user.click(within(switcher).getByRole("radio", { name: "Planner" }));
    expect(screen.getByRole("heading", { name: "January 2027" })).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Year" }));
    await user.click(within(switcher).getByRole("radio", { name: "Tree" }));
    await user.click(within(switcher).getByRole("radio", { name: "Planner" }));
    expect(screen.getByRole("radio", { name: "Year" })).toBeChecked();
    expect(screen.getByRole("heading", { name: "2027" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add task" })).toBeInTheDocument();

    // Every project at once is not one project's Tree or Planner, so the switcher goes.
    await user.click(screen.getByRole("button", { name: "Project shown: Lab" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "All projects" }));
    expect(await screen.findByRole("heading", { name: "All projects" })).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "View" })).not.toBeInTheDocument();
    // New tasks still go to this page's own project, so the button says so.
    expect(screen.getByRole("button", { name: "Add task to Lab" })).toHaveTextContent("Add task to Lab");
  });

  test("in All projects an unfinished draft's button names its project", async () => {
    const user = userEvent.setup();
    render(<ProjectPage
      project={lab} entry={{ tasks: [], progress: { completed: 0, total: 0 } }} loading={false} locked={false} today="2026-12-25" hasDraft
      projects={[essay, lab]} tasksByProject={{ p1: { tasks, progress: { completed: 0, total: 1 } } }}
      onBack={() => {}} onAddTask={() => {}} onToggle={async () => {}} onMove={async () => null} onAddSubtask={() => {}} onEditTask={() => {}} onEditProject={() => {}} />);
    expect(screen.getByRole("button", { name: "Continue task draft" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Project shown: Lab" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "All projects" }));
    expect(await screen.findByRole("button", { name: "Continue task draft for Lab" })).toBeInTheDocument();
  });

  test("the Projects screen gives Planner the open plan's days, and a chip opens the editor", async () => {
    const user = userEvent.setup();
    const plan: Planning = {
      today: "2026-12-25", timezone: "UTC", week_start: "2026-12-21", week_end: "2026-12-27", tasks: [],
      placements: [{ id: "x", task_id: "c", planned_date: "2026-12-29", created_at: at, updated_at: at, revision: 1 }],
    };
    render(<Screen plan={plan} />);
    await openPage(user, "Essay");
    await user.click(within(screen.getByRole("radiogroup", { name: "View" })).getByRole("radio", { name: "Planner" }));
    await user.click(screen.getByRole("button", { name: /^Library search Planned/ }));
    expect(within(await screen.findByRole("dialog", { name: "Edit subtask" })).getByLabelText("Title")).toHaveValue("Library search");
  });

  test("Closed weeks stays on through another view, another project and the list, and starts off", async () => {
    vi.mocked(fetch).mockImplementation(async (input, init) => isIdeasRead(input, init) ? ideasAnswer()
      : new Response(JSON.stringify({ placements: [{ task_id: "n", date: "2026-12-16", title: "Old report", project_id: "p2", project_name: "Lab", done: false }] }), { status: 200 }));
    const user = userEvent.setup();
    const plan: Planning = { today: "2026-12-25", timezone: "UTC", week_start: "2026-12-21", week_end: "2026-12-27", tasks: [], placements: [] };
    render(<Screen plan={plan} />);
    // jsdom has no pointer capture, which the switch itself needs, so the tests press its label.
    const closedSwitch = () => screen.getByRole("switch", { name: "Closed weeks" });
    const view = (name: string) => within(screen.getByRole("radiogroup", { name: "View" })).getByRole("radio", { name });
    await openPage(user, "Essay");
    await user.click(view("Planner"));
    expect(closedSwitch()).not.toBeChecked();
    await user.click(screen.getByText("Closed weeks"));
    await user.click(view("Tree"));
    await user.click(view("Planner"));
    expect(closedSwitch()).toBeChecked();
    expect(screen.queryByText(/^Old report/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Projects$/ }));
    await openPage(user, "Lab");
    expect(closedSwitch()).toBeChecked();
    expect(await screen.findByText("Old report, planned Wednesday, December 16, closed week")).toBeInTheDocument();
    // The month was read once, for every project.
    expect(vi.mocked(fetch).mock.calls.filter(([input]) => String(input).includes("/closed/placements"))).toHaveLength(1);
  });
});

describe("a project with ideas that need details", () => {
  const view = (name: string) => within(screen.getByRole("radiogroup", { name: "View" })).getByRole("radio", { name });

  test("opens in Mindmap whatever its starting view is, with Tree and Planner locked", async () => {
    const user = userEvent.setup();
    served = [idea];
    render(<Screen />);
    await openPage(user, "Essay");
    expect(view("Mindmap")).toBeChecked();
    expect(screen.getByRole("region", { name: "Mindmap of Essay" })).toBeInTheDocument();
    for (const name of ["Tree", "Planner"]) {
      expect(view(name)).toHaveAttribute("aria-disabled", "true");
      expect(view(name)).toHaveAccessibleDescription("Opens when every idea has its details");
    }
    expect(view("Mindmap")).not.toHaveAttribute("aria-disabled");
    // Pressing a locked view opens the side panel instead.
    await user.click(view("Tree"));
    expect(await screen.findByRole("complementary", { name: "Finish these first" })).toBeInTheDocument();
    expect(view("Mindmap")).toBeChecked();
    // The rest of the app stays open.
    await user.click(screen.getByRole("button", { name: /Projects$/ }));
    expect(screen.getByRole("heading", { name: "Projects" })).toBeInTheDocument();
  });

  test("finishing the last idea sends its details, unlocks the views and goes to the Tree switch", async () => {
    const user = userEvent.setup();
    served = [idea];
    render(<Screen />);
    await openPage(user, "Essay");
    await user.click(screen.getByRole("button", { name: "Finish these first" }));
    await user.type(screen.getByLabelText(/^Time estimate/), "60");
    await user.click(screen.getByRole("button", { name: "Save details" }));
    await waitFor(() => expect(view("Tree")).toHaveFocus());
    expect(sent).toEqual([{ url: "/api/ideas/i/finish", method: "POST", body: { top_level: true, deadline: "2027-01-13", estimate_minutes: 60 } }]);
    expect(view("Tree")).not.toHaveAttribute("aria-disabled");
    expect(view("Mindmap")).toBeChecked();
    await user.click(view("Tree"));
    expect(screen.getByRole("checkbox", { name: "Library search" })).toBeInTheDocument();
  });

  /** Holds every frame until it is run, so that a test decides what comes before it. */
  function holdFrames() {
    const frames = new Map<number, FrameRequestCallback>();
    let last = 0;
    const spies = [
      vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((callback) => { frames.set(++last, callback); return last; }),
      vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => { frames.delete(id); }),
    ];
    return {
      run: () => act(() => {
        const due = [...frames.values()];
        frames.clear();
        due.forEach((callback) => callback(performance.now()));
      }),
      release: () => spies.forEach((spy) => spy.mockRestore()),
    };
  }
  const openers: { by: string; open: (user: UserEvent) => Promise<void> }[] = [
    // The frame that puts the focus on the page's heading is still to come here, as when a computer is slow.
    { by: "Finish these first", open: async (user) => { render(<Screen />); await openPage(user, "Essay"); await user.click(screen.getByRole("button", { name: "Finish these first" })); } },
    { by: "a locked view", open: async (user) => { render(<Screen />); await openPage(user, "Essay"); await user.click(view("Tree")); } },
    { by: "Open Mindmap", open: async () => {
      render(<ProjectPage
        project={essay} entry={{ tasks, progress: { completed: 0, total: 1 } }} loading={false} locked={false} hasDraft={false} ideasFirst
        ideas={{ list: served, loading: false, error: null, retry: () => {}, change: () => {} }} onFinishIdea={async () => {}}
        onBack={() => {}} onAddTask={() => {}} onToggle={async () => {}} onMove={async () => null} onAddSubtask={() => {}} onEditTask={() => {}} onEditProject={() => {}} />);
    } },
  ];
  test.each(openers.flatMap((opener) => [{ ...opener, when: "before" }, { ...opener, when: "after" }]))("a field reached $when the next frame, in a panel opened by $by, keeps the focus and what is typed", async ({ open, when }) => {
    const user = userEvent.setup();
    served = [idea];
    const frames = holdFrames();
    try {
      await open(user);
      const heading = await screen.findByRole("heading", { name: idea.title });
      expect(heading).toHaveFocus();
      if (when === "after") {
        frames.run();
        expect(heading).toHaveFocus();
      }
      const field = screen.getByLabelText(/^Time estimate/);
      await user.click(field);
      await user.keyboard("6");
      frames.run();
      expect(field).toHaveFocus();
      // Longer than opening the panel goes on looking for lost focus.
      await act(() => new Promise<void>((resolve) => { setTimeout(resolve, 400); }));
      frames.run();
      expect(field).toHaveFocus();
      await user.keyboard("0");
      expect(field).toHaveValue(60);
    } finally { frames.release(); }
  });

  test.each([
    { when: "after a tick", wait: () => Promise.resolve() },
    { when: "after a task", wait: () => new Promise<void>((resolve) => { setTimeout(resolve, 0); }) },
  ])("a last idea finished $when moves the focus to the open Tree switch as its card goes", async ({ wait }) => {
    const user = userEvent.setup();
    served = [{ ...idea, estimate_minutes: 60, missing: [] }];
    render(<Screen />);
    await openPage(user, "Essay");
    await user.click(screen.getByRole("button", { name: "Finish these first" }));
    let answer: (response: Response) => void = () => {};
    vi.mocked(fetch).mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const save = screen.getByRole("button", { name: "Save details" });
    await user.click(save);
    expect(save).toHaveFocus();
    expect(view("Tree")).toHaveAttribute("aria-disabled", "true");

    let whenGone: Element | null = null;
    let lockedWhenGone: boolean | null = null;
    const watch = new MutationObserver(() => {
      if (save.isConnected) return;
      whenGone ??= document.activeElement;
      lockedWhenGone ??= view("Tree").hasAttribute("aria-disabled");
    });
    watch.observe(document.body, { childList: true, subtree: true });
    try {
      await wait();
      answer(new Response(JSON.stringify({ task: task("i", idea.title) }), { status: 200 }));
      await waitFor(() => expect(save).not.toBeInTheDocument());
      // Longer than opening the panel goes on looking for lost focus.
      await new Promise((resolve) => { setTimeout(resolve, 400); });
    } finally { watch.disconnect(); }
    expect(whenGone).toBe(view("Tree"));
    expect(lockedWhenGone).toBe(false);
    expect(view("Tree")).toHaveFocus();
    expect(screen.getByText(`${idea.title} is now a task. Tree and Planner are open`)).toBeInTheDocument();
  });

  test("when the ideas cannot be read every view stays open and says so, and trying again locks them", async () => {
    const user = userEvent.setup();
    readFails = true;
    render(<Screen />);
    await openPage(user, "Essay");
    expect(view("Tree")).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Library search" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Ideas in Essay could not be read, so some may be missing here.");
    await user.click(view("Mindmap"));
    expect(screen.getByRole("alert")).toHaveTextContent("Ideas could not be read.");
    expect(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    await user.click(view("Planner"));
    expect(view("Planner")).toBeChecked();
    readFails = false;
    served = [idea];
    await user.click(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(view("Mindmap")).toBeChecked());
    expect(view("Tree")).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => expect(view("Mindmap")).toHaveFocus());
  });

  test.each(["Tree", "Mindmap"])("trying again in %s keeps the button while it fails, then goes to the selected view", async (name) => {
    const user = userEvent.setup();
    readFails = true;
    render(<Screen />);
    await openPage(user, "Essay");
    await user.click(view(name));
    if (name === "Mindmap") expect(screen.getByRole("button", { name: "Add idea" })).toBeDisabled();
    const reads = () => vi.mocked(fetch).mock.calls.filter(([input, init]) => isIdeasRead(input, init)).length;
    const before = reads();
    const again = screen.getByRole("button", { name: "Try again" });
    await user.click(again);
    await waitFor(() => expect(reads()).toBe(before + 1));
    expect(again).toBeInTheDocument();
    expect(again).toHaveFocus();
    readFails = false;
    await user.click(again);
    await waitFor(() => expect(again).not.toBeInTheDocument());
    await waitFor(() => expect(view(name)).toHaveFocus());
    expect(view(name)).toBeChecked();
  });

  test.each([
    { name: "Tree", found: [], when: "after a tick", wait: () => Promise.resolve() },
    { name: "Tree", found: [], when: "after a task", wait: () => new Promise<void>((resolve) => { setTimeout(resolve, 0); }) },
    { name: "Mindmap", found: [idea], when: "after a tick", wait: () => Promise.resolve() },
    { name: "Mindmap", found: [idea], when: "after a task", wait: () => new Promise<void>((resolve) => { setTimeout(resolve, 0); }) },
  ])("a retry answered $when moves the focus once, to $name, as its button goes", async ({ name, found, wait }) => {
    const user = userEvent.setup();
    readFails = true;
    render(<Screen />);
    await openPage(user, "Essay");
    await waitFor(() => expect(screen.getByRole("heading", { name: "Essay" })).toHaveFocus());
    let answer: (response: Response) => void = () => {};
    vi.mocked(fetch).mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const again = screen.getByRole("button", { name: "Try again" });
    await user.click(again);
    // The page stays as it is while the ideas are read.
    expect(again).toHaveFocus();
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();

    const focused: EventTarget[] = [];
    const onFocus = (event: FocusEvent) => { if (event.target) focused.push(event.target); };
    let whenGone: Element | null = null;
    const watch = new MutationObserver(() => { if (!again.isConnected) whenGone ??= document.activeElement; });
    document.addEventListener("focusin", onFocus);
    watch.observe(document.body, { childList: true, subtree: true });
    try {
      readFails = false;
      served = found;
      await wait();
      answer(ideasAnswer());
      await waitFor(() => expect(again).not.toBeInTheDocument());
      // Longer than opening the page goes on looking for lost focus.
      await new Promise((resolve) => { setTimeout(resolve, 400); });
    } finally {
      watch.disconnect();
      document.removeEventListener("focusin", onFocus);
    }
    expect(view(name)).toBeChecked();
    expect(whenGone).toBe(view(name));
    expect(focused).toEqual([view(name)]);
    expect(view(name)).toHaveFocus();
  });

  test("ideas that cannot be read take the focus to the heading once, and never from Try again", async () => {
    const user = userEvent.setup();
    const heading = createRef<HTMLHeadingElement>();
    const page = (error: Error | null) => <ProjectPage
      project={essay} entry={{ tasks, progress: { completed: 0, total: 1 } }} loading={false} locked={false} hasDraft={false} ideasFirst headingRef={heading}
      ideas={{ list: [], loading: false, error, retry: () => {}, change: () => {} }} onFinishIdea={async () => {}}
      onBack={() => {}} onAddTask={() => {}} onToggle={async () => {}} onMove={async () => null} onAddSubtask={() => {}} onEditTask={() => {}} onEditProject={() => {}} />;
    // Longer than a move of the focus goes on looking for it.
    const settled = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 400); }));
    const { rerender } = render(page(new Error("Not now.")));
    await waitFor(() => expect(heading.current).toHaveFocus());
    await settled();
    const again = screen.getByRole("button", { name: "Try again" });
    await user.click(again);
    rerender(page(new Error("Still not.")));
    await settled();
    expect(again).toHaveFocus();
    const zoom = screen.getByRole("button", { name: "Zoom in" });
    await user.click(zoom);
    rerender(page(new Error("And again.")));
    await settled();
    expect(zoom).toHaveFocus();
  });

  test("the switcher and Add task are the last of the page's buttons in every view, so that Add idea does not move them", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await openPage(user, "Essay");
    for (const name of ["Tree", "Planner", "Mindmap"]) {
      await user.click(view(name));
      const addTask = screen.getByRole("button", { name: "Add task" });
      expect(addTask.nextElementSibling).toBeNull();
      expect(addTask.previousElementSibling).toContainElement(view(name));
    }
    expect(screen.getByRole("button", { name: "Add idea" })).toBeInTheDocument();
  });

  test("leaving an empty new idea goes back to Add idea, unless something else took the focus", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await openPage(user, "Essay");
    await user.click(view("Mindmap"));
    const add = screen.getByRole("button", { name: "Add idea" });
    const open = async () => {
      await user.click(add);
      const field = await screen.findByRole("textbox", { name: "Idea" });
      await waitFor(() => expect(field).toHaveFocus());
      return field;
    };
    for (const key of ["{Escape}", "{Enter}"]) {
      const field = await open();
      await user.keyboard(key);
      expect(field).not.toBeInTheDocument();
      await waitFor(() => expect(add).toHaveFocus());
    }
    // Leaving it counts only once the field has been open for a moment.
    const settled = () => new Promise((resolve) => { setTimeout(resolve, 450); });
    let field = await open();
    await settled();
    await user.click(document.body);
    expect(field).not.toBeInTheDocument();
    await waitFor(() => expect(add).toHaveFocus());
    field = await open();
    await settled();
    const zoom = screen.getByRole("button", { name: "Zoom in" });
    await user.click(zoom);
    expect(field).not.toBeInTheDocument();
    expect(zoom).toHaveFocus();
  });

  test("without ideas nothing is locked, and Mindmap offers Add idea next to Add task", async () => {
    const user = userEvent.setup();
    render(<Screen />);
    await openPage(user, "Essay");
    expect(view("Tree")).toBeChecked();
    expect(view("Planner")).not.toHaveAttribute("aria-disabled");
    await user.click(view("Mindmap"));
    onAddTask.mockClear();
    const addTask = screen.getByRole("button", { name: "Add task" });
    await user.click(addTask);
    expect(onAddTask).toHaveBeenCalledWith(addTask);
    await user.click(screen.getByRole("button", { name: "Add idea" }));
    expect(await screen.findByRole("textbox", { name: "Idea" })).toBeInTheDocument();
  });
});
