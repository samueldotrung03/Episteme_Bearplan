// A common document gives file:// entry links the same appearance storage.
(() => {
  const pages = ["week-wrap-up", "stats-forest", "assistant", "settings"];
  const base = "2026-12-09-week-wrap-up.html";
  const slug = pages.find(page => location.pathname.endsWith("2026-12-09-" + page + ".html"));
  if (slug && slug !== pages[0]) {
    const requested = location.hash.slice(1);
    location.replace(base + "#" + (pages.includes(requested) ? requested : slug));
    return;
  }
  const key = "bearplans.walkthrough.appearance";
  const valid = value => value === "dark" || value === "light" ? value : "system";
  const apply = value => {
    if (value === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = value;
    window.dispatchEvent(new Event("walkthrough-appearance"));
  };
  try { apply(valid(localStorage.getItem(key))); } catch { apply("system"); }
  window.walkthroughAppearance = {
    read: () => document.documentElement.dataset.theme || "system",
    save(value) {
      apply(valid(value));
      try { localStorage.setItem(key, valid(value)); } catch { /* Current document still follows the selection. */ }
    }
  };
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) apply(valid(event.newValue));
  });
})();
