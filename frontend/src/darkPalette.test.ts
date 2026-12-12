// Vitest can read the stylesheet, and this project does not include Node types.
// @ts-expect-error TS2591
import { readFileSync } from "node:fs";
// @ts-expect-error TS2591
import { join } from "node:path";
import { expect, test } from "vitest";

const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd();
const read = (name: string) => readFileSync(join(cwd, name), "utf8");

const styles = read("src/styles.css");
const stats = read("src/atelier-stats.css");
const track = read("src/atelier-track.css");
const calendar = read("src/atelier-calendar.css");
const assistant = read("src/atelier-assistant.css");
const settings = read("src/atelier-settings.css");
const drawer = read("src/atelier-projects-drawer.css");
const forest = read("src/Forest.tsx");

const LIGHT = {
  "--color-canvas": "#fbf8f1",
  "--color-surface": "#fdfbf6",
  "--color-surface-raised": "#ffffff",
  "--color-surface-sunken": "#efeae0",
  "--color-ink": "#1b1a17",
  "--color-ink-muted": "#55524b",
  "--color-ink-inverse": "#fbf8f1",
  "--color-accent": "#1f4fb8",
  "--color-accent-ink": "#1f4fb8",
  "--color-accent-pale": "#e6ecf8",
  "--color-on-accent": "#ffffff",
  "--color-sepia": "#8b6b4a",
  "--color-wood-100": "#f3ebe0",
  "--color-wood-200": "#e2d2bd",
  "--color-wood-400": "#8b6b4a",
  "--color-warning": "#c98a1b",
  "--tree-pine": "#2f6b4f",
} as const;

const DARK = {
  "--color-canvas": "#16140f",
  "--color-surface": "#1f1c16",
  "--color-surface-raised": "#27231c",
  "--color-surface-sunken": "#2d2921",
  "--color-ink": "#efe9dc",
  "--color-ink-muted": "#b8b0a0",
  "--color-ink-inverse": "#16140f",
  "--color-line": "rgba(239, 233, 220, 0.12)",
  "--color-line-strong": "rgba(239, 233, 220, 0.22)",
  "--color-accent": "#3d68d6",
  "--color-accent-hover": "#3862cc",
  "--color-accent-pressed": "#345cc4",
  "--color-accent-soft": "rgba(147, 173, 240, 0.28)",
  "--color-accent-focus": "#93adf0",
  "--color-accent-progress": "#93adf0",
  "--color-accent-ink": "#93adf0",
  "--color-accent-pale": "#222b45",
  "--color-on-accent": "#ffffff",
  "--color-sepia": "#c7a67f",
  "--focus": "var(--color-accent-focus)",
  "--color-wood-100": "#2e261c",
  "--color-wood-200": "#6b5540",
  "--color-wood-400": "#c7a67f",
  "--color-warning": "#eec978",
  "--color-glass": "rgba(31, 28, 22, 0.72)",
  "--border": "#3a342a",
  "--error": "#e8897a",
  "--tree-ground": "#2e261c",
  "--tree-pine": "#6fa184",
} as const;

const OLD_DARK = [
  "#171513", "#1f1c19", "#27231f", "#2f2a25", "#f1ece6", "#ab9f94",
  "#0e1a13", "#3b3024", "#6b5641", "#c9a072", "#3a342e", "#ff8a8f",
  "#d9b98f", "rgba(241, 236, 230", "rgba(39, 35, 31", "rgba(31, 28, 25",
  "rgba(255, 255, 255, 0.12)",
  // the gilded-nocturne night that the atelier look replaced on Dec 11
  "#0d0b0a", "#1a1613", "#f5c451", "#d4b878", "rgba(255, 245, 212", "rgba(42, 36, 32",
];

function declarations(css: string, marker: string): Record<string, string> {
  const start = css.indexOf(marker);
  if (start < 0) throw new Error(`missing ${marker}`);
  const open = css.indexOf("{", start);
  let depth = 0;
  let end = open;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) { end = i; break; }
    }
  }
  const body = css.slice(open + 1, end);
  const tokens: Record<string, string> = {};
  for (const match of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    tokens[match[1]] = match[2].trim().toLowerCase();
  }
  return tokens;
}

