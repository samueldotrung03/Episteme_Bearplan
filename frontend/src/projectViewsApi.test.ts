import { vi } from "vitest";
import type { ProjectView } from "./api";
import { createProjectWithView, editProject, setStartingView } from "./projectViewsApi";

const project = {
  id: "00000000-0000-4000-8000-000000000001", name: "Math 55", is_default: false, completed_at: null,
  created_at: "2026-12-25T12:00:00Z", updated_at: "2026-12-25T12:00:00Z", revision: 1,
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const views: ProjectView[] = ["tree", "planner", "mindmap"];

test.each(views)("setting the starting view sends only the view (%s)", async (view) => {
  const saved = { ...project, starting_view: view };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(saved));
  await expect(setStartingView("a/b", view)).resolves.toEqual(saved);
  const [path, init] = fetcher.mock.calls[0];
  expect(path).toBe("/api/projects/a%2Fb");
  expect(init?.method).toBe("PATCH");
  expect(JSON.parse(String(init?.body))).toEqual({ starting_view: view });
});

test.each(views)("creating a project sends its name and view (%s)", async (view) => {
  const saved = { ...project, starting_view: view };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(saved, 201));
  await expect(createProjectWithView("Math 55", view)).resolves.toEqual(saved);
  const [path, init] = fetcher.mock.calls[0];
  expect(path).toBe("/api/projects");
  expect(init?.method).toBe("POST");
  expect(JSON.parse(String(init?.body))).toEqual({ name: "Math 55", starting_view: view });
});

test("a refused view keeps the service's message and field", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ error: { message: "Choose Tree, Planner or Mindmap.", field: "starting_view" } }, 422));
  await expect(setStartingView(project.id, "tree")).rejects.toMatchObject({
    status: 422, message: "Choose Tree, Planner or Mindmap.", field: "starting_view",
  });
});

test("editing a project sends its name and view in one request", async () => {
  const saved = { ...project, name: "Math 54", starting_view: "planner" };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(saved));
  await expect(editProject("a/b", { name: "Math 54", starting_view: "planner" })).resolves.toEqual(saved);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [path, init] = fetcher.mock.calls[0];
  expect(path).toBe("/api/projects/a%2Fb");
  expect(init?.method).toBe("PATCH");
  expect(JSON.parse(String(init?.body))).toEqual({ name: "Math 54", starting_view: "planner" });
});
