import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, vi } from "vitest";


beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/#plan");
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_name: string, work: () => Promise<unknown>) => work() } });
});
import App from "./App";
import * as api from "./api";
import type { Placement, Project, Task } from "./api";
import { addDays } from "./WeeklyPlanner";
import { chooseRowAction } from "./test-rowMenu";

const MATH = "00000000-0000-4000-8000-00000000aaaa";
const CS = "00000000-0000-4000-8000-00000000bbbb";

function project(id: string, name: string, isDefault = false): Project {
  const at = "2026-10-14T16:00:00.000000Z";
  return { id, name, is_default: isDefault, completed_at: null, created_at: at, updated_at: at, revision: 1 };
}

function task(id: string, title: string, over: Partial<Task> = {}): Task {
  const at = `2026-10-14T16:0${id.slice(-1)}:00.000000Z`;
  return {
    id,
    project_id: MATH,
    parent_id: null,
    title,
    notes: "",
    deadline: null,
    estimate_minutes: null,
    completed: false,
    completed_at: null,
    subtask_count: 0,
    completed_subtask_count: 0,
    created_at: at,
    updated_at: at,
    revision: 1,
    ...over,
  };
}

function taskList(tasks: Task[]) {
  const leaves = tasks.filter((t) => t.subtask_count === 0);
  return { tasks, progress: { completed: leaves.filter((t) => t.completed).length, total: leaves.length } };
}

function planningSnapshot(tasks: Task[], placements: Placement[] = [], query = "") {
  const requested = new URL(query || "/api/planning", "http://x").searchParams.get("week") || "2026-10-15";
  const date = new Date(`${requested}T00:00:00Z`);
  const weekStart = addDays(requested, -((date.getUTCDay() + 6) % 7));
  return { today: "2026-10-15", timezone: "America/Los_Angeles", week_start: weekStart, week_end: addDays(weekStart, 6), tasks, placements };
}

function placement(id: string, taskId: string, date: string): Placement {
  const at = "2026-10-15T16:00:00.000000Z";
  return { id, task_id: taskId, planned_date: date, created_at: at, updated_at: at, revision: 1 };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

interface Call {
  url: string;
  method: string;
  body: Record<string, unknown> | undefined;
}

/**
 * A fake service routed by URL. Every mutation in the app triggers a refresh, so a
 * fixed response sequence would desynchronise as soon as the component changes.
 */
function fakeService(projects: Project[], tasks: Task[], fail?: { url: string; status: number; error: unknown }, placements: Placement[] = []) {
  const calls: Call[] = [];
  /** Tasks that finishing a project marked done. */
  const ticked = new Set<string>();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : undefined;
    calls.push({ url, method, body });

    if (url === "/api/timer") return json({ server_now: "2026-10-16T16:00:00.000000Z", active_session: null, last_session: null });
    if (url === "/api/forest") return json({ trees: [] });
    if (url === "/api/streaks") return json({ today: "2026-10-15", timezone: "America/Los_Angeles", threshold_microseconds: 3_600_000_000, current_streak: 0, streak_through: null, days: [{ date: "2026-10-15", active_microseconds: 0, qualified: false }] });
    if (url === "/api/shop") return json({ balance: 0, coins_per_minute: 1, species: [{ id: "pine", name: "Pine", price: 0, owned: true }], recent_entries: [] });

    if (fail && url.startsWith(fail.url) && method !== "GET") return json({ error: fail.error }, fail.status);
    if (url.startsWith("/api/planning") && method === "GET") return json(planningSnapshot(tasks, placements, url));
    if (url === "/api/placements" && method === "POST") {
      const existing = placements.find((p) => p.task_id === body!.task_id && p.planned_date === body!.planned_date);
      if (existing) {
        return json({ error: { code: "placement_conflict", message: `This task is already planned for ${existing.planned_date}. Choose another day. No records were changed.` } }, 409);
      }
      const created = placement(`placement-${placements.length + 1}`, String(body!.task_id), String(body!.planned_date));
      placements.push(created);
      return json(created, 201);
    }
    if (url.startsWith("/api/placements/") && method === "PATCH") {
      const existing = placements.find((p) => p.id === url.split("/")[3])!;
      if (placements.some((p) => p.id !== existing.id && p.task_id === existing.task_id && p.planned_date === body!.planned_date)) {
        return json({ error: { code: "placement_conflict", message: "This task is already planned for that day. No placements were changed." } }, 409);
      }
      existing.planned_date = String(body!.planned_date);
      return json(existing);
    }
    if (url.startsWith("/api/placements/") && method === "DELETE") {
      const index = placements.findIndex((p) => p.id === url.split("/")[3]);
      return json({ removed: placements.splice(index, 1)[0].id });
    }
    if (url === "/api/projects" && method === "GET") return json({ projects });
    if (url === "/api/projects" && method === "POST") {
      const created = project(CS, String(body!.name));
      projects.push(created);
      return json(created, 201);
    }
    if (url.startsWith("/api/projects/") && !["PATCH", "DELETE"].includes(method)) {
      const [, , , id, action] = url.split("/");
      const index = projects.findIndex((p) => p.id === id);
      if (action === "make-default") {
        if (projects[index].completed_at) return json({ error: { code: "invalid_input", field: "project_id", message: `“${projects[index].name}” is finished.` } }, 422);
        projects.forEach((p, place) => { projects[place] = { ...p, is_default: p.id === id, revision: p.revision + 1 }; });
        return json({ projects: [...projects].sort((a, b) => Number(b.is_default) - Number(a.is_default)) });
      }
      const own = tasks.filter((t) => t.project_id === id && t.subtask_count === 0);
      const open = own.filter((t) => !t.completed);
      const token = JSON.stringify([projects[index].revision, ...open.map((t) => [t.id, t.revision])]);
      if (action === "finish-preview") {
        return json({ project: projects[index], completed: own.length - open.length, total: own.length, open_ideas: 0, preview_token: token, countdown: null,
          open_tasks: open.map((t) => ({ id: t.id, title: t.title, parent_title: tasks.find((p) => p.id === t.parent_id)?.title ?? null })) });
      }
      if (action === "finish") {
        if (body!.preview_token !== token) return json({ error: { code: "project_conflict", message: "This project changed." } }, 409);
        open.forEach((t) => { t.completed = true; ticked.add(t.id); });
        projects[index] = { ...projects[index], completed_at: "2026-10-15T19:00:00.000000Z", revision: projects[index].revision + 1 };
        return json({ project: projects[index], completed_tasks: open.length });
      }
      const back = own.filter((t) => ticked.delete(t.id));
      back.forEach((t) => { t.completed = false; });
      projects[index] = { ...projects[index], completed_at: null, revision: projects[index].revision + 1 };
      return json({ project: projects[index], reopened_tasks: back.length });
    }
    if (url.startsWith("/api/projects/") && method === "PATCH") {
      projects[0] = { ...projects[0], name: String(body!.name), revision: 2 };
      return json(projects[0]);
    }
    if (url.startsWith("/api/tasks?") && method === "GET") {
      const id = new URL(url, "http://x").searchParams.get("project_id");
      return json(taskList(tasks.filter((t) => t.project_id === id)));
    }
    if (url === "/api/task-captures" && method === "POST") {
      const created = task("00000000-0000-4000-8000-000000000009", String(body!.title), { project_id: String(body!.project_id) });
      tasks.push(created);
      const planned = body!.planned_date ? placement("capture-placement", created.id, String(body!.planned_date)) : null;
      if (planned) placements.push(planned);
      return json({ task: created, placement: planned }, 201);
    }
    if (url === "/api/tasks" && method === "POST") {
      const created = task("00000000-0000-4000-8000-000000000009", String(body!.title), {
        parent_id: (body!.parent_id as string) ?? null,
      });
      tasks.push(created);
      return json(created, 201);
    }
    if (url.includes("/completion") && method === "PUT") {
      const id = url.split("/")[3];
      const index = tasks.findIndex((t) => t.id === id);
      tasks[index] = { ...tasks[index], completed: Boolean(body!.complete) };
      return json(tasks[index]);
    }
    if (url.startsWith("/api/tasks/") && method === "DELETE") {
      const id = url.split("/")[3];
      const index = tasks.findIndex((t) => t.id === id);
      const child = tasks.splice(index, 1)[0];
      const parent = tasks.find((t) => t.id === child.parent_id)!;
      parent.subtask_count = 0;
      parent.completed_subtask_count = 0;
      parent.completed = false;
      return json(parent);
    }
    if (url.startsWith("/api/tasks/") && method === "PATCH") {
      const id = url.split("/")[3];
      const index = tasks.findIndex((t) => t.id === id);
      tasks[index] = { ...tasks[index], ...(body as Partial<Task>), revision: 2 };
      return json(tasks[index]);
    }
    throw new Error(`unexpected ${method} ${url}`);
  });
  return calls;
}

test("lists projects, selects the first, and shows its tasks", async () => {
  fakeService([project(MATH, "Math 55", true)], [task("00000000-0000-4000-8000-000000000001", "Write PS7")]);
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  expect(await screen.findByRole("heading", { name: "Math 55" })).toBeInTheDocument();
  expect(await screen.findByLabelText("Write PS7")).toBeInTheDocument();
});

test("shows an empty state for a project with no tasks", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  expect(await screen.findByText(/no tasks in this project yet/i)).toBeInTheDocument();
});

test("adds a task to the selected project, sending a trimmed title", async () => {
  const calls = fakeService([project(MATH, "Math 55", true)], []);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByText(/no tasks in this project yet/i);

  await user.click(screen.getByRole("button", { name: "+ Add task" }));
  await user.type(screen.getByLabelText("Title"), "  Essay outline  ");
  await user.click(screen.getByRole("button", { name: "Add task" }));

  await waitFor(() => expect(calls.some((c) => c.url === "/api/task-captures" && c.method === "POST")).toBe(true));
  const post = calls.find((c) => c.url === "/api/task-captures" && c.method === "POST")!;
  expect(post.body).toMatchObject({ title: "Essay outline", project_id: MATH });
});

