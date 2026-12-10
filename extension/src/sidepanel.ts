import { badgeFor, defaultIncluded, valueToText } from "./plan-ui";
import type { ChatTurn, FillCommand, FillFieldResult, PageField, PageInfo, PlanField } from "./types";

interface Row {
  field: PageField;
  plan: PlanField;
  included: boolean;
  valueText: string;
  history: ChatTurn[];
  saved: boolean;
}

const statusText = must<HTMLElement>("#status-text");
const dot = must<HTMLElement>("#dot");
const banner = must<HTMLParagraphElement>("#banner");
const scanButton = must<HTMLButtonElement>("#scan");
const optionsButton = must<HTMLButtonElement>("#options");
const meta = must<HTMLParagraphElement>("#page-meta");
const fieldsEl = must<HTMLDivElement>("#fields");
const fillButton = must<HTMLButtonElement>("#fill");
const fillReport = must<HTMLParagraphElement>("#fill-report");

let rows: Row[] = [];
let page: PageInfo | null = null;
let jobDescription = "";

optionsButton.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

scanButton.addEventListener("click", () => {
  void scan();
});

fillButton.addEventListener("click", () => {
  void fillSelected();
});

fieldsEl.addEventListener("input", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const row = rowFor(target);
  if (!row) return;
  if (target instanceof HTMLInputElement && target.classList.contains("include")) {
    row.included = target.checked;
  } else if (target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && target.classList.contains("value"))) {
    row.valueText = target.value;
    const last = row.history.at(-1);
    if (last?.role === "assistant") last.content = target.value;
  }
  updateFillButton();
});

fieldsEl.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement | null)?.closest("button");
  if (!button) return;
  const row = rowFor(button);
  if (!row) return;
  if (button.classList.contains("draft")) void draft(row, button);
  if (button.classList.contains("save-answer")) void saveAnswer(row, button);
});

void refreshStatus();

async function refreshStatus(): Promise<void> {
  const response = await chrome.runtime.sendMessage({ type: "status" }) as StatusReply;
  paintStatus(response);
}

function paintStatus(response: StatusReply): void {
  if (!response.ok) {
    statusText.textContent = response.message || "Not connected";
    dot.className = "dot bad";
    return;
  }
  dot.className = "dot ok";
  statusText.textContent = response.ai_available
    ? `Connected${response.model ? ` · ${response.model}` : ""}`
    : "Connected · AI unavailable";
}

async function scan(): Promise<void> {
  clearBanner();
  fillReport.textContent = "";
  scanButton.disabled = true;
  scanButton.textContent = "Scanning…";
  try {
    const response = await chrome.runtime.sendMessage({ type: "scan" }) as ScanReply;
    if (!response.ok) {
      showBanner(response.message || "Could not scan this page.");
      if (response.fields) {
        page = response.page ?? page;
        acceptRows(response.fields, []);
      }
      return;
    }
    page = response.page;
    jobDescription = response.job_description;
    acceptRows(response.fields, response.plan);
    const site = response.page.site === "generic" ? "This page" : capitalize(response.page.site);
    const captured = response.job_description.trim().length > 0 ? " Job text from this page stays on this Mac." : "";
    meta.hidden = false;
    meta.textContent = `${response.page.title || response.page.host || "This page"} · ${site} · ${response.fields.length} fields.${captured}`;
  } finally {
    scanButton.disabled = false;
    scanButton.textContent = "Scan this page";
    scanButton.classList.toggle("primary", rows.length === 0);
    updateFillButton();
  }
}

function acceptRows(fields: PageField[], plan: PlanField[]): void {
  const byId = new Map(plan.map((item) => [item.field_id, item]));
  rows = fields.map((field) => {
    const item = byId.get(field.field_id) ?? {
      field_id: field.field_id,
      value: null,
      source: "none" as const,
      matched_key: null,
      needs_ai: false,
      note: null,
    };
    return {
      field,
      plan: item,
      included: defaultIncluded(field, item),
      valueText: valueToText(item.value),
      history: [],
      saved: false,
    };
  });
  renderRows();
}

