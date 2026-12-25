import { vi } from "vitest";
import { deleteAnswer, getConnections, getExtensionPairing, getProfile, getStreaks, listAnswers, moveTask, orderPlacement, pairExtension, saveProfile, startTimer, syncGoogleTasks, unpairExtension, type ConnectionsState } from "./api";
import { emptyProfile, profileSaveBody } from "./profileForm";

const operationId = "00000000-0000-4000-8000-000000000001";
const taskId = "00000000-0000-4000-8000-000000000002";
const state = { server_now: "2026-10-20T16:00:00.000000Z", active_session: null, last_session: null };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("default and explicitly selected Pine remain compatible with the previous strict Start API", async () => {
  const bodies: Record<string, unknown>[] = [];
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    bodies.push(body);
    return Object.keys(body).some((key) => !["operation_id", "task_id", "duration_minutes"].includes(key))
      ? json({ error: { message: "Extra inputs are not permitted." } }, 422) : json(state);
  });
  await expect(startTimer(operationId, taskId, 25)).resolves.toEqual(state);
  await expect(startTimer(operationId, taskId, 25, "pine")).resolves.toEqual(state);
  expect(bodies).toEqual([
    { operation_id: operationId, task_id: taskId, duration_minutes: 25 },
    { operation_id: operationId, task_id: taskId, duration_minutes: 25 },
  ]);
  expect(fetcher.mock.calls.every(([path]) => path === "/api/timer/start")).toBe(true);
});

test.each(["birch", "oak", "cherry"] as const)("new countdowns explicitly send the selected %s species", async (species) => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(state));
  await startTimer(operationId, taskId, 25, species);
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({ operation_id: operationId, task_id: taskId, duration_minutes: 25, species });
});

test.each([operationId, null])("moving a task always sends its new parent (%s)", async (parentId) => {
  const result = { task: { id: taskId, parent_id: parentId }, previous_parent_id: null };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(result));
  await expect(moveTask(taskId, parentId)).resolves.toEqual(result);
  const [path, init] = fetcher.mock.calls[0];
  expect(path).toBe(`/api/tasks/${taskId}/move`);
  expect(init?.method).toBe("POST");
  expect(JSON.parse(String(init?.body))).toEqual({ parent_id: parentId });
});

test("daily streak reads preserve service dates and use an abortable same-origin request", async () => {
  const controller = new AbortController();
  const streak = { today: "2026-10-21", timezone: "Pacific/Auckland", threshold_microseconds: 3_600_000_000, current_streak: 1, streak_through: "2026-10-21", days: [{ date: "2026-10-21", active_microseconds: 3_600_000_000, qualified: true }] };
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(streak));
  await expect(getStreaks(controller.signal)).resolves.toEqual(streak);
  expect(fetcher).toHaveBeenCalledWith("/api/streaks", { signal: controller.signal, headers: { Accept: "application/json" } });
});


test("connection setup reads use the local API and retain credential evidence independently", async () => {
  const controller = new AbortController();
  const empty = { set: false, saved_at: null, checked_at: null, check_ok: null, check_message: null };
  const setup: ConnectionsState = {
    folder: "~/fixture",
    bcourses: { ...empty, set: true, check_ok: false, checked_at: "2026-11-06T15:30:00Z", check_message: "Token rejected." },
    google: { ...empty, set: true, setup: "configured", connected: false, revoked: null },
  };
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(setup));
  await expect(getConnections(controller.signal)).resolves.toEqual(setup);
  expect(fetch).toHaveBeenCalledWith("/api/connections", { signal: controller.signal, headers: { Accept: "application/json" } });
});

test("the local API client retains the structured error code with the message and field", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({
    error: { code: "google_other_account", message: "Review this account.", field: "account" },
  }, 502));
  await expect(syncGoogleTasks()).rejects.toMatchObject({
    status: 502, code: "google_other_account", message: "Review this account.", field: "account",
  });
});

