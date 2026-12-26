// BearPlans desktop shell. The app itself is unchanged: this starts the same local
// service that `python3 launch.py` starts (Python + SQLite, bound to 127.0.0.1) and
// shows it in its own window. Quitting stops that service gracefully.
//
// - The repository root comes from BEARPLANS_ROOT, then `desktop.json` (written by
//   `npm run package` into the packaged app), then the folder above this one.
// - BEARPLANS_DATA_DIR and BEARPLANS_PORT pass straight through to the launcher.
// - If BearPlans is already running for the same data folder, the window shows that
//   instance and quitting leaves it running (it belongs to whoever started it).

const { app, BrowserWindow, dialog, ipcMain, powerMonitor, screen, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { createInterface } = require("node:readline");
const notify = require("./notify.cjs");

const STOP_GRACE_MS = 20000;
const REMINDERS_GRACE_MS = 2000; // for notifications still being shown when the app quits
const TEST_PAUSE_MS = 3000;      // after each test notification
const onMac = process.platform === "darwin";
const OUTPUT_LINES = 40;
const MIN_SIZE = [640, 560];
const MINI = { width: 320, height: 150, minimum: [280, 120], margin: 12 };
// Showing on every desktop must not turn BearPlans into an app without a Dock icon or menu, or a
// closed window could not be reopened. So the mini timer stays off other apps' full-screen spaces.
const KEEP_IN_DOCK = { skipTransformProcessType: true };

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, "desktop.json"), "utf8"));
  } catch {
    return {};
  }
}

const config = readConfig();
const root = process.env.BEARPLANS_ROOT || config.root || path.resolve(__dirname, "..");

// An app opened from Finder gets a bare PATH; add the usual places for python3 and npm
// (launch.py may need npm to rebuild the interface), plus those recorded at packaging.
const searchPath = [
  ...(config.path || []),
  ...(process.env.PATH || "").split(path.delimiter),
  "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin",
  "/Library/Frameworks/Python.framework/Versions/Current/bin",
].filter((item, index, all) => item && all.indexOf(item) === index).join(path.delimiter);

let win = null;
let fullBounds = null;    // the window's full-size bounds while it is the mini timer
let wantMini = false;     // the last size asked for; it can change while the window leaves full screen
let backToFullScreen = false; // the mini timer started from full screen
let service = null;       // the launcher we started, while it runs
let serviceUrl = null;    // where the app is served
let ownsService = false;  // false when we joined an instance someone else started
let quitting = false;
let quietStart = false;   // started by login: no window until someone asks for one
let reminders = null;     // asks the service for due notifications, while it runs
const showing = new Set();          // collections whose notifications are still being shown
const quit = new AbortController(); // tells them that the app is quitting
let waiting = false;      // quitting waits for them
let waited = false;       // that wait is over
let testPaused = false;   // a test notification is being sent, or was a moment ago
let failure = null;      // why the service is not running, until the person tries again
const output = [];

const logFile = () => path.join(app.getPath("logs"), "launcher.log");

function remember(line, mayAnnounce) {
  fs.appendFile(logFile(), `${line}\n`, () => undefined);
  if (!line.trim()) return;
  output.push(line);
  if (output.length > OUTPUT_LINES) output.shift();
  if (!mayAnnounce) return;
  const ready = line.match(/^\s*open:\s+(http:\/\/(?:127\.0\.0\.1|localhost):\d+\/)\s+\(Ctrl\+C to stop\)$/);
  const joined = line.match(/^BearPlans is already running for .* at (http:\/\/(?:127\.0\.0\.1|localhost):\d+\/) with this build\.$/);
  if (ready || joined) showApp((ready || joined)[1], Boolean(ready));
}

