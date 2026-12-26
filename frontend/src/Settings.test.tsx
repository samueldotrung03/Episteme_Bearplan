import { createRef } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import type { OpenAtLogin, OpenAtLoginChange, TestNotification } from "./macWindow";
import * as notifications from "./notificationsApi";
import { emptyProfile } from "./profileForm";
import { bcoursesStatusLine, googleStatusLine, SettingsScreen } from "./Settings";

const timestamp = "2026-11-06T12:00:00Z";
const token = { set: true, saved_at: timestamp, checked_at: timestamp, check_ok: true, check_message: null };
const credentials: api.ConnectionsState = {
  folder: "~/AppData/Local/BearPlans/secrets", bcourses: token,
  google: { ...token, setup: "configured", connected: true, revoked: null },
};
const unset = { set: false, saved_at: null, checked_at: null, check_ok: null, check_message: null };
const working: api.GoogleState = {
  setup: "configured", activity: "idle", connection_changing: false, pausing: false, status: "working",
  configured: true, connected: true, revoked: null, sign_in_pending: false, sign_in_attempt_id: null,
  sign_in_error: null, missing_permissions: [],
  tasks: {
    last_attempt_at: timestamp, last_success_at: timestamp, last_error: null, paused_at: null, syncing: false,
    account_status: "verified", account_review_key: null, other_account: false, synced_lists: 1, synced_tasks: 2, synced_events: 0,
  },
};
const calendar = (id: string, followed: boolean): api.GoogleCalendar => ({ account_key: "a", calendar_id: id, summary: `Calendar ${id}`, color: "", is_primary: false, followed });
const courses: api.BCoursesState = {
  configured: true, sync: { last_attempt_at: timestamp, last_success_at: timestamp, last_error: null },
  courses: [
    { course_id: "1", name: "Math 54", course_code: "MATH 54", term: "Fall", followed: true, in_source: true, project_id: null },
    { course_id: "2", name: "Physics 7B", course_code: "PHYSICS 7B", term: "Fall", followed: true, in_source: true, project_id: null },
  ],
  assignments: [],
};

const preferences: notifications.NotificationPreferences = { morning_summary: true, due_reminders: "same_day", revision: 3 };

let restoreDialog: () => void = () => {};
beforeEach(() => {
  const prototype = HTMLDialogElement.prototype;
  const showModal = Object.getOwnPropertyDescriptor(prototype, "showModal");
  const close = Object.getOwnPropertyDescriptor(prototype, "close");
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); } },
  });
  restoreDialog = () => {
    for (const [key, descriptor] of [["showModal", showModal], ["close", close]] as const) {
      if (descriptor) Object.defineProperty(prototype, key, descriptor);
      else Reflect.deleteProperty(prototype, key);
    }
  };
  window.history.replaceState(null, "", "#settings");
});
afterEach(() => {
  restoreDialog();
  delete window.bearplansShell;
  vi.restoreAllMocks();
});

function mockProviders(over: { connections?: api.ConnectionsState; google?: api.GoogleState; bcourses?: api.BCoursesState } = {}) {
  vi.spyOn(api, "getConnections").mockResolvedValue(over.connections ?? credentials);
  vi.spyOn(api, "getGoogle").mockResolvedValue(over.google ?? working);
  vi.spyOn(api, "getGoogleCalendars").mockResolvedValue([calendar("1", true), calendar("2", true), calendar("3", false)]);
  vi.spyOn(api, "getBCourses").mockResolvedValue(over.bcourses ?? courses);
  vi.spyOn(notifications, "getNotificationPreferences").mockResolvedValue(preferences);
}

function renderSettings() {
  const heading = createRef<HTMLHeadingElement>();
  const props = { reviewVisible: false, headingRef: heading, onBack: vi.fn(), onOpenSettings: vi.fn(), onReviewAssignments: vi.fn(), onChanged: vi.fn() };
  const view = render(<SettingsScreen visible {...props} />);
  return { ...view, props };
}

