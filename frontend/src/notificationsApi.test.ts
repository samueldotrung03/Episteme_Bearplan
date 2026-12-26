import { afterEach, expect, test, vi } from "vitest";
import { getNotificationPreferences, NOTIFICATIONS_CONFLICT, setNotificationPreferences } from "./notificationsApi";

const saved = { morning_summary: true, due_reminders: "same_day" as const, revision: 3 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => vi.restoreAllMocks());

test("reads the preferences", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(saved));
  await expect(getNotificationPreferences()).resolves.toEqual(saved);
  expect(fetcher.mock.calls[0][0]).toBe("/api/notifications/preferences");
});

test("saves only what changed, with the revision it was made from", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ ...saved, due_reminders: "both", revision: 4 }));
  await expect(setNotificationPreferences({ due_reminders: "both" }, 3)).resolves.toMatchObject({ revision: 4 });
  const [path, init] = fetcher.mock.calls[0];
  expect(path).toBe("/api/notifications/preferences");
  expect(init?.method).toBe("PUT");
  expect(JSON.parse(String(init?.body))).toEqual({ due_reminders: "both", revision: 3 });
});

test("a stale revision is recognisable by its code", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ error: { code: NOTIFICATIONS_CONFLICT, field: "revision", message: "Changed elsewhere." } }, 409));
  await expect(setNotificationPreferences({ morning_summary: false }, 1)).rejects.toMatchObject({ status: 409, code: "notifications_conflict" });
});
