import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError, cancelMailSignIn, checkMail, connectMail, disconnectMail, getMail, type Mailbox, type MailboxState, type MailState,
} from "./api";
import { ConnectionDialog } from "./ConnectionSetup";
import { Row, Rows, SettingsButton, SettingsGroup, syncedAt } from "./SettingsRows";

const NAMES: Record<Mailbox, string> = { personal: "Personal Gmail", berkeley: "Berkeley" };
const message = (error: unknown, fallback: string) => error instanceof ApiError ? error.message : fallback;
const POLL_MS = 2000;

/** The latest successful check; a mailbox that has never been read gives nothing. */
const lastCheck = (boxes: MailboxState[]) => boxes.map((box) => box.last_success_at).filter((at) => at !== null).sort().at(-1);

export function mailStatusLine(mail: MailState | null, error: string) {
  if (!mail) return error ? "Status unavailable" : "Checking…";
  const connected = mail.mailboxes.filter((box) => box.connected);
  if (!connected.length) return mail.setup === "configured" ? "Not connected" : "Not set up";
  if (connected.some((box) => box.needs_sign_in)) return "Sign in again";
  if (mail.checking) return "Checking your email…";
  if (connected.some((box) => box.error)) return "Needs attention";
  const at = lastCheck(connected);
  return `${connected.length === 1 ? NAMES[connected[0].mailbox] : `${connected.length} mailboxes`}${at ? ` · checked ${syncedAt(at)}` : ""}`;
}

/** Reads the state while visible, quickly while something is under way. */
function useMail(visible: boolean, idleMs: number | null, refreshKey = 0) {
  const [mail, setMail] = useState<MailState | null>(null);
  const [error, setError] = useState("");
  const turn = useRef(0);
  const accept = useCallback((next: MailState) => { turn.current += 1; setMail(next); setError(""); }, []);
  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const next = await getMail();
      if (mine === turn.current) { setMail(next); setError(""); }
    } catch (caught) {
      if (mine === turn.current) setError(message(caught, "Could not read email status."));
    }
  }, []);
  const active = Boolean(mail && (mail.checking || mail.mailboxes.some((box) => box.sign_in_attempt_id)));
  const wait = active ? POLL_MS : idleMs;
  useEffect(() => { if (visible) void load(); }, [visible, refreshKey, load]);
  useEffect(() => {
    if (!visible || wait === null) return;
    const timer = window.setInterval(() => void load(), wait);
    return () => window.clearInterval(timer);
  }, [visible, wait, load]);
  return { mail, error, accept, load };
}

/** One quiet line on the Inbox: when email was last read, or what it needs. Nothing until a mailbox is connected. */
export function MailNote({ visible, onChecked }: { visible: boolean; onChecked: () => void }) {
  const { mail } = useMail(visible, 60_000);
  const connected = mail?.mailboxes.filter((box) => box.connected) ?? [];
  const at = lastCheck(connected);
  const checked = useRef(onChecked);
  checked.current = onChecked;
  // Suggestions are saved one email at a time, so the list also refreshes when a check ends early.
  const before = useRef<{ checking: boolean; at?: string } | null>(null);
  useEffect(() => {
    if (!mail) return;
    const old = before.current;
    before.current = { checking: mail.checking, at };
    if (old && ((old.checking && !mail.checking) || old.at !== at)) checked.current();
  }, [mail, at]);
  if (!mail || !connected.length) return null;
  const settings = <a className="text-link" href="#settings/mail">Open email settings</a>;
  const ended = connected.filter((box) => box.needs_sign_in);
  const problem = connected.find((box) => box.error && !box.needs_sign_in);
  return <div className="inbox-mail" role="status">
    {ended.length ? <><span>{ended.map((box) => NAMES[box.mailbox]).join(" and ")} email needs you to sign in again.</span>{settings}</>
      : mail.checking ? <span className="muted">Checking your email…</span>
      : problem ? <><span>{NAMES[problem.mailbox]}: {problem.error}</span>{settings}</>
      : at ? <span className="muted">Email checked {syncedAt(at)}</span> : null}
  </div>;
}