test("adds a subtask under its parent", async () => {
  const parent = task("00000000-0000-4000-8000-000000000001", "Write PS7");
  const calls = fakeService([project(MATH, "Math 55", true)], [parent]);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByLabelText("Write PS7");

  await chooseRowAction(user, "Write PS7", "Add subtask");
  // Two Title fields are now on screen: the add-task form and the new subtask form.
  await user.type(screen.getAllByLabelText("Title").at(-1)!, "read ch.4");
  await user.click(screen.getAllByRole("button", { name: "Add subtask" }).at(-1)!);

  await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.body?.parent_id === parent.id)).toBe(true));
});

test("a task with subtasks shows progress and cannot be completed directly", async () => {
  const parent = task("00000000-0000-4000-8000-000000000001", "Write PS7", {
    subtask_count: 2,
    completed_subtask_count: 1,
  });
  const child = task("00000000-0000-4000-8000-000000000002", "read ch.4", { parent_id: parent.id, completed: true });
  fakeService([project(MATH, "Math 55", true)], [parent, child]);
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));

  await screen.findByLabelText("Write PS7");
  expect(screen.getByText("1 of 2 subtasks done")).toBeInTheDocument();
  expect(screen.getByLabelText("Write PS7")).toBeDisabled();
  expect(screen.getByLabelText("read ch.4")).toBeEnabled();
});

test("completing a subtask calls the completion endpoint", async () => {
  const parent = task("00000000-0000-4000-8000-000000000001", "Write PS7", { subtask_count: 1 });
  const child = task("00000000-0000-4000-8000-000000000002", "read ch.4", { parent_id: parent.id });
  const calls = fakeService([project(MATH, "Math 55", true)], [parent, child]);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));

  await user.click(await screen.findByLabelText("read ch.4"));
  await waitFor(() =>
    expect(calls.some((c) => c.url.endsWith(`/${child.id}/completion`) && c.body?.complete === true)).toBe(true),
  );
});

test("editing a task sends its changed fields", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Write PS7");
  const calls = fakeService([project(MATH, "Math 55", true)], [existing]);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));

  await user.click(await screen.findByRole("button", { name: /^Edit / }));
  const estimate = screen.getAllByLabelText("Estimate (minutes)").at(-1)!;
  await user.clear(estimate);
  await user.type(estimate, "90");
  await user.click(screen.getAllByRole("button", { name: "Save changes" }).at(-1)!);

  await waitFor(() => expect(calls.some((c) => c.method === "PATCH" && c.url.includes("/api/tasks/"))).toBe(true));
  const patch = calls.find((c) => c.method === "PATCH" && c.url.includes("/api/tasks/"))!;
  expect(patch.body).toMatchObject({ title: "Write PS7", estimate_minutes: 90 });
});

test("the editor cannot be dismissed while its save is pending, then closes when the save lands", async () => {
  const parent = task("00000000-0000-4000-8000-000000000001", "Prepare seminar", { subtask_count: 1 });
  const child = task("00000000-0000-4000-8000-000000000002", "Read chapter", { parent_id: parent.id });
  fakeService([project(MATH, "Math 55", true)], [parent, child]);
  const original = vi.mocked(fetch).getMockImplementation()!;
  let finishSave!: () => void;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input) === `/api/tasks/${child.id}` && init?.method === "PATCH") await new Promise<void>((resolve) => { finishSave = resolve; });
    return original(input, init);
  });
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  const childRow = (await screen.findByLabelText(child.title)).closest(".project-row") as HTMLElement;
  await user.click(within(childRow).getByRole("button", { name: /^Edit / }));
  const dialog = await screen.findByRole("dialog", { name: "Edit subtask" });
  await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
  await user.keyboard("{Escape}");
  expect(screen.getByRole("dialog", { name: "Edit subtask" })).toBeVisible();
  await act(async () => finishSave());
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Changes saved."));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

test("closing the editor with changes keeps them for the next opening, and Start over drops them", async () => {
  fakeService([project(MATH, "Math 55", true)], [task("00000000-0000-4000-8000-000000000001", "Write PS7")]);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: /^Edit / }));
  let editor = await screen.findByRole("dialog", { name: "Edit task" });
  expect(within(editor).queryByText(/unsaved changes are back/)).not.toBeInTheDocument();
  await user.clear(within(editor).getByLabelText("Title"));
  await user.type(within(editor).getByLabelText("Title"), "Write PS8");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: /^Edit / }));
  editor = await screen.findByRole("dialog", { name: "Edit task" });
  expect(within(editor).getByText(/unsaved changes are back/)).toBeVisible();
  expect(within(editor).getByLabelText("Title")).toHaveValue("Write PS8");
  await user.click(within(editor).getByRole("button", { name: "Start over" }));
  expect(within(editor).getByLabelText("Title")).toHaveValue("Write PS7");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: /^Edit / }));
  expect(within(await screen.findByRole("dialog", { name: "Edit task" })).queryByText(/unsaved changes are back/)).not.toBeInTheDocument();
});

test("a rejected save shows the service's message and keeps what was typed", async () => {
  // The service is the authority on its rules, and the form cannot anticipate all of
  // them: a title of only invisible characters passes HTML's required check and is
  // still rejected once trimmed. The typed text must survive so it can be corrected.
  fakeService([project(MATH, "Math 55", true)], [], {
    url: "/api/task-captures",
    status: 422,
    error: { code: "invalid_input", field: "title", message: "Enter a task title." },
  });
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByText(/no tasks in this project yet/i);

  await user.click(screen.getByRole("button", { name: "+ Add task" }));
  await user.type(screen.getByLabelText("Title"), "Essay outline");
  await user.click(screen.getByRole("button", { name: "Add task" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Enter a task title.");
  expect(screen.getByLabelText("Title")).toHaveValue("Essay outline");
});

test("the estimate field refuses an out-of-range value before it reaches the service", async () => {
  const calls = fakeService([project(MATH, "Math 55", true)], []);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByText(/no tasks in this project yet/i);

  await user.click(screen.getByRole("button", { name: "+ Add task" }));
  await user.type(screen.getByLabelText("Title"), "Essay outline");
  await user.type(screen.getByLabelText("Estimate (minutes)"), "0");
  await user.click(screen.getByRole("button", { name: "Add task" }));

  // min=1 fails the browser's own constraint check, so nothing is sent at all.
  // The service still enforces the same rule; see tests/test_tasks.py.
  await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(false));
  expect(screen.getByLabelText("Title")).toHaveValue("Essay outline");
});

test("adding a project selects it", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByRole("heading", { name: "Math 55" });

  await user.click(screen.getByRole("button", { name: "+ Add project" }));
  await user.type(screen.getByLabelText("New project"), "CS 61A");
  await user.click(screen.getByRole("button", { name: "Add project" }));

  expect(await screen.findByRole("heading", { name: "CS 61A" })).toBeInTheDocument();
});

test("renaming a project keeps its tasks", async () => {
  fakeService([project(MATH, "Math 55", true)], [task("00000000-0000-4000-8000-000000000001", "Write PS7")]);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByLabelText("Write PS7");

  await user.click(screen.getByRole("button", { name: /rename/i }));
  const field = screen.getByLabelText(/rename/i);
  await user.clear(field);
  await user.type(field, "Math 55 - Honors");
  await user.click(screen.getByRole("button", { name: "Save name" }));

  expect(await screen.findByRole("heading", { name: "Math 55 - Honors" })).toBeInTheDocument();
  expect(screen.getByLabelText("Write PS7")).toBeInTheDocument();
});

test("a failed projects load reports the problem and can be retried", async () => {
  let attempt = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "/api/timer") return json({ server_now: "2026-10-16T16:00:00.000000Z", active_session: null, last_session: null });
    if (url === "/api/streaks") return json({ today: "2026-10-15", timezone: "America/Los_Angeles", threshold_microseconds: 3_600_000_000, current_streak: 0, streak_through: null, days: [{ date: "2026-10-15", active_microseconds: 0, qualified: false }] });
    if (url.startsWith("/api/planning")) return json(planningSnapshot([], [], url));
    if (url === "/api/projects") {
      attempt += 1;
      if (attempt === 1) throw new TypeError("Failed to fetch");
      return json({ projects: [project(MATH, "Math 55", true)] });
    }
    return json(taskList([]));
  });
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));

  // Without a project there is no tasks section, so an error reported only there
  // would leave the page blank and silent.
  expect(await screen.findByRole("alert")).toHaveTextContent(/cannot reach the bearplans service/i);

  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { name: "Math 55" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("adding a project closes an open rename form instead of retargeting it", async () => {
  const calls = fakeService([project(MATH, "Math 55", true)], []);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByRole("heading", { name: "Math 55" });

  await user.click(screen.getByRole("button", { name: /rename/i }));
  expect(screen.getByLabelText(/rename/i)).toHaveValue("Math 55");

  await user.click(screen.getByRole("button", { name: "+ Add project" }));
  await user.type(screen.getByLabelText("New project"), "CS 61A");
  await user.click(screen.getByRole("button", { name: "Add project" }));
  await screen.findByRole("heading", { name: "CS 61A" });

  // The open form belonged to Math 55. Left mounted it would rename the brand-new
  // project to "Math 55", producing two projects of the same name.
  expect(screen.queryByRole("button", { name: "Save name" })).not.toBeInTheDocument();
  expect(calls.some((c) => c.method === "PATCH" && c.url.includes("/api/projects/"))).toBe(false);
});

test("a mutation resolving after a project switch does not show the old project's tasks", async () => {
  const mathTask = task("00000000-0000-4000-8000-000000000001", "Write PS7");
  const csTask = task("00000000-0000-4000-8000-000000000002", "Lab 3", { project_id: CS });
  let releaseCompletion: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    releaseCompletion = resolve;
  });

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "/api/timer") return json({ server_now: "2026-10-16T16:00:00.000000Z", active_session: null, last_session: null });
    if (url === "/api/streaks") return json({ today: "2026-10-15", timezone: "America/Los_Angeles", threshold_microseconds: 3_600_000_000, current_streak: 0, streak_through: null, days: [{ date: "2026-10-15", active_microseconds: 0, qualified: false }] });
    if (url.startsWith("/api/planning")) return json(planningSnapshot([], [], url));
    if (url === "/api/projects")
      return json({ projects: [project(MATH, "Math 55", true), project(CS, "CS 61A")] });
    if (url.includes("/completion")) {
      await held; // still in flight while the user switches project
      return json({ ...mathTask, completed: true });
    }
    const id = new URL(url, "http://x").searchParams.get("project_id");
    return json(taskList([mathTask, csTask].filter((t) => t.project_id === id)));
  });

  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByLabelText("Write PS7");

  await user.click(screen.getByLabelText("Write PS7")); // PUT hangs
  await user.click(screen.getByRole("heading", { name: "CS 61A" }));
  await screen.findByLabelText("Lab 3");

  releaseCompletion();

  // The late refresh must not install Math 55's tasks under the CS 61A heading.
  await waitFor(() => expect(screen.getByRole("heading", { name: "CS 61A" })).toBeInTheDocument());
  expect(screen.getByLabelText("Lab 3")).toBeInTheDocument();
  // Every project is listed now, so Math 55's task belongs under Math 55 only.
  expect(within(screen.getByRole("region", { name: "CS 61A" })).queryByLabelText("Write PS7")).not.toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "Math 55" })).getByLabelText("Write PS7")).toBeInTheDocument();
});

