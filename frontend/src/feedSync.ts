import { ApiError, getBCourses, getGoogle, refreshBCourses, refreshGoogleCalendars } from "./api";

export type FeedSyncStatus = "synced" | "not_connected" | "error";
export type FeedSyncService = "bcourses" | "google_calendar";

export interface FeedSyncResult {
  service: FeedSyncService;
  label: string;
  status: FeedSyncStatus;
  message: string;
  settingsHref: string;
}

function failureMessage(caught: unknown): string {
  return caught instanceof ApiError ? caught.message : "Something went wrong. Please try again.";
}

async function syncBCourses(): Promise<FeedSyncResult> {
  const label = "bCourses";
  const settingsHref = "#settings/bcourses";
  try {
    const state = await getBCourses();
    if (!state.configured) {
      return { service: "bcourses", label, status: "not_connected", message: "Not connected", settingsHref };
    }
    await refreshBCourses();
    return { service: "bcourses", label, status: "synced", message: "Synced", settingsHref };
  } catch (caught) {
    return { service: "bcourses", label, status: "error", message: failureMessage(caught), settingsHref };
  }
}

async function syncGoogleCalendar(): Promise<FeedSyncResult> {
  const label = "Google Calendar";
  const settingsHref = "#google";
  try {
    const state = await getGoogle();
    if (!state.connected) {
      return { service: "google_calendar", label, status: "not_connected", message: "Not connected", settingsHref };
    }
    await refreshGoogleCalendars();
    return { service: "google_calendar", label, status: "synced", message: "Synced", settingsHref };
  } catch (caught) {
    return { service: "google_calendar", label, status: "error", message: failureMessage(caught), settingsHref };
  }
}

/** Status reads, then refresh only for connected services. Never called automatically. */
export async function runFeedSync(): Promise<FeedSyncResult[]> {
  return [await syncBCourses(), await syncGoogleCalendar()];
}