describe("Settings shell", () => {
  it("lists every pane with connection status lines and opens a connection from the overview", { timeout: 20000 }, async () => {
    mockProviders();
    const user = userEvent.setup();
    renderSettings();
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    expect(within(nav).getByRole("radio", { name: "Connections" })).toBeChecked();
    for (const name of ["Profile", "Assistant", "Appearance", "Data", "Shortcuts"]) expect(within(nav).getByRole("radio", { name })).not.toBeChecked();
    const rows = screen.getByRole("heading", { name: "Connections", level: 3 }).closest(".settings-pane-body") as HTMLElement;
    expect(await within(rows).findByRole("link", { name: /Google Calendar Connected · 2 calendars/ })).toHaveAttribute("href", "#google");
    expect(await within(rows).findByRole("link", { name: /bCourses Connected · 2 courses/ })).toBeVisible();
    expect(screen.getByText("BearPlans only talks to the services you connect here. Everything else stays on this laptop.")).toBeVisible();

    const pane = screen.getByRole("heading", { name: "Connections", level: 3 }).closest(".settings-pane-body") as HTMLElement;
    vi.mocked(api.getGoogle).mockClear();
    await user.click(within(pane).getByRole("link", { name: /Google Calendar/ }));
    expect(window.location.hash).toBe("#google");
    expect(screen.getByRole("heading", { name: "Google Calendar", level: 3 })).toHaveFocus();
    expect(within(nav).getByRole("radio", { name: "Connections" })).toBeChecked();
    expect(await screen.findByRole("checkbox", { name: /Calendar 1/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Disconnect Google Calendar…" })).toBeVisible();

    await user.click(within(nav).getByRole("radio", { name: "Data" }));
    expect(window.location.hash).toBe("#settings/data");
    expect(screen.getByText("~/AppData/Local/BearPlans")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Google Calendar", level: 3, hidden: true })).not.toBeVisible();
  });

  it("asks before leaving unsaved profile edits", async () => {
    mockProviders();
    vi.spyOn(api, "getProfile").mockResolvedValue(emptyProfile());
    const user = userEvent.setup();
    renderSettings();
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    await user.click(within(nav).getByRole("radio", { name: "Profile" }));
    const name = await screen.findByLabelText("Full name");
    await user.type(name, "Ada");
    await user.click(within(nav).getByRole("radio", { name: "Data" }));
    expect(window.location.hash).toBe("#settings/profile");
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await user.click(within(dialog).getByRole("button", { name: "Stay" }));
    expect(name).toHaveValue("Ada");
    await user.click(within(nav).getByRole("radio", { name: "Data" }));
    await user.click(screen.getByRole("button", { name: "Leave without saving" }));
    expect(window.location.hash).toBe("#settings/data");
    expect(screen.getByRole("heading", { name: "Data", level: 3 })).toBeVisible();
  });

  it("Appearance stores the choice and sets the document theme", async () => {
    mockProviders();
    const user = userEvent.setup();
    document.documentElement.removeAttribute("data-theme");
    localStorage.removeItem("bearplans.appearance");
    renderSettings();
    await user.click(await screen.findByRole("radio", { name: "Appearance" }));
    expect(window.location.hash).toBe("#settings/appearance");
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(localStorage.getItem("bearplans.appearance")).toBe("dark");
    await user.click(screen.getByRole("radio", { name: "Light" }));
    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    expect(localStorage.getItem("bearplans.appearance")).toBe("light");
    await user.click(screen.getByRole("radio", { name: "System" }));
    expect(document.documentElement).not.toHaveAttribute("data-theme");
    expect(localStorage.getItem("bearplans.appearance")).toBe("system");
    document.documentElement.removeAttribute("data-theme");
    localStorage.removeItem("bearplans.appearance");
  });

  it("keeps provider evidence when status fails and retries the read", async () => {
    mockProviders();
    vi.mocked(api.getConnections).mockRejectedValueOnce(new api.ApiError("Service unavailable."));
    window.history.replaceState(null, "", "#settings/bcourses");
    const user = userEvent.setup();
    renderSettings();
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    expect(within(nav).getByRole("radio", { name: "Connections" })).toBeChecked();
    expect(await screen.findByText(/Could not refresh setup status. Service unavailable./)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Retry connection status" }));
    expect(await screen.findByText("Connected to bCourses")).toBeVisible();
    await user.click(within(nav).getByRole("radio", { name: "Connections" }));
    expect(await screen.findByRole("link", { name: /bCourses Connected · 2 courses/ })).toBeVisible();
    expect(screen.queryByText(/Could not refresh setup status/)).toBeNull();
  });
});

describe("bCourses pane", () => {
  it("connects inline with the token steps and never shows a saved token", async () => {
    mockProviders({ bcourses: { ...courses, configured: false, courses: [] } });
    vi.mocked(api.getConnections).mockResolvedValueOnce({ ...credentials, bcourses: unset });
    const save = vi.spyOn(api, "saveBCoursesToken").mockResolvedValue(credentials);
    window.history.replaceState(null, "", "#settings/bcourses");
    const user = userEvent.setup();
    renderSettings();
    expect(await screen.findByText("1. Open your bCourses settings")).toBeVisible();
    expect(screen.getByRole("link", { name: "Open bCourses" })).toHaveAttribute("rel", "noopener noreferrer");
    const field = screen.getByLabelText("Access token");
    expect(field).toHaveAttribute("type", "password");
    expect(field).toHaveAccessibleDescription("Stored only on this laptop.");
    const connect = screen.getByRole("button", { name: "Connect" });
    expect(connect).toBeDisabled();
    await user.type(field, "synthetic-token");
    await user.click(connect);
    expect(save).toHaveBeenCalledExactlyOnceWith("synthetic-token");
    expect(await screen.findByText("bCourses accepted your token. Choose the courses to follow below.")).toBeVisible();
    expect(await screen.findByRole("button", { name: "Replace token" })).toBeVisible();
    expect(document.body.textContent).not.toContain("synthetic-token");
  });

  it("reports an unconfirmed check and reviews Disconnect before removing the token", async () => {
    mockProviders();
    vi.spyOn(api, "checkBCoursesToken").mockRejectedValueOnce(new api.ApiError("bCourses did not answer."));
    const remove = vi.spyOn(api, "removeBCoursesToken").mockResolvedValue({ ...credentials, bcourses: unset });
    window.history.replaceState(null, "", "#settings/bcourses");
    const user = userEvent.setup();
    renderSettings();
    await user.click(await screen.findByRole("button", { name: "Check saved token" }));
    expect(await screen.findByText("Check could not be confirmed. bCourses did not answer.")).toBeVisible();
    expect(await screen.findByRole("checkbox", { name: /Math 54/ })).toBeChecked();

    const trigger = screen.getByRole("button", { name: "Disconnect bCourses…" });
    await user.click(trigger);
    let dialog = screen.getByRole("dialog", { name: "Disconnect bCourses?" });
    expect(within(dialog).getByText(/tasks you added stay as your own/)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
    expect(remove).not.toHaveBeenCalled();

    await user.click(trigger);
    dialog = screen.getByRole("dialog", { name: "Disconnect bCourses?" });
    await user.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("bCourses disconnected. Its token was removed from BearPlans.")).toBeVisible();
    await waitFor(() => expect(document.activeElement?.outerHTML.slice(0, 120)).toBe(screen.getByLabelText("Access token").outerHTML.slice(0, 120)));
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    await user.click(within(nav).getByRole("radio", { name: "Connections" }));
    expect(await screen.findByRole("link", { name: /bCourses Not connected/ })).toBeVisible();
  });
});

describe("Assistant and Data panes", () => {
  it("shows the local model and explains a stopped Ollama with Check again", async () => {
    mockProviders();
    const status = vi.spyOn(api, "getAssistantStatus")
      .mockRejectedValueOnce(new api.ApiError("Ollama is unavailable. Open Ollama, then refresh models."))
      .mockResolvedValueOnce({ available: true, read_only: true, prompt_version: "1", models: [
        { name: "gemma3:4b", digest: "a", details: {} }, { name: "qwen3:8b", digest: "b", details: {} },
      ] });
    window.history.replaceState(null, "", "#settings/assistant");
    const user = userEvent.setup();
    renderSettings();
    expect(await screen.findByText("Not running")).toBeVisible();
    expect(screen.getByText(/Ollama is unavailable/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("qwen3:8b")).toBeVisible();
    expect(screen.getByText("Running on this laptop · 2 models installed")).toBeVisible();
    expect(screen.getByRole("link", { name: "Choose in Assistant" })).toHaveAttribute("href", "#assistant");
    expect(status).toHaveBeenCalledTimes(2);
  });

  it("shows the data folder and copies its path", async () => {
    mockProviders();
    window.history.replaceState(null, "", "#settings/data");
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    renderSettings();
    expect(await screen.findByText("~/AppData/Local/BearPlans")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Copy path" }));
    expect(writeText).toHaveBeenCalledWith("~/AppData/Local/BearPlans");
    expect(await screen.findByText("Path copied.")).toBeVisible();
  });
});

describe("Open at login", () => {
  const NAME = "Open BearPlans when I log in";
  function openAppearance(first: OpenAtLogin, answer: OpenAtLoginChange = { ok: true, on: true }) {
    const shell = {
      setMini: vi.fn().mockResolvedValue(true),
      getOpenAtLogin: vi.fn().mockResolvedValue(first),
      setOpenAtLogin: vi.fn().mockResolvedValue(answer),
    };
    window.bearplansShell = shell;
    mockProviders();
    window.history.replaceState(null, "", "#settings/appearance");
    renderSettings();
    return shell;
  }

  it("is not offered in a browser", async () => {
    mockProviders();
    window.history.replaceState(null, "", "#settings/appearance");
    renderSettings();
    expect(await screen.findByRole("switch", { name: /Hide rewards/ })).toBeVisible();
    expect(screen.queryByRole("switch", { name: NAME })).toBeNull();
  });

  it("shows the system's state and follows a change made in System Settings", async () => {
    const shell = openAppearance({ supported: true, on: true });
    expect(await screen.findByRole("switch", { name: NAME })).toBeChecked();
    shell.getOpenAtLogin.mockResolvedValue({ supported: true, on: false });
    fireEvent.focus(window);
    await waitFor(() => expect(screen.getByRole("switch", { name: NAME })).not.toBeChecked());
    expect(shell.setOpenAtLogin).not.toHaveBeenCalled();
  });

  it("turns on through the shell", async () => {
    const shell = openAppearance({ supported: true, on: false });
    const control = await screen.findByRole("switch", { name: NAME });
    expect(control).not.toBeChecked();
    await userEvent.setup().click(screen.getByText(NAME));
    expect(shell.setOpenAtLogin).toHaveBeenCalledExactlyOnceWith(true);
    await waitFor(() => expect(control).toBeChecked());
  });

  it("shows why the system refused and stays off", async () => {
    openAppearance({ supported: true, on: false }, { ok: false, on: false, reason: "macOS didn’t accept the change." });
    const control = await screen.findByRole("switch", { name: NAME });
    await userEvent.setup().click(screen.getByText(NAME));
    expect(await screen.findByText("macOS didn’t accept the change.")).toBeVisible();
    await waitFor(() => expect(control).not.toBeChecked());
  });

  it("says that macOS is waiting for approval, and stays off", async () => {
    const reason = "Waiting for your approval in System Settings › General › Login Items";
    openAppearance({ supported: true, on: false, reason });
    const control = await screen.findByRole("switch", { name: NAME });
    expect(control).not.toBeChecked();
    expect(control).toBeEnabled();
    expect(screen.getByText(reason)).toBeVisible();
  });

  it("keeps the newest choice when two quick changes are answered out of order", async () => {
    const shell = openAppearance({ supported: true, on: false });
    const answers: ((answer: OpenAtLoginChange) => void)[] = [];
    shell.setOpenAtLogin.mockImplementation(() => new Promise<OpenAtLoginChange>((resolve) => { answers.push(resolve); }));
    const control = await screen.findByRole("switch", { name: NAME });
    const user = userEvent.setup();
    await user.click(screen.getByText(NAME));
    await user.click(screen.getByText(NAME));
    expect(shell.setOpenAtLogin.mock.calls).toEqual([[true], [false]]);
    await act(async () => { answers[1]({ ok: false, on: false, reason: "Second answer" }); });
    expect(screen.getByText("Second answer")).toBeVisible();
    await act(async () => { answers[0]({ ok: true, on: true }); });
    expect(control).not.toBeChecked();
    expect(screen.getByText("Second answer")).toBeVisible();
  });

  it("cannot be used outside the installed app and says why", async () => {
    openAppearance({ supported: false, on: false, reason: "Only in the installed app" });
    expect(await screen.findByRole("switch", { name: NAME })).toBeDisabled();
    expect(screen.getByText("Only in the installed app")).toBeVisible();
  });
});

describe("Notifications", () => {
  const SUMMARY = /Morning summary/;
  const DUE = "Due-date reminders";
  const TEST = "Send a test notification";
  function openNotifications(answer?: TestNotification) {
    const shell = answer && { setMini: vi.fn().mockResolvedValue(true), testNotification: vi.fn().mockResolvedValue(answer) };
    if (shell) window.bearplansShell = shell;
    mockProviders();
    const save = vi.spyOn(notifications, "setNotificationPreferences")
      .mockImplementation(async (change, revision) => ({ ...preferences, ...change, revision: revision + 1 }));
    window.history.replaceState(null, "", "#settings/appearance");
    renderSettings();
    return { shell, save, user: userEvent.setup() };
  }
  const chooseDue = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.click(screen.getByRole("combobox", { name: DUE }));
    await user.click(await screen.findByRole("option", { name, hidden: true }));
  };

  it("shows and saves the choices in a browser, without the test button", async () => {
    const { save, user } = openNotifications();
    expect(await screen.findByRole("switch", { name: SUMMARY })).toBeChecked();
    expect(screen.getByRole("combobox", { name: DUE })).toHaveTextContent("On the day");
    expect(screen.getByText("Reminders are shown by the BearPlans Mac app.")).toBeVisible();
    expect(screen.queryByRole("button", { name: TEST })).toBeNull();
    await user.click(screen.getByText("Morning summary"));
    expect(save).toHaveBeenCalledExactlyOnceWith({ morning_summary: false }, 3);
    await waitFor(() => expect(screen.getByRole("switch", { name: SUMMARY })).toBeEnabled());
    expect(screen.getByRole("switch", { name: SUMMARY })).not.toBeChecked();
  });

  it("saves each choice with the revision of the last answer", async () => {
    const { save, user } = openNotifications();
    await screen.findByRole("switch", { name: SUMMARY });
    await chooseDue(user, "Both");
    expect(save).toHaveBeenLastCalledWith({ due_reminders: "both" }, 3);
    await waitFor(() => expect(screen.getByRole("combobox", { name: DUE })).toBeEnabled());
    expect(screen.getByRole("combobox", { name: DUE })).toHaveTextContent("Both");
    await user.click(screen.getByText("Morning summary"));
    expect(save).toHaveBeenLastCalledWith({ morning_summary: false }, 4);
  });

  it("cannot be changed again while a change is saving", async () => {
    const { save, user } = openNotifications();
    let finish: (next: notifications.NotificationPreferences) => void = () => {};
    save.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const control = await screen.findByRole("switch", { name: SUMMARY });
    await user.click(screen.getByText("Morning summary"));
    expect(control).toBeDisabled();
    expect(control).not.toBeChecked(); // The choice shows at once.
    expect(screen.getByRole("combobox", { name: DUE })).toBeDisabled();
    await act(async () => { finish({ ...preferences, morning_summary: false, revision: 4 }); });
    expect(control).toBeEnabled();
    expect(control).not.toBeChecked();
  });

  it("gives the focus back to the control that was disabled while it saved", async () => {
    const { save, user } = openNotifications();
    let finish: (next: notifications.NotificationPreferences) => void = () => {};
    save.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const control = await screen.findByRole("switch", { name: SUMMARY });
    await user.click(screen.getByText("Morning summary"));
    act(() => { (document.activeElement as HTMLElement | null)?.blur(); }); // What a browser does to a disabled control.
    await act(async () => { finish({ ...preferences, morning_summary: false, revision: 4 }); });
    expect(control).toHaveFocus();
  });

  it("reads the latest after a change made elsewhere, and says so", async () => {
    const { save, user } = openNotifications();
    await screen.findByRole("switch", { name: SUMMARY });
    save.mockRejectedValueOnce(new api.ApiError("Stale.", "revision", 409, "notifications_conflict"));
    vi.mocked(notifications.getNotificationPreferences).mockResolvedValue({ morning_summary: true, due_reminders: "day_before", revision: 7 });
    await user.click(screen.getByText("Morning summary"));
    expect(await screen.findByText("Changed elsewhere. Showing the latest.")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("switch", { name: SUMMARY })).toBeEnabled());
    expect(screen.getByRole("switch", { name: SUMMARY })).toBeChecked();
    expect(screen.getByRole("combobox", { name: DUE })).toHaveTextContent("The day before");
    await user.click(screen.getByText("Morning summary"));
    expect(save).toHaveBeenLastCalledWith({ morning_summary: false }, 7);
    await waitFor(() => expect(screen.queryByText("Changed elsewhere. Showing the latest.")).toBeNull());
  });

  it("goes back to the saved choice when a change fails, and says why", async () => {
    const { save, user } = openNotifications();
    await screen.findByRole("switch", { name: SUMMARY });
    save.mockRejectedValueOnce(new api.ApiError("Cannot reach the BearPlans service."));
    await user.click(screen.getByText("Morning summary"));
    expect(await screen.findByText("Cannot reach the BearPlans service.")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("switch", { name: SUMMARY })).toBeChecked());
  });

  it("offers a retry when the choices cannot be read", async () => {
    mockProviders();
    vi.mocked(notifications.getNotificationPreferences).mockRejectedValueOnce(new api.ApiError("Service unavailable."));
    window.history.replaceState(null, "", "#settings/appearance");
    renderSettings();
    expect(await screen.findByText(/Could not read the notification settings. Service unavailable./)).toBeVisible();
    expect(screen.queryByRole("switch", { name: SUMMARY })).toBeNull();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("switch", { name: SUMMARY })).toBeChecked();
    expect(screen.queryByText(/Could not read the notification settings/)).toBeNull();
  });

  it("keeps the focus on Retry while it reads, then moves it to the first choice", async () => {
    mockProviders();
    const read = vi.mocked(notifications.getNotificationPreferences).mockRejectedValueOnce(new api.ApiError("Service unavailable."));
    window.history.replaceState(null, "", "#settings/appearance");
    renderSettings();
    const user = userEvent.setup();
    const button = await screen.findByRole("button", { name: "Retry" });
    let finish: (next: notifications.NotificationPreferences) => void = () => {};
    read.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const before = read.mock.calls.length;
    act(() => button.focus());
    await user.keyboard("{Enter}");
    expect(button).toHaveTextContent("Checking…");
    expect(button).not.toHaveAttribute("disabled"); // A browser takes the focus from a disabled button; jsdom does not.
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(read).toHaveBeenCalledTimes(before + 1);
    await act(async () => { finish(preferences); });
    expect(await screen.findByRole("switch", { name: SUMMARY })).toHaveFocus();
  });

  it("keeps the focus on Retry when the choices still cannot be read", async () => {
    mockProviders();
    vi.mocked(notifications.getNotificationPreferences).mockRejectedValue(new api.ApiError("Service unavailable."));
    window.history.replaceState(null, "", "#settings/appearance");
    renderSettings();
    const button = await screen.findByRole("button", { name: "Retry" });
    act(() => button.focus());
    await userEvent.setup().keyboard("{Enter}");
    await waitFor(() => expect(button).toHaveTextContent("Retry"));
    expect(button).toHaveFocus();
  });

  it("sends a test notification from the Mac app", async () => {
    const { shell, user } = openNotifications({ ok: true });
    expect(await screen.findByText("Reminders are shown by the Mac app while it is running. They appear under Script Editor’s name.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: TEST }));
    expect(shell?.testNotification).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Sent. It appears under Script Editor’s name. If you don’t see it, check System Settings › Notifications › Script Editor.")).toBeVisible();
  });

  it("keeps the focus on the test button while it sends, and sends once", async () => {
    const { shell, user } = openNotifications({ ok: true });
    let finish: (answer: TestNotification) => void = () => {};
    shell?.testNotification.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const button = await screen.findByRole("button", { name: TEST });
    act(() => button.focus());
    await user.keyboard("{Enter}");
    expect(button).not.toHaveAttribute("disabled"); // A browser takes the focus from a disabled button; jsdom does not.
    expect(button).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(shell?.testNotification).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ ok: true }); });
    expect(button).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(shell?.testNotification).toHaveBeenCalledTimes(2);
  });

  it("says why a test notification was not shown", async () => {
    const { user } = openNotifications({ ok: false, reason: "macOS didn’t accept the notification." });
    await user.click(await screen.findByRole("button", { name: TEST }));
    const result = await screen.findByText("macOS didn’t accept the notification.");
    expect(result).toBeVisible();
    expect(result).toHaveAttribute("role", "status");
    expect(result.parentElement).toContainElement(screen.getByRole("button", { name: TEST })); // Beside its button, not with the footer.
  });
});

describe("status lines", () => {
  it("states what each connection is doing without inventing an account", () => {
    expect(googleStatusLine(null, "", null)).toBe("Checking…");
    expect(googleStatusLine({ ...working, setup: "missing", configured: false }, "", null)).toBe("Not set up");
    expect(googleStatusLine({ ...working, connected: false }, "", null)).toBe("Not connected");
    expect(googleStatusLine(working, "", [calendar("1", true)])).toBe("Connected · 1 calendar");
    expect(googleStatusLine(working, "", [])).toBe("Connected · no calendars");
    expect(googleStatusLine({ ...working, tasks: { ...working.tasks, paused_at: timestamp } }, "", null)).toBe("Connected · sync paused");
    expect(googleStatusLine({ ...working, missing_permissions: ["tasks"] }, "", null)).toBe("Needs attention");
    expect(googleStatusLine({ ...working, tasks: { ...working.tasks, last_error: "offline" } }, "", null)).toMatch(/^Sync failed · /);
    expect(bcoursesStatusLine({ ...credentials, bcourses: unset }, "", null)).toBe("Not connected");
    expect(bcoursesStatusLine({ ...credentials, bcourses: { ...token, check_ok: null, checked_at: null } }, "", null)).toBe("Token saved");
    expect(bcoursesStatusLine(credentials, "", { ...courses, courses: [] })).toBe("Connected · no courses");
    expect(bcoursesStatusLine(credentials, "", { ...courses, assignments: [{ status: "new" } as api.BCoursesAssignment] })).toBe("1 new item to review");
    expect(bcoursesStatusLine(null, "Down", null)).toBe("Status unavailable");
  });
});