test("ordering a placement sends both day signatures and leaves start time out of the body", async () => {
  const order = [{ id: "p1", revision: 1 }, { id: "p2", revision: 2 }];
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({
    id: "p1", task_id: "t", planned_date: "2026-11-11", position: 1, start_time: "14:00",
    created_at: "2026-11-11T12:00:00Z", updated_at: "2026-11-11T12:00:00Z", revision: 2,
  }));
  await orderPlacement("p1", "2026-11-11", 1, order, order);
  expect(fetcher).toHaveBeenCalledWith("/api/placements/p1/order", expect.objectContaining({
    method: "PUT",
    body: JSON.stringify({ planned_date: "2026-11-11", position: 1, source_order: order, destination_order: order }),
  }));
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).not.toHaveProperty("start_time");
});

test("an order conflict keeps the placement_order_conflict code", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({
    error: { code: "placement_order_conflict", message: "This day's plan changed. Refresh the plan and try again; nothing was changed.", field: "order" },
  }, 409));
  await expect(orderPlacement("p1", "2026-11-11", 1, [{ id: "p1", revision: 1 }], [{ id: "p1", revision: 1 }])).rejects.toMatchObject({
    status: 409, code: "placement_order_conflict", field: "order",
  });
});

test("profile reads and saves use the local profile route and leave the timestamp to the service", async () => {
  const saved = { ...emptyProfile(4), full_name: "Ada Lovelace", updated_at: "2026-12-07T18:00:00Z" };
  const fetcher = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(json(saved))
    .mockResolvedValueOnce(json(saved));
  const controller = new AbortController();
  await expect(getProfile(controller.signal)).resolves.toEqual(saved);
  await saveProfile(profileSaveBody(saved));
  expect(fetcher).toHaveBeenNthCalledWith(1, "/api/profile", { signal: controller.signal, headers: { Accept: "application/json" } });
  expect(fetcher).toHaveBeenNthCalledWith(2, "/api/profile", expect.objectContaining({ method: "PUT" }));
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).not.toHaveProperty("updated_at");
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body)).revision).toBe(4);
});

test("a stale profile save keeps the revision_conflict code", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({
    error: { code: "revision_conflict", message: "This profile was saved again.", field: "revision" },
  }, 409));
  await expect(saveProfile(profileSaveBody(emptyProfile(1)))).rejects.toMatchObject({
    status: 409, code: "revision_conflict", field: "revision",
  });
});

test("a stale profile save keeps the revision and profile from the conflict", async () => {
  const profile = { ...emptyProfile(4), full_name: "Ada Lovelace" };
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({
    error: {
      code: "revision_conflict", message: "This profile was saved again.", field: "revision",
      revision: 4, profile,
    },
  }, 409));
  await expect(saveProfile(profileSaveBody(emptyProfile(1)))).rejects.toMatchObject({
    status: 409, code: "revision_conflict", field: "revision", revision: 4, profile,
  });
});

test("saved answers and extension pairing use the contract routes", async () => {
  const answer = { id: "a/1", question: "Why?", answer: "Because.", created_at: "2026-12-07T18:00:00Z", updated_at: "2026-12-07T18:00:00Z" };
  const pairing = { paired: true, token_hint: "wxyz", paired_at: "2026-12-07T18:00:00Z" };
  const fetcher = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(json({ answers: [answer] }))
    .mockResolvedValueOnce(json(pairing))
    .mockResolvedValueOnce(json({ token: "shown-once", token_hint: "once", paired_at: pairing.paired_at }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(listAnswers()).resolves.toEqual([answer]);
  await expect(getExtensionPairing()).resolves.toEqual(pairing);
  await expect(pairExtension()).resolves.toMatchObject({ token: "shown-once" });
  await deleteAnswer("a/1");
  await unpairExtension();
  expect(fetcher.mock.calls.map(([path, init]) => [path, (init as RequestInit | undefined)?.method ?? "GET"])).toEqual([
    ["/api/answers", "GET"],
    ["/api/extension/pairing", "GET"],
    ["/api/extension/pairing", "POST"],
    ["/api/answers/a%2F1", "DELETE"],
    ["/api/extension/pairing", "DELETE"],
  ]);
  expect(fetcher.mock.calls[2][1]).not.toHaveProperty("body");
});
