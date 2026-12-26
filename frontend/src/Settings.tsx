import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ApiError, getAiConnection, getAssistantStatus, getConnections, getGoogle, getGoogleCalendars, getMail,
  type AiConnection, type AssistantStatus, type BCoursesState, type ConnectionsState, type GoogleCalendar, type GoogleState, type MailState,
} from "./api";
import { AiConnectionPane, aiStatusLine } from "./AiConnection";
import { BCourses } from "./BCourses";
import { BCoursesConnection } from "./ConnectionPanels";
import { ConnectionSetup, type SetupProvider } from "./ConnectionSetup";
import { Google } from "./Google";
import { Mail, mailStatusLine } from "./Mail";
import { applyAppearance, readAppearance, resolvedAppearance, type Appearance } from "./appearance";
import { GlassTabs } from "@/components/liquid-glass";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { GLASS_HIGHLIGHT } from "./glassTheme";
import { readGlassMotion, saveGlassMotion, systemReducesMotion, type GlassMotion } from "./motionPreference";
import { canNotify, canOpenAtLogin, getOpenAtLogin, setOpenAtLogin, testNotification, type OpenAtLogin } from "./macWindow";
import {
  getNotificationPreferences, NOTIFICATIONS_CONFLICT, setNotificationPreferences,
  type DueReminders, type NotificationChange, type NotificationPreferences,
} from "./notificationsApi";
import { JobProfile } from "./JobProfile";
import { guardProfileLeave, isProfileDirty } from "./profileLeave";
import { Row, Rows, SettingsGroup, Tile, RowText, syncedAt } from "./SettingsRows";
import "./atelier-settings.css";
import { ShortcutsPane } from "./SettingsShortcuts";
import { setRewardsHidden, useRewardsHidden } from "./rewardVisibility";
import { TintedButton } from "./TintedButton";
import { SettingsButton } from "./SettingsRows";

/* S10 Settings (Figma 121:21066 and its panes). One page: a 224px pane list and a
   flexible pane. Pane changes replace the history entry, so Back to work
   and the browser Back button still return to the screen Settings was opened from. */

export type SettingsPane = "connections" | "google" | "bcourses" | "mail" | "ai" | "profile" | "assistant" | "data" | "appearance" | "shortcuts";

const PANE_HASH: Record<SettingsPane, string> = {
  connections: "#settings",
  google: "#google",
  bcourses: "#settings/bcourses",
  mail: "#settings/mail",
  ai: "#settings/ai",
  profile: "#settings/profile",
  assistant: "#settings/assistant",
  data: "#settings/data",
  appearance: "#settings/appearance",
  shortcuts: "#settings/shortcuts",
};

export function readSettingsPane(hash = window.location.hash): SettingsPane | null {
  const found = (Object.keys(PANE_HASH) as SettingsPane[]).find((pane) => PANE_HASH[pane] === hash);
  return found ?? null;
}

const PANE_LABEL: Record<SettingsPane, string> = {
  connections: "Connections", google: "Google Calendar", bcourses: "bCourses", mail: "Morning email", ai: "ChatGPT and Claude", profile: "Profile",
  assistant: "Assistant", data: "Data", appearance: "Appearance", shortcuts: "Shortcuts",
};

const errorText = (error: unknown, fallback: string) => error instanceof ApiError ? error.message : fallback;
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function googleStatusLine(google: GoogleState | null, error: string, calendars: GoogleCalendar[] | null) {
  if (!google) return error ? "Status unavailable" : "Checking…";
  if (google.setup === "missing") return "Not set up";
  if (google.setup === "unusable") return "Sign-in file needs replacing";
  if (google.sign_in_pending) return "Signing in…";
  if (!google.connected) return "Not connected";
  const tasks = google.tasks;
  if (google.missing_permissions.length || tasks.account_status === "different_account" || tasks.account_status === "unowned_links"
    || tasks.pending_create || tasks.pending_create_unverified) return "Needs attention";
  if (tasks.last_error) return tasks.last_attempt_at ? `Sync failed · ${syncedAt(tasks.last_attempt_at)}` : "Sync failed";
  if (google.pausing) return "Pausing…";
  if (google.activity === "syncing") return "Syncing…";
  const followed = calendars?.filter((calendar) => calendar.followed).length;
  const base = followed == null ? "Connected" : followed === 0 ? "Connected · no calendars" : `Connected · ${plural(followed, "calendar", "calendars")}`;
  return tasks.paused_at ? `${base} · sync paused` : base;
}