function renderRows(): void {
  fieldsEl.replaceChildren();
  if (rows.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No fields on this page yet. Open an application, then scan.";
    fieldsEl.append(empty);
    return;
  }
  for (const row of rows) fieldsEl.append(renderRow(row));
  updateFillButton();
}

function renderRow(row: Row): HTMLElement {
  const card = document.createElement("article");
  card.className = "field";
  card.dataset.fieldId = row.field.field_id;
  const badge = badgeFor(row.field, row.plan);
  const headingId = `label-${row.field.field_id}`;

  const head = document.createElement("div");
  head.className = "field-head";
  const includeLabel = document.createElement("label");
  includeLabel.className = "include";
  const include = document.createElement("input");
  include.type = "checkbox";
  include.className = "include";
  include.checked = row.included;
  include.disabled = row.field.type === "file";
  include.setAttribute("aria-label", `Include ${row.field.label}`);
  includeLabel.append(include);
  const heading = document.createElement("h2");
  heading.id = headingId;
  heading.textContent = row.field.label;
  const badgeEl = document.createElement("span");
  badgeEl.className = "badge";
  badgeEl.textContent = badge;
  head.append(includeLabel, heading, badgeEl);
  card.append(head);

  if (row.field.required) {
    const required = document.createElement("p");
    required.className = "hint";
    required.textContent = "Required on the form";
    card.append(required);
  }
  if (row.plan.note && badge !== "Needs AI") {
    const note = document.createElement("p");
    note.className = "hint";
    note.textContent = row.plan.note;
    card.append(note);
  }

  if (row.field.type !== "file") {
    const editor = document.createElement("textarea");
    editor.className = "value";
    editor.rows = row.field.type === "textarea" || badge === "Needs AI" ? 4 : 2;
    editor.value = row.valueText;
    editor.setAttribute("aria-labelledby", headingId);
    card.append(editor);
  }

  if (badge === "Needs AI") {
    const chat = document.createElement("div");
    chat.className = "chat";
    for (const turn of row.history) {
      const line = document.createElement("p");
      line.className = turn.role === "user" ? "turn user" : "turn assistant";
      line.textContent = turn.role === "user" ? `You: ${turn.content}` : turn.content;
      chat.append(line);
    }
    const review = document.createElement("p");
    review.className = "hint";
    review.textContent = "Review this draft before filling. It can only use your profile, saved answers, and what you type here.";
    const instruction = document.createElement("input");
    instruction.className = "instruction";
    instruction.type = "text";
    instruction.placeholder = row.history.length ? "make it shorter" : "mention my robotics project";
    instruction.setAttribute("aria-label", `Note for ${row.field.label}`);
    const draftButton = document.createElement("button");
    draftButton.type = "button";
    draftButton.className = "draft";
    draftButton.textContent = row.history.length ? "Revise" : "Draft";
    chat.append(review, instruction, draftButton);
    card.append(chat);
  }

  if (row.field.type !== "file" && row.field.type !== "checkbox" && row.field.type !== "select" && row.field.type !== "radio") {
    const save = document.createElement("button");
    save.type = "button";
    save.className = "quiet save-answer";
    save.textContent = row.saved ? "Saved for reuse" : "Save answer for reuse";
    card.append(save);
  }
  return card;
}

async function draft(row: Row, button: HTMLButtonElement): Promise<void> {
  if (!page) return;
  const card = button.closest("article");
  const instruction = card?.querySelector<HTMLInputElement>(".instruction")?.value ?? "";
  button.disabled = true;
  button.textContent = "Drafting…";
  clearBanner();
  try {
    const response = await chrome.runtime.sendMessage({
      type: "draft",
      body: {
        page,
        job_description: jobDescription,
        field: row.field,
        instruction,
        history: row.history.slice(-10),
      },
    }) as { ok: boolean; message?: string; text?: string };
    if (!response.ok) {
      showBanner(response.message || "Could not draft this answer.");
      return;
    }
    const text = response.text ?? "";
    const note = instruction.trim();
    if (note) row.history.push({ role: "user", content: note });
    row.history.push({ role: "assistant", content: text });
    if (row.history.length > 10) row.history.splice(0, row.history.length - 10);
    row.valueText = text;
    row.included = text.trim().length > 0;
    row.plan = { ...row.plan, value: text, needs_ai: true };
    renderRows();
    focusField(row.field.field_id);
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = row.history.length ? "Revise" : "Draft";
    }
  }
}

