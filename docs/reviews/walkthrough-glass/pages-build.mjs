// Bundle the same offline HTML entry points for in-place navigation on file://.
import { readFileSync } from "node:fs";
const slugs = ["week-wrap-up", "stats-forest", "assistant", "settings"];
export function walkthroughPages() {
  return {
    name: "walkthrough-pages",
    resolveId(id) { if (id === "virtual:walkthrough-pages") return "\0" + id; },
    load(id) {
      if (id !== "\0virtual:walkthrough-pages") return;
      const pages = slugs.map(slug => {
        const file = new URL("../2026-12-09-" + slug + ".html", import.meta.url);
        this.addWatchFile(file.pathname);
        const html = readFileSync(file, "utf8");
        const take = regex => html.match(regex)[1];
        const bodyStyle = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)]
          .map(match => match[1]).filter(css => !css.startsWith("@layer")).join("\n");
        const data = { title: take(/<title>(.*?)<\/title>/), main: take(/(<main\b[\s\S]*?<\/main>)/),
          caption: take(/<header>.*?<small>(.*?)<\/small>/), css: bodyStyle };
        const bootstrap = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
        return JSON.stringify(slug) + ":{..." + JSON.stringify(data) + ",start(WalkthroughGlass){" + bootstrap + "}}";
      });
      return "export default {" + pages.join(",") + "}";
    }
  };
}
