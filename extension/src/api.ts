import { explainFailure } from "./errors";
import type { PageField } from "./types";
import { FIELD_LIMIT, HISTORY_CONTENT_MAX, HISTORY_LIMIT, INSTRUCTION_LIMIT, JOB_DESCRIPTION_LIMIT } from "./types";

export interface ExtensionSettings {
  port: number;
  token: string;
}

export type ApiResult =
  | { ok: true; status: number; body: unknown }
  | { ok: false; status: number | null; code: string | null; message: string };

/** Only loopback, and only the extension routes. */
export function endpoint(port: number, path: string): string | null {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (!path.startsWith("/api/extension/")) return null;
  return `http://127.0.0.1:${port}${path}`;
}

export function toWireField(field: PageField): PageField {
  const wire: PageField = {
    field_id: field.field_id,
    label: field.label.slice(0, 1_000),
    type: field.type,
    required: field.required,
    options: field.options.slice(0, 80).map((option) => option.slice(0, 500)),
    name: field.name,
    autocomplete: field.autocomplete,
    placeholder: field.placeholder,
  };
  if (field.max_length != null) wire.max_length = field.max_length;
  return wire;
}

export function clampPlanBody(body: {
  page: unknown;
  job_description: string;
  fields: PageField[];
}): { page: unknown; job_description: string; fields: PageField[] } {
  return {
    page: body.page,
    job_description: body.job_description.slice(0, JOB_DESCRIPTION_LIMIT),
    fields: body.fields.slice(0, FIELD_LIMIT).map(toWireField),
  };
}

export async function extensionFetch(
  settings: ExtensionSettings,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<ApiResult> {
  const url = endpoint(settings.port, path);
  if (!url) {
    return { ok: false, status: null, code: null, message: explainFailure(null, null, "network") };
  }
  const token = settings.token.replace(/[\r\n]/g, "").trim();
  const timeout = path === "/api/extension/draft" ? 95_000 : 15_000;
  try {
    const response = await fetch(url, {
      method: init?.method ?? "GET",
      headers: {
        "X-BearPlans-Token": token,
        ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    if (!response.ok) {
      const code = errorCode(parsed);
      return { ok: false, status: response.status, code, message: explainFailure(response.status, code) };
    }
    return { ok: true, status: response.status, body: parsed };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    if (timedOut && path === "/api/extension/draft") {
      return { ok: false, status: 504, code: "ai_timeout", message: explainFailure(504, "ai_timeout", "timeout") };
    }
    return { ok: false, status: null, code: null, message: explainFailure(null, null, "network") };
  }
}

export function clampHistory<T extends { role: string; content: string }>(history: T[]): T[] {
  return history.slice(-HISTORY_LIMIT).map((turn) => ({
    ...turn,
    content: turn.content.slice(0, HISTORY_CONTENT_MAX),
  }));
}

export function clampInstruction(instruction: string | undefined): string | undefined {
  if (!instruction) return undefined;
  const trimmed = instruction.trim().slice(0, INSTRUCTION_LIMIT);
  return trimmed.length > 0 ? trimmed : undefined;
}

function errorCode(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const error = (body as { error?: { code?: unknown } }).error;
  return error && typeof error.code === "string" ? error.code : null;
}
