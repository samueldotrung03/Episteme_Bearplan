import type { FieldType, FrameScan, PageField, PageInfo, Site } from "./types";
import { FIELD_LIMIT, JOB_DESCRIPTION_LIMIT } from "./types";

export const FIELD_ATTR = "data-bearplans-field";

const GREENHOUSE_HOSTS = new Set(["boards.greenhouse.io", "job-boards.greenhouse.io"]);
const LEVER_HOSTS = new Set(["jobs.lever.co"]);

const GREENHOUSE_DESCRIPTION = [
  ".job__description",
  "#job_description",
  "#content .job-description",
  "[data-qa='job-description']",
  ".job-post .content-intro",
];

const LEVER_DESCRIPTION = [
  ".posting-description",
  "[data-qa='job-description']",
  ".section-wrapper .posting-description",
];

const GENERIC_DESCRIPTION = ["[data-job-description]", "article", "main", "[role='main']"];

export function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function cleanLabel(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[*✱＊]+/g, "")
    .replace(/\s*\(required\)\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectSite(host: string, doc: Document): Site {
  const hostname = host.split(":")[0].toLowerCase();
  if (GREENHOUSE_HOSTS.has(hostname) || hostname.endsWith(".greenhouse.io")) return "greenhouse";
  if (LEVER_HOSTS.has(hostname) || hostname.endsWith(".lever.co")) return "lever";
  if (doc.querySelector("#application_form, #grnhse_app, [data-site='greenhouse'], .greenhouse-application")) {
    return "greenhouse";
  }
  if (doc.querySelector(".posting-page, [data-site='lever'], form.lever-application")) return "lever";
  for (const frame of doc.querySelectorAll("iframe[src]")) {
    const src = frame.getAttribute("src") || "";
    if (src.includes("greenhouse.io")) return "greenhouse";
    if (src.includes("jobs.lever.co") || src.includes("lever.co")) return "lever";
  }
  return "generic";
}

/** Tag checks, not instanceof: a second JSDOM (tests) has its own constructors. */
export function isInputElement(el: Element): el is HTMLInputElement {
  return el.tagName === "INPUT";
}

export function isTextAreaElement(el: Element): el is HTMLTextAreaElement {
  return el.tagName === "TEXTAREA";
}

export function isSelectElement(el: Element): el is HTMLSelectElement {
  return el.tagName === "SELECT";
}

export function isButtonElement(el: Element): el is HTMLButtonElement {
  return el.tagName === "BUTTON";
}

export function isHidden(el: Element): boolean {
  if (el.namespaceURI !== "http://www.w3.org/1999/xhtml") return true;
  const view = el.ownerDocument.defaultView;
  let node: Element | null = el;
  while (node) {
    const html = node as HTMLElement;
    if (html.hidden || node.getAttribute("aria-hidden") === "true") return true;
    if (isInputElement(node) && (node.getAttribute("type") || "").toLowerCase() === "hidden") return true;
    const style = view?.getComputedStyle(node);
    const display = style?.display || html.style?.display || "";
    const visibility = style?.visibility || html.style?.visibility || "";
    if (display === "none" || visibility === "hidden" || visibility === "collapse") return true;
    node = node.parentElement;
  }
  return false;
}

export function scanDocument(doc: Document, frameUrl?: string): FrameScan {
  const url = frameUrl || doc.URL || "";
  const host = hostFrom(url);
  const site = detectSite(host, doc);
  const page: PageInfo = {
    url,
    title: doc.title || "",
    host,
    site,
  };
  const description = jobDescription(doc, site);
  return {
    page,
    job_description: description.text,
    description_specific: description.specific,
    fields: extractFields(doc, url),
  };
}

function hostFrom(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function jobDescription(doc: Document, site: Site): { text: string; specific: boolean } {
  const specificSelectors = site === "greenhouse" ? GREENHOUSE_DESCRIPTION : site === "lever" ? LEVER_DESCRIPTION : [];
  for (const selector of specificSelectors) {
    const text = elementText(doc.querySelector(selector));
    if (text.length >= 40) return { text: cap(text), specific: true };
  }
  for (const selector of [...GREENHOUSE_DESCRIPTION, ...LEVER_DESCRIPTION, ...GENERIC_DESCRIPTION]) {
    const text = elementText(doc.querySelector(selector));
    if (text.length >= 40) return { text: cap(text), specific: false };
  }
  return { text: "", specific: false };
}

function elementText(el: Element | null): string {
  if (!el) return "";
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll("form, script, style, noscript").forEach((node) => node.remove());
  return cleanLabel(clone.textContent || "");
}

function cap(text: string): string {
  return text.length > JOB_DESCRIPTION_LIMIT ? text.slice(0, JOB_DESCRIPTION_LIMIT) : text;
}

function directText(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll("input, textarea, select, button, script, style").forEach((node) => node.remove());
  return cleanLabel(clone.textContent || "");
}

function explicitLabel(el: Element): string {
  const id = el.getAttribute("id");
  if (!id) return "";
  const labels = el.ownerDocument.querySelectorAll("label[for]");
  for (const label of labels) {
    if (label.getAttribute("for") === id) return directText(label);
  }
  return "";
}

function wrappingLabel(el: Element): string {
  const label = el.closest("label");
  return label ? directText(label) : "";
}

function ariaLabelledBy(el: Element): string {
  const ids = (el.getAttribute("aria-labelledby") || "").trim().split(/\s+/).filter(Boolean);
  if (ids.length === 0) return "";
  const parts = ids
    .map((id) => el.ownerDocument.getElementById(id))
    .filter((node): node is HTMLElement => node != null)
    .map((node) => directText(node))
    .filter(Boolean);
  return cleanLabel(parts.join(" "));
}

function greenhouseLabel(el: Element): string {
  const field = el.closest(".field, .text-input, .select, .input-wrapper, .file-upload, .checkbox, .greenhouse-field");
  if (!field) return "";
  const label = field.querySelector(":scope > label, :scope > .label, :scope > div.label");
  if (label) return directText(label);
  const any = field.querySelector("label");
  return any ? directText(any) : "";
}

function leverLabel(el: Element): string {
  const question = el.closest(".application-question, li.custom-question");
  if (!question) return "";
  const label = question.querySelector(".application-label, .application-question-label");
  return label ? directText(label) : "";
}

function legendLabel(el: Element): string {
  const legend = el.closest("fieldset")?.querySelector(":scope > legend");
  return legend ? directText(legend) : "";
}

function nearbyQuestion(el: Element): string {
  const candidates: Element[] = [];
  let previous = el.previousElementSibling;
  for (let i = 0; previous && i < 3; i += 1, previous = previous.previousElementSibling) {
    candidates.push(previous);
  }
  if (el.parentElement?.previousElementSibling) candidates.push(el.parentElement.previousElementSibling);
  for (const candidate of candidates) {
    if (candidate.matches("input, textarea, select, button, script, style")) continue;
    if (candidate.querySelector("input, textarea, select")) continue;
    const text = directText(candidate);
    if (text.length >= 2 && text.length <= 400) return text;
  }
  return "";
}

/** Label order: for=, wrapping label, aria-labelledby, aria-label, Greenhouse, Lever, legend, nearby text. */
export function labelForControl(el: Element): string {
  return (
    explicitLabel(el)
    || wrappingLabel(el)
    || ariaLabelledBy(el)
    || cleanLabel(el.getAttribute("aria-label") || "")
    || greenhouseLabel(el)
    || leverLabel(el)
    || legendLabel(el)
    || nearbyQuestion(el)
    || cleanLabel((el as HTMLInputElement).getAttribute?.("placeholder") || "")
    || cleanLabel(el.getAttribute("name") || "")
    || "Untitled field"
  );
}

export function optionLabel(el: HTMLInputElement): string {
  return (
    explicitLabel(el)
    || wrappingLabel(el)
    || cleanLabel(el.getAttribute("aria-label") || "")
    || cleanLabel(el.value || "")
    || "Option"
  );
}

function groupQuestion(members: HTMLInputElement[]): string {
  const fieldset = members[0]?.closest("fieldset");
  const legend = fieldset?.querySelector(":scope > legend");
  if (legend) {
    const text = directText(legend);
    if (text) return text;
  }
  const first = members[0];
  return (
    greenhouseLabel(first)
    || leverLabel(first)
    || ariaLabelledBy(first)
    || cleanLabel(first.getAttribute("aria-label") || "")
    || nearbyQuestion(first.closest(".field, .application-question, fieldset") || first)
    || cleanLabel(first.name || "")
    || "Choice"
  );
}

function inputKind(el: HTMLInputElement): FieldType | null {
  const type = (el.getAttribute("type") || "text").toLowerCase();
  switch (type) {
    case "email":
      return "email";
    case "tel":
      return "tel";
    case "url":
      return "url";
    case "number":
      return "number";
    case "date":
    case "datetime-local":
    case "month":
      return "date";
    case "radio":
      return "radio";
    case "checkbox":
      return "checkbox";
    case "file":
      return "file";
    case "text":
    case "search":
    case "":
      return "text";
    default:
      return null;
  }
}

function isRequired(elements: Element[]): boolean {
  return elements.some((el) => {
    if (el.hasAttribute("required") || el.getAttribute("aria-required") === "true") return true;
    const field = el.closest(".field, .application-question, fieldset, label");
    return Boolean(field?.querySelector("abbr.required, span.required, .asterisk"));
  });
}

function maxLengthOf(el: Element): number | undefined {
  const raw = el.getAttribute("maxlength");
  if (!raw) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) return undefined;
  return value;
}

function formScope(el: Element): string {
  const form = el.closest("form");
  if (!form) return "document";
  const forms = [...el.ownerDocument.querySelectorAll("form")];
  return `form${forms.indexOf(form)}`;
}

function optional(value: string | null): string {
  return cleanLabel(value || "");
}

function extractFields(doc: Document, frameUrl: string): PageField[] {
  const controls = [...doc.querySelectorAll("input, textarea, select")].filter((el) => !isHidden(el));
  const radios = new Map<string, HTMLInputElement[]>();
  const checks = new Map<string, HTMLInputElement[]>();
  for (const el of controls) {
    if (!isInputElement(el)) continue;
    const kind = inputKind(el);
    const name = el.getAttribute("name") || "";
    if (!name || (kind !== "radio" && kind !== "checkbox")) continue;
    const key = `${formScope(el)}|${name}`;
    const bucket = kind === "radio" ? radios : checks;
    const list = bucket.get(key) ?? [];
    list.push(el);
    bucket.set(key, list);
  }

  const consumed = new Set<Element>();
  const fields: PageField[] = [];
  const seen = new Map<string, number>();

  const push = (partial: Omit<PageField, "field_id">, elements: Element[]) => {
    const key = `${partial.type}|${partial.name}|${partial.label.toLowerCase()}`;
    const index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    const fieldId = `f_${fnv1a(`${frameUrl}\n${key}\n${index}`)}`;
    for (const element of elements) element.setAttribute(FIELD_ATTR, fieldId);
    const field: PageField = { field_id: fieldId, ...partial };
    if (partial.max_length == null) delete field.max_length;
    fields.push(field);
  };

  for (const el of controls) {
    if (consumed.has(el)) continue;
    if (isInputElement(el)) {
      const kind = inputKind(el);
      if (!kind) continue;
      const name = el.getAttribute("name") || "";
      const key = `${formScope(el)}|${name}`;
      if (kind === "radio" && name && radios.has(key)) {
        const members = radios.get(key)!;
        for (const member of members) consumed.add(member);
        if (members[0] !== el) continue;
        push(choiceField(members, "radio"), members);
        continue;
      }
      if (kind === "checkbox" && name && (checks.get(key)?.length ?? 0) >= 2) {
        const members = checks.get(key)!;
        for (const member of members) consumed.add(member);
        if (members[0] !== el) continue;
        push(choiceField(members, "checkbox"), members);
        continue;
      }
      consumed.add(el);
      push(singleControl(el, kind), [el]);
      continue;
    }
    if (isTextAreaElement(el)) {
      consumed.add(el);
      push(singleControl(el, "textarea"), [el]);
      continue;
    }
    if (isSelectElement(el)) {
      consumed.add(el);
      const options = [...el.options]
        .map((option) => cleanLabel(option.textContent || option.label || ""))
        .filter((text) => text.length > 0);
      push({
        label: labelForControl(el).slice(0, 1_000),
        type: "select",
        required: isRequired([el]),
        options,
        name: optional(el.getAttribute("name")),
        autocomplete: optional(el.getAttribute("autocomplete")),
        placeholder: "",
        max_length: undefined,
      }, [el]);
    }
  }
  return fields.slice(0, FIELD_LIMIT);
}

function choiceField(members: HTMLInputElement[], type: "radio" | "checkbox"): Omit<PageField, "field_id"> {
  return {
    label: groupQuestion(members).slice(0, 1_000),
    type,
    required: isRequired(members),
    options: members.map((member) => optionLabel(member)).filter((label) => label.length > 0),
    name: optional(members[0]?.getAttribute("name") ?? ""),
    autocomplete: optional(members[0]?.getAttribute("autocomplete") ?? ""),
    placeholder: "",
    max_length: undefined,
  };
}

function singleControl(el: HTMLInputElement | HTMLTextAreaElement, type: FieldType): Omit<PageField, "field_id"> {
  return {
    label: labelForControl(el).slice(0, 1_000),
    type,
    required: isRequired([el]),
    options: [],
    name: optional(el.getAttribute("name")),
    autocomplete: optional(el.getAttribute("autocomplete")),
    placeholder: optional(el.getAttribute("placeholder")),
    max_length: maxLengthOf(el),
  };
}
