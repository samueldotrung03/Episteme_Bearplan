import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { walkthroughPages } from "./pages-build.mjs";
const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.resolve(here, "../../../frontend");
const resolve = createRequire(path.join(frontend, "package.json")).resolve;
const { build } = await import(pathToFileURL(resolve("vite")));
await build({
  root: frontend,
  plugins: [walkthroughPages()],
  configFile: path.join(frontend, "vite.config.ts"),
  resolve: { alias: {
    "react-dom": path.join(frontend, "node_modules/react-dom"),
    "react": path.join(frontend, "node_modules/react"),
    "@": path.join(frontend, "src")
  }},
  define: { "process.env.NODE_ENV": '"production"' },
  build: {
    outDir: here, emptyOutDir: false,
    lib: { entry: path.join(here, "controls.jsx"), formats: ["iife"], name: "WalkthroughGlass", fileName: () => "controls.js", cssFileName: "kit" }
  }
});
