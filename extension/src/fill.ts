import { FIELD_ATTR, isButtonElement, isInputElement, isSelectElement, isTextAreaElement, optionLabel } from "./extract";
import type { FillCommand, FillFieldResult } from "./types";

/**
 * Write approved values the way React listens: the native value/checked setter,
 * then input, change, and blur. Never clicks a submit, next, or apply control.
 */
export function fillFields(doc: Document, commands: FillCommand[]): FillFieldResult[] {
  ensureHighlightStyle(doc);
  return commands.map((command) => fillOne(doc, command));
}

export function mergeFillResults(frames: FillFieldResult[][]): FillFieldResult[] {
  const byId = new Map<string, FillFieldResult>();
  for (const frame of frames) {
    for (const result of frame) {
      const previous = byId.get(result.field_id);
      if (!previous || result.filled || (previous.reason === "Not on this page" && result.reason !== "Not on this page")) {
        byId.set(result.field_id, result);
      }
    }
  }
  return [...byId.values()];
}

function fillOne(doc: Document, command: FillCommand): FillFieldResult {
  if (command.type === "file") {
    return { field_id: command.field_id, filled: false, reason: "Attach manually" };
  }
  if (command.value == null) {
    return { field_id: command.field_id, filled: false, reason: "No value" };
  }
  const nodes = [...doc.querySelectorAll(`[${FIELD_ATTR}="${command.field_id}"]`)];
  if (nodes.length === 0) {
    return { field_id: command.field_id, filled: false, reason: "Not on this page" };
  }
  if (nodes.some((node) => isButtonElement(node) || isSubmitControl(node))) {
    return { field_id: command.field_id, filled: false, reason: "Refused a button" };
  }
  const result = applyValue(nodes, command);
  if (result.filled) nodes.forEach(highlight);
  return result;
}

function isSubmitControl(node: Element): boolean {
  if (!isInputElement(node)) return false;
  const type = (node.getAttribute("type") || "").toLowerCase();
  return type === "submit" || type === "button" || type === "reset" || type === "image";
}

function applyValue(nodes: Element[], command: FillCommand): FillFieldResult {
  const id = command.field_id;
  const value = command.value;
  if (value == null) return { field_id: id, filled: false, reason: "No value" };
  if (command.type === "select") {
    const select = nodes.find((node) => isSelectElement(node));
    if (!select || !isSelectElement(select)) return { field_id: id, filled: false, reason: "Not a menu" };
    const want = scalar(value);
    const option = [...select.options].find((item) => equals(item.text, want) || equals(item.value, want) || equals(item.label, want));
    if (!option) return { field_id: id, filled: false, reason: `No option matches “${want}”` };
    setNativeValue(select, option.value);
    return { field_id: id, filled: true };
  }
  if (command.type === "radio") {
    const radios = nodes.filter((node): node is HTMLInputElement => isInputElement(node) && node.type === "radio");
    const want = scalar(value);
    const match = radios.find((radio) => equals(optionLabel(radio), want) || equals(radio.value, want));
    if (!match) return { field_id: id, filled: false, reason: `No choice matches “${want}”` };
    for (const radio of radios) setChecked(radio, radio === match);
    return { field_id: id, filled: true };
  }
  if (command.type === "checkbox") {
    const boxes = nodes.filter((node): node is HTMLInputElement => isInputElement(node) && node.type === "checkbox");
    if (boxes.length === 0) return { field_id: id, filled: false, reason: "Not a checkbox" };
    if (boxes.length >= 2 || Array.isArray(value)) {
      const selected = (Array.isArray(value) ? value : [scalar(value)]).map((item) => item.trim().toLowerCase());
      for (const box of boxes) {
        const label = optionLabel(box).toLowerCase();
        setChecked(box, selected.includes(label) || selected.includes(box.value.trim().toLowerCase()));
      }
      return { field_id: id, filled: true };
    }
    setChecked(boxes[0], truthy(value));
    return { field_id: id, filled: true };
  }
  const field = nodes[0];
  if (field && isInputElement(field) && field.type === "file") {
    return { field_id: id, filled: false, reason: "Attach manually" };
  }
  if (field && (isInputElement(field) || isTextAreaElement(field))) {
    setNativeValue(field, scalar(value));
    return { field_id: id, filled: true };
  }
  return { field_id: id, filled: false, reason: "Unsupported field" };
}

function equals(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function truthy(value: string | boolean | string[]): boolean {
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.length > 0;
  return /^(1|true|yes|on)$/i.test(value.trim());
}

function scalar(value: string | boolean | string[]): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.join(", ");
  return value;
}

interface ValueTracker {
  setValue: (value: string) => void;
  getValue?: () => string;
}

function elementView(el: Element): (Window & typeof globalThis) | null {
  return el.ownerDocument.defaultView as (Window & typeof globalThis) | null;
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const view = elementView(el);
  const proto = el.tagName === "TEXTAREA"
    ? view?.HTMLTextAreaElement.prototype
    : el.tagName === "SELECT"
      ? view?.HTMLSelectElement.prototype
      : view?.HTMLInputElement.prototype;
  const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, "value") : undefined;
  const current = descriptor?.get ? String(descriptor.get.call(el)) : el.value;
  const tracker = (el as HTMLElement & { _valueTracker?: ValueTracker })._valueTracker;
  if (tracker?.setValue) tracker.setValue(current === value ? `${current}\u0000` : current);
  if (descriptor?.set) descriptor.set.call(el, value);
  else el.value = value;
  dispatchEdited(el);
}

function setChecked(el: HTMLInputElement, checked: boolean): void {
  const proto = elementView(el)?.HTMLInputElement.prototype;
  const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, "checked") : undefined;
  const tracker = (el as HTMLInputElement & { _valueTracker?: ValueTracker })._valueTracker;
  if (tracker?.setValue) tracker.setValue(checked ? "" : "on");
  if (descriptor?.set) descriptor.set.call(el, checked);
  else el.checked = checked;
  dispatchEdited(el);
}

function dispatchEdited(el: HTMLElement): void {
  const view = elementView(el);
  if (!view) return;
  el.dispatchEvent(new view.Event("input", { bubbles: true }));
  el.dispatchEvent(new view.Event("change", { bubbles: true }));
  el.dispatchEvent(new view.FocusEvent("blur", { bubbles: true }));
}

function ensureHighlightStyle(doc: Document): void {
  if (doc.getElementById("bearplans-fill-style")) return;
  const style = doc.createElement("style");
  style.id = "bearplans-fill-style";
  style.textContent = `
    @keyframes bearplans-flash {
      0% { outline: 2px solid #2f6b4f; outline-offset: 2px; }
      100% { outline: 2px solid transparent; outline-offset: 2px; }
    }
    .bearplans-filled { animation: bearplans-flash 1.6s ease forwards; }
    @media (prefers-reduced-motion: reduce) {
      .bearplans-filled { animation: none; outline: 2px solid #2f6b4f; outline-offset: 2px; }
    }
  `;
  (doc.head || doc.documentElement).appendChild(style);
}

function highlight(el: Element): void {
  el.classList.add("bearplans-filled");
  el.ownerDocument.defaultView?.setTimeout(() => el.classList.remove("bearplans-filled"), 1700);
}