export function bcoursesStatusLine(credentials: ConnectionsState | null, error: string, state: BCoursesState | null) {
  if (!credentials) return error ? "Status unavailable" : "Checking…";
  const token = credentials.bcourses;
  if (!token.set) return "Not connected";
  if (token.check_ok === false) return "Token refused";
  if (state?.sync.last_error) return state.sync.last_attempt_at ? `Sync failed · ${syncedAt(state.sync.last_attempt_at)}` : "Sync failed";
  const fresh = state?.assignments.filter((item) => item.status === "new").length ?? 0;
  if (fresh) return `${plural(fresh, "new item", "new items")} to review`;
  const lead = token.check_ok ? "Connected" : "Token saved";
  if (!state) return lead;
  const followed = state.courses.filter((course) => course.followed).length;
  return followed ? `${lead} · ${plural(followed, "course", "courses")}` : `${lead} · no courses`;
}

const TAB_OPTIONS: { value: SettingsPane; label: string }[] = (["connections", "profile", "assistant", "appearance", "data", "shortcuts"] as const)
  .map((value) => ({ value, label: PANE_LABEL[value] }));
/** Google Calendar, bCourses, Morning email and ChatGPT and Claude open from Connections, so that tab stays selected on their panes. */
const tabOf = (pane: SettingsPane): SettingsPane => pane === "google" || pane === "bcourses" || pane === "mail" || pane === "ai" ? "connections" : pane;

function PaneTitle({ children, headingRef }: { children: React.ReactNode; headingRef: React.Ref<HTMLHeadingElement> }) {
  return <h3 className="settings-pane-title" ref={headingRef} tabIndex={-1}>{children}</h3>;
}

/** The kit draws the switch track in WebGL, which cannot read a CSS variable: hand it the token's current value. */
function accentToken() {
  return getComputedStyle(document.documentElement).getPropertyValue("--color-accent").trim() || "#1f4fb8";
}

const APPEARANCE_CHOICES: { value: Appearance; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** Only in the Mac app's window. The system owns this setting and System Settings can change it too, so
 * it is read again whenever the window regains focus. */
function OpenAtLoginGroup() {
  const [state, setState] = useState<OpenAtLogin | null>(null);
  const latest = useRef(0); // Only the answer to the newest question counts.
  useEffect(() => {
    const read = () => {
      const turn = ++latest.current;
      void getOpenAtLogin().then((next) => { if (turn === latest.current) setState(next); });
    };
    read();
    window.addEventListener("focus", read);
    return () => { latest.current++; window.removeEventListener("focus", read); };
  }, []);
  const choose = (on: boolean) => {
    const turn = ++latest.current;
    setState({ supported: true, on });
    void setOpenAtLogin(on).then((answer) => {
      if (turn === latest.current) setState({ supported: true, on: answer.on, reason: answer.ok ? undefined : answer.reason });
    });
  };
  if (!state) return null;
  return <SettingsGroup footer="At login BearPlans starts without a window. Click its Dock icon to open it.">
    <div className="set-appearance-motion">
      <Switch label="Open BearPlans when I log in" checked={state.on} onChange={choose} disabled={!state.supported}
        theme={resolvedAppearance()} color={accentToken()} />
    </div>
    {state.reason ? <p role="status" className="settings-group-footer">{state.reason}</p> : null}
  </SettingsGroup>;
}

const DUE_CHOICES: { value: DueReminders; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "same_day", label: "On the day" },
  { value: "day_before", label: "The day before" },
  { value: "both", label: "Both" },
];

