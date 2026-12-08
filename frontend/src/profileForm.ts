import { RESUME_TEXT_MAX_LENGTH, type EducationEntry, type ExperienceEntry, type Profile, type ProfileSave } from "./api";

export { RESUME_TEXT_MAX_LENGTH };

export function emptyEducation(): EducationEntry {
  return { school: "", degree: "", major: "", gpa: "", start_date: "", end_date: "" };
}

export function emptyExperience(): ExperienceEntry {
  return { company: "", title: "", location: "", start_date: "", end_date: "", summary: "" };
}

export function emptyProfile(revision = 0): Profile {
  return {
    revision,
    full_name: "",
    preferred_name: "",
    first_name: "",
    last_name: "",
    pronouns: "",
    email: "",
    phone: "",
    address_line: "",
    city: "",
    region: "",
    postal_code: "",
    country: "",
    linkedin_url: "",
    github_url: "",
    portfolio_url: "",
    other_urls: [],
    work_authorization: "",
    requires_sponsorship: null,
    willing_to_relocate: null,
    earliest_start_date: "",
    education: [],
    experience: [],
    skills: [],
    resume_text: "",
    updated_at: null,
  };
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(asString) : [];
}

function asBool(value: unknown): boolean | null {
  return value === true || value === false ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

/** Fill any missing contract fields so the form can edit a partial response. */
export function normalizeProfile(raw: unknown): Profile {
  const source = asRecord(raw);
  const revision = typeof source.revision === "number" && Number.isFinite(source.revision) ? source.revision : 0;
  return {
    ...emptyProfile(revision),
    full_name: asString(source.full_name),
    preferred_name: asString(source.preferred_name),
    first_name: asString(source.first_name),
    last_name: asString(source.last_name),
    pronouns: asString(source.pronouns),
    email: asString(source.email),
    phone: asString(source.phone),
    address_line: asString(source.address_line),
    city: asString(source.city),
    region: asString(source.region),
    postal_code: asString(source.postal_code),
    country: asString(source.country),
    linkedin_url: asString(source.linkedin_url),
    github_url: asString(source.github_url),
    portfolio_url: asString(source.portfolio_url),
    other_urls: asStringList(source.other_urls),
    work_authorization: asString(source.work_authorization),
    requires_sponsorship: asBool(source.requires_sponsorship),
    willing_to_relocate: asBool(source.willing_to_relocate),
    earliest_start_date: asString(source.earliest_start_date),
    education: Array.isArray(source.education) ? source.education.map((row) => {
      const item = asRecord(row);
      return {
        school: asString(item.school),
        degree: asString(item.degree),
        major: asString(item.major),
        gpa: asString(item.gpa),
        start_date: asString(item.start_date),
        end_date: asString(item.end_date),
      };
    }) : [],
    experience: Array.isArray(source.experience) ? source.experience.map((row) => {
      const item = asRecord(row);
      return {
        company: asString(item.company),
        title: asString(item.title),
        location: asString(item.location),
        start_date: asString(item.start_date),
        end_date: asString(item.end_date),
        summary: asString(item.summary),
      };
    }) : [],
    skills: asStringList(source.skills),
    resume_text: asString(source.resume_text),
    updated_at: typeof source.updated_at === "string" ? source.updated_at : null,
  };
}

function rowFilled(row: object): boolean {
  return Object.values(row).some((value) => typeof value === "string" && value.trim() !== "");
}

/** Drop blank repeatable rows. Typed text is kept as entered. */
export function profileSaveBody(profile: Profile): ProfileSave {
  const { updated_at: _updated, ...rest } = profile;
  return {
    ...rest,
    other_urls: profile.other_urls.map((item) => item.trim()).filter(Boolean),
    skills: profile.skills.map((item) => item.trim()).filter(Boolean),
    education: profile.education.filter(rowFilled),
    experience: profile.experience.filter(rowFilled),
  };
}

export function profileIsBlank(profile: Profile): boolean {
  const { revision: _revision, ...fields } = profileSaveBody(profile);
  return Object.values(fields).every((value) => value === "" || value === null || (Array.isArray(value) && value.length === 0));
}

export function profilesEqual(a: Profile, b: Profile): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const PROFILE_FIELD_LABELS = [
  ["full_name", "Full name"],
  ["preferred_name", "Preferred name"],
  ["first_name", "First name"],
  ["last_name", "Last name"],
  ["pronouns", "Pronouns"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["address_line", "Address"],
  ["city", "City"],
  ["region", "Region"],
  ["postal_code", "Postal code"],
  ["country", "Country"],
  ["linkedin_url", "LinkedIn URL"],
  ["github_url", "GitHub URL"],
  ["portfolio_url", "Portfolio URL"],
  ["other_urls", "Other links"],
  ["work_authorization", "Work authorization"],
  ["requires_sponsorship", "Requires sponsorship"],
  ["willing_to_relocate", "Willing to relocate"],
  ["earliest_start_date", "Earliest start date"],
  ["education", "Education"],
  ["experience", "Experience"],
  ["skills", "Skills"],
  ["resume_text", "Resume text"],
] as const;

export type ProfileFieldKey = (typeof PROFILE_FIELD_LABELS)[number][0];

export interface ProfileFieldConflict {
  key: ProfileFieldKey;
  label: string;
  mineText: string;
  savedText: string;
  mineValue: ProfileSave[ProfileFieldKey];
  savedValue: ProfileSave[ProfileFieldKey];
}

function saveFields(profile: Profile): Omit<ProfileSave, "revision"> {
  const { revision: _revision, ...fields } = profileSaveBody(profile);
  return fields;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function previewValue(value: unknown): string {
  if (value === true) return "Yes";
  if (value === false) return "No";
  if (value == null || value === "") return "Not set";
  if (Array.isArray(value)) {
    if (value.length === 0) return "Not set";
    const text = value.map((item) => {
      if (typeof item === "string") return item;
      if (item && typeof item === "object") {
        return Object.values(item).filter((part) => typeof part === "string" && part.trim()).join(", ");
      }
      return "";
    }).filter(Boolean).join(" · ");
    return previewText(text || "Not set");
  }
  return previewText(String(value));
}

function previewText(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "Not set";
  return flat.length > 180 ? `${flat.slice(0, 177)}…` : flat;
}

/**
 * Keep this tab's edits and the other tab's edits.
 * A field both tabs changed is listed so the person can choose; it is not overwritten.
 */
export function rebaseProfile(base: Profile, draft: Profile, server: Profile): { merged: Profile; conflicts: ProfileFieldConflict[] } {
  const baseFields = saveFields(base);
  const draftFields = saveFields(draft);
  const serverFields = saveFields(server);
  const mergedFields: Record<string, unknown> = { ...serverFields, revision: server.revision };
  const conflicts: ProfileFieldConflict[] = [];
  for (const [key, label] of PROFILE_FIELD_LABELS) {
    const localChanged = !sameValue(draftFields[key], baseFields[key]);
    const serverChanged = !sameValue(serverFields[key], baseFields[key]);
    if (localChanged && serverChanged && !sameValue(draftFields[key], serverFields[key])) {
      conflicts.push({
        key,
        label,
        mineText: previewValue(draftFields[key]),
        savedText: previewValue(serverFields[key]),
        mineValue: draftFields[key],
        savedValue: serverFields[key],
      });
      mergedFields[key] = draftFields[key];
    } else if (localChanged) {
      mergedFields[key] = draftFields[key];
    } else {
      mergedFields[key] = serverFields[key];
    }
  }
  return {
    merged: normalizeProfile({ ...mergedFields, updated_at: server.updated_at }),
    conflicts,
  };
}

/** FastAPI location `education.0.gpa` or `education[0].gpa`. */
export function fieldKey(field: string | undefined): string {
  if (!field) return "";
  return field.replace(/\[(\d+)\]/g, ".$1");
}

export function profileFieldId(field: string): string {
  return `profile-${field.replace(/\./g, "-")}`;
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