test("Try again refetches the tasks, not only the projects", async () => {
  let taskAttempt = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "/api/timer") return json({ server_now: "2026-10-16T16:00:00.000000Z", active_session: null, last_session: null });
    if (url === "/api/streaks") return json({ today: "2026-10-15", timezone: "America/Los_Angeles", threshold_microseconds: 3_600_000_000, current_streak: 0, streak_through: null, days: [{ date: "2026-10-15", active_microseconds: 0, qualified: false }] });
    if (url.startsWith("/api/planning")) return json(planningSnapshot([], [], url));
    if (url === "/api/projects") return json({ projects: [project(MATH, "Math 55", true)] });
    if (url === "/api/google/changes") return json({ version: 0 });
    taskAttempt += 1;
    if (taskAttempt <= 2) throw new TypeError("Failed to fetch");
    return json(taskList([task("00000000-0000-4000-8000-000000000001", "Write PS7")]));
  });
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(/cannot reach the bearplans service/i);
  await user.click(screen.getByRole("button", { name: "Try again" }));

  // Selecting the same project again does not re-run the load effect, so a retry that
  // only reloaded projects would leave the list stuck on "Loading…" forever.
  expect(await screen.findByLabelText("Write PS7")).toBeInTheDocument();
  expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
});


test("shows the service's leaf work total without counting the parent", async () => {
  const parent = task("00000000-0000-4000-8000-000000000001", "Container", { subtask_count: 1, completed_subtask_count: 1, completed: true });
  const child = task("00000000-0000-4000-8000-000000000002", "Done", { parent_id: parent.id, completed: true });
  fakeService([project(MATH, "Math 55", true)], [parent, child, task("00000000-0000-4000-8000-000000000003", "Standalone")]);
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  expect(await screen.findByText("1 of 2 done")).toBeInTheDocument();
});


test("removal needs an explicit action and restores parent completion control", async () => {
  const parent = task("00000000-0000-4000-8000-000000000001", "Container", { subtask_count: 1, completed_subtask_count: 1, completed: true });
  const child = task("00000000-0000-4000-8000-000000000002", "Done", { parent_id: parent.id, completed: true });
  const calls = fakeService([project(MATH, "Math 55", true)], [parent, child]);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByRole("checkbox", { name: "Done" }));
  await waitFor(() => expect(screen.getByLabelText("Done")).not.toBeChecked());
  await user.click(screen.getAllByRole("button", { name: /^Edit / })[1]);
  await user.click(screen.getByRole("button", { name: "Remove subtask" }));
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  expect(screen.getByText(/removing the last subtask leaves its parent incomplete/i)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Keep subtask" }));
  expect(screen.queryByRole("button", { name: "Confirm removal" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Remove subtask" }));
  await user.click(screen.getByRole("button", { name: "Confirm removal" }));
  await waitFor(() => expect(screen.queryByLabelText("Done")).not.toBeInTheDocument());
  expect(screen.getByLabelText("Container")).toBeEnabled();
  expect(screen.getByLabelText("Container")).not.toBeChecked();
  expect(screen.getByText("0 of 1 done")).toBeInTheDocument();
});


test("a storage save error keeps the edit available for correction or retry", async () => {
  fakeService([project(MATH, "Math 55", true)], [task("00000000-0000-4000-8000-000000000001", "Keep")], {
    url: "/api/tasks",
    status: 503,
    error: { code: "storage_unavailable", message: "Check disk space and folder permissions, then try again." },
  });
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: /^Edit / }));
  const field = screen.getAllByLabelText("Title").at(-1)!;
  await user.clear(field);
  await user.type(field, "Changed");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Check disk space");
  expect(field).toHaveValue("Changed");
  expect(screen.getByLabelText("Keep")).toBeInTheDocument();
});

function taskPlanner(title: string) {
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  return within(screen.getByRole("checkbox", { name: title }).closest(".project-row") as HTMLElement);
}

/** Opens a project row's planning forms from its menu. */
const openPlanning = (user: ReturnType<typeof userEvent.setup>, title: string, item: "Plan…" | "Move or remove…") =>
  chooseRowAction(user, title, item, screen.getByRole("checkbox", { name: title }).closest(".project-row") as HTMLElement);

function board() {
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Plan" }));
  fireEvent.click(within(screen.getByRole("navigation", { name: "Plan views" })).getByRole("radio", { name: "Week" }));
  return within(screen.getByRole("region", { name: "Weekly plan" }));
}

function weekNav(name: string) {
  board();
  return screen.getByRole("button", { name });
}

test("the server defines Today and the board spans Monday through Sunday across year boundaries", async () => {
  const calls = fakeService([project(MATH, "Math 55", true)], []);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Plan views" })).getByRole("radio", { name: "Week" }));
  expect(await screen.findByText("Today is Oct 15, 2026 · America/Los_Angeles")).toBeInTheDocument();
  expect(board().getByRole("region", { name: "Monday, Oct 12, 2026" })).toBeInTheDocument();
  expect(board().getByRole("region", { name: "Sunday, Oct 18, 2026" })).toBeInTheDocument();
  await user.click(weekNav("Next week"));
  expect(await screen.findByRole("region", { name: "Monday, Oct 19, 2026" })).toBeInTheDocument();
  await user.click(weekNav("Previous week"));
  await board().findByRole("region", { name: "Monday, Oct 12, 2026" });
  // This week is the current week here, so its button rests disabled until another week is shown.
  expect(weekNav("This week")).toHaveAttribute("aria-disabled", "true");
  await user.click(weekNav("Next week"));
  await board().findByRole("region", { name: "Monday, Oct 19, 2026" });
  await user.click(weekNav("This week"));
  expect(calls.filter((call) => call.url === "/api/planning")).toHaveLength(2);
  expect(addDays("2026-12-28", 6)).toBe("2027-01-03");
  expect(addDays("2027-01-04", -7)).toBe("2026-12-28");
  expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
});

test("assigning existing leaf work preserves its fields and replaces assignment with keyboard move controls", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Problem set", { deadline: "2026-10-20", notes: "Keep my notes", estimate_minutes: 60 });
  const placements: Placement[] = [];
  const calls = fakeService([project(MATH, "Math 55", true)], [existing], undefined, placements);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByLabelText("Problem set");
  await openPlanning(user, "Problem set", "Plan…");
  const date = taskPlanner("Problem set").getByLabelText("Planned date for “Problem set”");
  fireEvent.change(date, { target: { value: "2026-10-16" } });
  await user.click(taskPlanner("Problem set").getByRole("button", { name: "Add to day" }));
  expect(await board().findByLabelText("Problem set, planned Oct 16, 2026")).toBeInTheDocument();
  expect(board().queryByText("Planned Oct 16, 2026")).not.toBeInTheDocument();
  expect(board().getByText("Due Oct 20, 2026")).toBeInTheDocument();
  expect(placements).toHaveLength(1);
  expect(placements[0].task_id).toBe(existing.id);
  expect(existing).toMatchObject({ notes: "Keep my notes", deadline: "2026-10-20", estimate_minutes: 60, revision: 1 });
  expect(calls.some((call) => call.url.startsWith("/api/tasks") && call.method !== "GET")).toBe(false);
  expect(taskPlanner("Problem set").getByText("Planned Fri")).toBeInTheDocument();
  expect(taskPlanner("Problem set").queryByText("Add another planned day")).not.toBeInTheDocument();
  expect(taskPlanner("Problem set").queryByLabelText("Planned date for “Problem set”")).not.toBeInTheDocument();
  expect(taskPlanner("Problem set").getByRole("button", { name: "Move placement" })).toBeDisabled();
  expect(calls.filter((call) => call.url === "/api/placements" && call.method === "POST")).toHaveLength(1);
  expect(placements).toHaveLength(1);
});

