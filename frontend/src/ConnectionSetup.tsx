import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, saveBCoursesToken, saveGoogleClient } from "./api";

export type SetupProvider = "bCourses" | "Google";

export function ConnectionDialog({ title, busy, onDismiss, children }: {
  title: string;
  busy: boolean;
  onDismiss: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const node = dialog.current!;
    const trigger = document.activeElement;
    node.showModal();
    return () => {
      node.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return <dialog ref={dialog} className="connection-dialog atelier-dialog" aria-labelledby={id} onCancel={(event) => {
    event.preventDefault();
    if (!busy) onDismiss();
  }}>
    <h3 id={id}>{title}</h3>
    {children}
  </dialog>;
}

/** Credential entry shared by the setup dialog and the inline bCourses connect form
 * (Figma 124:19453). New input lives only in this form: it is cleared on success and
 * discarded when the form closes. */
export function CredentialForm({ provider, inline = false, onCancel, onSaved, onBusy }: {
  provider: SetupProvider;
  inline?: boolean;
  onCancel?: () => void;
  onSaved: (notice?: string) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const token = provider === "bCourses";
  const errorId = useId();
  const hintId = useId();
  const field = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(false);

  useLayoutEffect(() => {
    if (error && !busy) field.current?.focus();
  }, [error, busy]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !field.current) return;
    const input = field.current;
    const file = input.files?.[0];
    if (file && (!file.name.toLowerCase().endsWith(".json") || file.size > 16 * 1024)) {
      setError(file.size > 16 * 1024 ? "Choose a Google Desktop app sign-in file of 16 KB or less." : "Choose the downloaded Google Desktop app JSON file.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    onBusy?.(true);
    setError("");
    try {
      if (token) await saveBCoursesToken(input.value);
      else if (file) await saveGoogleClient(await file.text());
      input.value = "";
      setSelected(false);
      onSaved();
    } catch (caught) {
      if (token && caught instanceof ApiError && caught.code === "bcourses_token_saved_check_unrecorded") {
        input.value = "";
        setSelected(false);
        onSaved(caught.message);
        return;
      }
      setError(caught instanceof ApiError ? caught.message : "Could not confirm the save. Check the selected input and try again.");
    } finally {
      inFlight.current = false;
      setBusy(false);
      onBusy?.(false);
    }
  }

  const describedBy = [inline ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined;
  return <form className={inline ? "settings-setup settings-setup-inline" : "settings-setup"} onSubmit={save} aria-busy={busy}>
    <label className="connection-field">
      {inline ? "Access token" : token ? "New bCourses token" : "Google Desktop app JSON file"}
      <input ref={field} type={token ? "password" : "file"} autoComplete="off" autoFocus={!inline} required
        maxLength={token ? 512 : undefined} accept={token ? undefined : ".json,application/json"}
        placeholder={inline ? "Paste the token from bCourses" : undefined}
        disabled={busy} aria-invalid={error ? true : undefined} aria-describedby={describedBy}
        onChange={(event) => {
          setSelected(token ? Boolean(event.currentTarget.value.trim()) : Boolean(event.currentTarget.files?.length));
          setError("");
        }} />
    </label>
    {inline ? <p id={hintId} className="settings-group-footer">Stored only on this laptop.</p> : null}
    {error ? <p id={errorId} className="error settings-callout" role="alert">{error}</p> : null}
    <div className="form-actions">
      <button type="submit" disabled={busy || !selected}>{busy ? (inline ? "Connecting…" : "Saving…") : inline ? "Connect" : token ? "Check and save" : "Save sign-in file"}</button>
      {onCancel ? <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button> : null}
    </div>
    {busy ? <p role="status" className="settings-group-footer">Waiting for BearPlans to confirm the save…</p> : null}
  </form>;
}

export function ConnectionSetup({ provider, onDismiss, onSaved }: {
  provider: SetupProvider;
  onDismiss: () => void;
  onSaved: (notice?: string) => void;
}) {
  const token = provider === "bCourses";
  const [busy, setBusy] = useState(false);
  return <ConnectionDialog title={token ? "Replace bCourses token" : "Set up Google sign-in file"} busy={busy} onDismiss={onDismiss}>
    <p className="settings-dialog-lead">{token
      ? "In bCourses, open Account → Settings → New access token, then paste the new token here. The saved token stays until bCourses accepts the new one."
      : "Choose the OAuth JSON file you downloaded for a Desktop app. Saving a file for a different Desktop app signs you out here. Your local tasks and history stay. Sign in again after saving."}</p>
    <CredentialForm provider={provider} onCancel={onDismiss} onSaved={onSaved} onBusy={setBusy} />
  </ConnectionDialog>;
}
