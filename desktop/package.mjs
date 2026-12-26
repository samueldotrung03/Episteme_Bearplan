// Build BearPlans.app (macOS) into desktop/out/. The app is only the window: it runs
// launch.py from this checkout, so code, the interface build and your data stay where
// they are. Rebuild the app only when desktop/ itself changes.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packager } from "@electron/packager";

if (process.platform !== "darwin") throw new Error("npm run package builds the macOS app only.");
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const out = path.join(here, "out");
const which = (tool) => {
  const found = spawnSync("/usr/bin/which", [tool], { encoding: "utf8" });
  return found.status === 0 ? path.dirname(found.stdout.trim()) : null;
};

// Where to find the checkout and the tools launch.py needs once opened from Finder.
writeFileSync(path.join(here, "desktop.json"), `${JSON.stringify({
  root,
  path: [which("python3"), which("npm"), which("node")].filter(Boolean),
}, null, 2)}\n`);

// Dock icon from the bear drawings exported from Figma, via sips and iconutil. The
// small drawing has heavier lines, so it is used at 16 and 32 px.
function makeIcon() {
  const full = path.join(here, "icon/icon-full.png");
  const small = path.join(here, "icon/icon-small.png");
  if (!existsSync(full) || !existsSync(small)) return undefined;
  const work = mkdtempSync(path.join(tmpdir(), "bearplans-icon-"));
  try {
    const set = path.join(work, "icon.iconset");
    mkdirSync(set);
    const draw = (pixels, name) => execFileSync("sips",
      ["-z", String(pixels), String(pixels), pixels <= 32 ? small : full, "--out", path.join(set, name)], { stdio: "ignore" });
    for (const size of [16, 32, 128, 256, 512]) {
      draw(size, `icon_${size}x${size}.png`);
      draw(size * 2, `icon_${size}x${size}@2x.png`);
    }
    const icns = path.join(here, "icon.icns");
    execFileSync("iconutil", ["-c", "icns", set, "-o", icns]);
    return icns;
  } catch (error) {
    console.warn(`No custom icon (${error.message}); using Electron's.`);
    return undefined;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const icon = makeIcon();
rmSync(out, { recursive: true, force: true });
const [built] = await packager({
  dir: here,
  out,
  name: "BearPlans",
  appBundleId: "local.bearplans.desktop",
  appCategoryType: "public.app-category.productivity",
  platform: "darwin",
  arch: process.arch,
  icon,
  overwrite: true,
  prune: true,
  ignore: [/^\/out($|\/)/, /^\/package\.mjs$/, /^\/README\.md$/, /\.test\.cjs$/, /^\/icon\.icns$/, /^\/icon($|\/)/],
});
console.log(`Built ${path.join(built, "BearPlans.app")}`);
console.log("Drag it to Applications or the Dock. It runs this checkout:", root);