async function saveAnswer(row: Row, button: HTMLButtonElement): Promise<void> {
  if (!row.valueText.trim()) {
    showBanner("Write an answer before saving it.");
    return;
  }
  button.disabled = true;
  clearBanner();
  try {
    const response = await chrome.runtime.sendMessage({
      type: "save-answer",
      question: row.field.label,
      answer: row.valueText,
    }) as { ok: boolean; message?: string };
    if (!response.ok) {
      showBanner(response.message || "Could not save that answer.");
      return;
    }
    row.saved = true;
    button.textContent = "Saved for reuse";
  } finally {
    button.disabled = false;
  }
}

async function fillSelected(): Promise<void> {
  clearBanner();
  const commands: FillCommand[] = [];
  for (const row of rows) {
    if (!row.included || row.field.type === "file") continue;
    const value = commandValue(row);
    if (value == null || value === "") continue;
    commands.push({ field_id: row.field.field_id, type: row.field.type, value });
  }
  if (commands.length === 0) {
    showBanner("Choose at least one field with a value.");
    return;
  }
  fillButton.disabled = true;
  fillButton.textContent = "Filling…";
  try {
    const response = await chrome.runtime.sendMessage({ type: "fill", commands }) as {
      ok: boolean;
      message?: string;
      results?: FillFieldResult[];
    };
    if (!response.ok) {
      showBanner(response.message || "Could not fill this page.");
      return;
    }
    const results = response.results ?? [];
    const byId = new Map(results.map((result) => [result.field_id, result]));
    const failed: string[] = [];
    let filled = 0;
    for (const command of commands) {
      const result = byId.get(command.field_id);
      if (result?.filled) {
        filled += 1;
      } else {
        const label = rows.find((row) => row.field.field_id === command.field_id)?.field.label ?? "A field";
        failed.push(`${label}: ${humanReason(result?.reason)}`);
      }
    }
    const files = rows.filter((row) => row.field.type === "file").map((row) => row.field.label);
    const parts = [`Filled ${filled} of ${commands.length}.`];
    if (failed.length) parts.push(failed.join(" "));
    if (files.length) parts.push(`${files.join(", ")} still need a file from you.`);
    fillReport.textContent = parts.join(" ");
  } finally {
    fillButton.disabled = false;
    fillButton.textContent = "Fill selected";
    updateFillButton();
  }
}

function commandValue(row: Row): FillCommand["value"] {
  if (row.field.type === "checkbox" && row.field.options.length >= 2) {
    return row.valueText.split(",").map((part) => part.trim()).filter(Boolean);
  }
  if (row.field.type === "checkbox" && row.field.options.length === 0) {
    return /^(1|true|yes|on)$/i.test(row.valueText.trim());
  }
  return row.valueText;
}

function humanReason(reason: string | undefined): string {
  if (!reason || reason === "Not on this page") return "could not be filled.";
  if (reason === "Attach manually") return "attach the file yourself.";
  return reason.endsWith(".") ? reason : `${reason}.`;
}

function updateFillButton(): void {
  const ready = rows.some((row) => row.included && row.field.type !== "file" && row.valueText.trim().length > 0);
  fillButton.disabled = !ready;
  fillButton.classList.toggle("primary", rows.length > 0);
}

function rowFor(target: Element): Row | undefined {
  const id = target.closest("article")?.getAttribute("data-field-id");
  return rows.find((row) => row.field.field_id === id);
}

function focusField(fieldId: string): void {
  fieldsEl.querySelector<HTMLTextAreaElement>(`article[data-field-id="${fieldId}"] textarea.value`)?.focus();
}

function showBanner(text: string): void {
  banner.hidden = false;
  banner.textContent = text;
}

function clearBanner(): void {
  banner.hidden = true;
  banner.textContent = "";
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function must<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}

interface StatusReply {
  ok: boolean;
  message?: string;
  ai_available?: boolean;
  model?: string | null;
}

interface ScanReply {
  ok: boolean;
  message?: string;
  page: PageInfo;
  job_description: string;
  fields: PageField[];
  plan: PlanField[];
}
