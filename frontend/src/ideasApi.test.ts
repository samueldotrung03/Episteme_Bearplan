import { act, renderHook, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { createIdea, deleteIdea, editIdea, finishIdea, getIdeas, useProjectIdeas, type Idea } from "./ideasApi";

const idea = (id: string, title = id): Idea => ({
  id, title, project_id: "p", top_level: false, parent_id: null, deadline: null, estimate_minutes: null,
  missing: ["level", "deadline", "estimate"], created_at: "2026-12-25T12:00:00Z", updated_at: "2026-12-25T12:00:00Z",
});
const answer = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status });

test("each call uses its own path, method and body", async () => {
  const sent: unknown[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const method = init?.method ?? "GET";
    sent.push([method, String(input), init?.body ? JSON.parse(String(init.body)) : null]);
    if (method === "DELETE") return answer(null, 204);
    if (String(input).endsWith("/finish")) return answer({ task: { id: "t" } });
    return method === "GET" ? answer({ ideas: [idea("i")] }) : answer(idea("i"), method === "POST" ? 201 : 200);
  });
  expect(await getIdeas("p 1")).toEqual([idea("i")]);
  expect(await createIdea("p", "Call Sam")).toEqual(idea("i"));
  await editIdea("i", { parent_id: "a", deadline: null });
  await expect(deleteIdea("i")).resolves.toBeUndefined();
  expect(await finishIdea("i", { top_level: true, deadline: "2027-01-13", estimate_minutes: 60 })).toEqual({ id: "t" });
  expect(sent).toEqual([
    ["GET", "/api/projects/p%201/ideas", null],
    ["POST", "/api/projects/p/ideas", { title: "Call Sam" }],
    ["PATCH", "/api/ideas/i", { parent_id: "a", deadline: null }],
    ["DELETE", "/api/ideas/i", null],
    ["POST", "/api/ideas/i/finish", { top_level: true, deadline: "2027-01-13", estimate_minutes: 60 }],
  ]);
});

test("a refusal keeps the service's words", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(answer({ error: { message: "The due date is in the past.", field: "deadline" } }, 422));
  await expect(finishIdea("i", {})).rejects.toMatchObject({ message: "The due date is in the past.", field: "deadline", status: 422 });
});

test("the hook reads the open project's ideas, takes in changes, and reads again for another project", async () => {
  const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => answer({ ideas: [idea(String(input).includes("/p2/") ? "two" : "one")] }));
  const { result, rerender } = renderHook(({ id }) => useProjectIdeas(id), { initialProps: { id: null as string | null } });
  expect(result.current).toMatchObject({ list: [], loading: false });
  expect(fetched).not.toHaveBeenCalled();
  rerender({ id: "p1" });
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.list.map((item) => item.id)).toEqual(["one"]));
  act(() => result.current.change((list) => [...list, idea("new")]));
  expect(result.current.list.map((item) => item.id)).toEqual(["one", "new"]);
  rerender({ id: "p2" });
  expect(result.current).toMatchObject({ list: [], loading: true });
  await waitFor(() => expect(result.current.list.map((item) => item.id)).toEqual(["two"]));
});

test("a failed read is reported and can be tried again", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(answer({ error: { message: "Not now." } }, 500)).mockResolvedValue(answer({ ideas: [idea("one")] }));
  const { result } = renderHook(() => useProjectIdeas("p"));
  await waitFor(() => expect(result.current.error).toMatchObject({ message: "Not now." }));
  expect(result.current.loading).toBe(false);
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.list).toHaveLength(1));
  expect(result.current.error).toBeNull();
});
