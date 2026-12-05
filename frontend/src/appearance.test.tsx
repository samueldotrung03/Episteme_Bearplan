import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import {
  applyAppearance,
  brandLogoUrl,
  installAppearance,
  resolvedAppearance,
  syncFavicon,
  useResolvedAppearance,
} from "./appearance";
import { PRIMARY_BRAND_LOGOS } from "./assets/logos";

type MediaMock = {
  matches: boolean;
  media: string;
  addEventListener: (type: string, fn: EventListener) => void;
  removeEventListener: (type: string, fn: EventListener) => void;
  setMatches: (dark: boolean) => void;
};

function mockPrefersColorScheme(dark: boolean): MediaMock {
  const listeners = new Set<EventListener>();
  const media: MediaMock = {
    matches: dark,
    media: "(prefers-color-scheme: dark)",
    addEventListener(_type, fn) { listeners.add(fn); },
    removeEventListener(_type, fn) { listeners.delete(fn); },
    setMatches(next) {
      media.matches = next;
      listeners.forEach((fn) => fn({ matches: next } as MediaQueryListEvent));
    },
  };
  vi.spyOn(window, "matchMedia").mockImplementation((query) => {
    if (query.includes("prefers-color-scheme: dark")) return media as unknown as MediaQueryList;
    return {
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    } as unknown as MediaQueryList;
  });
  return media;
}

function seedFavicons() {
  document.head.querySelectorAll('link[rel="icon"]').forEach((node) => node.remove());
  const light = document.createElement("link");
  light.rel = "icon";
  light.type = "image/svg+xml";
  light.href = PRIMARY_BRAND_LOGOS.light;
  light.media = "(prefers-color-scheme: light)";
  const dark = document.createElement("link");
  dark.rel = "icon";
  dark.type = "image/svg+xml";
  dark.href = PRIMARY_BRAND_LOGOS.dark;
  dark.media = "(prefers-color-scheme: dark)";
  document.head.append(light, dark);
}

function faviconHrefs() {
  return [...document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]')].map((link) => ({
    href: link.getAttribute("href"),
    media: link.getAttribute("media"),
  }));
}

function Probe() {
  const theme = useResolvedAppearance();
  return <img alt="brand" src={brandLogoUrl(theme)} data-theme={theme} />;
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  seedFavicons();
});

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.head.querySelectorAll('link[rel="icon"]').forEach((node) => node.remove());
});

test("resolved appearance follows an explicit choice over the system theme", () => {
  mockPrefersColorScheme(true);
  expect(resolvedAppearance("light")).toBe("light");
  expect(resolvedAppearance("dark")).toBe("dark");
  mockPrefersColorScheme(false);
  expect(resolvedAppearance("dark")).toBe("dark");
  expect(resolvedAppearance("light")).toBe("light");
});

test("system appearance follows prefers-color-scheme", () => {
  mockPrefersColorScheme(true);
  expect(resolvedAppearance("system")).toBe("dark");
  mockPrefersColorScheme(false);
  expect(resolvedAppearance("system")).toBe("light");
});

test("Dark on a light system sets the document theme, dark logo, and dark favicon", () => {
  mockPrefersColorScheme(false);
  applyAppearance("dark");
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  expect(brandLogoUrl()).toBe(PRIMARY_BRAND_LOGOS.dark);
  expect(faviconHrefs()).toEqual([{ href: PRIMARY_BRAND_LOGOS.dark, media: null }]);
});

test("Light on a dark system sets the document theme, light logo, and light favicon", () => {
  mockPrefersColorScheme(true);
  applyAppearance("light");
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
  expect(brandLogoUrl()).toBe(PRIMARY_BRAND_LOGOS.light);
  expect(faviconHrefs()).toEqual([{ href: PRIMARY_BRAND_LOGOS.light, media: null }]);
});

test("System dark uses the dark mark and swaps live when the device theme changes", async () => {
  const media = mockPrefersColorScheme(true);
  applyAppearance("system");
  expect(document.documentElement).not.toHaveAttribute("data-theme");
  expect(faviconHrefs()).toEqual([{ href: PRIMARY_BRAND_LOGOS.dark, media: null }]);

  render(<Probe />);
  expect(screen.getByAltText("brand")).toHaveAttribute("src", PRIMARY_BRAND_LOGOS.dark);

  media.setMatches(false);
  expect(faviconHrefs()).toEqual([{ href: PRIMARY_BRAND_LOGOS.light, media: null }]);
  await waitFor(() => expect(screen.getByAltText("brand")).toHaveAttribute("src", PRIMARY_BRAND_LOGOS.light));
});

test("an explicit Dark choice stays dark when the system theme changes", () => {
  const media = mockPrefersColorScheme(false);
  applyAppearance("dark");
  media.setMatches(true);
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  expect(faviconHrefs()).toEqual([{ href: PRIMARY_BRAND_LOGOS.dark, media: null }]);
  media.setMatches(false);
  expect(faviconHrefs()).toEqual([{ href: PRIMARY_BRAND_LOGOS.dark, media: null }]);
});

test("the live logo follows Appearance without a reload", async () => {
  mockPrefersColorScheme(false);
  applyAppearance("system");
  render(<Probe />);
  expect(screen.getByAltText("brand")).toHaveAttribute("src", PRIMARY_BRAND_LOGOS.light);
  applyAppearance("dark");
  await waitFor(() => expect(screen.getByAltText("brand")).toHaveAttribute("src", PRIMARY_BRAND_LOGOS.dark));
  applyAppearance("light");
  await waitFor(() => expect(screen.getByAltText("brand")).toHaveAttribute("src", PRIMARY_BRAND_LOGOS.light));
});

test("installAppearance paints a stored Dark choice and the matching favicon", () => {
  mockPrefersColorScheme(false);
  localStorage.setItem("bearplans.appearance", "dark");
  installAppearance();
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  expect(faviconHrefs()).toEqual([{ href: PRIMARY_BRAND_LOGOS.dark, media: null }]);
});

test("syncFavicon creates a single icon link when the document has none", () => {
  document.head.querySelectorAll('link[rel="icon"]').forEach((node) => node.remove());
  mockPrefersColorScheme(true);
  applyAppearance("system");
  syncFavicon();
  expect(faviconHrefs()).toEqual([{ href: PRIMARY_BRAND_LOGOS.dark, media: null }]);
});
