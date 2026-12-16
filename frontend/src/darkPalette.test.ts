// Vitest can read the stylesheet, and this project does not include Node types.
// @ts-expect-error TS2591
import { readFileSync } from "node:fs";
// @ts-expect-error TS2591
import { join } from "node:path";
import { expect, test } from "vitest";

const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd();
const read = (name: string) => readFileSync(join(cwd, name), "utf8");

const styles = read("src/styles.css");
const insights = read("src/atelier-insights.css");
const track = read("src/atelier-track.css");
const calendar = read("src/atelier-calendar.css");
const settings = read("src/atelier-settings.css");
const projects = read("src/atelier-projects.css");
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
  "--color-sepia": "#6f5237",
  "--color-wood-100": "#f3ebe0",
  "--color-wood-200": "#e2d2bd",
  "--color-wood-400": "#8b6b4a",
  "--color-warning": "#c98a1b",
  "--tree-pine": "#2f6b4f",
} as const;

const DARK = {
  "--color-canvas": "#121214",
  "--color-surface": "#1c1c1f",
  "--color-surface-raised": "#2a2a2e",
  "--color-surface-sunken": "#0d0d0f",
  "--color-ink": "#f2f1ee",
  "--color-ink-muted": "#c9c8c4",
  "--color-ink-tertiary": "#a9a8a4",
  "--color-ink-inverse": "#121214",
  "--color-line": "rgba(255, 255, 255, 0.12)",
  "--color-line-strong": "rgba(255, 255, 255, 0.22)",
  "--color-accent": "#3c66d4",
  "--color-accent-hover": "#3860cc",
  "--color-accent-pressed": "#3359c3",
  "--color-accent-soft": "rgba(157, 184, 245, 0.28)",
  "--color-accent-focus": "#9db8f5",
  "--color-accent-progress": "#9db8f5",
  "--color-accent-ink": "#9db8f5",
  "--color-accent-pale": "#1f2638",
  "--color-on-accent": "#ffffff",
  "--color-sepia": "#d9bc94",
  "--focus": "var(--color-accent-focus)",
  "--color-wood-100": "#262522",
  "--color-wood-200": "#5c5750",
  "--color-wood-400": "#d9bc94",
  "--color-warning": "#f0cf85",
  "--color-glass": "rgba(28, 28, 31, 0.72)",
  "--border": "#38383c",
  "--error": "#f2998d",
  "--tree-ground": "#26262a",
  "--tree-pine": "#6fa184",
} as const;

const OLD_DARK = [
  "#171513", "#1f1c19", "#27231f", "#2f2a25", "#f1ece6", "#ab9f94",
  "#0e1a13", "#3b3024", "#6b5641", "#c9a072", "#3a342e", "#ff8a8f",
  "#d9b98f", "rgba(241, 236, 230", "rgba(39, 35, 31", "rgba(31, 28, 25",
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
  // Two background levels: elevated surfaces sit lighter than the base, raised controls lighter again.
  expect(hexLum(DARK["--color-surface"])).toBeGreaterThan(hexLum(DARK["--color-canvas"]));
  expect(hexLum(DARK["--color-surface-raised"])).toBeGreaterThan(hexLum(DARK["--color-surface"]));
  // Three text levels, all readable on the base and the elevated level; the page is neutral, not olive.
  for (const surface of [DARK["--color-canvas"], DARK["--color-surface"], DARK["--color-surface-raised"]]) {
    expect(contrast(DARK["--color-ink-tertiary"], surface)).toBeGreaterThanOrEqual(4.5);
  }
  expect(contrast(DARK["--color-ink-tertiary"], DARK["--color-canvas"])).toBeLessThan(contrast(muted, DARK["--color-canvas"]));
  for (const base of [DARK["--color-canvas"], DARK["--color-surface"], DARK["--color-surface-raised"]]) {
    const channels = [1, 3, 5].map((i) => Number.parseInt(base.slice(i, i + 2), 16));
    expect(Math.max(...channels) - Math.min(...channels)).toBeLessThanOrEqual(6);
  }
  // Lapis fill keeps white text readable and stands off the elevated surface (non-text 3:1).
  expect(contrast(DARK["--color-accent"], DARK["--color-surface"])).toBeGreaterThanOrEqual(3);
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
});

test("dark CSS no longer uses the previous cool or grey night values", () => {
  const darkCss = [styles, insights, track, calendar, settings, projects].join("\n");
  for (const leftover of OLD_DARK) {
    expect(darkCss.toLowerCase()).not.toContain(leftover.toLowerCase());
  }
  expect(styles).not.toMatch(/--color-canvas:\s*#000\b/);
  expect(DARK["--color-canvas"]).not.toBe("#000000");
});

test("charts keep DNA roles in dark: ink series, ink today highlight (as in the prototype), sepia goal", () => {
  expect(insights).toMatch(/\.ins-bar \{[\s\S]*var\(--color-ink\)/);
  expect(insights).toMatch(/\.ins-bars li\.is-today \.ins-bar \{[\s\S]*var\(--color-ink\)/);
  expect(insights).toMatch(/\.ins-goal \{[^}]*var\(--color-sepia\)/);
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