function page(title, detail) {
  const html = `<!doctype html><meta charset="utf-8"><title>BearPlans</title>
<style>
  :root { color-scheme: light dark; font: 15px/1.5 -apple-system, system-ui, sans-serif; }
  body { margin: 0; display: grid; place-items: center; height: 100vh; background: #f3efe9; color: #2a2420;${onMac ? " -webkit-app-region: drag;" : ""} }
  main { max-width: 34rem; padding: 2rem; text-align: center; }
  h1 { font-size: 20px; font-weight: 600; margin: 0 0 .5rem; }
  p { margin: 0; color: #6e645b; white-space: pre-wrap; }
  @media (prefers-color-scheme: dark) { body { background: #171513; color: #f1ece6; } p { color: #ab9f94; } }
</style><main><h1>${title}</h1><p>${detail}</p></main>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

const failedPage = () => page("BearPlans couldn’t start", failure);

// The page draws its own bar around the traffic lights when it is told it is in the Mac window.
// `serviceUrl` stays without the query, because the external-link rule compares against it.
const appAddress = () => (onMac ? `${serviceUrl}?window=mac` : serviceUrl);

// A page of the app opened in the browser is not in the Mac window.
function browserAddress(url) {
  if (!serviceUrl || !url.startsWith(serviceUrl)) return url;
  const address = new URL(url);
  address.searchParams.delete("window");
  return address.href;
}

function createWindow() {
  quietStart = false;
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: MIN_SIZE[0],
    minHeight: MIN_SIZE[1],
    title: "BearPlans",
    backgroundColor: "#f3efe9",
    show: false,
    // Centre the traffic lights in the page's 52 px bar.
    ...(onMac ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 20, y: 19 } } : {}),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, "preload.cjs") },
  });
  win.once("ready-to-show", () => win.show());
  win.on("close", () => { if (win && fullBounds && !win.isDestroyed()) unpin(win); });
  win.on("closed", () => { win = null; fullBounds = null; wantMini = false; backToFullScreen = false; });

  // Stay on the local app; anything else opens in the default browser.
  const external = (url) => /^https?:\/\//.test(url) && !(serviceUrl && url.startsWith(serviceUrl));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/.test(url)) void shell.openExternal(browserAddress(url));
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (external(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  if (failure) void win.loadURL(failedPage());
  else void win.loadURL(serviceUrl ? appAddress() : page("Starting BearPlans…", "Getting your plan ready. The first start may take a minute while it sets up."));
}

function unpin(target) {
  target.setVisibleOnAllWorkspaces(false, KEEP_IN_DOCK);
  target.setAlwaysOnTop(false);
}

async function enterMini() {
  wantMini = true;
  if (fullBounds) return;
  const target = win;
  const fromFullScreen = target.isFullScreen();
  if (fromFullScreen) {
    // A full-screen window ignores a new size until it has left full screen.
    await new Promise((resolve) => { target.once("leave-full-screen", resolve); target.setFullScreen(false); });
    if (win !== target || fullBounds) return;
    if (!wantMini) { target.setFullScreen(true); return; } // Cancelled meanwhile, by a reload or an error page.
  }
  backToFullScreen = fromFullScreen;
  fullBounds = target.getBounds();
  const { x, y, width } = screen.getDisplayMatching(fullBounds).workArea;
  target.setFullScreenable(false);
  target.setMinimumSize(...MINI.minimum);
  target.setBounds({ x: x + width - MINI.width - MINI.margin, y: y + MINI.margin, width: MINI.width, height: MINI.height });
  target.setAlwaysOnTop(true, "floating");
  target.setVisibleOnAllWorkspaces(true, KEEP_IN_DOCK);
}

function leaveMini() {
  wantMini = false;
  if (!win || !fullBounds) return;
  unpin(win);
  win.setBounds(fullBounds);
  win.setMinimumSize(...MIN_SIZE);
  win.setFullScreenable(true);
  fullBounds = null;
  if (backToFullScreen) win.setFullScreen(true);
  backToFullScreen = false;
}

// Only the app's own page in this window, not a frame inside it, may ask.
function fromApp(event) {
  if (!win || event.sender !== win.webContents) return false;
  const frame = event.senderFrame; // null once the frame is gone
  if (!frame || frame !== event.sender.mainFrame) return false;
  return Boolean(serviceUrl) && frame.url.startsWith(serviceUrl);
}

ipcMain.handle("bearplans:set-mini", async (event, on) => {
  if (!fromApp(event) || typeof on !== "boolean") return false;
  if (on) await enterMini();
  else leaveMini();
  return on === Boolean(fullBounds);
});

// A login item is the app that asks for it, so a development run would register plain Electron.
const canOpenAtLogin = () => onMac && app.isPackaged;
const ONLY_INSTALLED = "Only in the installed app";
const NOT_ALLOWED = "This page can’t change that setting.";
const NEEDS_APPROVAL = "Waiting for your approval in System Settings › General › Login Items";
const NOT_ACCEPTED = "macOS didn’t accept the change. Check BearPlans in System Settings › General › Login Items.";

function readOpenAtLogin() {
  const { openAtLogin, status } = app.getLoginItemSettings();
  // Until it is approved, the item is registered but does not open anything.
  if (status === "requires-approval") return { on: false, reason: NEEDS_APPROVAL };
  return { on: openAtLogin === true };
}

ipcMain.handle("bearplans:get-open-at-login", (event) => {
  if (!fromApp(event)) return { supported: false, on: false, reason: NOT_ALLOWED };
  if (!canOpenAtLogin()) return { supported: false, on: false, reason: ONLY_INSTALLED };
  return { supported: true, ...readOpenAtLogin() };
});

ipcMain.handle("bearplans:set-open-at-login", (event, on) => {
  if (!fromApp(event) || typeof on !== "boolean") return { ok: false, on: false, reason: NOT_ALLOWED };
  if (!canOpenAtLogin()) return { ok: false, on: false, reason: ONLY_INSTALLED };
  app.setLoginItemSettings({ openAtLogin: on });
  // The call returns nothing and can fail silently, so report what the system says now.
  const now = readOpenAtLogin();
  return now.on === on ? { ok: true, on } : { ok: false, on: now.on, reason: now.reason ?? NOT_ACCEPTED };
});

function log(line) {
  if (!quitting) {
    fs.appendFile(logFile(), `${line}\n`, () => undefined);
    return;
  }
  try {
    fs.appendFileSync(logFile(), `${line}\n`); // The app may be gone before a later write is done.
  } catch {
    // A log that cannot be written must not hold up quitting.
  }
}
const deliver = (note) => notify.deliver(note, undefined, { log });

// Needs no window, so it also works after a start at login. Not on other systems: the service hands
// each notification out once, and they could not show it.
function startReminders() {
  if (!onMac) return;
  const url = serviceUrl;
  reminders = notify.scheduler({
    collect: () => {
      const work = notify.collectAndShow({ serviceUrl: url, fetch, deliver, log, quit: quit.signal });
      showing.add(work);
      return work.finally(() => showing.delete(work));
    },
    powerMonitor, now: () => new Date(), setTimeout, clearTimeout,
  });
  reminders.start();
}

function stopReminders() {
  reminders?.stop();
  reminders = null;
}

/** Whether quitting must wait for notifications the service has already handed out. It quits again
 * by itself once they are shown, or after REMINDERS_GRACE_MS. */
function waitForReminders() {
  if (waited || !showing.size) return false;
  if (waiting) return true;
  waiting = true;
  const done = () => {
    if (waited) return;
    waited = true;
    app.quit();
  };
  const limit = setTimeout(() => {
    if (!waited) log("Quit before every notification was shown.");
    done();
  }, REMINDERS_GRACE_MS);
  void Promise.all(showing).then(() => { clearTimeout(limit); done(); });
  return true;
}

const SAMPLE = { title: "BearPlans", body: "This is how a reminder will look." };

ipcMain.handle("bearplans:test-notification", async (event) => {
  if (!fromApp(event)) return { ok: false, reason: "This page can’t send a notification." };
  if (!onMac) return { ok: false, reason: "Notifications work only on a Mac." };
  if (testPaused) return { ok: false, reason: "Wait a moment and try again." };
  testPaused = true;
  const ok = await deliver(SAMPLE);
  setTimeout(() => { testPaused = false; }, TEST_PAUSE_MS);
  return ok ? { ok: true } : { ok: false, reason: "macOS didn’t accept the notification." };
});

function showApp(url, started) {
  if (quitting || serviceUrl) return;
  serviceUrl = url;
  ownsService = started;
  startReminders();
  if (win) void win.loadURL(appAddress());
  else if (!quietStart) createWindow();
}

function startService() {
  if (quitting) return;
  output.length = 0;
  serviceUrl = null;
  const args = ["launch.py", "--no-browser"];
  service = spawn("python3", args, {
    cwd: root,
    env: { ...process.env, PATH: searchPath, PYTHONUNBUFFERED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const launcher = service;
  // A pipe chunk is not a line; the URL can land in multiple chunks. Only
  // stdout announces readiness, and close runs after both pipes are drained.
  for (const [stream, mayAnnounce] of [[launcher.stdout, true], [launcher.stderr, false]]) {
    createInterface({ input: stream, crlfDelay: Infinity })
      .on("line", (line) => { if (service === launcher) remember(line, mayAnnounce); });
  }
  let startupError = null;
  launcher.on("error", (error) => { startupError = error; });
  launcher.on("close", (code, signal) => {
    if (service !== launcher) return;
    service = null;
    if (quitting) return app.quit();
    if (serviceUrl && !ownsService) return; // joined another instance; its launcher exits at once
    failed(startupError
      ? `Could not run python3 in ${root}: ${startupError.message}`
      : `The BearPlans service stopped (${signal || `exit ${code}`}).`);
  });
}

async function failed(reason) {
  if (quitting) return;
  failure = reason;
  stopReminders();
  leaveMini(); // The error page has no Expand button.
  const detail = `${reason}\n\n${output.slice(-12).join("\n")}\n\nFull log: ${logFile()}`;
  if (win) void win.loadURL(failedPage());
  const { response } = await dialog.showMessageBox(win ?? undefined, {
    type: "error",
    message: "BearPlans couldn’t start",
    detail,
    buttons: ["Try Again", "Quit"],
    defaultId: 0,
    cancelId: 1,
  });
  if (quitting) return; // The dialog may settle after the user has already quit.
  if (response === 0) {
    failure = null;
    if (win) void win.loadURL(page("Starting BearPlans…", "Trying again."));
    startService();
    if (!win) createWindow(); // Someone clicked, so a quiet start at login is over.
  } else {
    app.quit();
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setName("BearPlans");
  app.on("second-instance", () => {
    if (!win) createWindow();
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(() => {
    fs.mkdirSync(app.getPath("logs"), { recursive: true });
    quietStart = canOpenAtLogin() && app.getLoginItemSettings().wasOpenedAtLogin === true;
    fs.appendFileSync(logFile(), `\n--- ${new Date().toISOString()} starting${quietStart ? " at login" : ""} in ${root}\n`);
    if (!quietStart) createWindow();
    startService();
    // Dock icon with no window (closed, or started at login): open one on the running app.
    app.on("activate", () => { if (!win) createWindow(); });
  });

  // Closing the window keeps BearPlans running (Mac convention); Cmd+Q stops it.
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  // Stop the service gracefully before quitting: SIGTERM reaches launch.py, which
  // passes it on, and the service finishes its write and releases the data folder.
  app.on("before-quit", (event) => {
    quitting = true;
    stopReminders();
    quit.abort();
    if (waitForReminders()) event.preventDefault();
    if (!service || !ownsService && serviceUrl) return;
    event.preventDefault();
    if (service.exitCode === null && !service.killed) service.kill("SIGTERM");
    setTimeout(() => {
      // Still running after the grace period: leave it rather than force-kill a write.
      if (service) {
        fs.appendFileSync(logFile(), "Service did not stop in time; left running.\n");
        service = null;
        app.quit();
      }
    }, STOP_GRACE_MS).unref();
  });
}
