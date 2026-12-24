import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
}

// jsdom has no Popover API, so it hides every [popover] element. The Liquid Glass dialog is a
// popover: show it when it calls showPopover, as a browser does.
if (typeof HTMLElement.prototype.showPopover !== "function") {
  HTMLElement.prototype.showPopover = function () { this.setAttribute("data-popover-open", ""); };
  HTMLElement.prototype.hidePopover = function () { this.removeAttribute("data-popover-open"); };
  const style = document.createElement("style");
  style.textContent = "[popover][data-popover-open] { display: block !important; }";
  document.head.append(style);
}

if (typeof window.matchMedia !== "function") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return false; },
    }),
  });
}

// jsdom has no Web Animations API. The Liquid Glass kit shakes an invalid GlassInput
// (Element.animate, document.timeline) and waits out a select's close (getAnimations).
if (typeof Element.prototype.animate !== "function") {
  Element.prototype.animate = function () { return { cancel() {}, finish() {}, play() {}, pause() {}, playState: "finished", currentTime: 0, startTime: null, finished: Promise.resolve() } as unknown as Animation; };
}
if (!("getAnimations" in Element.prototype)) Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: () => [] });
if (!("timeline" in document)) Object.defineProperty(document, "timeline", { configurable: true, value: { currentTime: null } });

// jsdom has no ResizeObserver; the Liquid Glass kit measures its controls with one.
if (typeof globalThis.ResizeObserver !== "function") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