/** Settings › Connections › Morning email. */
export function Mail({ visible, headingRef, refreshKey, onSetup }: {
  visible: boolean; headingRef: React.Ref<HTMLHeadingElement>; refreshKey: number; onSetup: () => void;
}) {
  const { mail, error: readError, accept, load } = useMail(visible, 60_000, refreshKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [link, setLink] = useState<{ url: string; attempt_id: string } | null>(null);
  const [leaving, setLeaving] = useState<Mailbox | null>(null);
  const [remove, setRemove] = useState(false);
  const running = useRef(false);

  async function run(action: () => Promise<MailState | void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      const next = await action();
      if (next) accept(next); else await load();
    } catch (caught) {
      setError(message(caught, "That could not be confirmed. Check the status and try again."));
      await load();
    } finally { running.current = false; setBusy(false); }
  }
  const connect = (mailbox: Mailbox) => run(async () => {
    const attempt = await connectMail(mailbox);
    setLink(attempt);
    try { window.open(attempt.url, "_blank", "noopener"); } catch { /* The link below is still there. */ }
  });
  const disconnect = (mailbox: Mailbox) => run(async () => {
    const next = await disconnectMail(mailbox, remove);
    setLeaving(null);
    setNotice(next.revoked === false
      ? `${NAMES[mailbox]} is disconnected here, but Google did not confirm it. Check myaccount.google.com/connections.`
      : `${NAMES[mailbox]} is disconnected.`);
    return next;
  });

  const ready = mail?.setup === "configured";
  const connected = mail?.mailboxes.some((box) => box.connected) ?? false;
  const file = <SettingsButton tone="surface" disabled={busy} onClick={onSetup}>Replace sign-in file</SettingsButton>;

  return <div className="settings-pane-body" aria-busy={busy}>
    <h3 className="settings-pane-title" ref={headingRef} tabIndex={-1}>Morning email</h3>
    {error && !leaving ? <p role="alert" className="error settings-callout">{error}</p> : null}
    {readError ? <div className="settings-feedback">
      <p role="alert" className="error settings-callout">{readError}</p>
      <SettingsButton tone="surface" onClick={() => void load()}>Retry</SettingsButton>
    </div> : null}
    {notice ? <p role="status" className="settings-note">{notice}</p> : null}
    {!mail && !readError ? <p role="status" className="settings-group-footer">Checking setup…</p> : null}

    {mail && !ready ? <SettingsGroup footer="The file comes from your own Google Cloud project and stays on this laptop.">
      <Rows><Row icon="mail" title={mail.setup === "unusable" ? "Sign-in file needs replacing" : "Not set up"}
        detail="Add the Google Desktop app file made for email">
        <SettingsButton tone="surface" disabled={busy} onClick={onSetup}>{mail.setup === "unusable" ? "Replace sign-in file" : "Add sign-in file"}</SettingsButton>
      </Row></Rows>
    </SettingsGroup> : null}

    {mail && ready ? <SettingsGroup label="Mailboxes"
      footer="Google ends each sign-in after about a week, so expect to sign in again."
      actions={<>
        {connected ? <SettingsButton tone="surface" disabled={busy || mail.checking} onClick={() => void run(checkMail)}>{mail.checking ? "Checking…" : "Check now"}</SettingsButton> : null}
        {file}
      </>}>
      <Rows>{mail.mailboxes.map((box) => {
        const name = NAMES[box.mailbox];
        const waiting = box.sign_in_attempt_id;
        return <Row key={box.mailbox} icon="mail" title={name} detail={waiting ? "Finish signing in in the browser window that opened"
          : !box.connected ? "Not connected"
          : `${box.address} · ${box.needs_sign_in ? "sign-in ended" : box.last_success_at ? `checked ${syncedAt(box.last_success_at)}` : "not checked yet"}`}>
          {waiting ? <>
            {link?.attempt_id === waiting ? <a className="link" href={link.url} target="_blank" rel="noopener noreferrer">Open sign-in</a> : null}
            <SettingsButton tone="surface" disabled={busy} aria-label={`Cancel ${name} sign-in`} onClick={() => void run(() => cancelMailSignIn(box.mailbox, waiting))}>Cancel</SettingsButton>
          </> : <>
            {!box.connected || box.needs_sign_in ? <SettingsButton tone="surface" disabled={busy} aria-label={`${box.connected ? "Sign in again to" : "Connect"} ${name}`}
              onClick={() => void connect(box.mailbox)}>{box.connected ? "Sign in again" : "Connect"}</SettingsButton> : null}
            {box.connected ? <SettingsButton tone="surface" disabled={busy} aria-label={`Disconnect ${name}`}
              onClick={() => { setError(""); setRemove(false); setLeaving(box.mailbox); }}>Disconnect…</SettingsButton> : null}
          </>}
        </Row>;
      })}</Rows>
      {mail.mailboxes.map((box) => {
        const problem = box.sign_in_error ?? box.error;
        return problem ? <p key={box.mailbox} role="alert" className="error settings-callout">{NAMES[box.mailbox]}: {problem}</p> : null;
      })}
    </SettingsGroup> : null}

    {mail ? <SettingsGroup label="How it works">
      <Rows>
        <Row title="Only the BearPlans label" detail="In Gmail, put the label BearPlans on the email you want read. Other email is left alone, and BearPlans cannot send, change or delete any" />
        <Row title="Every morning after 7" detail="It runs the first time BearPlans is open. Email from the last 30 days counts" />
        <Row title="Read by the AI model on this Mac" detail="It can misread an email, so its suggestions wait in the Inbox. Nothing becomes a task until you add it" />
      </Rows>
    </SettingsGroup> : null}

    {visible && leaving ? <ConnectionDialog title={`Disconnect ${NAMES[leaving]}?`} busy={busy} onDismiss={() => setLeaving(null)}>
      <p className="settings-dialog-lead">BearPlans stops reading this mailbox and cancels its access with Google.</p>
      <label className="mail-remove"><input type="checkbox" checked={remove} disabled={busy} onChange={(event) => setRemove(event.currentTarget.checked)} />
        <span>Also delete its suggestions I haven’t used, and the saved email details. This can’t be undone.</span></label>
      {error ? <p role="alert" className="error settings-callout">{error}</p> : null}
      <div className="form-actions">
        <SettingsButton tone="surface" autoFocus disabled={busy} onClick={() => setLeaving(null)}>Cancel</SettingsButton>
        <button type="button" className="settings-danger" disabled={busy} onClick={() => void disconnect(leaving)}>{busy ? "Disconnecting…" : "Disconnect"}</button>
      </div>
    </ConnectionDialog> : null}
  </div>;
}
