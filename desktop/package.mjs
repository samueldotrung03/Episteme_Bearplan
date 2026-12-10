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

// Dock icon from the app's lotus mark (light variant), via Quick Look, sips and iconutil.
function makeIcon() {
  const svg = path.join(root, "frontend/src/assets/logos/lotus-16b-ivory-gilded.svg");
  if (!existsSync(svg)) return undefined;
  const work = mkdtempSync(path.join(tmpdir(), "bearplans-icon-"));
  try {
    execFileSync("qlmanage", ["-t", "-s", "1024", "-o", work, svg], { stdio: "ignore" });
    const png = path.join(work, `${path.basename(svg)}.png`);
    const set = path.join(work, "icon.iconset");
    mkdirSync(set);
    for (const size of [16, 32, 128, 256, 512]) {
      execFileSync("sips", ["-z", String(size), String(size), png, "--out", path.join(set, `icon_${size}x${size}.png`)], { stdio: "ignore" });
      execFileSync("sips", ["-z", String(size * 2), String(size * 2), png, "--out", path.join(set, `icon_${size}x${size}@2x.png`)], { stdio: "ignore" });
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
  ignore: [/^\/out($|\/)/, /^\/package\.mjs$/, /^\/README\.md$/, /^\/icon\.icns$/],
});
console.log(`Built ${path.join(built, "BearPlans.app")}`);
console.log("Drag it to Applications or the Dock. It runs this checkout:", root);