test("a stale assignment form rejects an already occupied date and keeps both records unchanged", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Read");
  const placements: Placement[] = [];
  fakeService([project(MATH, "Math 55", true)], [existing], undefined, placements);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByLabelText("Read");
  await openPlanning(user, "Read", "Plan…");
  const date = taskPlanner("Read").getByLabelText("Planned date for “Read”");
  fireEvent.change(date, { target: { value: "2026-10-17" } });
  // Another tab has saved this destination since this view loaded.
  placements.push(placement("p1", existing.id, "2026-10-17"));
  await user.click(taskPlanner("Read").getByRole("button", { name: "Add to day" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("already planned for 2026-10-17");
  expect(screen.getByRole("alert")).toHaveTextContent("Choose another day");
  expect(date).toHaveValue("2026-10-17");
  expect(placements).toEqual([placement("p1", existing.id, "2026-10-17")]);
  expect(existing.revision).toBe(1);
});

test("parents are context; only leaves get assignment controls", async () => {
  const parent = task("00000000-0000-4000-8000-000000000001", "Homework", { subtask_count: 1 });
  const child = task("00000000-0000-4000-8000-000000000002", "Problem 1", { parent_id: parent.id });
  fakeService([project(MATH, "Math 55", true)], [parent, child], undefined, [placement("p1", child.id, "2026-10-15")]);
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByLabelText("Homework");
  const user = userEvent.setup();
  expect(taskPlanner("Homework").queryByRole("button", { name: /^Start/ })).not.toBeInTheDocument();
  await user.click(taskPlanner("Homework").getByRole("button", { name: "More actions for Homework" }));
  expect(await screen.findByRole("menuitem", { name: "Add subtask" })).toBeInTheDocument();
  expect(screen.getAllByRole("menuitem")).toHaveLength(1);
  await user.keyboard("{Escape}");
  await user.click(taskPlanner("Problem 1").getByRole("button", { name: "More actions for Problem 1" }));
  expect(await screen.findByRole("menuitem", { name: "Move or remove…" })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(taskPlanner("Problem 1").queryByText("Add another planned day")).not.toBeInTheDocument();
  expect(await board().findByText("Math 55 / Homework")).toBeInTheDocument();
});

test("moving across weeks keeps one planned day, preserves the task and leaves other tasks unchanged", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Read");
  const other = task("00000000-0000-4000-8000-000000000002", "Write");
  const originalTask = { ...existing };
  const placements = [placement("p1", existing.id, "2026-10-15"), placement("p2", other.id, "2026-10-16")];
  const calls = fakeService([project(MATH, "Math 55", true)], [existing, other], undefined, placements);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await board().findByLabelText("Read, planned Oct 15, 2026");
  const thursday = within(board().getByRole("region", { name: "Thursday, Oct 15, 2026" }));
  await chooseRowAction(user, "Read", "Move or remove…", board().getByRole("region", { name: "Thursday, Oct 15, 2026" }));
  fireEvent.change(thursday.getByLabelText("Move “Read” from Oct 15, 2026 to"), { target: { value: "2026-10-23" } });
  await user.click(thursday.getByRole("button", { name: "Move placement" }));
  await waitFor(() => expect(placements[0].planned_date).toBe("2026-10-23"));
  expect(placements[1].planned_date).toBe("2026-10-16");
  expect(placements.filter((p) => p.task_id === existing.id)).toHaveLength(1);
  expect(placements[0].id).toBe("p1");
  expect(existing).toEqual(originalTask);
  expect(calls.find((call) => call.method === "PATCH")?.url).toBe("/api/placements/p1");
  expect(await taskPlanner("Read").findByText("Planned Oct 23")).toBeInTheDocument();
  await openPlanning(user, "Read", "Move or remove…");
  expect(taskPlanner("Read").queryByText("Add another planned day")).not.toBeInTheDocument();
  expect(taskPlanner("Read").getByLabelText("Move “Read” from Oct 23, 2026 to")).toHaveValue("2026-10-23");
  await user.click(weekNav("Next week"));
  expect(await board().findByLabelText("Read, planned Oct 23, 2026")).toBeInTheDocument();
  expect(board().queryByLabelText("Write, planned Oct 16, 2026")).not.toBeInTheDocument();
  await user.click(weekNav("Previous week"));
  expect(await board().findByLabelText("Write, planned Oct 16, 2026")).toBeInTheDocument();
  expect(board().queryByLabelText("Read, planned Oct 15, 2026")).not.toBeInTheDocument();
});

test("a failed move preserves the existing plan and the attempted destination for retry", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Read");
  const placements = [placement("p1", existing.id, "2026-10-15")];
  fakeService([project(MATH, "Math 55", true)], [existing], { url: "/api/placements", status: 503, error: { code: "storage_unavailable", message: "Check disk space, then try again. No records were changed." } }, placements);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await board().findByLabelText("Read, planned Oct 15, 2026");
  const thursday = within(board().getByRole("region", { name: "Thursday, Oct 15, 2026" }));
  await chooseRowAction(user, "Read", "Move or remove…", board().getByRole("region", { name: "Thursday, Oct 15, 2026" }));
  const date = thursday.getByLabelText("Move “Read” from Oct 15, 2026 to");
  fireEvent.change(date, { target: { value: "2026-10-16" } });
  await user.click(thursday.getByRole("button", { name: "Move placement" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Check disk space, then try again. No records were changed.");
  expect(date).toHaveValue("2026-10-16");
  expect(thursday.getByRole("button", { name: "Move placement" })).toBeEnabled();
  expect(placements).toEqual([placement("p1", existing.id, "2026-10-15")]);
});

test("removing a placement keeps its task accessible and never calls task deletion", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Keep this task");
  const placements = [placement("p1", existing.id, "2026-10-15")];
  const calls = fakeService([project(MATH, "Math 55", true)], [existing], undefined, placements);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await board().findByLabelText("Keep this task, planned Oct 15, 2026");
  const thursday = within(board().getByRole("region", { name: "Thursday, Oct 15, 2026" }));
  await chooseRowAction(user, "Keep this task", "Move or remove…", board().getByRole("region", { name: "Thursday, Oct 15, 2026" }));
  await user.click(thursday.getByRole("button", { name: "Remove from plan" }));
  expect(await taskPlanner("Keep this task").findByText("Not planned")).toBeInTheDocument();
  expect(screen.getByLabelText("Keep this task")).toBeInTheDocument();
  expect(placements).toHaveLength(0);
  expect(calls.filter((call) => call.method === "DELETE").map((call) => call.url)).toEqual(["/api/placements/p1"]);
});

test("task completion stays consistent between its project list and its single planned day", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Read");
  fakeService([project(MATH, "Math 55", true)], [existing], undefined, [placement("p1", existing.id, "2026-10-15")]);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await board().findByLabelText("Read, planned Oct 15, 2026"));
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Read" })).toBeChecked());
  expect(board().getByLabelText("Read, planned Oct 15, 2026")).toBeChecked();
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(screen.getByRole("checkbox", { name: "Read" }));
  await waitFor(() => expect(board().getByLabelText("Read, planned Oct 15, 2026")).not.toBeChecked());
});

test("failed placement saves retain the selected date and explain how to retry", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Read");
  fakeService([project(MATH, "Math 55", true)], [existing], { url: "/api/placements", status: 503, error: { code: "storage_unavailable", message: "Check disk space, then try again." } });
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByLabelText("Read");
  await openPlanning(user, "Read", "Plan…");
  const date = taskPlanner("Read").getByLabelText("Planned date for “Read”");
  fireEvent.change(date, { target: { value: "2026-11-20" } });
  await user.click(taskPlanner("Read").getByRole("button", { name: "Add to day" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Check disk space");
  expect(date).toHaveValue("2026-11-20");
  expect(taskPlanner("Read").getByRole("button", { name: "Add to day" })).toBeEnabled();
});

test("selected-day controls change the day rendered in the narrow-window layout", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Plan views" })).getByRole("radio", { name: "Week" }));
  await screen.findByText("Today is Oct 15, 2026 · America/Los_Angeles");
  expect(board().getByRole("region", { name: "Monday, Oct 12, 2026" })).toBeInTheDocument();
  const selector = within(board().getByRole("tablist", { name: "Selected day" }));
  await user.click(selector.getByRole("tab", { name: /Friday, Oct 16/ }));
  expect(selector.getByRole("tab", { name: /Friday, Oct 16/ })).toHaveAttribute("aria-selected", "true");
  expect(board().getByRole("region", { name: "Friday, Oct 16, 2026" })).toHaveClass("is-selected");
  expect(board().getByRole("region", { name: "Thursday, Oct 15, 2026" })).not.toHaveClass("is-selected");
  expect(board().getByRole("region", { name: "Monday, Oct 12, 2026" })).toBeInTheDocument();
  await user.click(within(board().getByRole("region", { name: "Wednesday, Oct 14, 2026" })).getByRole("button", { name: "Wednesday, Oct 14, 2026" }));
  expect(board().getByRole("region", { name: "Wednesday, Oct 14, 2026" })).toHaveClass("is-selected");
  expect(board().getByRole("region", { name: "Friday, Oct 16, 2026" })).not.toHaveClass("is-selected");
});

test("a successful save with a failed readback is reported as saved and refresh can be retried without a second write", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Read");
  const calls = fakeService([project(MATH, "Math 55", true)], [existing], undefined, [placement("p1", existing.id, "2026-10-15")]);
  const original = vi.mocked(fetch).getMockImplementation()!;
  let failReadback = false;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.startsWith("/api/planning") && failReadback) {
      failReadback = false;
      throw new TypeError("network interrupted after save");
    }
    const response = await original(input, init);
    if (url.endsWith("/completion")) failReadback = true;
    return response;
  });
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await board().findByLabelText("Read, planned Oct 15, 2026"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Cannot reach");
  expect(screen.getByRole("status")).toHaveTextContent("Saved. Some views could not refresh.");
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  expect(screen.getByRole("checkbox", { name: "Read" })).toBeDisabled();
  await user.click(board().getByRole("button", { name: "Retry weekly plan" }));
  await waitFor(() => expect(board().getByLabelText("Read, planned Oct 15, 2026")).toBeChecked());
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  expect(screen.getByRole("checkbox", { name: "Read" })).toBeEnabled();
  expect(calls.filter((call) => call.url.endsWith("/completion"))).toHaveLength(1);
});

test("retrying a failed Next navigation keeps its requested week instead of silently reloading the old week", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  const original = vi.mocked(fetch).getMockImplementation()!;
  let nextAttempts = 0;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input) === "/api/planning?week=2026-10-19") {
      nextAttempts += 1;
      if (nextAttempts === 1) throw new TypeError("offline");
    }
    return original(input, init);
  });
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Plan views" })).getByRole("radio", { name: "Week" }));
  await screen.findByRole("region", { name: "Monday, Oct 12, 2026" });
  await user.click(weekNav("Next week"));
  await screen.findByRole("alert");
  expect(board().getByRole("region", { name: "Monday, Oct 12, 2026" })).toBeInTheDocument();
  await user.click(board().getByRole("button", { name: "Retry weekly plan" }));
  expect(await board().findByRole("region", { name: "Monday, Oct 19, 2026" })).toBeInTheDocument();
  expect(nextAttempts).toBe(2);
});

test("retrying a failed Today navigation asks the service for current Today again", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  const original = vi.mocked(fetch).getMockImplementation()!;
  let todayRequests = 0;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input) === "/api/planning") {
      todayRequests += 1;
      if (todayRequests === 2) throw new TypeError("offline");
    }
    return original(input, init);
  });
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Plan views" })).getByRole("radio", { name: "Week" }));
  await screen.findByRole("region", { name: "Monday, Oct 12, 2026" });
  await user.click(weekNav("Next week"));
  await screen.findByRole("region", { name: "Monday, Oct 19, 2026" });
  await user.click(weekNav("This week"));
  await screen.findByRole("alert");
  await user.click(board().getByRole("button", { name: "Retry weekly plan" }));
  expect(await board().findByRole("region", { name: "Monday, Oct 12, 2026" })).toBeInTheDocument();
  expect(todayRequests).toBe(3);
});

