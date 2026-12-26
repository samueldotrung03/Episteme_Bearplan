import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { createRef, useState } from "react";
import { vi } from "vitest";
import type { Project } from "./api";
import type { Idea } from "./ideasApi";
import { ProjectsScreen } from "./Projects";

const at = "2026-12-25T12:00:00Z";
const inbox: Project = { id: "p1", name: "Inbox", is_default: true, completed_at: null, starting_view: "tree", created_at: at, updated_at: at, revision: 1 };
const essay: Project = { ...inbox, id: "p2", name: "Essay", is_default: false };
const idea = (id: string, title: string): Idea => ({
  id, title, project_id: "p2", top_level: false, parent_id: null, deadline: null, estimate_minutes: null, missing: ["level", "deadline", "estimate"], created_at: at, updated_at: at,
});
const archives = idea("i1", "Compare two archives");
const friend = idea("i2", "Ask a friend");
const REFUSED = "This project still has 1 idea that needs details. Finish or delete it first.";

/** The ideas the service has. */
let served: Idea[] = [];
let readFails = false;
/** Runs just before the service answers a finish. */
let meanwhile = () => {};
let finishes = 0;
beforeEach(() => {
  served = [];
  readFails = false;
  meanwhile = () => {};
  finishes = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.endsWith("/ideas")) return readFails ? answer({ error: { message: "Not now." } }, 500) : answer({ ideas: served });
    if (url.endsWith("/finish-preview")) return answer({ project: essay, open_tasks: [{ id: "t", title: "Write the draft", parent_title: null }], countdown: null, completed: 0, total: 1, open_ideas: served.length, preview_token: "t" });
    if (url.endsWith("/finish")) {
      finishes += 1;
      meanwhile();
      return served.length ? answer({ error: { code: "project_conflict", message: REFUSED } }, 409) : answer({ project: { ...essay, completed_at: at }, completed_tasks: 1 });
    }
    return answer({});
  });
});

function Screen() {
  const [projects, setProjects] = useState<Project[] | null>([inbox, essay]);
  const [selectedId, setSelectedId] = useState("p1");
  const [refs] = useState(() => ({ add: createRef<HTMLButtonElement>(), project: createRef<HTMLButtonElement>(), heading: createRef<HTMLHeadingElement>() }));
  return <ProjectsScreen
    visible projects={projects} selected={projects?.find((item) => item.id === selectedId) ?? null} setProjects={setProjects} setSelectedId={setSelectedId}
    onProjectSaved={(saved) => setProjects((current) => (current ?? []).map((item) => (item.id === saved.id ? saved : item)))}
    newProjectRequest={0} loadError={null} plan={null} planLoading={false} planError={null} planRefresh={() => {}}
    tasksByProject={{ p1: { tasks: [], progress: { completed: 0, total: 0 } }, p2: { tasks: [], progress: { completed: 0, total: 0 } } }}
    selectedDay="2026-12-25" mutations={0} onRun={async (work) => { await work(); }} onTrack={() => {}} onStatus={() => {}}
    hasDraft={false} draftProjects={[]} onAddTask={() => {}} addTaskRef={refs.add} addProjectRef={refs.project} tasksHeadingRef={refs.heading} notices={null}
  />;
}
const opener = () => screen.getByRole("button", { name: /^Finish project\s?“Essay”$/ });
async function openDialog(user: UserEvent) {
  render(<Screen />);
  await user.click(opener());
  return within(await screen.findByRole("dialog", { name: "Finish “Essay”?" }));
}
async function expectFirstCard() {
  const panel = await screen.findByRole("complementary", { name: "Finish these first" });
  expect(screen.getByRole("region", { name: "Mindmap of Essay" })).toBeInTheDocument();
  await waitFor(() => expect(within(panel).getByRole("heading", { name: archives.title })).toHaveFocus());
}

test.each([
  [[archives], "1 idea still needs details. Finish or delete it before you finish this project."],
  [[archives, friend], "2 ideas still need details. Finish or delete them before you finish this project."],
])("a project with ideas offers the Mindmap in place of finishing", async (ideas, words) => {
  served = ideas;
  const user = userEvent.setup();
  const dialog = await openDialog(user);
  expect(await dialog.findByText(words)).toBeVisible();
  expect(dialog.queryByRole("button", { name: /finish/i })).not.toBeInTheDocument();
  expect(dialog.queryByText("Write the draft")).not.toBeInTheDocument();
  await user.click(dialog.getByRole("button", { name: "Open Mindmap" }));
  await expectFirstCard();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  // The closing dialog and the page's heading do not take the focus back.
  await new Promise((resolve) => { setTimeout(resolve, 450); });
  expect(screen.getByRole("heading", { name: archives.title })).toHaveFocus();
  expect(finishes).toBe(0);
});

test("Cancel closes the dialog and stays on the list", async () => {
  served = [archives];
  const user = userEvent.setup();
  const dialog = await openDialog(user);
  await dialog.findByRole("button", { name: "Open Mindmap" });
  await user.click(dialog.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(opener()).toHaveFocus());
});

test("an idea added after the dialog was read is refused in the service's words, with the same way on", async () => {
  const user = userEvent.setup();
  const dialog = await openDialog(user);
  meanwhile = () => { served = [archives]; };
  await user.click(await dialog.findByRole("button", { name: "Mark 1 done and finish" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent(REFUSED);
  expect(dialog.queryByRole("button", { name: /finish/i })).not.toBeInTheDocument();
  await user.click(dialog.getByRole("button", { name: "Open Mindmap" }));
  await expectFirstCard();
  expect(finishes).toBe(1);
});

test("ideas that cannot be read leave the focus on the page, and trying again opens the panel", async () => {
  served = [archives];
  readFails = true;
  const user = userEvent.setup();
  const dialog = await openDialog(user);
  await user.click(await dialog.findByRole("button", { name: "Open Mindmap" }));
  const again = await screen.findByRole("button", { name: "Try again" });
  await waitFor(() => expect(screen.getByRole("heading", { name: "Essay" })).toHaveFocus());
  readFails = false;
  await user.click(again);
  await expectFirstCard();
});

test("a project without ideas is finished as before", async () => {
  const user = userEvent.setup();
  const dialog = await openDialog(user);
  await user.click(await dialog.findByRole("button", { name: "Mark 1 done and finish" }));
  expect(await screen.findByRole("region", { name: "“Essay” is finished" })).toBeInTheDocument();
});
