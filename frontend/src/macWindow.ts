const KEY = "bearplans.window";

/** The desktop shell opens the app with `?window=mac`. Remember it for this window only (a link or a
 * reload may drop the query) and mark the page, so the top bar makes room for the traffic lights. */
export function installMacWindow(search = window.location.search): void {
  let mac = new URLSearchParams(search).get("window") === "mac";
  try {
    if (mac) sessionStorage.setItem(KEY, "mac");
    else mac = sessionStorage.getItem(KEY) === "mac";
  } catch {
    // Storage can be blocked. The query alone still marks this load.
  }
  if (mac) document.documentElement.dataset.window = "mac";
  else delete document.documentElement.dataset.window;
}