test("a mutation during slow week navigation refreshes the requested week and ignores the stale response", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Read");
  fakeService([project(MATH, "Math 55", true)], [existing]);
  const original = vi.mocked(fetch).getMockImplementation()!;
  let nextRequests = 0;
  let release: () => void = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input) === "/api/planning?week=2026-10-19") {
      nextRequests += 1;
      if (nextRequests === 1) {
        await hold;
        // Simulate an out-of-order service response even if fetch ignores abort.
        return json(planningSnapshot([], [], "/api/planning?week=2026-10-12"));
      }
    }
    return original(input, init);
  });
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await board().findByRole("region", { name: "Monday, Oct 12, 2026" });
  await user.click(weekNav("Next week"));
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(screen.getByRole("checkbox", { name: "Read" }));
  expect(await board().findByRole("region", { name: "Monday, Oct 19, 2026" })).toBeInTheDocument();
  expect(nextRequests).toBe(2);
  release();
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Read" })).toBeChecked());
  expect(board().getByRole("region", { name: "Monday, Oct 19, 2026" })).toBeInTheDocument();
});


test("existing multiple dates remain editable without Add controls and synchronize completion", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Read", { deadline: "2026-10-20", notes: "Keep notes" });
  const original = { ...existing };
  const placements = [placement("p1", existing.id, "2026-10-15"), placement("p2", existing.id, "2026-10-16")];
  const calls = fakeService([project(MATH, "Math 55", true)], [existing], undefined, placements);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await board().findByLabelText("Read, planned Oct 15, 2026");
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByRole("checkbox", { name: "Read" });
  await openPlanning(user, "Read", "Move or remove…");
  expect(screen.queryByText("Add another planned day")).not.toBeInTheDocument();
  expect(taskPlanner("Read").queryByRole("button", { name: "Add to day" })).not.toBeInTheDocument();
  const sourceActions = within(taskPlanner("Read").getByLabelText("Move “Read” from Oct 15, 2026 to").closest("form")!);
  fireEvent.change(sourceActions.getByLabelText("Move “Read” from Oct 15, 2026 to"), { target: { value: "2026-10-17" } });
  await user.click(sourceActions.getByRole("button", { name: "Move placement" }));
  expect(await board().findByLabelText("Read, planned Oct 17, 2026")).toBeInTheDocument();
  expect(board().getByLabelText("Read, planned Oct 16, 2026")).toBeInTheDocument();
  expect(placements).toHaveLength(2);
  expect(placements[0]).toEqual(placement("p1", existing.id, "2026-10-17"));
  expect(placements[1]).toEqual(placement("p2", existing.id, "2026-10-16"));
  expect(existing).toEqual(original);
  expect(screen.getByRole("progressbar", { name: "Weekly completion: 0 of 1 work items complete (0%).", hidden: true })).toBeInTheDocument();
  expect(calls.filter((call) => call.method !== "GET").map((call) => call.url)).toEqual(["/api/placements/p1"]);
  await user.click(board().getByLabelText("Read, planned Oct 16, 2026"));
  await waitFor(() => expect(board().getByLabelText("Read, planned Oct 17, 2026")).toBeChecked());
  expect(board().getByLabelText("Read, planned Oct 16, 2026")).toBeChecked();
  expect(screen.getByRole("progressbar", { name: "Weekly completion: 1 of 1 work items complete (100%).", hidden: true })).toBeInTheDocument();
});

test("project creation cannot be dismissed while its save is pending", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  const original = vi.mocked(fetch).getMockImplementation()!;
  let release: () => void = () => {};
  const pending = new Promise<void>((resolve) => { release = resolve; });
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input) === "/api/projects" && init?.method === "POST") await pending;
    return original(input, init);
  });
  const user = userEvent.setup();
  render(<App />);
  await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  const trigger = await screen.findByRole("button", { name: "+ Add project" });
  await user.click(trigger);
  await user.type(screen.getByLabelText("New project"), "Research");
  await user.click(screen.getByRole("button", { name: /^Add project$/ }));
  expect(trigger).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  expect(screen.getByLabelText("New project")).toHaveValue("Research");
  await act(async () => { release(); });
  await waitFor(() => expect(trigger).toBeEnabled());
});


test("completed project leaf rows compact and restore details on reopening", async () => {
  const done = task("00000000-0000-4000-8000-000000000001", "Read notes", { completed: true, notes: "Important detail", deadline: "2026-10-30", estimate_minutes: 30 });
  fakeService([project(MATH, "Math 55", true)], [done]);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  const checkbox = await screen.findByLabelText("Read notes");
  const row = checkbox.closest(".project-row") as HTMLElement;
  expect(checkbox).toBeChecked();
  expect(checkbox).toBeEnabled();
  expect(within(row).queryByText("Important detail")).not.toBeInTheDocument();
  expect(within(row).queryByText(/Due/)).not.toBeInTheDocument();
  expect(within(row).queryByRole("button")).not.toBeInTheDocument();
  await user.click(checkbox);
  await waitFor(() => expect(checkbox).not.toBeChecked());
  expect(within(row).getByText("Important detail")).toBeInTheDocument();
  expect(within(row).getByRole("button", { name: /^Edit / })).toBeInTheDocument();
});

test("failed reopening leaves the completed row and an actionable error", async () => {
  const done = task("00000000-0000-4000-8000-000000000001", "Read notes", { completed: true });
  fakeService([project(MATH, "Math 55", true)], [done], { url: `/api/tasks/${done.id}/completion`, status: 503, error: { code: "unavailable", message: "Please retry saving." } });
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  const checkbox = await screen.findByLabelText("Read notes");
  await user.click(checkbox);
  expect(await screen.findByText("Please retry saving.")).toBeInTheDocument();
  // The kit box is rebuilt to show the saved state, so look it up again; the error describes it.
  const rebuilt = await screen.findByLabelText("Read notes");
  await waitFor(() => expect(rebuilt).toBeChecked());
  await waitFor(() => expect(rebuilt).toBeEnabled());
  expect(rebuilt).toHaveAccessibleDescription("Please retry saving.");
});


test("task creation opens on demand and retains separate drafts across projects", async () => {
  fakeService([project(MATH, "Math 55", true), project(CS, "Computer science")], []);
  const user = userEvent.setup();
  render(<App />);
  await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  const add = await screen.findByRole("button", { name: "+ Add task" });
  expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
  await user.click(add);
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveFocus();
  await user.type(screen.getByRole("textbox", { name: "Title" }), "Math draft");
  await user.click(screen.getByRole("button", { name: "Keep draft while this page is open" }));
  await user.click(screen.getByRole("heading", { name: "Computer science" }));
  await user.click(screen.getByRole("button", { name: "+ Add task" }));
  await user.type(screen.getByRole("textbox", { name: "Title" }), "CS draft");
  await user.click(screen.getByRole("button", { name: "Keep draft while this page is open" }));
  await user.click(screen.getByRole("heading", { name: "Math 55" }));
  await user.click(screen.getByRole("button", { name: "Continue task draft" }));
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Math draft");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "+ Add task" })).toHaveFocus());
  await user.click(screen.getByRole("heading", { name: "Computer science" }));
  await user.click(screen.getByRole("button", { name: "Continue task draft" }));
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("CS draft");
});

test("saving a new task returns keyboard focus to its add control", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  const user = userEvent.setup();
  render(<App />);
  await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: "+ Add task" }));
  await user.type(screen.getByLabelText("Title"), "Keyboard task");
  await user.click(screen.getByRole("button", { name: /^Add task$/ }));
  await screen.findByRole("checkbox", { name: "Keyboard task" });
  await waitFor(() => expect(screen.getByRole("button", { name: "+ Add task" })).toHaveFocus());
});

test("Escape does not hide the task dialog while a save is in flight", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  const fetcher = vi.mocked(fetch);
  const service = fetcher.getMockImplementation()!;
  let finish: (() => void) | undefined;
  fetcher.mockImplementation((input, init) => String(input) === "/api/task-captures"
    ? new Promise<Response>((resolve, reject) => { finish = () => { void Promise.resolve(service(input, init)).then(resolve, reject); }; })
    : service(input, init));
  const user = userEvent.setup();
  render(<App />);
  await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: "+ Add task" }));
  await user.type(screen.getByLabelText("Title"), "Pending save");
  await user.click(screen.getByRole("button", { name: "Add task" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled());
  const dialog = screen.getByRole("dialog", { name: "New task" });
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(dialog).toBeVisible();
  finish?.();
  await screen.findByRole("checkbox", { name: "Pending save" });
});

test("reviewing another window's pending save preserves an open task draft", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await screen.findByText(/no tasks in this project yet/i);
  await user.click(screen.getByRole("button", { name: "+ Add task" }));
  await user.type(screen.getByLabelText("Title"), "My unsaved draft");
  await user.click(screen.getByRole("button", { name: "Keep draft while this page is open" }));
  localStorage.setItem("bearplans.task-capture.pending.v1", JSON.stringify({ operation_id: "pending-id", project_id: MATH, title: "Other window task", planned_date: null, notes: null, deadline: null, estimate_minutes: null }));
  fireEvent(window, new Event("storage"));
  await user.click(await screen.findByRole("button", { name: "Review pending task save" }));
  const review = screen.getByRole("region", { name: "Pending task save" });
  expect(within(review).getByLabelText("Title")).toHaveValue("Other window task");
  await user.click(within(review).getByRole("button", { name: "Check save status" }));
  await waitFor(() => expect(screen.queryByRole("region", { name: "Pending task save" })).not.toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: "Continue task draft" }));
  expect(screen.getByLabelText("Title")).toHaveValue("My unsaved draft");
});

test("closing a task save resolved elsewhere refreshes the stale project list", async () => {
  const tasks: Task[] = [];
  localStorage.setItem("bearplans.task-capture.pending.v1", JSON.stringify({ operation_id: "pending-id", project_id: MATH, title: "Saved elsewhere", planned_date: null, notes: null, deadline: null, estimate_minutes: null }));
  fakeService([project(MATH, "Math 55", true)], tasks);
  const user = userEvent.setup();
  render(<App />);
  await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: "+ Add task" }));
  expect(screen.getByLabelText("Title")).toHaveValue("Saved elsewhere");
  tasks.push(task("1", "Saved elsewhere"));
  localStorage.removeItem("bearplans.task-capture.pending.v1");
  fireEvent(window, new Event("storage"));
  expect(await screen.findByText(/resolved elsewhere/)).toBeVisible();
  await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus());
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await screen.findByRole("checkbox", { name: "Saved elsewhere" })).toBeVisible();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Math 55" })).toHaveFocus());
});

