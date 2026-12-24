import { useEffect, useRef, useState } from "react";
import { ApiError, connectAi, disconnectAi, getAiConnection, type AiConnection } from "./api";
import { ConnectionDialog } from "./ConnectionSetup";
import { Row, Rows, SettingsButton, SettingsGroup } from "./SettingsRows";

const messageOf = (error: unknown, fallback: string) => error instanceof ApiError ? error.message : fallback;

export function aiStatusLine(state: AiConnection | null, error: string) {
  if (!state) return error ? "Status unavailable" : "Checking…";
  return state.connected ? "Connected" : "Not connected";
}

/** One argument for the Mac's shell, safe for spaces and quotes in a folder name. */
const quoted = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;
export function setupCommands({ command, args }: AiConnection) {
  const run = [command ?? "", ...args].map(quoted).join(" ");
  return { claude: `${run} --add-to-claude`, chatgpt: `codex mcp add bearplans -- ${run}` };
}

const APPS = [["claude", "Claude"], ["chatgpt", "ChatGPT"]] as const;

export function AiConnectionPane({ visible, headingRef }: { visible: boolean; headingRef: React.Ref<HTMLHeadingElement> }) {
  const [state, setState] = useState<AiConnection | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState<{ app: string; text: string } | null>(null);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    setLoadError("");
    getAiConnection(controller.signal).then((next) => { if (!controller.signal.aborted) setState(next); },
      (caught) => { if (!controller.signal.aborted) setLoadError(messageOf(caught, "Could not read the connection.")); });
    return () => controller.abort();
  }, [visible, attempt]);

  // Connect and Disconnect replace the button that was pressed, so the keyboard moves to the new one.
  const row = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current || busy || confirm) return;
    refocus.current = false;
    row.current?.querySelector("button")?.focus({ preventScroll: true });
  });
  async function change(work: () => Promise<AiConnection>, fallback: string) {
    setBusy(true); setError(""); setCopied(null);
    try { setState(await work()); setConfirm(false); refocus.current = true; } catch (caught) { setError(messageOf(caught, fallback)); } finally { setBusy(false); }
  }
  const connect = () => change(connectAi, "Could not connect. Try again.");
  const disconnect = () => change(async () => {
    await disconnectAi();
    return { connected: false, connected_at: null, command: null, args: [] };
  }, "Could not disconnect. ChatGPT and Claude can still send lists.");
  async function copy(app: string, name: string, text: string) {
    try { await navigator.clipboard.writeText(text); setCopied({ app, text: `Copied. Paste it into Terminal and press Return, then quit ${name} completely and reopen it.` }); }
    catch { setCopied({ app, text: "Couldn't copy. Select the command and copy it." }); }
  }

  const commands = state?.connected ? setupCommands(state) : null;
  return <div className="settings-pane-body">
    <h3 className="settings-pane-title" ref={headingRef} tabIndex={-1}>ChatGPT and Claude</h3>
    {loadError ? <div className="settings-feedback">
      <p role="alert" className="error settings-callout">{loadError}</p>
      <SettingsButton tone="surface" onClick={() => setAttempt((value) => value + 1)}>Retry</SettingsButton>
    </div> : null}
    {error && !confirm ? <p role="alert" className="error settings-callout">{error}</p> : null}
    {!state && !loadError ? <p role="status" className="muted">Checking…</p> : null}
    {state ? <div ref={row}><SettingsGroup footer="Lists wait in your Inbox until you press Add. ChatGPT and Claude can see your project names, but not your tasks, notes, email or calendar.">
      <Rows>
        <Row icon="link" title={state.connected ? "Connected" : "Not connected"}>
          {state.connected
            ? <SettingsButton tone="surface" disabled={busy} onClick={() => { setError(""); setConfirm(true); }}>Disconnect…</SettingsButton>
            : <SettingsButton tone="accent" disabled={busy} onClick={() => void connect()}>{busy ? "Connecting…" : "Connect"}</SettingsButton>}
        </Row>
      </Rows>
    </SettingsGroup></div> : null}
    {commands ? <SettingsGroup label="Set up each app once" footer="BearPlans must be open when you send a list. No codex command? In ChatGPT's Settings, under MCP servers, add what follows the two dashes.">
      <Rows label="Setup commands">
        {APPS.map(([app, name]) => <li key={app} className="settings-row ai-setup">
          <span className="settings-row-text">
            <span className="settings-row-title">{name}</span>{" "}
            <code className="ai-command" tabIndex={0} aria-label={`${name} setup command`}>{commands[app]}</code>
            <span role="status" className="settings-row-detail">{copied?.app === app ? copied.text : ""}</span>
          </span>
          <span className="settings-row-accessory"><SettingsButton tone="surface" aria-label={`Copy the ${name} command`} onClick={() => void copy(app, name, commands[app])}>Copy</SettingsButton></span>
        </li>)}
      </Rows>
    </SettingsGroup> : null}
    {confirm ? <ConnectionDialog title="Disconnect ChatGPT and Claude?" busy={busy} onDismiss={() => { if (!busy) setConfirm(false); }}>
      <p className="settings-dialog-lead">They stop sending lists right away. Lists already in your Inbox stay.</p>
      {error ? <p role="alert" className="error settings-callout">{error}</p> : null}
      <div className="form-actions">
        <SettingsButton tone="surface" autoFocus disabled={busy} onClick={() => setConfirm(false)}>Cancel</SettingsButton>
        <button type="button" className="settings-danger" disabled={busy} onClick={() => void disconnect()}>{busy ? "Disconnecting…" : "Disconnect"}</button>
      </div>
    </ConnectionDialog> : null}
  </div>;
}