/** The choices are saved by the service, so a browser can change them too; only the Mac app shows the notifications. */
function NotificationsGroup() {
  const [saved, setSaved] = useState<NotificationPreferences | null>(null);
  const [readError, setReadError] = useState("");
  const [reading, setReading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<NotificationChange | null>(null); // Shown at once, while it saves.
  const [notice, setNotice] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState("");
  const changedRow = useRef<HTMLDivElement | null>(null);
  const summaryRow = useRef<HTMLDivElement>(null);
  const dueRow = useRef<HTMLDivElement>(null);
  const retried = useRef(false);
  const mac = canNotify();

  useEffect(() => {
    const controller = new AbortController();
    setReading(true);
    getNotificationPreferences(controller.signal).then((next) => {
      if (!controller.signal.aborted) { setSaved(next); setReadError(""); }
    }, (error) => {
      if (!controller.signal.aborted) setReadError(errorText(error, "Try again in a moment."));
    }).finally(() => { if (!controller.signal.aborted) setReading(false); });
    return () => controller.abort();
  }, [attempt]);

  const retry = () => {
    if (reading) return;
    retried.current = true;
    setAttempt((value) => value + 1);
  };

  // A successful retry removes the Retry button, and the focus with it. Move on to the first choice.
  useEffect(() => {
    if (!saved || !retried.current) return;
    retried.current = false;
    if (document.activeElement === document.body) {
      summaryRow.current?.querySelector<HTMLElement>("[role=switch]")?.focus({ preventScroll: true });
    }
  }, [saved]);

  // The kit's switch and select only offer `disabled`. The browser drops the focus of a control that is disabled while it saves. Give it back.
  useEffect(() => {
    if (pending || !changedRow.current) return;
    if (document.activeElement === document.body) {
      changedRow.current.querySelector<HTMLElement>("[role=switch], [role=combobox]")?.focus({ preventScroll: true });
    }
    changedRow.current = null;
  }, [pending]);

  const save = async (change: NotificationChange, row: HTMLDivElement | null) => {
    if (!saved || pending) return;
    changedRow.current = row;
    setPending(change);
    setNotice("");
    try {
      setSaved(await setNotificationPreferences(change, saved.revision));
    } catch (error) {
      if (error instanceof ApiError && error.code === NOTIFICATIONS_CONFLICT) {
        try {
          setSaved(await getNotificationPreferences());
          setNotice("Changed elsewhere. Showing the latest.");
        } catch (again) {
          setSaved(null); // What is saved is unknown now, so offer to read it again.
          setReadError(errorText(again, "Try again in a moment."));
        }
      } else setNotice(errorText(error, "Could not save this setting."));
    } finally {
      setPending(null);
    }
  };

  const sendTest = async () => {
    if (sending) return;
    setSending(true);
    setSent("");
    const answer = await testNotification();
    setSent(answer.ok ? "Sent. It appears under Script Editor’s name. If you don’t see it, check System Settings › Notifications › Script Editor." : answer.reason ?? "The notification wasn’t shown.");
    setSending(false);
  };

  const shown = saved && { ...saved, ...pending };
  return <SettingsGroup label="Notifications" footer={mac
    ? "Reminders are shown by the Mac app while it is running. They appear under Script Editor’s name."
    : "Reminders are shown by the BearPlans Mac app."}>
    {shown ? <>
      <div className="set-appearance-motion" ref={summaryRow}>
        <Switch label="Morning summary" description="Once a day, when your Mac wakes or is unlocked after 5:00"
          checked={shown.morning_summary} disabled={pending !== null}
          onChange={(on) => void save({ morning_summary: on }, summaryRow.current)}
          theme={resolvedAppearance()} color={accentToken()} />
      </div>
      <div className="set-appearance-motion" ref={dueRow}>
        <GlassSelect label="Due-date reminders" className="settings-select-row" options={DUE_CHOICES} value={shown.due_reminders} disabled={pending !== null}
          onValueChange={(next) => { if (next && next !== shown.due_reminders) void save({ due_reminders: next as DueReminders }, dueRow.current); }} />
      </div>
    </> : readError ? <div className="settings-feedback">
      <p role="alert" className="error settings-callout">Could not read the notification settings. {readError}</p>
      {/* Not `disabled`, which would drop the keyboard focus. */}
      <SettingsButton tone="surface" aria-disabled={reading} onClick={retry}>{reading ? "Checking…" : "Retry"}</SettingsButton>
    </div> : <p className="settings-group-footer">Checking…</p>}
    {notice ? <p role="status" className="settings-group-footer">{notice}</p> : null}
    {mac ? <div className="settings-actions">
      {/* Not `disabled`, which would drop the keyboard focus. */}
      <SettingsButton tone="surface" aria-disabled={sending} onClick={() => void sendTest()}>Send a test notification</SettingsButton>
      {sent ? <p role="status" className="settings-action-result">{sent}</p> : null}
    </div> : null}
  </SettingsGroup>;
}

function AppearancePane({ headingRef }: { headingRef: React.Ref<HTMLHeadingElement> }) {
  const [choice, setChoice] = useState<Appearance>(() => readAppearance());
  useEffect(() => {
    const sync = () => setChoice(readAppearance());
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const [motion, setMotion] = useState<GlassMotion>(() => readGlassMotion());
  const rewardsHidden = useRewardsHidden();
  const [rewardsVisitOnly, setRewardsVisitOnly] = useState(false);
  const choose = (next: Appearance) => {
    setChoice(next);
    applyAppearance(next);
  };
  const chooseMotion = (always: boolean) => {
    const next: GlassMotion = always ? "always" : "system";
    setMotion(next);
    saveGlassMotion(next);
    // The kit reads the motion setting once at start-up.
    window.location.reload();
  };
  return <div className="settings-pane-body">
    <PaneTitle headingRef={headingRef}>Appearance</PaneTitle>
    <SettingsGroup footer="System follows this device. Light and Dark stay fixed until you change them.">
      <GlassTabs aria-label="Appearance" className="appearance-tabs" highlightClassName={GLASS_HIGHLIGHT}
        value={choice} onValueChange={(next) => choose(next as Appearance)} options={APPEARANCE_CHOICES} />
    </SettingsGroup>
    <SettingsGroup footer={systemReducesMotion
      ? "Reduce Motion is on for this Mac, so the glass holds still unless you turn this on. The page reloads to apply it."
      : "The glass slides and swells as you use it. Turning on Reduce Motion in your Mac's settings stills it unless this is on."}>
      <div className="set-appearance-motion">
        <Switch label="Always animate glass" description="Selections slide between tabs and buttons swell when pressed."
          checked={motion === "always"} onChange={chooseMotion} theme={resolvedAppearance()} color={accentToken()} />
      </div>
    </SettingsGroup>
    <SettingsGroup footer="This changes what you see in this app. Your recorded focus, trees, and coin balance stay the same.">
      <div className="set-appearance-motion">
        <Switch label="Hide rewards" description="Hide coins, the tree shop and collection, and celebratory effects."
          checked={rewardsHidden} onChange={(hidden) => setRewardsVisitOnly(!setRewardsHidden(hidden))}
          theme={resolvedAppearance()} color={accentToken()} />
      </div>
      {rewardsVisitOnly ? <p role="status" className="muted">Browser storage is unavailable. This choice lasts for this visit only.</p> : null}
    </SettingsGroup>
    {canOpenAtLogin() ? <OpenAtLoginGroup /> : null}
    <NotificationsGroup />
  </div>;
}

const PREFERRED_MODELS = ["qwen3:8b", "qwen3:4b"];

function AssistantPane({ visible, headingRef }: { visible: boolean; headingRef: React.Ref<HTMLHeadingElement> }) {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    getAssistantStatus(controller.signal).then((next) => {
      if (!controller.signal.aborted) setStatus(next);
    }, (caught) => {
      if (!controller.signal.aborted) { setStatus(null); setError(errorText(caught, "Ollama isn't running, so the assistant can't answer. Start the Ollama app, then check again.")); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [visible, attempt]);

  const models = status?.models ?? [];
  const preferred = PREFERRED_MODELS.find((name) => models.some((model) => model.name === name));
  const check = <SettingsButton tone="surface" disabled={loading} onClick={() => setAttempt((value) => value + 1)}>{loading ? "Checking…" : "Check again"}</SettingsButton>;
  return <div className="settings-pane-body">
    <PaneTitle headingRef={headingRef}>Assistant</PaneTitle>
    <SettingsGroup label="Model"
      footer="The assistant runs on this laptop through Ollama. It looks up your saved BearPlans records to answer, and changes it prepares wait for you to apply them. Nothing you ask leaves this laptop.">
      <Rows>
        {loading && !status && !error ? <Row icon="sparkle" title="Checking Ollama…" detail="Looking for local models" />
          : error ? <Row icon="sparkle" title="Not running" detail={error}>{check}</Row>
          : status && !models.length ? <Row icon="sparkle" title="No local model"
            detail="Install a tools-capable model in Ollama, for example: ollama pull qwen3:8b">{check}</Row>
          : status ? <Row icon="sparkle" title={preferred ?? "No model chosen"}
            detail={preferred ? `Running on this laptop · ${plural(models.length, "model", "models")} installed` : `Choose one of ${plural(models.length, "installed model", "installed models")} in Assistant`}>
            <SettingsButton tone="surface" asChild><a className="settings-action-link" href="#assistant">Choose in Assistant</a></SettingsButton>
          </Row> : <Row icon="sparkle" title="Checking Ollama…" />}
      </Rows>
    </SettingsGroup>
  </div>;
}

function dataFolder(credentialsFolder: string) {
  const match = /^(.*)[\\/]secrets$/.exec(credentialsFolder);
  return match ? match[1] : null;
}

function DataPane({ credentials, credentialError, onRetry, headingRef }: {
  credentials: ConnectionsState | null; credentialError: string; onRetry: () => void; headingRef: React.Ref<HTMLHeadingElement>;
}) {
  const [copied, setCopied] = useState("");
  const location = credentials ? dataFolder(credentials.folder) : null;
  const shown = location ?? credentials?.folder ?? "";
  async function copy() {
    try {
      await navigator.clipboard.writeText(shown);
      setCopied("Path copied.");
    } catch {
      setCopied("Couldn't copy. Select the path and copy it instead.");
    }
  }
  return <div className="settings-pane-body">
    <PaneTitle headingRef={headingRef}>Data</PaneTitle>
    {credentialError ? <div className="settings-feedback">
      <p role="alert" className="error settings-callout">Could not read the storage location. {credentialError}</p>
      <SettingsButton tone="surface" onClick={onRetry}>Retry</SettingsButton>
    </div> : null}
    <SettingsGroup label="Storage"
      footer={location ? "BearPlans keeps your tasks, plans, focus history and connection credentials in this folder on this laptop."
        : credentials ? "Connection credentials are kept in this folder on this laptop." : undefined}>
      <Rows>
        <Row icon="folder" title={location || !credentials ? "Location" : "Credentials folder"}
          detail={credentials ? <span className="settings-path">{shown}</span> : credentialError ? "Unavailable" : "Checking…"}>
          {credentials ? <SettingsButton tone="surface" onClick={() => void copy()}>Copy path</SettingsButton> : null}
        </Row>
      </Rows>
      {copied ? <p role="status" className="settings-group-footer">{copied}</p> : null}
    </SettingsGroup>
  </div>;
}

export function SettingsScreen({ visible, reviewVisible, headingRef, onBack, onOpenSettings, onReviewAssignments, onChanged }: {
  visible: boolean;
  /** The separate bCourses assignment review screen (#bcourses). */
  reviewVisible: boolean;
  headingRef: React.Ref<HTMLHeadingElement>;
  onBack: () => void;
  onOpenSettings: React.MouseEventHandler<HTMLAnchorElement>;
  onReviewAssignments: React.MouseEventHandler<HTMLAnchorElement>;
  onChanged: () => void;
}) {
  const [pane, setPane] = useState<SettingsPane>(() => readSettingsPane() ?? "connections");
  const paneHeading = useRef<HTMLHeadingElement>(null);
  const googleHeading = useRef<HTMLHeadingElement>(null);
  const focusPane = useRef(false);
  const [setup, setSetup] = useState<{ provider: SetupProvider } | null>(null);
  const [setupNotice, setSetupNotice] = useState("");
  const [credentialVersion, setCredentialVersion] = useState(0);
  const [bcoursesVersion, setBCoursesVersion] = useState(0);
  const [coursePanel, setCoursePanel] = useState<HTMLDivElement | null>(null);
  const [credentials, setCredentials] = useState<ConnectionsState | null>(null);
  const [credentialError, setCredentialError] = useState("");
  const [retry, setRetry] = useState(0);
  const credentialRead = useRef<AbortController | null>(null);
  const credentialWrite = useRef(false);
  const [google, setGoogle] = useState<GoogleState | null>(null);
  const [googleError, setGoogleError] = useState("");
  const [calendars, setCalendars] = useState<GoogleCalendar[] | null>(null);
  const [bcourses, setBCourses] = useState<BCoursesState | null>(null);
  const [mail, setMail] = useState<MailState | null>(null);
  const [mailError, setMailError] = useState("");
  const [ai, setAi] = useState<AiConnection | null>(null);
  const [aiError, setAiError] = useState("");
  const googleRead = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    if (visible) setPane(readSettingsPane() ?? "connections");
    else setSetup(null);
  }, [visible]);

  const paneRef = useRef(pane);
  paneRef.current = pane;

  useEffect(() => {
    const follow = () => {
      const next = readSettingsPane();
      if (!next) return;
      // App reverts the hash and asks before a dirty profile is discarded.
      if (paneRef.current === "profile" && next !== "profile" && isProfileDirty()) return;
      setPane(next);
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  useLayoutEffect(() => {
    if (focusPane.current) {
      focusPane.current = false;
      (pane === "google" ? googleHeading : paneHeading).current?.focus({ preventScroll: true });
    }
    setSetupNotice("");
  }, [pane]);

  const selectPane = useCallback((next: SettingsPane, event?: React.MouseEvent<HTMLAnchorElement>, moveFocus = false) => {
    if (event && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    event?.preventDefault();
    const go = () => {
      window.history.replaceState(window.history.state, "", PANE_HASH[next]);
      focusPane.current = moveFocus;
      setPane(next);
    };
    if (pane === "profile" && next !== "profile") guardProfileLeave(go);
    else go();
  }, [pane]);

  // Saved connection setup: write-only status, never a credential value.
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    credentialRead.current = controller;
    if (!credentialWrite.current) void getConnections(controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      setCredentials(next);
      setCredentialError("");
    }, (error) => {
      if (!controller.signal.aborted) setCredentialError(errorText(error, "Could not read saved setup."));
    });
    return () => controller.abort();
  }, [visible, credentialVersion, retry]);

  const beginCredentialWrite = useCallback((pending: boolean) => {
    credentialWrite.current = pending;
    if (pending) credentialRead.current?.abort();
  }, []);

  // The Google pane reads and reports its own status; elsewhere keep the status line fresh.
  const googleVisible = visible && pane === "google";
  useEffect(() => {
    if (!visible || googleVisible) return;
    const read = async () => {
      if (googleRead.current) return;
      const controller = new AbortController();
      googleRead.current = controller;
      try {
        const next = await getGoogle(controller.signal);
        if (controller.signal.aborted) return;
        setGoogle(next);
        setGoogleError("");
      } catch (error) {
        if (!controller.signal.aborted) setGoogleError(errorText(error, "Could not read Google status."));
      } finally {
        if (googleRead.current === controller) googleRead.current = null;
      }
    };
    void read();
    const timer = window.setInterval(() => void read(), 3000);
    return () => {
      window.clearInterval(timer);
      googleRead.current?.abort();
      googleRead.current = null;
    };
  }, [visible, googleVisible, credentialVersion, retry]);

  // The email pane keeps its own status; the list only needs it once per visit.
  useEffect(() => {
    if (!visible || pane !== "connections") return;
    const controller = new AbortController();
    void getMail(controller.signal).then((next) => { if (!controller.signal.aborted) { setMail(next); setMailError(""); } },
      (error) => { if (!controller.signal.aborted) setMailError(errorText(error, "Could not read email status.")); });
    void getAiConnection(controller.signal).then((next) => { if (!controller.signal.aborted) { setAi(next); setAiError(""); } },
      (error) => { if (!controller.signal.aborted) { setAi(null); setAiError(errorText(error, "Could not read the connection.")); } });
    return () => controller.abort();
  }, [visible, pane]);

  // The saved calendar selection is a local cache read; it never contacts Google.
  const googleConnected = Boolean(google?.connected);
  useEffect(() => {
    if (!visible || googleVisible || !googleConnected) return;
    const controller = new AbortController();
    void getGoogleCalendars(controller.signal).then((list) => {
      if (!controller.signal.aborted) setCalendars(list);
    }, () => { /* the status line falls back to "Connected" */ });
    return () => controller.abort();
  }, [visible, googleVisible, googleConnected]);

  const googleLine = googleStatusLine(google, googleError, googleConnected ? calendars : null);
  const bcoursesLine = bcoursesStatusLine(credentials, credentialError, credentials?.bcourses.set ? bcourses : null);

  return <>
    <section className="settings-shell" aria-labelledby="settings-heading" hidden={!visible}>
      <div className="screen-head set-head">
        <h2 id="settings-heading" className="set-title" ref={headingRef} tabIndex={-1}>Settings</h2>
        <div className="head-controls set-head-controls">
          {/* On a service's pane the Connections tab is already selected; choosing it again goes back to the list. */}
          <nav className="set-nav" aria-label="Settings sections" onClick={(event) => {
            const item = (event.target as HTMLElement).closest("[role=radio]");
            if (pane !== tabOf(pane) && item?.textContent?.trim() === PANE_LABEL.connections) selectPane("connections");
          }}>
            <GlassTabs aria-label="Settings pane" className="set-tabs" highlightClassName={GLASS_HIGHLIGHT} value={tabOf(pane)}
              onValueChange={(next) => selectPane(next as SettingsPane)} options={TAB_OPTIONS} />
            {/* Six sections don't fit across a phone, so it picks from a list there. */}
            <div className="set-picker">
              <GlassSelect label="Section" value={tabOf(pane)} onValueChange={(next) => next && selectPane(next as SettingsPane)} options={TAB_OPTIONS} />
            </div>
          </nav>
          <TintedButton tone="surface" onClick={() => guardProfileLeave(onBack)}>Back to work</TintedButton>
        </div>
      </div>
      <div className="set-body">
        <div className="settings-pane">
          {setupNotice ? <p role="status" className="settings-note">{setupNotice}</p> : null}

          {pane === "connections" ? <div className="settings-pane-body">
            <PaneTitle headingRef={paneHeading}>Connections</PaneTitle>
            <SettingsGroup footer="BearPlans only talks to the services you connect here. Everything else stays on this laptop.">
              <ul className="settings-rows">
                {([["google", "calendar", "Google Calendar", googleLine], ["bcourses", "book", "bCourses", bcoursesLine],
                  ["mail", "mail", "Morning email", mailStatusLine(mail, mailError)],
                  ["ai", "link", "ChatGPT and Claude", aiStatusLine(ai, aiError)]] as const).map(([target, icon, label, line]) =>
                  <li key={target} className="settings-row-item">
                    <a className="settings-row settings-row-link" href={PANE_HASH[target]} onClick={(event) => selectPane(target, event, true)}>
                      <Tile icon={icon} />
                      <RowText title={label} detail={line} />
                      <span className="icon icon-chevron-right settings-row-chevron" aria-hidden="true" />
                    </a>
                  </li>)}
              </ul>
            </SettingsGroup>
          </div> : null}

          <Google visible={googleVisible} headingRef={googleHeading} refreshKey={credentialVersion} onChanged={onChanged}
            onSetup={() => { setSetupNotice(""); setSetup({ provider: "Google" }); }}
            onState={(next) => { setGoogle(next); setGoogleError(""); }}
            onCalendars={setCalendars} />

          {pane === "bcourses" ? <div className="settings-pane-body">
            <PaneTitle headingRef={paneHeading}>bCourses</PaneTitle>
            <BCoursesConnection visible={visible} credentials={credentials} credentialError={credentialError}
              onCredentials={(next) => { setCredentials(next); setCredentialError(""); }}
              beginCredentialWrite={beginCredentialWrite}
              onSetup={(provider) => { setSetupNotice(""); setSetup({ provider }); }}
              onSaved={(notice) => {
                setCredentialVersion((version) => version + 1);
                setBCoursesVersion((version) => version + 1);
                setSetupNotice(notice ?? "bCourses accepted your token. Choose the courses to follow below.");
              }}
              onTokenRemoved={() => { setBCoursesVersion((version) => version + 1); setBCourses(null); setSetupNotice(""); }}
              onRetry={() => setRetry((value) => value + 1)}
              coursePanelRef={setCoursePanel} />
          </div> : null}

          {pane === "mail" ? <Mail visible={visible} headingRef={paneHeading} refreshKey={credentialVersion}
            onSetup={() => { setSetupNotice(""); setSetup({ provider: "Mail" }); }} /> : null}
          {pane === "ai" ? <AiConnectionPane visible={visible} headingRef={paneHeading} /> : null}
          {pane === "profile" ? <JobProfile visible={visible} headingRef={paneHeading} /> : null}
          {pane === "assistant" ? <AssistantPane visible={visible} headingRef={paneHeading} /> : null}
          {pane === "data" ? <DataPane credentials={credentials} credentialError={credentialError}
            onRetry={() => setRetry((value) => value + 1)} headingRef={paneHeading} /> : null}
          {pane === "appearance" ? <AppearancePane headingRef={paneHeading} /> : null}
          {pane === "shortcuts" ? <ShortcutsPane headingRef={paneHeading} /> : null}
        </div>
      </div>
      {visible && setup ? <ConnectionSetup provider={setup.provider} onDismiss={() => setSetup(null)} onSaved={(notice) => {
        setCredentialVersion((version) => version + 1);
        if (setup.provider === "bCourses") setBCoursesVersion((version) => version + 1);
        setSetupNotice(notice ?? (setup.provider === "bCourses"
          ? "bCourses accepted your token."
          : setup.provider === "Mail" ? "Sign-in file saved."
          : "Google sign-in file saved. Choose Sign in with Google to connect."));
        setSetup((current) => current === setup ? null : current);
      }} /> : null}
    </section>
    <BCourses key={bcoursesVersion} onOpenSettings={onOpenSettings} visible={reviewVisible}
      settingsVisible={visible} coursePanel={coursePanel} onReviewAssignments={onReviewAssignments}
      onState={setBCourses} onChanged={onChanged} />
  </>;
}