test("failed refresh after a save resolved elsewhere hides stale tasks and allows retry", async () => {
  const tasks: Task[] = [];
  localStorage.setItem("bearplans.task-capture.pending.v1", JSON.stringify({ operation_id: "pending-id", project_id: MATH, title: "Saved elsewhere", planned_date: null, notes: null, deadline: null, estimate_minutes: null }));
  fakeService([project(MATH, "Math 55", true)], tasks);
  const fetcher = vi.mocked(fetch);
  const service = fetcher.getMockImplementation()!;
  let failRefresh = false;
  fetcher.mockImplementation((input, init) => failRefresh && String(input).startsWith("/api/tasks?") ? Promise.reject(new TypeError("offline")) : service(input, init));
  const user = userEvent.setup();
  render(<App />);
  await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: "+ Add task" }));
  tasks.push(task("1", "Saved elsewhere"));
  localStorage.removeItem("bearplans.task-capture.pending.v1");
  fireEvent(window, new Event("storage"));
  await screen.findByText(/resolved elsewhere/);
  failRefresh = true;
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await screen.findByRole("button", { name: "Try again" })).toBeVisible();
  expect(screen.getByRole("button", { name: "+ Add task" })).toBeDisabled();
  expect(screen.queryByText(/no tasks in this project yet/i)).not.toBeInTheDocument();
  failRefresh = false;
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("checkbox", { name: "Saved elsewhere" })).toBeVisible();
  expect(screen.getByRole("button", { name: "+ Add task" })).toBeEnabled();
});

test("Today and Week share one header and keep week controls in a stable slot", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  render(<App />);
  const header = document.querySelector(".plan-page-header");
  expect(header).toBeTruthy();
  expect(document.querySelectorAll(".plan-page-header")).toHaveLength(1);
  expect(document.querySelector(".today-view .plan-header, .weekly-planner .plan-header")).toBeNull();
  const nav = () => screen.getByRole("navigation", { name: "Plan views" });
  const today = within(nav()).getByRole("radio", { name: "Today" });
  // Projects is a section in the main navigation, as in the prototype, not a button in this header.
  expect(within(nav()).queryByRole("button", { name: "Projects" })).not.toBeInTheDocument();
  const add = screen.getByRole("button", { name: "Add task" });
  // The day is the page title; "Plan" stays in it for screen readers.
  await waitFor(() => expect(within(header as HTMLElement).getByRole("heading", { level: 2 })).toHaveTextContent(/^Plan: Today .*October 15$/));
  expect(header!.contains(today)).toBe(true);
  expect(header!.contains(add)).toBe(true);
  expect(header!.querySelector(".week-navigation")).toHaveAttribute("aria-hidden", "true");
  expect(screen.queryByRole("navigation", { name: "Week navigation" })).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Today" })).toBeVisible();
  expect(document.querySelector(".today-view .streak-card")).toBeTruthy();

  fireEvent.click(within(nav()).getByRole("radio", { name: "Week" }));
  expect(await screen.findByText("Today is Oct 15, 2026 · America/Los_Angeles")).toBeVisible();
  const weekControls = screen.getByRole("navigation", { name: "Week navigation" });
  expect(header!.contains(weekControls)).toBe(true);
  expect(header!.contains(screen.getByRole("button", { name: "Add task" }))).toBe(true);
  expect(within(header as HTMLElement).getByRole("heading", { level: 2 })).toHaveTextContent(/^Plan: .*October 12 – 18, 2026$/);
  expect(screen.getByRole("region", { name: "Weekly plan" })).toBeVisible();
  expect(screen.queryByRole("region", { name: "Today" })).not.toBeInTheDocument();

  fireEvent.click(within(nav()).getByRole("radio", { name: "Today" }));
  expect(screen.getByRole("region", { name: "Today" })).toBeVisible();
  expect(header!.querySelector(".week-navigation")).toHaveAttribute("aria-hidden", "true");
  expect(header!.contains(screen.getByRole("button", { name: "Add task" }))).toBe(true);
});

test("Inbox sits right after Feed, opens at #inbox and asks for its list only then", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  const listed = vi.spyOn(api, "listInboxItems").mockResolvedValue([]);
  render(<App />);
  const nav = screen.getByRole("navigation", { name: "Main navigation" });
  expect(within(nav).getAllByRole("link").map((link) => link.getAttribute("href")).slice(0, 7))
    .toEqual(["#feed", "#inbox", "#plan", "#track", "#projects", "#study", "#stats"]);
  expect(listed).not.toHaveBeenCalled();
  await userEvent.click(within(nav).getByRole("link", { name: "Inbox" }));
  expect(window.location.hash).toBe("#inbox");
  expect(await screen.findByText("Nothing to sort")).toBeVisible();
  expect(screen.getByRole("region", { name: "Inbox" })).toBeVisible();
  expect(listed).toHaveBeenCalledTimes(1);
});

test("Projects is a section of its own, reached from the main navigation and the P shortcut", async () => {
  fakeService([project(MATH, "Math 55", true)], [task("1", "Problem set")]);
  const user = userEvent.setup();
  render(<App />);
  const main = () => screen.getByRole("navigation", { name: "Main navigation" });
  const projectsLink = () => within(main()).getByRole("link", { name: "Projects" });
  expect(projectsLink()).toHaveAttribute("href", "#projects");
  expect(projectsLink()).not.toHaveAttribute("aria-current");
  await user.click(projectsLink());
  expect(window.location.hash).toBe("#projects");
  expect(projectsLink()).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("region", { name: "Projects" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Projects", level: 2 })).toBeVisible();
  expect(document.querySelector(".plan-page-header")!.closest("[hidden]")).not.toBeNull();
  expect(screen.queryByRole("navigation", { name: "Plan views" })).not.toBeInTheDocument();
  expect(document.querySelector(".projects-drawer-root, .projects-drawer-hint")).toBeNull();
  await waitFor(() => expect(screen.getByRole("button", { name: "+ Add task" })).toBeEnabled());

  const filter = screen.getByRole("radiogroup", { name: "Tasks to show" });
  expect(within(filter).getByRole("radio", { name: "Active" })).toHaveAttribute("aria-checked", "true");
  expect(within(filter).getByRole("radio", { name: "History" })).toHaveAttribute("aria-checked", "false");
  expect(screen.getByRole("list", { name: "Tasks in Math 55" })).toBeVisible();
  await user.click(within(filter).getByRole("radio", { name: "History" }));
  expect(await screen.findByText("No data recorded")).toBeVisible();
  expect(screen.getByText("Complete a task or finish a project to see it here.")).toBeVisible();
  expect(screen.queryByRole("list", { name: "Tasks in Math 55" })).not.toBeInTheDocument();
  await user.click(within(filter).getByRole("radio", { name: "Active" }));
  expect(screen.getByRole("list", { name: "Tasks in Math 55" })).toBeVisible();

  await user.keyboard("n");
  const dialog = await screen.findByRole("dialog", { name: "New task" });
  expect(within(dialog).getByRole("combobox", { name: "Project" })).toHaveValue(MATH);
  await user.click(within(dialog).getByRole("button", { name: "Keep draft while this page is open" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Continue task draft" })).toHaveFocus());

  await user.click(within(main()).getByRole("link", { name: "Plan" }));
  expect(within(main()).getByRole("link", { name: "Plan" })).toHaveAttribute("aria-current", "page");
  expect(screen.queryByRole("region", { name: "Projects" })).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Today" })).toBeVisible();

  // P on Today and Ctrl+P from anywhere both go to Projects.
  await user.keyboard("p");
  expect(projectsLink()).toHaveAttribute("aria-current", "page");
  await user.click(within(main()).getByRole("link", { name: "Plan" }));
  await user.keyboard("{Control>}p{/Control}");
  expect(projectsLink()).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("region", { name: "Projects" })).toBeVisible();
});

test("an unsaved project rename survives leaving and returning to Projects", async () => {
  fakeService([project(MATH, "Math 55", true)], [task("1", "Problem set")]);
  const user = userEvent.setup();
  render(<App />);
  const main = () => screen.getByRole("navigation", { name: "Main navigation" });
  fireEvent.click(within(main()).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: /rename/i }));
  const field = screen.getByLabelText(/rename/i);
  await user.clear(field);
  await user.type(field, "Project draft");
  fireEvent.click(within(main()).getByRole("link", { name: "Plan" }));
  expect(screen.queryByRole("region", { name: "Projects" })).not.toBeInTheDocument();
  fireEvent.click(within(main()).getByRole("link", { name: "Projects" }));
  expect(screen.getByDisplayValue("Project draft")).toBeVisible();
});

test("Add task on Today picks any project in the dialog without opening Projects", async () => {
  const calls = fakeService([project(MATH, "Math 55", true), project(CS, "Computer science")], [task("1", "Problem set")]);
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("heading", { name: "Math 55", hidden: true });
  await user.click(screen.getByRole("button", { name: "Add task" }));
  const dialog = screen.getByRole("dialog", { name: "New task" });
  expect(screen.queryByRole("region", { name: "Projects" })).not.toBeInTheDocument();
  const projectField = within(dialog).getByRole("combobox", { name: "Project" });
  expect(projectField).toHaveValue(MATH);
  expect(within(dialog).getByLabelText("Title")).toHaveFocus();
  await user.selectOptions(projectField, CS);
  await user.type(within(dialog).getByLabelText("Title"), "Cross project");
  await user.click(within(dialog).getByRole("button", { name: "Add task" }));
  await waitFor(() => expect(calls.some((call) => call.url === "/api/task-captures" && call.method === "POST" && call.body?.project_id === CS && call.body?.title === "Cross project")).toBe(true));
  expect(screen.queryByRole("region", { name: "Projects" })).not.toBeInTheDocument();
});

test("N and Ctrl+N on Today open the new task dialog for the current project", async () => {
  fakeService([project(MATH, "Math 55", true), project(CS, "Computer science")], []);
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("heading", { name: "Math 55", hidden: true });
  await user.keyboard("n");
  let dialog = await screen.findByRole("dialog", { name: "New task" });
  expect(within(dialog).getByRole("combobox", { name: "Project" })).toHaveValue(MATH);
  expect(screen.queryByRole("region", { name: "Projects" })).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await user.keyboard("{Control>}n{/Control}");
  dialog = await screen.findByRole("dialog", { name: "New task" });
  expect(within(dialog).getByRole("combobox", { name: "Project" })).toHaveValue(MATH);
  expect(screen.queryByRole("region", { name: "Projects" })).not.toBeInTheDocument();
});

test("a pending save locks the dialog's project field", async () => {
  localStorage.setItem("bearplans.task-capture.pending.v1", JSON.stringify({ operation_id: "pending-id", project_id: MATH, title: "Saved elsewhere", planned_date: null, notes: null, deadline: null, estimate_minutes: null }));
  fakeService([project(MATH, "Math 55", true), project(CS, "Computer science")], []);
  const user = userEvent.setup();
  render(<App />);
  await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: "+ Add task" }));
  const projectField = screen.getByRole("combobox", { name: "Project" });
  expect(projectField).toBeDisabled();
  expect(projectField).toHaveValue(MATH);
});

