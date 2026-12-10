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
  "--color-canvas": "#f3efe9",
  "--color-surface": "#fbf9f6",
  "--color-surface-raised": "#ffffff",
  "--color-surface-sunken": "#eae4db",
  "--color-ink": "#2a2420",
  "--color-ink-muted": "#6e645b",
  "--color-ink-inverse": "#fbf9f6",
  "--color-accent": "#2f6b4f",
  "--color-on-accent": "#fbf9f6",
  "--color-wood-100": "#f1e6d6",
  "--color-wood-200": "#e3cfb3",
  "--color-wood-400": "#b98f63",
  "--color-warning": "#c98a1b",
} as const;

const DARK = {
  "--color-canvas": "#0d0b0a",
  "--color-surface": "#1a1613",
  "--color-surface-raised": "#241c14",
  "--color-surface-sunken": "#2c2318",
  "--color-ink": "#fff5d4",
  "--color-ink-muted": "#d4b878",
  "--color-ink-inverse": "#0d0b0a",
  "--color-line": "rgba(255, 245, 212, 0.14)",
  "--color-line-strong": "rgba(255, 245, 212, 0.24)",
  "--color-accent": "#f5c451",
  "--color-accent-hover": "#f6ca61",
  "--color-accent-pressed": "#ecbd4e",
  "--color-accent-soft": "rgba(245, 196, 81, 0.28)",
  "--color-accent-focus": "#f5c451",
  "--color-accent-progress": "#f5c451",
  "--color-on-accent": "#0d0b0a",
  "--focus": "var(--color-accent-focus)",
  "--color-wood-100": "#3f2e16",
  "--color-wood-200": "#966a1a",
  "--color-wood-400": "#cc9b3b",
  "--color-warning": "#eec978",
  "--color-glass": "rgba(26, 22, 19, 0.72)",
  "--border": "#3f2e16",
  "--error": "#e8897a",
  "--tree-ground": "#3f2e16",
  "--tree-pine-bark": "#c79738",
  "--tree-oak-bark": "#c79738",
} as const;

const OLD_DARK = [
  "#171513", "#1f1c19", "#27231f", "#2f2a25", "#f1ece6", "#ab9f94",
  "#0e1a13", "#3b3024", "#6b5641", "#c9a072", "#3a342e", "#ff8a8f",
  "#d9b98f", "rgba(241, 236, 230", "rgba(39, 35, 31", "rgba(31, 28, 25",
  "rgba(255, 255, 255, 0.12)",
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

test("light theme tokens are unchanged", () => {
  const light = declarations(styles, ":root {");
  for (const [token, value] of Object.entries(LIGHT)) {
    expect(light[token]).toBe(value);
  }
});

test("both dark selectors carry the nocturne palette and stay in sync", () => {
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
  const accent = DARK["--color-accent"];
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
  expect(contrast(onAccent, accent)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(onAccent, DARK["--color-accent-hover"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(onAccent, DARK["--color-accent-pressed"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(DARK["--color-accent-hover"], DARK["--color-canvas"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(DARK["--color-accent-hover"], DARK["--color-surface-raised"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(DARK["--color-accent-pressed"], DARK["--color-canvas"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(DARK["--color-accent-focus"], DARK["--color-surface-raised"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(DARK["--error"], DARK["--color-canvas"])).toBeGreaterThanOrEqual(3);
  expect(contrast(DARK["--color-warning"], DARK["--color-canvas"])).toBeGreaterThanOrEqual(3);
});

test("dark gilt accent stays distinct from wood rows and muted text", () => {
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
  expect(stats).toContain("--stats-wood-700: #f0ce82");
  expect(stats).toContain("--stats-state-selected: rgba(255, 245, 212, 0.12)");
});

test("the forest moon uses nocturne gilt, not paper grey", () => {
  expect(forest).toContain('stopColor="#fff5d4"');
  expect(forest).toContain('stopColor="#f7e3aa"');
  expect(forest).toContain('stopColor="#eec978"');
  expect(styles).toMatch(/\.forest-scene \.forest-moon \{ fill: #fff5d4; \}/);
});
