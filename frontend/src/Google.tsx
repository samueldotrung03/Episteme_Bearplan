import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, cancelGoogleSignIn, connectGoogle, disconnectGoogle, followGoogleCalendars, getGoogle, getGoogleCalendars, getGoogleChanges, refreshGoogleCalendars, resolveGoogleCreate, setGoogleSyncPaused, syncGoogleTasks, useGoogleAccount, verifyGoogleCreate, type GoogleCalendar, type GoogleState } from "./api";

import { ConnectionDialog } from "./ConnectionSetup";
import { EmptyState } from "./EmptyState";
import { CheckRow, Row, Rows, SettingsGroup, syncedAt } from "./SettingsRows";
import "./atelier-settings.css";
import { SettingsButton as TintedButton } from "./SettingsRows";

const message = (caught: unknown, fallback: string) => caught instanceof ApiError ? caught.message : fallback;

/** The Google Calendar settings pane (Figma S10b 121:22090 / 121:23192, S12 126:21474).
 * BearPlans has no verified account identity, so the Account row never names one. */
export function Google({ visible, onChanged, onSetup, onState, onCalendars, headingRef, refreshKey = 0 }: {
  visible: boolean;
  /** Changes when the saved sign-in file changes, so the pane reads its status again. */
  refreshKey?: number;
  onChanged?: () => void;
  /** Opens the Google Desktop sign-in file dialog. */
  onSetup?: () => void;
  onState?: (state: GoogleState) => void;
  onCalendars?: (calendars: GoogleCalendar[]) => void;
  headingRef?: React.Ref<HTMLHeadingElement>;
}) {
  const [state, setState] = useState<GoogleState | null>(null);
  const [statusReadThisVisit, setStatusReadThisVisit] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [reviewingScope, setReviewingScope] = useState(false);
  const [recovery, setRecovery] = useState<{ kind: "disconnect" } | { kind: "account"; key: string } | { kind: "create"; key: string } | null>(null);
  const [signInLink, setSignInLink] = useState<{ url: string; attempt_id: string } | null>(null);
  const [status, setStatus] = useState("");
  const viewVisible = useRef(visible);
  const statusRead = useRef<AbortController | null>(null);
  const calendarRead = useRef<AbortController | null>(null);
  const actionRunning = useRef(false);
  const [calendars, setCalendars] = useState<GoogleCalendar[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const report = useRef({ onState, onCalendars });
  report.current = { onState, onCalendars };
  const acceptCalendars = useCallback((list: GoogleCalendar[], known = true) => {
    setCalendars(list);
    setChosen(new Set(list.filter((calendar) => calendar.followed).map((calendar) => calendar.calendar_id)));
    if (known) report.current.onCalendars?.(list);
  }, []);
  useEffect(() => {
    if (state) report.current.onState?.(state);
  }, [state]);

  const load = useCallback(async () => {
    if (!viewVisible.current) return;
    statusRead.current?.abort();
    const controller = new AbortController();
    statusRead.current = controller;
    try {
      const next = await getGoogle(controller.signal);
      if (controller.signal.aborted) return;
      setState(next);
      setSignInLink((link) => link?.attempt_id === next.sign_in_attempt_id ? link : null);
      setStatusReadThisVisit(true);
      setReadError(null);
    } catch (caught) {
      if (!controller.signal.aborted) setReadError(message(caught, "Could not read the Google connection."));
    } finally {
      if (statusRead.current === controller) statusRead.current = null;
    }
  }, []);

  useEffect(() => {
    viewVisible.current = visible;
    if (!visible) {
      setStatusReadThisVisit(false);
      setReviewingScope(false);
      setRecovery(null);
      return;
    }
    if (!actionRunning.current) void load();
    return () => {
      viewVisible.current = false;
      statusRead.current?.abort();
    };
  }, [visible, load]);

  useEffect(() => {
    if (refreshKey && viewVisible.current && !actionRunning.current) void load();
  }, [refreshKey, load]);

  const connected = state?.connected ?? false;
  const pending = state?.sign_in_pending ?? false;
  const pendingAttemptId = state?.sign_in_attempt_id;
  const tasks = state?.tasks;
  const paused = Boolean(tasks?.paused_at);
  const pausing = state?.pausing ?? false;
  const reviewRequired = tasks?.account_status === "different_account" || tasks?.account_status === "unowned_links";
  const accountReviewKey = tasks?.account_review_key;
  const uncertainCreate = tasks?.pending_create;
  const changing = state?.connection_changing ?? false;
  const providerBusy = changing || pausing || (state?.activity ?? "idle") !== "idle";
  const controlsBusy = busy !== null || providerBusy;
  const canConnect = Boolean(state?.configured && statusReadThisVisit && !readError && !pending && !controlsBusy);

  // Read the saved picker state. Preserve the existing first-visit refresh.
  useEffect(() => {
    if (!visible) return;
    acceptCalendars([], false);
    setCalendarError(null);
    if (!statusReadThisVisit || !connected || pending || changing || reviewRequired) return;
    const controller = new AbortController();
    calendarRead.current = controller;
    void (async () => {
      try {
        const saved = await getGoogleCalendars(controller.signal);
        if (controller.signal.aborted) return;
        const list = saved.length || paused || pausing ? saved : await refreshGoogleCalendars({ automatic: true, signal: controller.signal });
        if (!controller.signal.aborted) {
          acceptCalendars(list);
          if (!saved.length && !paused && !pausing && !actionRunning.current) void load();
        }
      } catch (caught) {
        if (!controller.signal.aborted) {
          setCalendarError(message(caught, "Could not read your Google calendars."));
          if (!actionRunning.current) void load();
        }
      }
    })();
    return () => controller.abort();
  }, [visible, statusReadThisVisit, connected, pending, paused, pausing, changing, reviewRequired, acceptCalendars, load]);

  // Poll active backend work without overlapping status reads or local actions.
  useEffect(() => {
    if (!visible || (!pending && !providerBusy)) return;
    const timer = window.setInterval(() => {
      if (!actionRunning.current && !statusRead.current) void load();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [visible, pending, providerBusy, load]);

  const run = async (label: string, action: () => Promise<GoogleState | void>, done = "") => {
    if (actionRunning.current) return;
    actionRunning.current = true;
    statusRead.current?.abort();
    if (label === "follow" || label === "calendars") {
      calendarRead.current?.abort();
      setCalendarError(null);
    }
    setBusy(label);
    setError(null);
    setStatus("");
    try {
      const next = await action();
      if (next) {
        setState(next);
        setStatusReadThisVisit(viewVisible.current);
        setReadError(null);
      } else {
        await load();
      }
      if (done) setStatus(done);
    } catch (caught) {
      setError(message(caught, "Could not confirm the Google action. Check the connection and try again."));
      await load();
    } finally {
      actionRunning.current = false;
      setBusy(null);
    }
  };

  const connect = () => run("connect", async () => {
    const attempt = await connectGoogle();
    setSignInLink(attempt);
    setState((current) => current ? { ...current, sign_in_pending: true, sign_in_attempt_id: attempt.attempt_id } : current);
    try { window.open(attempt.url, "_blank", "noopener"); } catch { /* the explicit link is still available */ }
  }, "Finish signing in to Google, then return here.");

  const cancelSignIn = (attemptId: string) => run("cancel", async () => {
    const { cancelled } = await cancelGoogleSignIn(attemptId);
    setSignInLink(null);
    setState((current) => current && current.sign_in_attempt_id === attemptId
      ? { ...current, sign_in_pending: false, sign_in_attempt_id: null }
      : current);
    setStatus(cancelled ? "Google sign-in cancelled." : "That sign-in attempt is no longer waiting. Check the current status below.");
  });

  const disconnect = () => run("disconnect", async () => {
    const next = await disconnectGoogle();
    setStatus(next.revoked === false
      ? "Disconnected here. BearPlans could not confirm that Google revoked access."
      : next.revoked === true ? "Disconnected here. Google confirmed access was revoked." : "Disconnected here.");
    setRecovery(null);
    onChanged?.();
    return next;
  });

  const adoptAccount = (key: string) => run("account", async () => {
    const next = await useGoogleAccount(key);
    setRecovery(null);
    onChanged?.();
    return next;
  }, "Google account updated. Sync will create new links for this account.");

  const resolveCreate = (key: string) => run("create", async () => {
    const next = await resolveGoogleCreate(key);
    setRecovery(null);
    return next;
  }, "Review saved. A future sync may create a new Google copy.");

  const sync = () => run("sync", async () => {
    try {
      return await syncGoogleTasks();
    } finally {
      onChanged?.();
    }
  }, "Google sync finished.");

  const pauseOrResume = () => run(paused ? "resume" : "pause", () => setGoogleSyncPaused(!paused));
  const needsSyncReview = Boolean(uncertainCreate || tasks?.pending_create_unverified);
  const syncBlocked = controlsBusy || !connected || pending || reviewRequired || needsSyncReview;
  const savedChoice = new Set(calendars.filter((calendar) => calendar.followed).map((calendar) => calendar.calendar_id));
  const choiceChanged = chosen.size !== savedChoice.size || [...chosen].some((id) => !savedChoice.has(id));
  const verified = tasks?.account_status === "verified";
  const setupMissing = state?.setup === "missing" || state?.setup === "unusable";

  return <section hidden={!visible} className="google settings-pane-body" aria-labelledby="google-pane-heading" aria-busy={busy !== null}>
    <h3 id="google-pane-heading" className="settings-pane-title" ref={headingRef} tabIndex={-1}>Google Calendar</h3>
    {error && !recovery ? <p role="alert" className="error settings-callout">{error}</p> : null}
    {readError ? <div className="settings-feedback">
      <p role="alert" className="error settings-callout">Connection status could not be refreshed. {readError}</p>
      <TintedButton tone="surface" disabled={busy !== null} onClick={() => void load()}>Retry status</TintedButton>
    </div> : null}
    {status ? <p role="status" className="settings-note">{status}</p> : null}
    {!state && !readError ? <p role="status" className="settings-group-footer">Checking Google…</p> : null}

    {setupMissing ? <SettingsGroup label="Account"
      footer="BearPlans signs in with a Google Desktop app sign-in file that you download from Google Cloud. The file stays on this laptop.">
      <Rows>
        <Row icon="calendar" title={state?.setup === "unusable" ? "Sign-in file needs replacing" : "Not set up"}
          detail={state?.setup === "unusable" ? "BearPlans could not use the saved Google Desktop sign-in file." : "Add a Google Desktop sign-in file to connect"}>
          <TintedButton tone="surface" disabled={busy !== null || changing} onClick={onSetup}>
            {state?.setup === "unusable" ? "Replace sign-in file" : "Add sign-in file"}</TintedButton>
        </Row>
      </Rows>
    </SettingsGroup> : null}

    {state?.configured && (!connected || pending) ? <>
      <SettingsGroup footer="BearPlans reads the calendars you choose, publishes planned tasks with a start time to its own BearPlans calendar, and copies your projects and tasks to BearPlans lists in Google Tasks. Only this laptop holds the access.">
        <Rows>
          <Row icon="calendar" title={pending ? "Signing in…" : "Not connected"} detail="Sign in to see your events on Today and Week" />
        </Rows>
      </SettingsGroup>
      {state.sign_in_error ? <p role="alert" className="error settings-callout">{state.sign_in_error}</p> : null}
      {state.missing_permissions.length ? <p role="alert" className="error settings-callout">Some permissions were not given ({state.missing_permissions.join(", ")}). Choose Reconnect Google and tick every box.</p> : null}
      {pending ? <div className="settings-actions">
        <p className="settings-group-footer">Finish signing in in the browser window that opened.{signInLink && signInLink.attempt_id === pendingAttemptId
          ? <> <a href={signInLink.url} target="_blank" rel="noopener noreferrer">Open Google sign-in</a> if the browser tab did not open.</> : null}</p>
        {pendingAttemptId ? <TintedButton tone="surface" disabled={busy !== null}
          onClick={() => void cancelSignIn(pendingAttemptId)}>Cancel sign-in</TintedButton> : null}
      </div> : <div className="settings-actions">
        <TintedButton tone="accent" disabled={!canConnect} onClick={() => setReviewingScope(true)}>{state.missing_permissions.length ? "Reconnect Google" : "Sign in with Google"}</TintedButton>
        <button type="button" className="link" disabled={busy !== null || changing} onClick={onSetup}>Replace sign-in file</button>
      </div>}
    </> : null}

    {state?.configured && connected && !pending ? <>
      <SettingsGroup label="Account"
        actions={<button type="button" className="link" disabled={busy !== null || changing} onClick={onSetup}>Replace sign-in file</button>}>
        <Rows>
          <Row icon="calendar" title="Google account" detail="Sign-in saved · only this laptop holds the access">
            {state.missing_permissions.length || reviewRequired || state.sign_in_error
              ? <TintedButton tone="surface" disabled={!canConnect} onClick={() => setReviewingScope(true)}>Reconnect Google</TintedButton> : null}
          </Row>
        </Rows>
      </SettingsGroup>
      {changing ? <p role="status" className="settings-note">Updating the Google connection…</p>
        : state.activity === "refreshing_calendars" ? <p role="status" className="settings-note">Refreshing calendars…</p> : null}
      {state.sign_in_error ? <p role="alert" className="error settings-callout">{state.sign_in_error}</p> : null}
      {state.missing_permissions.length ? <p role="alert" className="error settings-callout">Some permissions were not given ({state.missing_permissions.join(", ")}). Choose Reconnect Google and tick every box.</p> : null}
      {reviewRequired ? <div className="settings-safeguard">
        <p role="alert" className="error settings-callout">{tasks?.account_status === "unowned_links"
          ? "The existing Google links need an account review before they can be used."
          : "This account cannot use the saved Google links. Reconnect with the previous account or review starting fresh."}</p>
        {accountReviewKey ? <TintedButton tone="surface"
          disabled={controlsBusy || !statusReadThisVisit || Boolean(readError)} onClick={() => {
            setError(null);
            setRecovery({ kind: "account", key: accountReviewKey });
          }}>Review using this account…</TintedButton> : null}
      </div> : null}
      {tasks?.pending_create_unverified ? <div className="settings-safeguard">
        <p role="alert" className="error settings-callout">A saved Google connection needs review. Verify this account to see the details.</p>
        <TintedButton tone="surface" disabled={controlsBusy || !statusReadThisVisit || Boolean(readError)}
          onClick={() => void run("verify", verifyGoogleCreate)}>Verify Google account</TintedButton>
      </div> : null}
      {uncertainCreate ? <div className="settings-safeguard">
        <p role="alert" className="error settings-callout">A Google {uncertainCreate.kind.replace("_", " ")} may have been created, but BearPlans could not confirm it. Review this before syncing again.</p>
        <TintedButton tone="surface" disabled={controlsBusy || !statusReadThisVisit || Boolean(readError)}
          onClick={() => { setError(null); setRecovery({ kind: "create", key: uncertainCreate.review_key }); }}>Review uncertain Google create…</TintedButton>
      </div> : null}

      {!reviewRequired ? <SettingsGroup label="Show events from"
        footer="Events from these calendars appear on Today and Week, where any event can be added as a task. BearPlans never changes them. Changing the selection keeps tasks you already added."
        actions={<>
          {choiceChanged ? <TintedButton tone="accent" disabled={controlsBusy || !calendars.length} onClick={() => void run("follow", async () => {
            acceptCalendars(await followGoogleCalendars(calendars[0].account_key, [...chosen]));
            onChanged?.();
          }, "Saved your calendars. Plan now shows events from your selection.")}>{busy === "follow" ? "Saving…" : "Save calendars"}</TintedButton> : null}
          <button type="button" className="link" disabled={controlsBusy} onClick={() => void run("calendars", async () => {
            acceptCalendars(await refreshGoogleCalendars());
          }, "Updated your calendar list and events.")}>Refresh calendars</button>
        </>}>
        {calendarError ? <p role="alert" className="error settings-callout">{calendarError}</p> : null}
        {calendars.length ? <fieldset className="settings-fieldset" disabled={controlsBusy}>
          <legend className="settings-visually-hidden">Choose the calendars whose events you want to see</legend>
          <ul className="settings-rows">
            {calendars.map((calendar) => <CheckRow key={calendar.calendar_id}
              title={<>{calendar.color ? <span className="calendar-swatch" style={{ background: calendar.color }} aria-hidden="true" /> : null}{calendar.summary}</>}
              detail={calendar.is_primary ? "Your main calendar" : undefined}
              checked={chosen.has(calendar.calendar_id)} onChange={(checked) => setChosen((current) => {
                const next = new Set(current);
                if (checked) next.add(calendar.calendar_id); else next.delete(calendar.calendar_id);
                return next;
              })} />)}
          </ul>
        </fieldset> : <EmptyState hint="Choose Refresh calendars to read your calendar list from Google." />}
        {paused && !pausing ? <p className="settings-group-footer">Refresh calendars and Save calendars each contact Google once. Automatic sync stays paused.</p> : null}
      </SettingsGroup> : null}

      <SettingsGroup label="Writes to"
        footer="A planned task with a start time becomes an event in the BearPlans calendar, with a reminder 30 minutes before; finishing the task removes it. Every project, task and subtask is copied to BearPlans lists in Google Tasks. Ticking a task there can tick it here; other changes made in Google are replaced. Your own calendars and task lists are never touched.">
        <Rows>
          <Row icon="calendar" title="BearPlans calendar"
            detail={verified ? `Made by BearPlans in your Google account · ${tasks!.synced_events} upcoming ${tasks!.synced_events === 1 ? "event" : "events"}` : "Made by BearPlans in your Google account"} />
          <Row icon="link" title="Google Tasks"
            detail={verified ? `BearPlans lists · ${tasks!.synced_tasks} ${tasks!.synced_tasks === 1 ? "task" : "tasks"} in ${tasks!.synced_lists} ${tasks!.synced_lists === 1 ? "list" : "lists"}` : "Each project becomes a BearPlans list"} />
        </Rows>
      </SettingsGroup>

      <SettingsGroup actions={<button type="button" className="link" disabled={controlsBusy || pending} onClick={() => void pauseOrResume()}>
        {paused ? "Resume automatic sync" : "Pause automatic sync"}</button>}>
        <Rows>
          <Row title={busy === "sync" || state.activity === "syncing" ? "Syncing…" : tasks?.last_success_at ? `Last synced ${syncedAt(tasks.last_success_at)}` : "No successful full sync recorded"}
            detail={pausing || busy === "pause" ? "Pausing… Waiting for current Google work to finish."
              : busy === "resume" ? "Resuming automatic sync…"
              : paused ? "Automatic sync is paused." : reviewRequired ? "Automatic sync is blocked until account review." : "Syncs every two minutes and shortly after a change"}>
            <TintedButton tone="surface" disabled={syncBlocked} onClick={() => void sync()}>
              {busy === "sync" ? "Syncing…" : paused ? "Sync once" : "Sync now"}</TintedButton>
          </Row>
        </Rows>
        {tasks?.last_error && tasks.last_error !== error ? <p role="alert" className="error settings-callout">Last full sync failed: {tasks.last_error}</p> : null}
      </SettingsGroup>

      <SettingsGroup>
        <Rows>
          <li className="settings-row-item">
            <button type="button" className="settings-row settings-row-danger" disabled={busy !== null || changing || Boolean(readError)}
              onClick={() => { setError(null); setRecovery({ kind: "disconnect" }); }}>Disconnect Google Calendar…</button>
          </li>
        </Rows>
      </SettingsGroup>
    </> : null}

    {visible && recovery ? <ConnectionDialog
      title={recovery.kind === "disconnect" ? "Disconnect Google Calendar?" : recovery.kind === "account" ? "Use this Google account?" : "Review uncertain Google create"}
      busy={busy !== null} onDismiss={() => setRecovery(null)}>
      {recovery.kind === "disconnect" ? <>
        <p className="settings-dialog-lead">BearPlans stops reading your calendars and syncing your plan with Google.</p>
        <div className="settings-consequence">
          <p>The BearPlans calendar, its events and the BearPlans task lists stay in your Google account. Your local work, setup file and cached calendar events stay here.</p>
          <p>BearPlans will ask Google to revoke access and report whether Google confirms it.</p>
        </div>
      </> : recovery.kind === "create" ? <div className="settings-consequence">
        <p>Current local work (may have changed): <strong>{uncertainCreate?.context}</strong>. A copy may already exist in Google. Check your Google Tasks or BearPlans calendar before continuing. BearPlans cannot tell whether the earlier request succeeded.</p>
        <p>BearPlans will not link to any earlier copy or delete anything in Google. Check carefully before removing a copy yourself; matching names do not prove it is the same item. Continuing clears this local review, and a future sync may create a duplicate. {paused ? "Automatic sync stays paused." : "Automatic sync may run after you continue."}</p>
      </div> : <div className="settings-consequence">
        <p>BearPlans will clear the previous Google sync links, calendar selections, and cached calendar events here. Your tasks, including imported tasks, and your history will stay. Copies in the previous Google account will stay there.</p>
        <p>The next sync will create new Google Tasks lists for all local projects and publish timed plans to a separate BearPlans calendar in this account. {paused ? "Automatic sync stays paused." : "Automatic sync may start after you confirm."}</p>
      </div>}
      {error ? <p role="alert" className="error settings-callout">{error}</p> : null}
      <div className="form-actions">
        <TintedButton tone="surface" autoFocus disabled={busy !== null}
          onClick={() => setRecovery(null)}>Cancel</TintedButton>
        <button type="button" className={recovery.kind === "disconnect" ? "settings-danger" : undefined} disabled={busy !== null || changing || Boolean(readError)
          || (recovery.kind === "account" && (!connected || pending || tasks?.account_review_key !== recovery.key))
          || (recovery.kind === "create" && (!connected || pending || uncertainCreate?.review_key !== recovery.key))}
          onClick={() => void (recovery.kind === "disconnect" ? disconnect() : recovery.kind === "account" ? adoptAccount(recovery.key) : resolveCreate(recovery.key))}>
          {recovery.kind === "disconnect" ? (busy === "disconnect" ? "Disconnecting…" : "Disconnect") : recovery.kind === "account" ? "Use this account" : "Continue after review"}
        </button>
      </div>
    </ConnectionDialog> : null}

    {visible && reviewingScope ? <ConnectionDialog title="What BearPlans shares with Google" busy={false}
      onDismiss={() => setReviewingScope(false)}>
      <ul className="google-sharing">
        <li><strong>Show calendar events in Plan.</strong> BearPlans reads the Google calendars you select. It leaves their events untouched.</li>
        <li><strong>Publish timed plans.</strong> Incomplete tasks with a planned start time sync to the separate BearPlans calendar with a 30-minute reminder.</li>
        <li><strong>Sync tasks.</strong> All local projects, tasks and subtasks sync to BearPlans-created Google Tasks lists, including bCourses assignments you added. Task titles, notes and dates are shared. Checking or unchecking an individual task or subtask in Google can update it here. Parent completion follows its subtasks. Your personal Google Tasks lists stay untouched.</li>
      </ul>
      <p className="settings-dialog-lead">Calendar selection controls which events BearPlans reads. All local tasks are included in task sync.</p>
      <div className="form-actions">
        <TintedButton tone="surface" autoFocus onClick={() => setReviewingScope(false)}>Cancel</TintedButton>
        <TintedButton tone="accent" disabled={!canConnect} onClick={() => {
          setReviewingScope(false);
          void connect();
        }}>Continue with Google</TintedButton>
      </div>
    </ConnectionDialog> : null}
  </section>;
}

const CHANGE_CHECK_MS = 30000;

/** Calls onChange when a background Google sync changed something the page shows
 * (a task ticked in Google, followed-calendar events). Checks every 30 seconds while
 * the page is visible and when the window regains focus. */
export function useGoogleChanges(onChange: () => void) {
  const seen = useRef<number | null>(null);
  const callback = useRef(onChange);
  callback.current = onChange;
  useEffect(() => {
    const controller = new AbortController();
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState === "hidden") return;
      checking = true;
      try {
        const { version } = await getGoogleChanges(controller.signal);
        if (controller.signal.aborted) return;
        if (seen.current !== null && version !== seen.current) callback.current();
        seen.current = version;
      } catch { /* not connected or offline: try again later */ }
      finally { checking = false; }
    };
    void check();
    const timer = window.setInterval(() => { void check(); }, CHANGE_CHECK_MS);
    const onFocus = () => { void check(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);
}