test("reviewing a pending save does not offer the project picker", async () => {
  localStorage.setItem("bearplans.task-capture.pending.v1", JSON.stringify({ operation_id: "pending-id", project_id: MATH, title: "Other window task", planned_date: null, notes: null, deadline: null, estimate_minutes: null }));
  fakeService([project(MATH, "Math 55", true), project(CS, "Computer science")], []);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: "Review pending task save" }));
  const review = screen.getByRole("region", { name: "Pending task save" });
  expect(within(review).queryByRole("combobox", { name: "Project" })).not.toBeInTheDocument();
  expect(within(review).getByText("Math 55")).toBeInTheDocument();
});

test("Escape closes the New task dialog and keeps the draft", async () => {
  fakeService([project(MATH, "Math 55", true)], []);
  const user = userEvent.setup();
  render(<App />);
  await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  const opener = await screen.findByRole("button", { name: "+ Add task" });
  await user.click(opener);
  await user.type(screen.getByLabelText("Title"), "Draft by keyboard");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "New task" })).not.toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: "Continue task draft" }));
  expect(await screen.findByLabelText("Title")).toHaveValue("Draft by keyboard");
});

test("a project row's planning form takes focus, gives it back on Close, and does not return after completion", async () => {
  const existing = task("00000000-0000-4000-8000-000000000001", "Problem set");
  fakeService([project(MATH, "Math 55", true)], [existing]);
  const user = userEvent.setup();
  render(<App />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
  const checkbox = await screen.findByLabelText("Problem set");
  await openPlanning(user, "Problem set", "Plan…");
  const form = () => taskPlanner("Problem set").queryByRole("group", { name: "Plan “Problem set”" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(form()).toHaveFocus();
  within(form()!).getByRole("button", { name: "Close" }).focus();
  await user.keyboard("{Enter}");
  expect(form()).toBeNull();
  expect(taskPlanner("Problem set").getByRole("button", { name: "More actions for Problem set" })).toHaveFocus();
  await openPlanning(user, "Problem set", "Plan…");
  expect(form()).not.toBeNull();
  await user.click(checkbox);
  await waitFor(() => expect(checkbox).toBeChecked());
  await waitFor(() => expect(form()).toBeNull());
  await waitFor(() => expect(checkbox).toBeEnabled());
  await user.click(checkbox);
  await waitFor(() => expect(taskPlanner("Problem set").getByRole("button", { name: "More actions for Problem set" })).toBeInTheDocument());
  expect(form()).toBeNull();
});

describe("finishing a project", () => {
  const OPEN = "00000000-0000-4000-8000-000000000001";
  const essay = () => [
    task(OPEN, "Write the draft", { project_id: CS }),
    task("00000000-0000-4000-8000-000000000002", "Pick a topic", { project_id: CS, completed: true }),
  ];
  const finishButton = { name: /^Finish project\s?“Essay”$/ };
  async function openProjects(user: ReturnType<typeof userEvent.setup>) {
    render(<App />);
    await user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name: "Projects" }));
    await screen.findByLabelText("Write the draft");
  }
  async function finishEssay(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", finishButton));
    await user.click(await screen.findByRole("button", { name: "Mark 1 done and finish" }));
    return screen.findByRole("region", { name: "“Essay” is finished" });
  }

  test("another default project can be chosen, and the former one can then be finished", async () => {
    const calls = fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay());
    const user = userEvent.setup();
    await openProjects(user);
    const change = screen.getByRole("button", { name: "Change default" });
    expect(within(screen.getByRole("region", { name: "Math 55" })).getByText("Default")).toBeVisible();
    await user.click(change);
    const dialog = await screen.findByRole("dialog", { name: "Change the default project" });
    expect(within(dialog).getByLabelText("Default project")).toHaveValue(MATH);
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    await user.selectOptions(within(dialog).getByLabelText("Default project"), "Essay");
    await user.dblClick(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("button", { name: /^Finish project\s?“Math 55”$/ })).toBeVisible();
    expect(screen.queryByRole("button", finishButton)).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Essay" })).getByRole("button", { name: "Change default" })).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Change default" })).toHaveFocus());
    expect(JSON.stringify(calls).split("make-default").length - 1).toBe(1);
  });

  test("a name being typed survives a change of default, and Add task offers the new default", async () => {
    fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay());
    const user = userEvent.setup();
    await openProjects(user);
    await user.click(within(screen.getByRole("region", { name: "Essay" })).getByRole("button", { name: /^Rename/ }));
    const field = screen.getByLabelText("Rename “Essay”");
    await user.clear(field);
    await user.type(field, "Final essay");
    await user.click(screen.getByRole("button", { name: "Change default" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the default project" });
    await user.selectOptions(within(dialog).getByLabelText("Default project"), "Essay");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByRole("button", { name: /^Finish project\s?“Math 55”$/ });
    expect(screen.getByLabelText("Rename “Essay”")).toHaveValue("Final essay");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("heading", { name: "Essay" })).toHaveFocus()); // Its Change default waits for the rename.
    await user.click(screen.getByRole("button", { name: "+ Add task" }));
    expect(await screen.findByLabelText("Project")).toHaveValue(CS);
  });

  test("a refused default keeps the dialog open with the reason", async () => {
    const projects = [project(MATH, "Math 55", true), project(CS, "Essay")];
    fakeService(projects, essay());
    const user = userEvent.setup();
    await openProjects(user);
    projects[1] = { ...projects[1], completed_at: "2026-10-15T19:00:00.000000Z" }; // Finished in another window.
    await user.click(screen.getByRole("button", { name: "Change default" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the default project" });
    await user.selectOptions(within(dialog).getByLabelText("Default project"), "Essay");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const reason = await within(dialog).findByRole("alert");
    expect(reason).toHaveTextContent("“Essay” is finished.");
    await waitFor(() => expect(reason).toHaveFocus());
  });

  test("a lone project says to add another one before the default can change", async () => {
    fakeService([project(MATH, "Math 55", true)], essay().map((item) => ({ ...item, project_id: MATH })));
    const user = userEvent.setup();
    await openProjects(user);
    await user.click(screen.getByRole("button", { name: "Change default" }));
    const alone = await screen.findByRole("dialog", { name: "Change the default project" });
    expect(within(alone).getByText(/Add another project first/)).toBeVisible();
    expect(within(alone).queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    await user.click(within(alone).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Change default" })).toHaveFocus());
  });

  test("marks open tasks done, moves the project to History, and Reopen brings back the same open task", async () => {
    fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay());
    const user = userEvent.setup();
    await openProjects(user);
    expect(screen.getByText("2 projects")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Finish project\s?“Math 55”$/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", finishButton));
    const dialog = await screen.findByRole("dialog", { name: "Finish “Essay”?" });
    expect(await within(dialog).findByText("1 task is still open. Finishing marks it done.")).toBeVisible();
    expect(within(within(dialog).getByRole("list", { name: "Tasks to mark done" })).getByText("Write the draft")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Mark 1 done and finish" }));

    const notice = await screen.findByRole("region", { name: "“Essay” is finished" });
    await waitFor(() => expect(notice).toHaveFocus());
    expect(screen.queryByRole("heading", { name: "Essay" })).not.toBeInTheDocument();
    expect(screen.getByText("1 project")).toBeVisible();

    await user.click(within(notice).getByRole("button", { name: "View in History" }));
    const panel = await screen.findByRole("region", { name: "Essay" });
    expect(await within(panel).findByText("2 of 2 done")).toBeVisible();
    expect(screen.queryByRole("region", { name: "“Essay” is finished" })).not.toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: /^Reopen\s?“Essay”$/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Reopen\s?“Essay”$/ })).not.toBeInTheDocument());
    await user.click(screen.getByRole("radio", { name: "Active" }));
    await waitFor(() => expect(screen.getByLabelText("Write the draft")).not.toBeChecked());
    expect(screen.getByLabelText("Pick a topic")).toBeChecked();
  });

  test("the notice opens the Add project form, and Undo reopens the project", async () => {
    fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay());
    const user = userEvent.setup();
    await openProjects(user);
    const notice = await finishEssay(user);
    await user.click(within(notice).getByRole("button", { name: "Start a new project" }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "New project" })).toHaveFocus());
    await user.click(within(notice).getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("heading", { name: "Essay" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "“Essay” is finished" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Write the draft")).not.toBeChecked());
  });

  test("a project that changed shows its new list and needs another press", async () => {
    const tasks = essay();
    const calls = fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], tasks);
    const user = userEvent.setup();
    await openProjects(user);
    await user.click(screen.getByRole("button", finishButton));
    const confirm = await screen.findByRole("button", { name: "Mark 1 done and finish" });
    tasks.push(task("00000000-0000-4000-8000-000000000003", "Added elsewhere", { project_id: CS }));
    await user.click(confirm);
    const dialog = screen.getByRole("dialog", { name: "Finish “Essay”?" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This project changed, so nothing was saved.");
    expect(within(dialog).getByText("Added elsewhere")).toBeVisible();
    const posts = () => calls.filter((call) => call.url.endsWith("/finish")).length;
    expect(posts()).toBe(1);
    await user.click(within(dialog).getByRole("button", { name: "Mark 2 done and finish" }));
    expect(await screen.findByRole("region", { name: "“Essay” is finished" })).toBeVisible();
    expect(posts()).toBe(2);
  });

  test("the finished notice, and the project Undo brings back, are scrolled into view", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay());
    const user = userEvent.setup();
    await openProjects(user);
    const notice = await finishEssay(user);
    await waitFor(() => expect(scrolled.mock.contexts).toContain(notice));
    await user.click(within(notice).getByRole("button", { name: "Undo" }));
    const heading = await screen.findByRole("heading", { name: "Essay" });
    await waitFor(() => expect(scrolled.mock.contexts).toContain(heading));
    expect(scrolled.mock.contexts).toContain(heading.closest(".panel"));
  });

  test("the dialog says that a countdown stops", async () => {
    fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay());
    vi.spyOn(api, "finishPreview").mockResolvedValue({ project: project(CS, "Essay"), open_tasks: [{ id: OPEN, title: "Draft intro", parent_title: null }],
      countdown: { task_id: OPEN, task_title: "Draft intro" }, completed: 1, total: 2, open_ideas: 0, preview_token: "t" });
    const user = userEvent.setup();
    await openProjects(user);
    await user.click(screen.getByRole("button", finishButton));
    expect(await screen.findByText("1 task is still open. Finishing marks it done. The countdown on “Draft intro” stops and its time is saved. Undo does not restart it.")).toBeVisible();
  });

  test.each([
    [0, 0, null, "This project has no tasks."],
    [1, 1, null, "Its only task is done."],
    [3, 3, null, "All 3 tasks are done."],
    [3, 3, "Draft intro", "All 3 tasks are done. The countdown on “Draft intro” stops and its time is saved. Undo does not restart it."],
  ])("with nothing open (%i of %i done, countdown %s) one press finishes", async (completed, total, timed, words) => {
    fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay());
    vi.spyOn(api, "finishPreview").mockResolvedValue({ project: project(CS, "Essay"), open_tasks: [],
      countdown: timed ? { task_id: OPEN, task_title: timed } : null, completed, total, open_ideas: 0, preview_token: "t" });
    const user = userEvent.setup();
    await openProjects(user);
    await user.click(screen.getByRole("button", finishButton));
    const dialog = within(await screen.findByRole("dialog", { name: "Finish “Essay”?" }));
    expect(await dialog.findByText(words)).toBeVisible();
    expect(dialog.queryByRole("list")).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Finish project" })).toBeEnabled();
  });

  test("a double press saves once, and Escape does not close the dialog while it saves", async () => {
    fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay());
    let answer!: (result: Awaited<ReturnType<typeof api.finishProject>>) => void;
    const finish = vi.spyOn(api, "finishProject").mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const user = userEvent.setup();
    await openProjects(user);
    await user.click(screen.getByRole("button", finishButton));
    await user.dblClick(await screen.findByRole("button", { name: "Mark 1 done and finish" }));
    await user.keyboard("{Escape}");
    expect(finish).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog", { name: "Finish “Essay”?" })).toBeInTheDocument();
    await act(async () => { answer({ project: { ...project(CS, "Essay"), completed_at: "2026-10-15T19:00:00.000000Z", revision: 2 }, completed_tasks: 1 }); });
    expect(await screen.findByRole("region", { name: "“Essay” is finished" })).toBeVisible();
  });

  test("finishing one of two projects with the same name leaves the other", async () => {
    fakeService([project(MATH, "Essay"), project(CS, "Essay")], essay());
    const user = userEvent.setup();
    await openProjects(user);
    await user.click(screen.getAllByRole("button", finishButton)[1]);
    await user.click(await screen.findByRole("button", { name: "Mark 1 done and finish" }));
    await screen.findByRole("region", { name: "“Essay” is finished" });
    expect(screen.getAllByRole("heading", { name: "Essay" })).toHaveLength(1);
    expect(screen.queryByLabelText("Write the draft")).not.toBeInTheDocument();
  });

  test("Try again after a failed check keeps the keyboard in the dialog, on Cancel", async () => {
    fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay());
    vi.spyOn(api, "finishPreview").mockRejectedValueOnce(new api.ApiError("The service did not answer."));
    const user = userEvent.setup();
    await openProjects(user);
    await user.click(screen.getByRole("button", finishButton));
    const dialog = within(await screen.findByRole("dialog", { name: "Finish “Essay”?" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("The service did not answer.");
    dialog.getByRole("button", { name: "Try again" }).focus();
    await user.keyboard("{Enter}");
    expect(await dialog.findByRole("button", { name: "Mark 1 done and finish" })).toBeEnabled();
    expect(dialog.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  test("a project list asked for before the finish and answered after it is ignored", async () => {
    fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay());
    const changes = vi.spyOn(api, "getGoogleChanges").mockResolvedValue({ version: 1 });
    const user = userEvent.setup();
    await openProjects(user);
    await waitFor(() => expect(changes).toHaveBeenCalled());
    let answer!: (projects: Project[]) => void;
    const lists = vi.spyOn(api, "listProjects").mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    changes.mockResolvedValue({ version: 2 });
    fireEvent.focus(window);
    await waitFor(() => expect(lists).toHaveBeenCalledTimes(1));
    const notice = await finishEssay(user);
    await act(async () => { answer([project(MATH, "Math 55", true), project(CS, "Essay")]); });
    await waitFor(() => expect(lists).toHaveBeenCalledTimes(2)); // asked again, since something was saved meanwhile
    expect(screen.queryByRole("heading", { name: "Essay" })).not.toBeInTheDocument();
    expect(notice).toBeVisible();
  });

  test("another refusal keeps the dialog open with the service's message", async () => {
    fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay(),
      { url: `/api/projects/${CS}/finish`, status: 409, error: { code: "timer_conflict", message: "Review the interrupted countdown first." } });
    const user = userEvent.setup();
    await openProjects(user);
    await user.click(screen.getByRole("button", finishButton));
    await user.click(await screen.findByRole("button", { name: "Mark 1 done and finish" }));
    const dialog = screen.getByRole("dialog", { name: "Finish “Essay”?" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Review the interrupted countdown first.");
    expect(within(dialog).getByRole("button", { name: "Mark 1 done and finish" })).toBeEnabled();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("heading", { name: "Essay" })).toBeInTheDocument();
  });

  test("a task draft for the project is kept, said so, and returns with the project; pickers leave the project out", async () => {
    fakeService([project(MATH, "Math 55", true), project(CS, "Essay")], essay());
    const user = userEvent.setup();
    await openProjects(user);
    await user.click(screen.getByRole("heading", { name: "Essay" }));
    await user.click(screen.getByRole("button", { name: "+ Add task" }));
    await user.type(screen.getByRole("textbox", { name: "Title" }), "Half an idea");
    await user.click(screen.getByRole("button", { name: "Keep draft while this page is open" }));
    await user.click(screen.getByRole("button", finishButton));
    expect(await screen.findByText(/Your task draft for this project is kept/)).toBeVisible();
    await user.click(await screen.findByRole("button", { name: "Mark 1 done and finish" }));
    const notice = await screen.findByRole("region", { name: "“Essay” is finished" });

    await user.click(await screen.findByRole("button", { name: "+ Add task" }));
    const picker = within(await screen.findByRole("dialog", { name: "New task" })).getByRole("combobox", { name: "Project" });
    expect(within(picker).getAllByRole("option").map((option) => option.textContent)).toEqual(["Math 55"]);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(within(notice).getByRole("button", { name: "Undo" }));
    await user.click(await screen.findByRole("heading", { name: "Essay" }));
    await user.click(await screen.findByRole("button", { name: "Continue task draft" }));
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Half an idea");
  });

  test("finishing and undoing in chat update the Projects screen, and the card opens the Add project form", async () => {
    const projects = [project(MATH, "Math 55", true), project(CS, "Essay")];
    fakeService(projects, essay());
    vi.spyOn(api, "getAssistantStatus").mockResolvedValue({ available: true, read_only: true, prompt_version: "v", models: [{ name: "qwen3:4b", digest: "d", details: {} }] });
    const proposal: api.AssistantProposal = { kind: "finish_project", arguments: { project_id: CS }, summary: 'Finish "Essay"', undoable: true,
      expected: { tasks: {}, session_id: null, session_revision: null, projects: { [CS]: 1 }, preview_token: "t" },
      preview: { items: [{ id: OPEN, title: "Write the draft", parent_title: null }], completed: 1, total: 2 } };
    vi.spyOn(api, "askAssistant").mockResolvedValue({ answer: "Card.", sources: [], proposals: [proposal], model: "qwen3:4b", elapsed_seconds: 1, read_only: true, rounds: 0 });
    vi.spyOn(api, "applyAssistantAction").mockImplementation(async (_proposal, operationId) => {
      projects[1] = { ...projects[1], completed_at: "2026-10-15T19:00:00.000000Z" };
      return { operation_id: operationId, kind: "finish_project", summary: "Finished", applied_at: "x", undoable: true, replayed: false, project: projects[1], completed_tasks: 1 };
    });
    vi.spyOn(api, "undoAssistantAction").mockImplementation(async (operationId) => {
      projects[1] = { ...projects[1], completed_at: null };
      return { operation_id: "u", action_operation_id: operationId, undone_at: "x", summary: "Undone", replayed: false, project: projects[1] };
    });
    const user = userEvent.setup();
    await openProjects(user);
    const go = (name: string) => user.click(within(screen.getByRole("navigation", { name: "Main navigation" })).getByRole("link", { name }));
    await go("Assistant");
    await screen.findByRole("option", { name: "qwen3:4b" });
    await user.type(screen.getByRole("textbox", { name: "Question" }), "finish essay");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    const card = within(await screen.findByRole("article", { name: 'Proposed change: Finish "Essay"' }));
    await user.click(card.getByRole("button", { name: "Finish project" }));
    await user.click(await card.findByRole("button", { name: "Start a new project" }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "New project" })).toHaveFocus());
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Essay" })).not.toBeInTheDocument());

    await go("Assistant");
    await user.click(card.getByRole("button", { name: "Undo" }));
    await card.findByText(/Undone/);
    await go("Projects");
    expect(await screen.findByRole("heading", { name: "Essay" })).toBeVisible();
  });
});
