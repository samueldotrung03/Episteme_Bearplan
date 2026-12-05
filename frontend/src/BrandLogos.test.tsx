import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, vi } from "vitest";
import App from "./App";
import { applyAppearance } from "./appearance";
import { BACKUP_BRAND_LOGOS, PRIMARY_BRAND_LOGOS } from "./assets/logos";

const logoFiles = [
  "./assets/logos/lotus-16a-gilded-nocturne.svg",
  "./assets/logos/lotus-16b-ivory-gilded.svg",
  "./assets/logos/lotus-20a-royal-crown-duotone.svg",
  "./assets/logos/lotus-20c-obsidian-heart-duotone.svg",
];
const logoSources = import.meta.glob("./assets/logos/*.svg", { query: "?raw", import: "default", eager: true });

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    if (url.startsWith("/api/projects")) return json({ projects: [] });
    if (url.startsWith("/api/planning")) return json({
      today: "2026-11-27", timezone: "America/Los_Angeles", week_start: "2026-11-23", week_end: "2026-11-29",
      tasks: [], placements: [], done_weeks: [], done_completed: 0, done_unplanned: [], source_markers: {},
    });
    if (url.startsWith("/api/timer")) return json({ server_now: "2026-11-27T16:00:00.000000Z", active_session: null, last_session: null });
    if (url.startsWith("/api/streaks")) return json({ today: "2026-11-27", timezone: "America/Los_Angeles", threshold_microseconds: 1, current_streak: 0, streak_through: null, days: [] });
    if (url.startsWith("/api/forest")) return json({ trees: [] });
    if (url.startsWith("/api/shop")) return json({ balance: 0, coins_per_minute: 1, species: [], recent_entries: [] });
    if (url.startsWith("/api/tasks")) return json({ tasks: [], progress: { completed: 0, total: 0 } });
    return json({});
  });
});

test("the logo folder holds the four chosen SVG marks", () => {
  expect(Object.keys(logoSources).sort()).toEqual([...logoFiles].sort());
  for (const text of Object.values(logoSources)) {
    const source = String(text).trim();
    expect(source.startsWith("<svg")).toBe(true);
    expect(source.endsWith("</svg>")).toBe(true);
  }
});

test("primary and backup maps point at the chosen marks", () => {
  expect(PRIMARY_BRAND_LOGOS.dark).toMatch(/lotus-16a-gilded-nocturne|data:image\/svg\+xml/);
  expect(PRIMARY_BRAND_LOGOS.light).toMatch(/lotus-16b-ivory-gilded|data:image\/svg\+xml/);
  expect(BACKUP_BRAND_LOGOS.dark).toMatch(/lotus-20a-royal-crown-duotone|data:image\/svg\+xml/);
  expect(BACKUP_BRAND_LOGOS.light).toMatch(/lotus-20c-obsidian-heart-duotone|data:image\/svg\+xml/);
  expect(new Set([PRIMARY_BRAND_LOGOS.dark, PRIMARY_BRAND_LOGOS.light, BACKUP_BRAND_LOGOS.dark, BACKUP_BRAND_LOGOS.light]).size).toBe(4);
});

test("the app bar uses the primary lotus for the effective theme", async () => {
  applyAppearance("light");
  render(<App />);
  expect(await screen.findByRole("heading", { name: "BearPlans", level: 1 })).toBeVisible();
  const image = document.querySelector("img.app-brand-logo.app-brand-mark");
  expect(image).not.toBeNull();
  expect(image).toHaveAttribute("src", PRIMARY_BRAND_LOGOS.light);
  expect(image).toHaveAttribute("width", "28");
  expect(image).toHaveAttribute("height", "28");
  expect(image).toHaveAttribute("alt", "");
  expect(image).toHaveAttribute("aria-hidden", "true");
  expect(document.querySelector(".app-brand picture")).toBeNull();
  expect(document.querySelector(".app-brand .icon-tree")).toBeNull();
});

test("the app bar swaps to the dark lotus when Appearance is Dark", async () => {
  applyAppearance("light");
  render(<App />);
  const image = await screen.findByRole("heading", { name: "BearPlans", level: 1 }).then(
    (heading) => heading.parentElement?.querySelector("img.app-brand-mark"),
  );
  expect(image).toHaveAttribute("src", PRIMARY_BRAND_LOGOS.light);
  applyAppearance("dark");
  await waitFor(() => expect(document.querySelector("img.app-brand-mark")).toHaveAttribute("src", PRIMARY_BRAND_LOGOS.dark));
});
