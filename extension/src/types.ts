/** Shared job-helper shapes. Field names match the 2026-12-07 contract. */

export type FieldType =
  | "text"
  | "textarea"
  | "email"
  | "tel"
  | "url"
  | "number"
  | "date"
  | "select"
  | "radio"
  | "checkbox"
  | "file";

export type Site = "greenhouse" | "lever" | "generic";

export interface PageField {
  field_id: string;
  label: string;
  type: FieldType;
  required: boolean;
  options: string[];
  name: string;
  autocomplete: string;
  placeholder: string;
  max_length?: number;
}

export interface PageInfo {
  url: string;
  title: string;
  host: string;
  site: Site;
}

export interface FrameScan {
  page: PageInfo;
  job_description: string;
  description_specific: boolean;
  fields: PageField[];
}

export interface FillCommand {
  field_id: string;
  value: string | boolean | string[] | null;
  type: FieldType;
}

export interface FillFieldResult {
  field_id: string;
  filled: boolean;
  reason?: string;
}

export type PlanSource = "profile" | "saved_answer" | "none";

export interface PlanField {
  field_id: string;
  value: string | boolean | string[] | null;
  source: PlanSource;
  matched_key: string | null;
  needs_ai: boolean;
  note: string | null;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export const JOB_DESCRIPTION_LIMIT = 20_000;
export const FIELD_LIMIT = 200;
export const HISTORY_LIMIT = 10;
/** Matches the server HISTORY_CONTENT_MAX. A longer turn is rejected with 413. */
export const HISTORY_CONTENT_MAX = 8_000;
export const INSTRUCTION_LIMIT = 2_000;