function lin(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function hexLum(hex: string): number {
  const value = hex.replace("#", "");
  const r = Number.parseInt(value.slice(0, 2), 16);
  const g = Number.parseInt(value.slice(2, 4), 16);
  const b = Number.parseInt(value.slice(4, 6), 16);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const L1 = hexLum(a);
  const L2 = hexLum(b);
  const hi = Math.max(L1, L2);
  const lo = Math.min(L1, L2);
  return (hi + 0.05) / (lo + 0.05);
}

function lab(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map((index) => {
    const s = Number.parseInt(value.slice(index, index + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const [r, g, b] = channels;
  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
  const z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;
  const cube = (t: number) => (t > 0.008856 ? t ** (1 / 3) : 7.787 * t + 16 / 116);
  const fx = cube(x);
  const fy = cube(y);
  const fz = cube(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function deltaE(a: string, b: string): number {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

test("light theme carries the atelier daylight palette", () => {
  const light = declarations(styles, ":root {");
  for (const [token, value] of Object.entries(LIGHT)) {
    expect(light[token]).toBe(value);
  }
});

test("both dark selectors carry the atelier night palette and stay in sync", () => {
  const systemDark = declarations(styles, "@media (prefers-color-scheme: dark)");
  const explicitDark = declarations(styles, ":root[data-theme=\"dark\"] {");
  expect(systemDark).toEqual(explicitDark);
  for (const [token, value] of Object.entries(DARK)) {
    expect(systemDark[token]).toBe(value);
  }
});

test("dark text and UI contrast meets WCAG AA", () => {
  const ink = DARK["--color-ink"];
  const muted = DARK["--color-ink-muted"];
  const accent = DARK["--color-accent-ink"];
  const onAccent = DARK["--color-on-accent"];
  const wood400 = DARK["--color-wood-400"];
  const wood100 = DARK["--color-wood-100"];
  const surfaces = [
    DARK["--color-canvas"],
    DARK["--color-surface"],
    DARK["--color-surface-raised"],
    DARK["--color-surface-sunken"],
  ];
  for (const surface of surfaces) {
    expect(contrast(ink, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(muted, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(accent, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(wood400, surface)).toBeGreaterThanOrEqual(3);
  }
  expect(contrast(ink, wood100)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(onAccent, DARK["--color-accent"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(onAccent, DARK["--color-accent-hover"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(onAccent, DARK["--color-accent-pressed"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(DARK["--color-accent-focus"], DARK["--color-surface-raised"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(DARK["--error"], DARK["--color-canvas"])).toBeGreaterThanOrEqual(3);
  expect(contrast(DARK["--color-warning"], DARK["--color-canvas"])).toBeGreaterThanOrEqual(3);
});

test("dark lapis accent stays distinct from wood rows and muted text", () => {
  const accent = DARK["--color-accent"];
  const apart = [
    DARK["--color-ink-muted"],
    DARK["--color-wood-100"],
    DARK["--color-wood-200"],
    DARK["--color-wood-400"],
    DARK["--color-ink"],
    DARK["--color-warning"],
  ];
  for (const other of apart) {
    expect(accent).not.toBe(other);
    expect(deltaE(accent, other)).toBeGreaterThanOrEqual(15);
  }
  expect(styles).not.toContain("#5fae86");
  expect(styles).not.toContain("#3d8a66");
  expect(styles).toMatch(/input\[type="radio"\][\s\S]*accent-color:\s*var\(--accent\)/);
  expect(styles).toMatch(/\.day-choice-on\s*\{[^}]*color: var\(--color-ink-inverse\)/);
  expect(styles).toMatch(/\.day-choice-pill\s*\{[^}]*background: var\(--color-ink\)/);
  expect(styles).toContain(".chip-on { background: var(--color-ink); color: var(--color-ink-inverse); }");
});

test("dark CSS no longer uses the previous cool or grey night values", () => {
  const darkCss = [styles, stats, track, calendar, assistant, settings, drawer].join("\n");
  for (const leftover of OLD_DARK) {
    expect(darkCss.toLowerCase()).not.toContain(leftover.toLowerCase());
  }
  expect(styles).not.toMatch(/--color-canvas:\s*#000\b/);
  expect(DARK["--color-canvas"]).not.toBe("#000000");
});

test("charts keep DNA roles in dark: ink series, wood comparison, accent highlight", () => {
  expect(stats).toMatch(/\.atelier-stats-bar \{[\s\S]*var\(--color-ink\)/);
  expect(stats).toMatch(/li\.is-today \.atelier-stats-bar \{[\s\S]*var\(--color-accent\)/);
  expect(stats).toMatch(/\.is-goal \{[\s\S]*var\(--color-wood-400\)/);
  expect(stats).toContain("--stats-wood-700: #d9bf9c");
  expect(stats).toContain("--stats-state-selected: rgba(239, 233, 220, 0.12)");
});

test("the forest moon stays warm parchment and gold, not paper grey", () => {
  expect(forest).toContain('stopColor="#fff5d4"');
  expect(forest).toContain('stopColor="#f7e3aa"');
  expect(forest).toContain('stopColor="#eec978"');
  expect(styles).toMatch(/\.forest-scene \.forest-moon \{ fill: #efe9dc; \}/);
});

test("light text and the lapis action meet WCAG AA", () => {
  const surfaces = [LIGHT["--color-canvas"], LIGHT["--color-surface"], LIGHT["--color-surface-raised"], LIGHT["--color-surface-sunken"]];
  for (const surface of surfaces) {
    expect(contrast(LIGHT["--color-ink"], surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(LIGHT["--color-ink-muted"], surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(LIGHT["--color-accent-ink"], surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(LIGHT["--color-wood-400"], surface)).toBeGreaterThanOrEqual(3);
  }
  expect(contrast(LIGHT["--color-on-accent"], LIGHT["--color-accent"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(LIGHT["--color-accent-ink"], LIGHT["--color-accent-pale"])).toBeGreaterThanOrEqual(4.5);
});

test("forest trees keep their own pine instead of following the lapis accent", () => {
  for (const marker of [":root {", ":root[data-theme=\"dark\"] {"]) {
    const tokens = declarations(styles, marker);
    expect(tokens["--tree-pine"]).not.toContain("accent");
    expect(tokens["--tree-highlight"]).not.toContain("accent");
  }
});
