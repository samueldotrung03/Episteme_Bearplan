import { useEffect, useRef, useState } from "react";
import { ApiError, checkBCoursesToken, removeBCoursesToken, type ConnectionsState } from "./api";
import { ConnectionDialog, CredentialForm, type SetupProvider } from "./ConnectionSetup";
import { Row, Rows, SettingsGroup, syncedAt } from "./SettingsRows";
import { SettingsButton as TintedButton } from "./SettingsRows";

const errorText = (error: unknown, fallback: string) => error instanceof ApiError ? error.message : fallback;

/** The bCourses settings pane (Figma S10c 124:19453 not connected, 124:20226 connected and
 * S12 126:21542 Disconnect). Credentials are write-only: the pane never reads back, reveals
 * or partially displays a stored token, and never names an account it cannot verify. */
export function BCoursesConnection({ visible, credentials, credentialError, onCredentials, beginCredentialWrite, onSetup, onSaved, onTokenRemoved, onRetry, coursePanelRef, children }: {
  visible: boolean;
  credentials: ConnectionsState | null;
  credentialError: string;
  onCredentials: (next: ConnectionsState) => void;
  /** Stops an in-flight status read from overwriting the write that is about to start. */
  beginCredentialWrite: (pending: boolean) => void;
  onSetup: (provider: SetupProvider) => void;
  onSaved: (notice?: string) => void;
  onTokenRemoved: () => void;
  onRetry: () => void;
  coursePanelRef?: React.Ref<HTMLDivElement>;
  children?: React.ReactNode;
}) {
  const [tokenAction, setTokenAction] = useState<"check" | "remove" | null>(null);
  const [tokenError, setTokenError] = useState("");
  const [removeError, setRemoveError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removed, setRemoved] = useState(false);
  const tokenPending = useRef(false);
  const replaceToken = useRef<HTMLButtonElement>(null);
  const tokenField = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!visible) {
      setConfirmRemove(false);
      setRemoved(false);
      setTokenError("");
    }
  }, [visible]);

  useEffect(() => {
    if (removed) tokenField.current?.querySelector("input")?.focus();
  }, [removed]);

  function dismissRemoval() {
    setConfirmRemove(false);
    if (removeError) onRetry();
    setRemoveError("");
  }

  async function runToken(nextAction: "check" | "remove") {
    if (tokenPending.current) return;
    tokenPending.current = true;
    beginCredentialWrite(true);
    setTokenAction(nextAction);
    setTokenError("");
    setRemoveError("");
    setRemoved(false);
    try {
      const next = await (nextAction === "check" ? checkBCoursesToken() : removeBCoursesToken());
      onCredentials(next);
      if (nextAction === "remove") {
        setConfirmRemove(false);
        setRemoved(!next.bcourses.set);
        onTokenRemoved();
      }
    } catch (error) {
      if (nextAction === "check") {
        setTokenError(`Check could not be confirmed. ${errorText(error, "Try checking again.")}`);
      } else {
        setRemoveError(`Disconnect could not be confirmed. ${errorText(error, "Retry or choose Cancel to refresh the status.")}`);
      }
    } finally {
      tokenPending.current = false;
      beginCredentialWrite(false);
      setTokenAction(null);
    }
  }

  const token = credentials?.bcourses;
  const accountTitle = token?.check_ok === false ? "bCourses refused the saved token" : token?.check_ok ? "Connected to bCourses" : "Token saved";
  const accountDetail = token?.checked_at
    ? `${token.check_ok ? "Last check accepted" : "Last check rejected"} · ${syncedAt(token.checked_at)}`
    : "Stored only on this laptop";

  return <>
    {credentialError ? <div className="settings-feedback">
      <p role="alert" className="error settings-callout">Could not refresh setup status. {credentialError}</p>
      <TintedButton tone="surface" onClick={onRetry}>Retry connection status</TintedButton>
    </div> : null}
    {!token && !credentialError ? <p role="status" className="settings-group-footer">Checking setup…</p> : null}
    {removed && !token?.set ? <p role="status" className="settings-note">bCourses disconnected. Its token was removed from BearPlans.</p> : null}

    {token && !token.set ? <>
      <SettingsGroup label="Connect with an access token">
        <Rows>
          <Row title="1. Open your bCourses settings" detail="bcourses.berkeley.edu › Account › Settings">
            <TintedButton tone="surface" asChild><a className="settings-action-link" href="https://bcourses.berkeley.edu/profile/settings" target="_blank" rel="noopener noreferrer">Open bCourses</a></TintedButton>
          </Row>
          <Row title="2. Under Approved integrations, choose New access token" />
          <Row title="3. Name it BearPlans, generate it, and copy the token" />
        </Rows>
      </SettingsGroup>
      <div ref={tokenField}><CredentialForm provider="bCourses" inline onSaved={onSaved} /></div>
    </> : null}

    {token?.set ? <>
      <SettingsGroup label="Account" actions={<>
        <button type="button" className="link" disabled={Boolean(tokenAction || credentialError)}
          onClick={() => void runToken("check")}>{tokenAction === "check" ? "Checking…" : "Check saved token"}</button>
        {tokenAction === "check" ? <p role="status" className="settings-group-footer">Checking saved token…</p> : null}
      </>}>
        <Rows>
          <Row icon="book" title={accountTitle} detail={accountDetail}>
            <TintedButton tone="surface" ref={replaceToken} disabled={Boolean(tokenAction)}
              onClick={() => { setTokenError(""); setRemoved(false); onSetup("bCourses"); }}>Replace token</TintedButton>
          </Row>
        </Rows>
        {token.check_ok === false && token.check_message ? <p role="alert" className="error settings-callout">{token.check_message}</p> : null}
        {tokenError ? <p role="alert" className="error settings-callout">{tokenError}</p> : null}
      </SettingsGroup>
      <div ref={coursePanelRef} className="settings-course-panel" />
      {children}
      <SettingsGroup>
        <Rows>
          <li className="settings-row-item">
            <button type="button" className="settings-row settings-row-danger" disabled={Boolean(tokenAction || credentialError)}
              onClick={() => setConfirmRemove(true)}>Disconnect bCourses…</button>
          </li>
        </Rows>
      </SettingsGroup>
    </> : null}

    {visible && confirmRemove ? <ConnectionDialog title="Disconnect bCourses?" busy={tokenAction === "remove"} onDismiss={dismissRemoval}>
      <p className="settings-dialog-lead">BearPlans stops refreshing your courses and forgets the token.</p>
      <div className="settings-consequence">
        <p>Course selections, cached assignments and the tasks you added stay as your own. bCourses stops updating them.</p>
        <p>To revoke the token in bCourses, use your bCourses account settings.</p>
      </div>
      {removeError ? <p role="alert" className="error settings-callout">{removeError}</p> : null}
      <div className="form-actions">
        <TintedButton tone="surface" autoFocus disabled={tokenAction === "remove"} onClick={dismissRemoval}>Cancel</TintedButton>
        <button type="button" className="settings-danger" disabled={tokenAction === "remove"} onClick={() => void runToken("remove")}>
          {tokenAction === "remove" ? "Disconnecting…" : "Disconnect"}</button>
      </div>
      {tokenAction === "remove" ? <p role="status" className="settings-group-footer">Removing saved token…</p> : null}
    </ConnectionDialog> : null}
  </>;
}
