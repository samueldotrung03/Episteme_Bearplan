import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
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
  Element.prototype.animate = function () { return { cancel() {}, finish() {}, playState: "finished", currentTime: 0, startTime: null, finished: Promise.resolve() } as unknown as Animation; };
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
