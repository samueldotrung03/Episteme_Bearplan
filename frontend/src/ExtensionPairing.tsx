import { useEffect, useState } from "react";
import {
  ApiError,
  getExtensionPairing,
  pairExtension,
  unpairExtension,
  type ExtensionPairingStatus,
} from "./api";
import { ConnectionDialog } from "./ConnectionSetup";
import { SettingsButton as TintedButton } from "./SettingsRows";
import { formatTimestamp } from "./profileForm";
import { SettingsGroup } from "./SettingsRows";

function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export function ExtensionPairing({ visible }: { visible: boolean }) {
  const [status, setStatus] = useState<ExtensionPairingStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const [busy, setBusy] = useState<"pair" | "unpair" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState<"replace" | "unpair" | null>(null);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    setLoadError("");
    getExtensionPairing(controller.signal).then((next) => {
      if (!controller.signal.aborted) setStatus(next);
    }, (caught) => {
      if (!controller.signal.aborted) setLoadError(messageOf(caught, "Could not read the extension pairing."));
    });
    return () => controller.abort();
  }, [visible, attempt]);

  useEffect(() => () => setToken(null), []);

  async function revealToken() {
    setBusy("pair");
    setError("");
    setCopied("");
    setNotice("");
    try {
      const next = await pairExtension();
      setToken(next.token);
      setStatus({ paired: true, token_hint: next.token_hint, paired_at: next.paired_at });
      setConfirm(null);
    } catch (caught) {
      setError(messageOf(caught, "Could not create a pairing token."));
    } finally {
      setBusy(null);
    }
  }

  async function copyToken() {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopied("Copied. Paste it into the BearPlans extension, then choose Done.");
    } catch {
      setCopied("Couldn't copy. Select the token and copy it.");
    }
  }

  function dismissToken() {
    setToken(null);
    setCopied("");
  }

  async function unpair() {
    setBusy("unpair");
    setError("");
    try {
      await unpairExtension();
      setToken(null);
      setCopied("");
      setStatus({ paired: false, token_hint: null, paired_at: null });
      setConfirm(null);
      setNotice("Extension unpaired. The old token stopped working.");
    } catch (caught) {
      setError(messageOf(caught, "Could not unpair the extension. The token is unchanged."));
    } finally {
      setBusy(null);
    }
  }

  const paired = Boolean(status?.paired);
  const hint = status?.token_hint ? `Token ending in ${status.token_hint}` : "Token saved on this computer";
  const when = status?.paired_at ? `Paired ${formatTimestamp(status.paired_at)}` : "";

  return <div className="profile-panel">
    <p className="profile-purpose">Pair the BearPlans browser extension on this computer. The token is shown once and is not kept in the page.</p>
    {notice ? <p role="status" className="profile-hint">{notice}</p> : null}
    {error ? <p role="alert" className="profile-field-error">{error}</p> : null}
    {loadError ? <div className="profile-callout profile-callout-error">
      <p role="alert">{loadError}</p>
      <div className="profile-actions"><TintedButton tone="surface" onClick={() => setAttempt((value) => value + 1)}>Retry</TintedButton></div>
    </div> : null}
    {status === null && !loadError ? <p role="status">Checking pairing…</p> : null}
    {status && !paired && !token ? <div className="profile-card">
      <h4>Not paired</h4>
      <p>Pair the extension to fill job applications from your profile. Nothing is sent off this computer.</p>
      <div className="profile-actions">
        <TintedButton tone="accent" disabled={busy !== null} onClick={() => void revealToken()}>{busy === "pair" ? "Pairing…" : "Pair extension"}</TintedButton>
      </div>
    </div> : null}
    {token ? <div className="profile-token" role="status" aria-label="Pairing token">
      <h4>Pairing token</h4>
      <p>Open the BearPlans extension and paste this token. It is shown only once.</p>
      <p className="profile-token-value" tabIndex={0}>{token}</p>
      <div className="profile-actions">
        <TintedButton tone="accent" onClick={() => void copyToken()}>Copy token</TintedButton>
        <TintedButton tone="surface" onClick={dismissToken}>Done</TintedButton>
      </div>
      {copied ? <p role="status">{copied}</p> : null}
    </div> : null}
    {status && paired ? <SettingsGroup label="This computer" footer={when || undefined}>
      <div className="profile-card">
        <h4>Paired</h4>
        <p>{hint}{when ? ` · ${when}` : ""}</p>
        <div className="profile-actions">
          <TintedButton tone="surface" disabled={busy !== null} onClick={() => { setError(""); setConfirm("replace"); }}>Replace token</TintedButton>
        </div>
      </div>
    </SettingsGroup> : null}
    {status && paired ? <SettingsGroup>
      <ul className="settings-rows">
        <li>
          <button type="button" className="settings-row settings-row-danger" disabled={busy !== null} onClick={() => { setError(""); setConfirm("unpair"); }}>Unpair extension…</button>
        </li>
      </ul>
    </SettingsGroup> : null}
    {confirm === "replace" ? <ConnectionDialog title="Replace the extension token?" busy={busy === "pair"} onDismiss={() => { if (busy === null) setConfirm(null); }}>
      <p className="settings-dialog-lead">The current token stops working immediately. The new token is shown once. Open the BearPlans extension and paste it.</p>
      <div className="form-actions">
        <TintedButton tone="surface" autoFocus disabled={busy !== null} onClick={() => setConfirm(null)}>Cancel</TintedButton>
        <TintedButton tone="accent" disabled={busy !== null} onClick={() => void revealToken()}>{busy === "pair" ? "Replacing…" : "Replace token"}</TintedButton>
      </div>
    </ConnectionDialog> : null}
    {confirm === "unpair" ? <ConnectionDialog title="Unpair the extension?" busy={busy === "unpair"} onDismiss={() => { if (busy === null) setConfirm(null); }}>
      <p className="settings-dialog-lead">The current token stops working immediately. Pair again later to create a new one.</p>
      {error ? <p role="alert" className="error settings-callout">{error}</p> : null}
      <div className="form-actions">
        <TintedButton tone="surface" autoFocus disabled={busy !== null} onClick={() => setConfirm(null)}>Cancel</TintedButton>
        <button type="button" className="settings-danger" disabled={busy !== null} onClick={() => void unpair()}>{busy === "unpair" ? "Unpairing…" : "Unpair"}</button>
      </div>
    </ConnectionDialog> : null}
  </div>;
}
