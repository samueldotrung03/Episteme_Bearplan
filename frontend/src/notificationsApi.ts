import { request } from "./api";

export type DueReminders = "off" | "same_day" | "day_before" | "both";
export interface NotificationPreferences { morning_summary: boolean; due_reminders: DueReminders; revision: number }
export type NotificationChange = Partial<Omit<NotificationPreferences, "revision">>;

/** The code of the 409 a change gets when it was made from preferences that are no longer current. */
export const NOTIFICATIONS_CONFLICT = "notifications_conflict";

export function getNotificationPreferences(signal?: AbortSignal): Promise<NotificationPreferences> {
  return request<NotificationPreferences>("/api/notifications/preferences", { signal });
}

export function setNotificationPreferences(change: NotificationChange, revision: number): Promise<NotificationPreferences> {
  return request<NotificationPreferences>("/api/notifications/preferences", { method: "PUT", body: JSON.stringify({ ...change, revision }) });
}
