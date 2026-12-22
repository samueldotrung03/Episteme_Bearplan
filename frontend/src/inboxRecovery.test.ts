import { beforeEach, expect, test, vi } from "vitest";
import * as api from "./api";
import type { InboxOperation } from "./inboxModel";
import { INBOX_PENDING_KEY, checkInboxOperation, readPendingInbox, startInboxOperation } from "./inboxRecovery";

const ID = "00000000-0000-4000-8000-000000000001";
const operation: InboxOperation = { kind: "item", body: { operation_id: ID, text: "Buy film" } };
const item: api.InboxItem = {
  id: "item-1", parent_id: null, original: "Buy film", text: "Buy film", status: "open", until: null, task_id: null, evidence_id: null,
  evidence_revision: null, source_status: null, source_revision: null, opportunity: null, next_action: null, revision: 1,
  created_at: "2026-12-21T17:00:00Z", updated_at: "2026-12-21T17:00:00Z",
};
const stored = () => localStorage.getItem(INBOX_PENDING_KEY);

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_name: string, work: () => Promise<unknown>) => work() } });
});

test("the exact request is stored before it is sent and removed once confirmed", async () => {
  const send = vi.spyOn(api, "createInboxItem").mockImplementation(async () => { expect(JSON.parse(stored()!)).toEqual(operation); return item; });
  expect(await startInboxOperation(operation)).toMatchObject({ status: "saved", item });
  expect(send).toHaveBeenCalledExactlyOnceWith(operation.body);
  expect(stored()).toBeNull();
});

test.each([[new api.ApiError("offline")], [new api.ApiError("busy", undefined, 503)], [new api.ApiError("slow", undefined, 408)], [new api.ApiError("many", undefined, 429)]])(
  "an uncertain result (%s) keeps the record, and a check resends the same request", async (failure) => {
    const send = vi.spyOn(api, "createInboxItem").mockRejectedValueOnce(failure).mockResolvedValue(item);
    await expect(startInboxOperation(operation)).rejects.toBe(failure);
    expect(readPendingInbox()).toEqual(operation);
    await expect(startInboxOperation({ ...operation, body: { ...operation.body, operation_id: ID.replace(/1$/, "2") } })).rejects.toThrow(/earlier Inbox save/);
    expect(send).toHaveBeenCalledTimes(1);
    await checkInboxOperation(ID);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    expect(stored()).toBeNull();
  });

test("a definite rejection removes the record", async () => {
  const error = new api.ApiError("Enter some text.", "text", 422, "invalid_input");
  vi.spyOn(api, "createInboxItem").mockRejectedValue(error);
  expect(await startInboxOperation(operation)).toEqual({ status: "rejected", operation, error });
  expect(stored()).toBeNull();
});

const decision = { operation_id: ID, expected_revision: 1 };
test.each([
  ["broken JSON", "{"],
  ["an unknown field", JSON.stringify({ ...operation, body: { ...operation.body, evidence_id: "x" } })],
  ["an unknown outer field", JSON.stringify({ ...operation, extra: 1 })],
  ["a bad ID", JSON.stringify({ kind: "item", body: { operation_id: "nope", text: "x" } })],
  ["another action's field", JSON.stringify({ kind: "decide", id: "item-1", body: { ...decision, action: "park", text: "x" } })],
  ["an unknown action", JSON.stringify({ kind: "decide", id: "item-1", body: { ...decision, action: "constructor" } })],
  ["one part", JSON.stringify({ kind: "decide", id: "item-1", body: { ...decision, action: "split", parts: ["a"] } })],
])("%s is reported, kept and never sent or overwritten", async (_name, raw) => {
  const send = vi.spyOn(api, "createInboxItem"), decide = vi.spyOn(api, "decideInboxItem");
  localStorage.setItem(INBOX_PENDING_KEY, raw);
  expect(() => readPendingInbox()).toThrow(/could not be read/);
  await expect(startInboxOperation(operation)).rejects.toThrow(/could not be read/);
  await expect(checkInboxOperation(ID)).rejects.toThrow(/could not be read/);
  expect(stored()).toBe(raw);
  expect(send).not.toHaveBeenCalled(); expect(decide).not.toHaveBeenCalled();
});

test.each<api.InboxAction>([
  { action: "edit", text: "x" }, { action: "split", parts: ["a", "b"] }, { action: "defer", until: "2026-12-30" }, { action: "create", title: "T" },
  { action: "create", title: "T", project_id: "p", planned_date: "2026-12-21", deadline: "2026-12-22", estimate_minutes: 25 },
  { action: "link", task_id: "t", task_revision: 3 }, { action: "refresh", evidence_revision: 2 }, { action: "park" }, { action: "dismiss" }, { action: "reopen" },
])("a stored $action decision reads back unchanged", (action) => {
  const saved = { kind: "decide", id: "item-1", body: { ...decision, ...action } };
  localStorage.setItem(INBOX_PENDING_KEY, JSON.stringify(saved));
  expect(readPendingInbox()).toEqual(saved);
});

test("without window locks nothing is stored or sent", async () => {
  Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
  const send = vi.spyOn(api, "createInboxItem");
  await expect(startInboxOperation(operation)).rejects.toThrow(/Nothing was sent/);
  expect(stored()).toBeNull(); expect(send).not.toHaveBeenCalled();
});

test("a check refuses a record another window replaced", async () => {
  localStorage.setItem(INBOX_PENDING_KEY, JSON.stringify(operation));
  const send = vi.spyOn(api, "createInboxItem");
  await expect(checkInboxOperation("other")).rejects.toThrow(/another window/);
  expect(send).not.toHaveBeenCalled();
});

test("details that could not be read back are refused before anything is stored or sent", async () => {
  const send = vi.spyOn(api, "decideInboxItem");
  const bad: InboxOperation = { kind: "decide", id: "one", body: { action: "defer", until: "202612-01-04", operation_id: ID, expected_revision: 1 } };
  await expect(startInboxOperation(bad)).rejects.toThrow(/Nothing was sent/);
  expect(send).not.toHaveBeenCalled();
  expect(stored()).toBeNull();
});

test("a check that meets a service without the Inbox keeps the record", async () => {
  vi.spyOn(api, "createInboxItem").mockRejectedValueOnce(new api.ApiError("offline")).mockRejectedValueOnce(new api.ApiError("Not found", undefined, 404)).mockResolvedValue(item);
  await expect(startInboxOperation(operation)).rejects.toThrow("offline");
  await expect(checkInboxOperation(ID)).rejects.toThrow("Not found");
  expect(readPendingInbox()).toEqual(operation);
  expect(await checkInboxOperation(ID)).toMatchObject({ status: "saved" });
});
