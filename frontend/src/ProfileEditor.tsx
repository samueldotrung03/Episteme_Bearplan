import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, getProfile, saveProfile, type EducationEntry, type ExperienceEntry, type Profile } from "./api";
import { ConnectionDialog } from "./ConnectionSetup";
import { SettingsButton as TintedButton } from "./SettingsRows";
import { allowProfileLeave, cancelProfileLeave, onProfileLeaveRequest, setProfileDirty } from "./profileLeave";
import {
  RESUME_TEXT_MAX_LENGTH,
  emptyEducation,
  emptyExperience,
  fieldKey,
  formatTimestamp,
  normalizeProfile,
  profileFieldId,
  profileSaveBody,
  profilesEqual,
  rebaseProfile,
  type ProfileFieldConflict,
} from "./profileForm";
import { SettingsGroup } from "./SettingsRows";

function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export function ProfileEditor({ visible, onDirtyChange }: {
  visible: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const formId = useId();
  const [saved, setSaved] = useState<Profile | null>(null);
  const [base, setBase] = useState<Profile | null>(null);
  const [draft, setDraft] = useState<Profile | null>(null);
  const [conflicts, setConflicts] = useState<ProfileFieldConflict[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [conflict, setConflict] = useState("");
  const [formError, setFormError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [leaveOpen, setLeaveOpen] = useState(false);
  const savingRef = useRef(false);
  const conflictRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef(draft);
  const baseRef = useRef(base);
  const conflictsRef = useRef(conflicts);
  const loadedAttempt = useRef<number | null>(null);
  const onDirty = useRef(onDirtyChange);
  draftRef.current = draft;
  baseRef.current = base;
  conflictsRef.current = conflicts;
  onDirty.current = onDirtyChange;

  useEffect(() => onProfileLeaveRequest(() => setLeaveOpen(true)), []);

  useEffect(() => {
    if (!visible) return;
    if (loadedAttempt.current === attempt && draftRef.current) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    getProfile(controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      const profile = normalizeProfile(next);
      loadedAttempt.current = attempt;
      setSaved(profile);
      setBase(profile);
      baseRef.current = profile;
      setDraft(profile);
      draftRef.current = profile;
      setConflicts([]);
      conflictsRef.current = [];
    }, (error) => {
      if (!controller.signal.aborted) setLoadError(messageOf(error, "Could not load your profile."));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [visible, attempt]);

  const dirty = Boolean(saved && draft && !profilesEqual(saved, draft));

  useEffect(() => {
    setProfileDirty(dirty);
    onDirty.current?.(dirty);
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => () => setProfileDirty(false), []);

  useEffect(() => {
    if (conflict) conflictRef.current?.focus();
  }, [conflict]);

  function update(patch: Partial<Profile>) {
    setDraft((current) => current ? { ...current, ...patch } : current);
    setStatus("");
  }

  function stay() {
    cancelProfileLeave();
    setLeaveOpen(false);
  }

  function discardAndLeave() {
    if (saved) setDraft(saved);
    setErrors({});
    setConflict("");
    setFormError("");
    setStatus("");
    setLeaveOpen(false);
    setProfileDirty(false);
    allowProfileLeave();
  }

  async function reloadSaved() {
    setLoading(true);
    setFormError("");
    try {
      const profile = normalizeProfile(await getProfile());
      setSaved(profile);
      setBase(profile);
      baseRef.current = profile;
      setDraft(profile);
      draftRef.current = profile;
      setConflicts([]);
      conflictsRef.current = [];
      setConflict("");
      setErrors({});
      setStatus("Reloaded the saved profile. Your unsaved edits were discarded.");
    } catch (error) {
      setFormError(messageOf(error, "Could not reload the saved profile. Your edits are still here."));
    } finally {
      setLoading(false);
    }
  }

  function remember(profile: Profile) {
    draftRef.current = profile;
    setDraft(profile);
  }

  function chooseConflict(item: ProfileFieldConflict, which: "mine" | "saved") {
    const value = which === "mine" ? item.mineValue : item.savedValue;
    const nextDraft = draftRef.current ? { ...draftRef.current, [item.key]: value } : null;
    if (nextDraft) remember(nextDraft);
    const next = conflictsRef.current.filter((entry) => entry.key !== item.key);
    conflictsRef.current = next;
    setConflicts(next);
    setFormError("");
    setStatus("");
    setConflict(next.length
      ? "Some fields were changed here and in the saved profile. Choose which value to keep. Nothing was saved yet."
      : "Your choices are in the form. Save profile to keep them.");
  }

  async function readServerProfile(caught: ApiError): Promise<Profile | null> {
    if (caught.profile) return normalizeProfile(caught.profile);
    try {
      return normalizeProfile(await getProfile());
    } catch {
      return null;
    }
  }

  async function commit(snapshot: ReturnType<typeof profileSaveBody>, source: Profile, allowRetry: boolean): Promise<void> {
    try {
      const next = normalizeProfile(await saveProfile(snapshot));
      setSaved(next);
      setBase(next);
      baseRef.current = next;
      setConflicts([]);
      conflictsRef.current = [];
      setConflict("");
      setDraft((current) => {
        if (!current) {
          draftRef.current = next;
          return next;
        }
        const same = JSON.stringify(profileSaveBody(current)) === JSON.stringify(snapshot);
        const resolved = same ? next : { ...current, revision: next.revision, updated_at: next.updated_at };
        draftRef.current = resolved;
        return resolved;
      });
      setStatus("Profile saved.");
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 409 && caught.code === "revision_conflict")) throw caught;
      const server = await readServerProfile(caught);
      if (!server) {
        setConflict("This profile was saved again on this computer after you started editing. Your edits are still here. The latest profile could not be read. Reload the saved profile, then save again.");
        return;
      }
      const origin = baseRef.current ?? source;
      const { merged, conflicts: found } = rebaseProfile(origin, source, server);
      remember(merged);
      setSaved(server);
      setBase(server);
      baseRef.current = server;
      if (found.length > 0) {
        conflictsRef.current = found;
        setConflicts(found);
        setConflict("Some fields were changed here and in the saved profile. Choose which value to keep. Nothing was saved yet.");
        return;
      }
      setConflicts([]);
      conflictsRef.current = [];
      if (allowRetry) {
        await commit(profileSaveBody(merged), merged, false);
        return;
      }
      setConflict("Your edits were combined with the saved profile. Save again to keep both.");
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || savingRef.current) return;
    if (conflictsRef.current.length > 0) {
      setFormError("Choose which value to keep for each field that changed in both places. Nothing was saved.");
      conflictRef.current?.focus();
      return;
    }
    if (draft.resume_text.length > RESUME_TEXT_MAX_LENGTH) {
      const text = `Resume text is limited to ${RESUME_TEXT_MAX_LENGTH.toLocaleString()} characters.`;
      setErrors({ resume_text: text });
      setFormError(text);
      document.getElementById(profileFieldId("resume_text"))?.focus();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setStatus("");
    setConflict("");
    setFormError("");
    setErrors({});
    const source = draft;
    try {
      await commit(profileSaveBody(source), source, true);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) {
        const key = fieldKey(caught.field);
        if (key) {
          setErrors({ [key]: caught.message });
          setFormError(caught.message);
          document.getElementById(profileFieldId(key))?.focus();
        } else setFormError(caught.message);
        return;
      }
      setFormError(messageOf(caught, "Could not save the profile. Your edits are still here."));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (!draft) {
    return <div className="profile-panel">
      {loading ? <p role="status">Loading profile…</p> : null}
      {loadError ? <div className="profile-callout profile-callout-error">
        <p role="alert">{loadError}</p>
        <div className="profile-actions"><TintedButton tone="surface" onClick={() => setAttempt((value) => value + 1)}>Retry</TintedButton></div>
      </div> : null}
    </div>;
  }

  return <>
    <form className="profile-form" id={formId} onSubmit={(event) => void save(event)} noValidate aria-busy={saving || undefined}>
      {draft.updated_at ? <p className="profile-hint">Last saved {formatTimestamp(draft.updated_at)}.</p> : null}
      {status ? <p role="status" className="profile-hint">{status}</p> : null}
      {formError ? <p id="profile-error-summary" role="alert" tabIndex={-1} className="profile-field-error">{formError}</p> : null}
      {conflict ? <div ref={conflictRef} tabIndex={-1} className="profile-callout profile-callout-error" role="alert">
        <p>{conflict}</p>
        {conflicts.map((item) => <div key={item.key} className="profile-conflict">
          <p>{item.label} was changed here and in the saved profile.</p>
          <p>Your edit: {item.mineText}</p>
          <p>Saved value: {item.savedText}</p>
          <div className="profile-actions">
            <TintedButton tone="surface" onClick={() => chooseConflict(item, "mine")}>Keep my {item.label}</TintedButton>
            <TintedButton tone="surface" onClick={() => chooseConflict(item, "saved")}>Use the saved {item.label}</TintedButton>
          </div>
        </div>)}
        <div className="profile-actions">
          <TintedButton tone="surface" onClick={() => void reloadSaved()}>Discard edits and reload</TintedButton>
        </div>
      </div> : null}

      <SettingsGroup label="Basics">
        <div className="profile-card"><div className="profile-grid">
          <TextField name="full_name" label="Full name" autoComplete="name" value={draft.full_name} error={errors.full_name} onChange={(value) => update({ full_name: value })} />
          <TextField name="preferred_name" label="Preferred name" autoComplete="nickname" value={draft.preferred_name} error={errors.preferred_name} onChange={(value) => update({ preferred_name: value })} />
          <TextField name="first_name" label="First name" autoComplete="given-name" value={draft.first_name} error={errors.first_name} onChange={(value) => update({ first_name: value })} />
          <TextField name="last_name" label="Last name" autoComplete="family-name" value={draft.last_name} error={errors.last_name} onChange={(value) => update({ last_name: value })} />
          <TextField name="pronouns" label="Pronouns" value={draft.pronouns} error={errors.pronouns} onChange={(value) => update({ pronouns: value })} />
        </div></div>
      </SettingsGroup>

      <SettingsGroup label="Contact & links">
        <div className="profile-card">
          <div className="profile-grid">
            <TextField name="email" label="Email" type="email" autoComplete="email" value={draft.email} error={errors.email} onChange={(value) => update({ email: value })} />
            <TextField name="phone" label="Phone" type="tel" autoComplete="tel" value={draft.phone} error={errors.phone} onChange={(value) => update({ phone: value })} />
            <TextField name="address_line" label="Address" autoComplete="street-address" value={draft.address_line} error={errors.address_line} onChange={(value) => update({ address_line: value })} span />
            <TextField name="city" label="City" autoComplete="address-level2" value={draft.city} error={errors.city} onChange={(value) => update({ city: value })} />
            <TextField name="region" label="Region" autoComplete="address-level1" value={draft.region} error={errors.region} onChange={(value) => update({ region: value })} />
            <TextField name="postal_code" label="Postal code" autoComplete="postal-code" value={draft.postal_code} error={errors.postal_code} onChange={(value) => update({ postal_code: value })} />
            <TextField name="country" label="Country" autoComplete="country-name" value={draft.country} error={errors.country} onChange={(value) => update({ country: value })} />
            <TextField name="linkedin_url" label="LinkedIn URL" type="url" autoComplete="url" value={draft.linkedin_url} error={errors.linkedin_url} onChange={(value) => update({ linkedin_url: value })} />
            <TextField name="github_url" label="GitHub URL" type="url" autoComplete="url" value={draft.github_url} error={errors.github_url} onChange={(value) => update({ github_url: value })} />
            <TextField name="portfolio_url" label="Portfolio URL" type="url" autoComplete="url" value={draft.portfolio_url} error={errors.portfolio_url} onChange={(value) => update({ portfolio_url: value })} />
          </div>
          <StringList label="Other links" addLabel="Add a link" itemLabel="Link" values={draft.other_urls} errorPrefix="other_urls" errors={errors}
            onChange={(other_urls) => update({ other_urls })} />
        </div>
      </SettingsGroup>

      <SettingsGroup label="Work eligibility" footer="Sponsorship and relocation stay unset until you choose Yes or No.">
        <div className="profile-card">
          <div className="profile-grid">
            <TextField name="work_authorization" label="Work authorization" value={draft.work_authorization} error={errors.work_authorization}
              hint="For example, US citizen" onChange={(value) => update({ work_authorization: value })} span />
            <TextField name="earliest_start_date" label="Earliest start date" type="date" value={draft.earliest_start_date} error={errors.earliest_start_date}
              onChange={(value) => update({ earliest_start_date: value })} />
          </div>
          <ChoiceField name="requires_sponsorship" legend="Requires sponsorship" value={draft.requires_sponsorship} error={errors.requires_sponsorship}
            onChange={(value) => update({ requires_sponsorship: value })} />
          <ChoiceField name="willing_to_relocate" legend="Willing to relocate" value={draft.willing_to_relocate} error={errors.willing_to_relocate}
            onChange={(value) => update({ willing_to_relocate: value })} />
        </div>
      </SettingsGroup>

      <SettingsGroup label="Education" footer="Add each school you want the extension to use. Dates are stored as you type them.">
        <div className="profile-card">
          {draft.education.length === 0 ? <p className="profile-hint">No education yet.</p> : null}
          {draft.education.map((row, index) => <EducationRow key={index} index={index} row={row} errors={errors}
            onChange={(next) => update({ education: draft.education.map((item, itemIndex) => itemIndex === index ? next : item) })}
            onRemove={() => update({ education: draft.education.filter((_, itemIndex) => itemIndex !== index) })} />)}
          <div className="profile-actions">
            <TintedButton tone="surface" onClick={() => update({ education: [...draft.education, emptyEducation()] })}>Add education</TintedButton>
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup label="Experience" footer="Add each role you want the extension to use. An end date can be Present.">
        <div className="profile-card">
          {draft.experience.length === 0 ? <p className="profile-hint">No experience yet.</p> : null}
          {draft.experience.map((row, index) => <ExperienceRow key={index} index={index} row={row} errors={errors}
            onChange={(next) => update({ experience: draft.experience.map((item, itemIndex) => itemIndex === index ? next : item) })}
            onRemove={() => update({ experience: draft.experience.filter((_, itemIndex) => itemIndex !== index) })} />)}
          <div className="profile-actions">
            <TintedButton tone="surface" onClick={() => update({ experience: [...draft.experience, emptyExperience()] })}>Add experience</TintedButton>
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup label="Skills">
        <div className="profile-card">
          <StringList label="Skills" hideLabel addLabel="Add a skill" itemLabel="Skill" values={draft.skills} errorPrefix="skills" errors={errors}
            onChange={(skills) => update({ skills })} />
        </div>
      </SettingsGroup>

      <SettingsGroup label="Resume text" footer="Plain text the extension can draw on. It stays on this computer.">
        <div className="profile-card">
          <TextField name="resume_text" label="Resume text" hideLabel multiline value={draft.resume_text} error={errors.resume_text}
            maxLength={RESUME_TEXT_MAX_LENGTH} onChange={(value) => update({ resume_text: value })} span />
        </div>
      </SettingsGroup>

      <div className="profile-savebar">
        {dirty ? <span className="profile-unsaved">Unsaved changes</span> : null}
        <TintedButton tone="accent" type="submit" disabled={saving}>{saving ? "Saving…" : "Save profile"}</TintedButton>
      </div>
    </form>
    {leaveOpen ? <ConnectionDialog title="Leave without saving?" busy={false} onDismiss={stay}>
      <p className="settings-dialog-lead">Your profile edits stay only on this page until you save them.</p>
      <div className="form-actions">
        <TintedButton tone="surface" autoFocus onClick={stay}>Stay</TintedButton>
        <button type="button" className="settings-danger" onClick={discardAndLeave}>Leave without saving</button>
      </div>
    </ConnectionDialog> : null}
  </>;
}

function TextField({ name, label, hideLabel, value, onChange, error, type = "text", autoComplete, hint, span, maxLength, multiline }: {
  /** Keep the label for assistive tech when the group heading already says it. */
  hideLabel?: boolean;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  type?: string;
  autoComplete?: string;
  hint?: string;
  span?: boolean;
  maxLength?: number;
  multiline?: boolean;
}) {
  const id = profileFieldId(name);
  const errorId = error ? `${id}-error` : undefined;
  const hintId = hint || maxLength ? `${id}-hint` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return <div className={span || multiline ? "profile-field profile-field-span" : "profile-field"}>
    <label htmlFor={id} className={hideLabel ? "visually-hidden" : undefined}>{label}</label>
    {multiline
      ? <textarea id={id} className={name === "resume_text" ? "profile-resume" : undefined} value={value} maxLength={maxLength}
        aria-invalid={error ? true : undefined} aria-describedby={describedBy} onChange={(event) => onChange(event.target.value)} />
      : <input id={id} type={type} value={value} autoComplete={autoComplete} maxLength={maxLength}
        aria-invalid={error ? true : undefined} aria-describedby={describedBy} onChange={(event) => onChange(event.target.value)} />}
    {hint || maxLength ? <p id={hintId} className="profile-hint">{hint}{maxLength ? <span className="profile-count">{hint ? " " : ""}{value.length.toLocaleString()} / {maxLength.toLocaleString()}</span> : null}</p> : null}
    {error ? <p id={errorId} className="profile-field-error">{error}</p> : null}
  </div>;
}

function ChoiceField({ name, legend, value, onChange, error }: {
  name: string;
  legend: string;
  value: boolean | null;
  onChange: (value: boolean | null) => void;
  error?: string;
}) {
  const id = profileFieldId(name);
  const errorId = error ? `${id}-error` : undefined;
  const options: { label: string; value: boolean | null }[] = [
    { label: "Not set", value: null },
    { label: "Yes", value: true },
    { label: "No", value: false },
  ];
  return <fieldset className="profile-choices" aria-describedby={errorId} aria-invalid={error ? true : undefined}>
    <legend className="profile-legend" id={id}>{legend}</legend>
    {options.map((option) => <label key={option.label} className="profile-choice">
      <input type="radio" name={name} value={option.label} checked={value === option.value} onChange={() => onChange(option.value)} />
      {option.label}
    </label>)}
    {error ? <p id={errorId} className="profile-field-error profile-field-span">{error}</p> : null}
  </fieldset>;
}

function StringList({ label, hideLabel, addLabel, itemLabel, values, onChange, errorPrefix, errors }: {
  label: string;
  hideLabel?: boolean;
  addLabel: string;
  itemLabel: string;
  values: string[];
  onChange: (values: string[]) => void;
  errorPrefix: string;
  errors: Record<string, string>;
}) {
  const listError = errors[errorPrefix];
  return <div className="profile-field">
    <span className={hideLabel ? "profile-legend visually-hidden" : "profile-legend"} id={profileFieldId(errorPrefix)}>{label}</span>
    {values.length === 0 ? <p className="profile-hint">None yet.</p> : null}
    {values.map((value, index) => {
      const key = `${errorPrefix}.${index}`;
      return <div key={index} className="profile-field">
        <TextField name={key} label={`${itemLabel} ${index + 1}`} value={value} error={errors[key]}
          onChange={(next) => onChange(values.map((item, itemIndex) => itemIndex === index ? next : item))} />
        <button type="button" className="link" onClick={() => onChange(values.filter((_, itemIndex) => itemIndex !== index))}>Remove {itemLabel.toLowerCase()} {index + 1}</button>
      </div>;
    })}
    {listError ? <p className="profile-field-error">{listError}</p> : null}
    <div className="profile-actions">
      <TintedButton tone="surface" onClick={() => onChange([...values, ""])}>{addLabel}</TintedButton>
    </div>
  </div>;
}

function RowFrame({ title, onRemove, removeLabel, children }: { title: string; onRemove: () => void; removeLabel: string; children: ReactNode }) {
  return <div className="profile-repeat">
    <div className="profile-repeat-head">
      <h5>{title}</h5>
      <button type="button" className="link" onClick={onRemove}>{removeLabel}</button>
    </div>
    <div className="profile-grid">{children}</div>
  </div>;
}

function EducationRow({ index, row, errors, onChange, onRemove }: {
  index: number;
  row: EducationEntry;
  errors: Record<string, string>;
  onChange: (row: EducationEntry) => void;
  onRemove: () => void;
}) {
  const prefix = `education.${index}`;
  const set = (key: keyof EducationEntry) => (value: string) => onChange({ ...row, [key]: value });
  return <RowFrame title={`Education ${index + 1}`} onRemove={onRemove} removeLabel={`Remove education ${index + 1}`}>
    <TextField name={`${prefix}.school`} label="School" value={row.school} error={errors[`${prefix}.school`]} onChange={set("school")} />
    <TextField name={`${prefix}.degree`} label="Degree" value={row.degree} error={errors[`${prefix}.degree`]} onChange={set("degree")} />
    <TextField name={`${prefix}.major`} label="Major" value={row.major} error={errors[`${prefix}.major`]} onChange={set("major")} />
    <TextField name={`${prefix}.gpa`} label="GPA" value={row.gpa} error={errors[`${prefix}.gpa`]} onChange={set("gpa")} />
    <TextField name={`${prefix}.start_date`} label="Start date" value={row.start_date} error={errors[`${prefix}.start_date`]} onChange={set("start_date")} />
    <TextField name={`${prefix}.end_date`} label="End date" value={row.end_date} error={errors[`${prefix}.end_date`]} onChange={set("end_date")} />
  </RowFrame>;
}

function ExperienceRow({ index, row, errors, onChange, onRemove }: {
  index: number;
  row: ExperienceEntry;
  errors: Record<string, string>;
  onChange: (row: ExperienceEntry) => void;
  onRemove: () => void;
}) {
  const prefix = `experience.${index}`;
  const set = (key: keyof ExperienceEntry) => (value: string) => onChange({ ...row, [key]: value });
  return <RowFrame title={`Experience ${index + 1}`} onRemove={onRemove} removeLabel={`Remove experience ${index + 1}`}>
    <TextField name={`${prefix}.company`} label="Company" value={row.company} error={errors[`${prefix}.company`]} onChange={set("company")} />
    <TextField name={`${prefix}.title`} label="Title" value={row.title} error={errors[`${prefix}.title`]} onChange={set("title")} />
    <TextField name={`${prefix}.location`} label="Location" value={row.location} error={errors[`${prefix}.location`]} onChange={set("location")} />
    <TextField name={`${prefix}.start_date`} label="Start date" value={row.start_date} error={errors[`${prefix}.start_date`]} onChange={set("start_date")} />
    <TextField name={`${prefix}.end_date`} label="End date" value={row.end_date} error={errors[`${prefix}.end_date`]} onChange={set("end_date")} />
    <TextField name={`${prefix}.summary`} label="Summary" multiline value={row.summary} error={errors[`${prefix}.summary`]} onChange={set("summary")} />
  </RowFrame>;
}
