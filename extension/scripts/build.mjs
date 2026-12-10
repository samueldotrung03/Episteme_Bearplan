import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

const shared = {
  bundle: true,
  target: "chrome116",
  platform: "browser",
  sourcemap: false,
  legalComments: "none",
};

await esbuild.build({
  ...shared,
  entryPoints: [
    path.join(root, "src/background.ts"),
    path.join(root, "src/sidepanel.ts"),
    path.join(root, "src/options.ts"),
  ],
  outdir: dist,
  format: "esm",
});

await esbuild.build({
  ...shared,
  entryPoints: [path.join(root, "src/content.ts")],
  outfile: path.join(dist, "content.js"),
  format: "iife",
});

fs.copyFileSync(path.join(root, "manifest.json"), path.join(dist, "manifest.json"));
for (const name of ["sidepanel.html", "options.html", "ui.css"]) {
  fs.copyFileSync(path.join(root, "pages", name), path.join(dist, name));
}
fs.cpSync(path.join(root, "icons"), path.join(dist, "icons"), { recursive: true });
console.log("built", dist);
