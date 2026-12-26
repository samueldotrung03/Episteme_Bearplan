const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const { PassThrough } = require("node:stream");
const test = require("node:test");
const vm = require("node:vm");
const notify = require("./notify.cjs");

const tick = () => new Promise(setImmediate);
const READY = "  open:   http://127.0.0.1:8765/  (Ctrl+C to stop)\n";

// `login` stands in for the system's login item: `accepts` false is macOS refusing without an error.
// `due` is what the service hands out. `delivers` is the system's answer, or a function giving it. `deliver` is always replaced, so no test shows a real notification.
async function boot({ pendingDialog = false, platform = "linux", packaged = false, login = {}, due = [], delivers = true } = {}) {
  const source = fs.readFileSync(path.join(__dirname, "main.cjs"), "utf8");
  const app = new EventEmitter();
  const urls = [], dialogs = [], launchers = [], windows = [], signals = [], timers = [], options = [], opened = [];
  const ipc = new Map(), powerMonitor = new EventEmitter(), collected = [], delivered = [], logged = [];
  let resolveDialog;
  let quitCompleted = 0;
  class Window extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), { url: "", setWindowOpenHandler(handler) { this.openHandler = handler; } });
    bounds = { x: 100, y: 80, width: 1280, height: 860 };
    minimum = [640, 560];
    onTop = [false];
    everywhere = [];
    destroyed = false;
    fullScreen = false;
    fullScreenable = true;
    constructor(settings) {
      super();
      const contents = this.webContents;
      contents.mainFrame = { get url() { return contents.url; } };
      windows.push(this);
      options.push(settings);
    }
    async loadURL(url) { urls.push(url); this.webContents.url = url; }
    getBounds() { return { ...this.bounds }; }
    // Like macOS: a full-screen window ignores a new size, and the full-screen change finishes later.
    setBounds(bounds) { if (!this.fullScreen) this.bounds = { ...bounds }; }
    setMinimumSize(...size) { this.minimum = size; }
    isDestroyed() { return this.destroyed; }
    alive() { if (this.destroyed) throw new TypeError("Object has been destroyed"); }
    setAlwaysOnTop(...args) { this.alive(); this.onTop = args; }
    setVisibleOnAllWorkspaces(value, options) { this.alive(); this.everywhere.push({ value, ...options }); }
    isFullScreen() { return this.fullScreen; }
    setFullScreen(value) {
      if (value && !this.fullScreenable) return;
      setImmediate(() => { this.fullScreen = value; this.emit(value ? "enter-full-screen" : "leave-full-screen"); });
    }
    setFullScreenable(value) { this.fullScreenable = value; }
  }
  app.requestSingleInstanceLock = () => true;
  app.setName = () => {};
  app.whenReady = () => Promise.resolve();
  app.getPath = () => "/disposable";
  app.isPackaged = packaged;
  const loginItem = { openAtLogin: false, wasOpenedAtLogin: false, status: "not-registered", accepts: true, calls: [], ...login };
  app.getLoginItemSettings = () => ({ openAtLogin: loginItem.openAtLogin, wasOpenedAtLogin: loginItem.wasOpenedAtLogin, status: loginItem.status });
  app.setLoginItemSettings = (settings) => {
    loginItem.calls.push({ ...settings });
    if (!loginItem.accepts) return;
    loginItem.openAtLogin = settings.openAtLogin;
    loginItem.status = settings.openAtLogin ? "enabled" : "not-registered";
  };
  app.quit = () => {
    const event = { prevented: false, preventDefault() { this.prevented = true; } };
    app.emit("before-quit", event);
    if (!event.prevented) quitCompleted++;
  };
  const spawn = () => {
    const launcher = new EventEmitter();
    launcher.stdout = new PassThrough();
    launcher.stderr = new PassThrough();
    launcher.exitCode = null;
    launcher.killed = false;
    launcher.kill = (signal) => { signals.push(signal); launcher.killed = true; return true; };
    launchers.push(launcher);
    return launcher;
  };
  vm.runInNewContext(source, {
    __dirname, URL, AbortController, process: { env: process.env, platform },
    setTimeout(callback, delay) { const timer = { callback, delay, unref() {} }; timers.push(timer); return timer; },
    clearTimeout(timer) { timer.cleared = true; },
    fetch: async (url, init) => { collected.push({ url, init }); return { ok: true, status: 200, json: async () => ({ notifications: due }) }; },
    require: (name) => ({
      electron: { app, BrowserWindow: Window, powerMonitor,
        ipcMain: { handle(channel, handler) { ipc.set(channel, handler); } },
        screen: { getDisplayMatching: () => ({ workArea: { x: 0, y: 25, width: 1440, height: 875 } }) },
        shell: { openExternal: async (url) => { opened.push(url); } }, dialog: {
        showMessageBox(_, options) {
          dialogs.push(options);
          return pendingDialog
            ? new Promise((resolve) => { resolveDialog = resolve; })
            : Promise.resolve({ response: 1 });
        },
      } },
      "node:fs": { readFileSync() { throw new Error("no config"); }, appendFile(_, text) { logged.push(text); }, mkdirSync() {}, appendFileSync(_, text) { logged.push(text); } },
      "node:child_process": { spawn },
      "./notify.cjs": { ...notify, deliver: async (note) => { delivered.push({ ...note }); return typeof delivers === "function" ? delivers() : delivers; } },
    })[name] || require(name),
  });
  await tick();
  return {
    launcher: launchers[0], app, urls, dialogs, launchers, windows, signals, timers, options, opened, powerMonitor, collected, delivered, logged,
    setMini: (on, sender = windows.at(-1).webContents, senderFrame = sender.mainFrame) => ipc.get("bearplans:set-mini")({ sender, senderFrame }, on),
    loginItem,
    // The spread gives the answer this realm's prototype, which deepEqual compares.
    ask: async (channel, value, sender = windows.at(-1).webContents, senderFrame = sender.mainFrame) => ({ ...await ipc.get(channel)({ sender, senderFrame }, value) }),
    resolveDialog: (response) => resolveDialog({ response }),
    get quitCompleted() { return quitCompleted; },
  };
}

async function close(launcher, code = 0) {
  launcher.exitCode = code;
  launcher.emit("exit", code, null);
  launcher.stdout.end();
  launcher.stderr.end();
  await tick();
  launcher.emit("close", code, null);
  await tick();
}

test("split readiness on stdout loads the actual local service; stderr is not a signal", async () => {
  const { launcher, urls } = await boot();
  launcher.stderr.write("  open:   http://127.0.0.1:1234/  (Ctrl+C to stop)\n");
  launcher.stdout.write("  open:   http://127.");
  assert.equal(urls.length, 1);
  launcher.stdout.write("0.0.1:8765/  (Ctrl+C to stop)\n");
  assert.equal(urls[1], "http://127.0.0.1:8765/");
  launcher.stdout.end();
  launcher.stderr.end();
});

test("waits for stdout after exit while joining an existing service", async () => {
  const { launcher, urls, dialogs } = await boot();
  launcher.stdout.write("BearPlans is already running for /tmp/example at ");
  launcher.exitCode = 0;
  launcher.emit("exit", 0, null);
  launcher.stdout.end("http://127.0.0.1:8765/ with this build.\n");
  launcher.stderr.end();
  await tick();
  launcher.emit("close", 0, null);
  assert.equal(urls[1], "http://127.0.0.1:8765/");
  assert.equal(dialogs.length, 0);
});

test("failed spawn produces one actionable dialog", async () => {
  const { launcher, dialogs } = await boot();
  launcher.emit("error", new Error("ENOENT"));
  await close(launcher, -2);
  assert.equal(dialogs.length, 1);
  assert.match(dialogs[0].detail, /Could not run python3.*ENOENT/);
});

test("owned service receives SIGTERM and quit waits for stream closure", async () => {
  const state = await boot();
  state.launcher.stdout.write(READY);
  state.app.quit();
  assert.deepEqual(state.signals, ["SIGTERM"]);
  assert.equal(state.quitCompleted, 0);
  state.launcher.exitCode = 0;
  state.launcher.emit("exit", 0, null);
  assert.equal(state.quitCompleted, 0);
  state.launcher.stdout.end();
  state.launcher.stderr.end();
  await tick();
  state.launcher.emit("close", 0, null);
  assert.equal(state.quitCompleted, 1);
  assert.equal(state.dialogs.length, 0);
  state.timers[0].callback();
  assert.equal(state.quitCompleted, 1);
});

test("joining an existing service never sends it a shutdown signal", async () => {
  const state = await boot();
  state.launcher.stdout.write("BearPlans is already running for /tmp/example at http://127.0.0.1:8765/ with this build.\n");
  state.app.quit();
  assert.equal(state.quitCompleted, 1);
  assert.deepEqual(state.signals, []);
  await close(state.launcher);
  assert.equal(state.dialogs.length, 0);
});

test("grace timeout leaves a slow service running rather than force-killing writes", async () => {
  const state = await boot();
  state.launcher.stdout.write(READY);
  state.app.quit();
  assert.equal(state.timers[0].delay, 20000);
  state.timers[0].callback();
  assert.equal(state.quitCompleted, 1);
  assert.deepEqual(state.signals, ["SIGTERM"]);
  await close(state.launcher);
  assert.equal(state.dialogs.length, 0);
});

test("Try Again from a pending failure dialog cannot restart after quit", async () => {
  const state = await boot({ pendingDialog: true });
  await close(state.launcher, 1);
  assert.equal(state.dialogs.length, 1);
  state.app.quit();
  assert.equal(state.quitCompleted, 1);
  const urlsBefore = state.urls.slice();
  state.resolveDialog(0);
  await tick();
  assert.equal(state.launchers.length, 1);
  assert.deepEqual(state.urls, urlsBefore);
});

test("late readiness during shutdown cannot reload or reopen a window", async () => {
  const state = await boot();
  state.app.quit();
  state.windows[0].emit("closed");
  const urlsBefore = state.urls.slice();
  state.launcher.stdout.write(READY);
  assert.equal(state.windows.length, 1);
  assert.deepEqual(state.urls, urlsBefore);
  await close(state.launcher);
  assert.equal(state.dialogs.length, 0);
});

test("Try Again still starts one new launcher when not quitting", async () => {
  const state = await boot({ pendingDialog: true });
  await close(state.launcher, 1);
  state.resolveDialog(0);
  await tick();
  assert.equal(state.launchers.length, 2);
  state.launchers[1].stdout.write(READY);
  assert.equal(state.urls.at(-1), "http://127.0.0.1:8765/");
  state.launchers[1].stdout.end();
  state.launchers[1].stderr.end();
});

test("on macOS the window has inset traffic lights and tells the page so", async () => {
  const { launcher, urls, options } = await boot({ platform: "darwin" });
  assert.equal(options[0].titleBarStyle, "hiddenInset");
  assert.match(decodeURIComponent(urls[0]), /-webkit-app-region: drag/); // The start page can be moved too.
  launcher.stdout.write(READY);
  assert.equal(urls[1], "http://127.0.0.1:8765/?window=mac");
});

test("other systems keep their own title bar and the plain address", async () => {
  const { launcher, urls, options } = await boot();
  assert.equal("titleBarStyle" in options[0], false);
  assert.doesNotMatch(decodeURIComponent(urls[0]), /app-region/);
  launcher.stdout.write(READY);
  assert.equal(urls[1], "http://127.0.0.1:8765/");
});

test("on macOS a window reopened from the Dock loads the same address", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write(READY);
  state.windows[0].emit("closed");
  state.app.emit("activate");
  assert.equal(state.windows.length, 2);
  assert.equal(state.urls.at(-1), "http://127.0.0.1:8765/?window=mac");
});

test("the window address does not change which links leave the app", async () => {
  const { launcher, windows, opened } = await boot({ platform: "darwin" });
  launcher.stdout.write(READY);
  const go = (url) => {
    const event = { prevented: false, preventDefault() { this.prevented = true; } };
    windows[0].webContents.emit("will-navigate", event, url);
    return event.prevented;
  };
  assert.equal(go("http://127.0.0.1:8765/?window=mac#plan"), false);
  assert.equal(go("http://127.0.0.1:8765/#track"), false);
  assert.equal(go("https://example.com/"), true);
  assert.equal(go("http://127.0.0.1:9999/?window=mac"), true);
  assert.deepEqual(opened, ["https://example.com/", "http://127.0.0.1:9999/?window=mac"]);
  assert.equal(windows[0].webContents.openHandler({ url: "https://example.com/new" }).action, "deny");
  assert.equal(opened.at(-1), "https://example.com/new");
});

// Without skipTransformProcessType, or with visibleOnFullScreen, macOS takes the app out of the Dock.
const ON_EVERY_DESKTOP = { value: true, skipTransformProcessType: true };
const ON_ONE_DESKTOP = { value: false, skipTransformProcessType: true };
const FULL = { x: 100, y: 80, width: 1280, height: 860 };
function assertFull(window) {
  assert.deepEqual(window.bounds, FULL);
  assert.deepEqual(window.minimum, [640, 560]);
  assert.deepEqual(window.onTop, [false]);
  assert.notEqual(window.everywhere.at(-1)?.value, true);
  assert.equal(window.fullScreenable, true);
}

test("the window loads the preload and stays sandboxed", async () => {
  const { options } = await boot({ platform: "darwin" });
  const { preload, sandbox, contextIsolation, nodeIntegration } = options[0].webPreferences;
  assert.equal(preload, path.join(__dirname, "preload.cjs"));
  assert.deepEqual([sandbox, contextIsolation, nodeIntegration], [true, true, false]);
});

test("mini shrinks the window to the top right and Expand restores it", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write(READY);
  const window = state.windows[0];
  assert.equal(await state.setMini(true), true);
  assert.deepEqual([window.bounds.width, window.bounds.height], [320, 150]);
  assert.ok(window.bounds.x > 720 && window.bounds.x + 320 <= 1440);
  assert.ok(window.bounds.y >= 25 && window.bounds.y < 100);
  assert.deepEqual(window.minimum, [280, 120]);
  assert.deepEqual(window.onTop, [true, "floating"]);
  assert.deepEqual(window.everywhere, [ON_EVERY_DESKTOP]);
  assert.equal(await state.setMini(true), true); // A repeat must not remember the mini size.
  assert.equal(await state.setMini(false), true);
  assertFull(window);
  assert.deepEqual(window.everywhere, [ON_EVERY_DESKTOP, ON_ONE_DESKTOP]);
  assert.ok(window.everywhere.every((call) => !("visibleOnFullScreen" in call)));
});

test("turning mini off when it is not on leaves the window alone", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write(READY);
  assert.equal(await state.setMini(false), true);
  assertFull(state.windows[0]);
});

test("mini refuses other senders, other pages and values that are not booleans", async () => {
  const state = await boot({ platform: "darwin" });
  const window = state.windows[0];
  assert.equal(await state.setMini(true), false); // The start page, before the service is ready.
  state.launcher.stdout.write(READY);
  assert.equal(await state.setMini(true, { mainFrame: { url: "http://127.0.0.1:8765/" } }), false);
  assert.equal(await state.setMini(true, window.webContents, { url: "http://127.0.0.1:8765/" }), false); // A frame inside the page.
  assert.equal(await state.setMini(true, window.webContents, null), false); // A frame that is already gone.
  for (const value of ["true", 1, undefined, null, {}]) assert.equal(await state.setMini(value), false);
  window.webContents.url = "https://example.com/";
  assert.equal(await state.setMini(true), false);
  assertFull(window);
});

test("a window closed while mini reopens at full size", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write(READY);
  await state.setMini(true);
  state.windows[0].emit("closed");
  state.app.emit("activate");
  assert.equal(state.windows.length, 2);
  assert.equal(state.options[1].width, 1280);
  assert.equal(await state.setMini(false), true);
  assertFull(state.windows[1]);
  assert.equal(await state.setMini(true), true); // The new window can become mini too.
  assert.equal(state.windows[1].bounds.width, 320);
});

test("closing the window while mini stops it staying on top and on every desktop", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write(READY);
  const window = state.windows[0];
  await state.setMini(true);
  window.emit("close");
  assert.deepEqual(window.onTop, [false]);
  assert.deepEqual(window.everywhere, [ON_EVERY_DESKTOP, ON_ONE_DESKTOP]);
});

test("closing leaves a full-size window alone and never touches a destroyed one", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write(READY);
  const window = state.windows[0];
  window.emit("close");
  assert.deepEqual(window.everywhere, []);
  await state.setMini(true);
  window.destroyed = true;
  assert.doesNotThrow(() => window.emit("close"));
  assert.deepEqual(window.everywhere, [ON_EVERY_DESKTOP]);
});

test("mini leaves full screen first", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write(READY);
  const window = state.windows[0];
  window.fullScreen = true;
  assert.equal(await state.setMini(true), true);
  assert.equal(window.fullScreen, false);
  assert.equal(window.bounds.width, 320);
});

test("Expand returns to full screen when mini started there", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write(READY);
  const window = state.windows[0];
  window.fullScreen = true;
  await state.setMini(true);
  assert.equal(await state.setMini(false), true);
  await tick();
  assert.equal(window.fullScreen, true);
  assertFull(window);
  // The next mini starts from an ordinary window, so its Expand stays out of full screen.
  window.fullScreen = false;
  await state.setMini(true);
  await state.setMini(false);
  await tick();
  assert.equal(window.fullScreen, false);
});

test("turning mini off while it leaves full screen cancels it", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write(READY);
  const window = state.windows[0];
  window.fullScreen = true;
  const entering = state.setMini(true);
  assert.equal(await state.setMini(false), true);
  assert.equal(await entering, false);
  await tick();
  assertFull(window);
  assert.equal(window.fullScreen, true);
});

test("a service that stops while mini leaves full screen keeps its error at full size", async () => {
  const state = await boot({ platform: "darwin", pendingDialog: true });
  state.launcher.stdout.write(READY);
  const window = state.windows[0];
  window.fullScreen = true;
  const entering = state.setMini(true);
  state.launcher.emit("close", 1, null);
  assert.equal(await entering, false);
  assertFull(window);
  assert.equal(state.dialogs.length, 1);
});

test("the preload forwards only booleans", async () => {
  const sent = [];
  let shell;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "preload.cjs"), "utf8"), {
    Promise,
    require: () => ({
      contextBridge: { exposeInMainWorld(name, api) { assert.equal(name, "bearplansShell"); shell = api; } },
      ipcRenderer: { invoke: async (...args) => { sent.push(args); return true; } },
    }),
  });
  for (const value of ["true", 1, undefined, null, {}]) assert.equal(await shell.setMini(value), false);
  assert.deepEqual(sent, []);
  assert.equal(await shell.setMini(true), true);
  assert.equal(await shell.setMini(false), true);
  assert.deepEqual(sent, [["bearplans:set-mini", true], ["bearplans:set-mini", false]]);
  sent.length = 0;
  for (const value of ["true", 1, undefined, null, {}]) assert.equal((await shell.setOpenAtLogin(value)).ok, false);
  assert.deepEqual(sent, []);
  await shell.setOpenAtLogin(true);
  await shell.getOpenAtLogin("ignored");
  assert.deepEqual(sent, [["bearplans:set-open-at-login", true], ["bearplans:get-open-at-login"]]);
  sent.length = 0;
  await shell.testNotification("ignored");
  assert.deepEqual(sent, [["bearplans:test-notification"]]);
});

const GET_LOGIN = "bearplans:get-open-at-login";
const SET_LOGIN = "bearplans:set-open-at-login";
const INSTALLED = { platform: "darwin", packaged: true };

test("open at login is off at first, and turning it on and off changes the login item", async () => {
  const state = await boot(INSTALLED);
  state.launcher.stdout.write(READY);
  assert.deepEqual(await state.ask(GET_LOGIN), { supported: true, on: false });
  assert.deepEqual(state.loginItem.calls, []); // Starting and reading register nothing.
  assert.deepEqual(await state.ask(SET_LOGIN, true), { ok: true, on: true });
  assert.deepEqual(await state.ask(GET_LOGIN), { supported: true, on: true });
  assert.deepEqual(await state.ask(SET_LOGIN, false), { ok: true, on: false });
  assert.deepEqual(state.loginItem.calls, [{ openAtLogin: true }, { openAtLogin: false }]);
});

test("open at login refuses other senders, other pages and values that are not booleans", async () => {
  const state = await boot(INSTALLED);
  const contents = state.windows[0].webContents;
  assert.equal((await state.ask(SET_LOGIN, true)).ok, false); // The start page, before the service is ready.
  state.launcher.stdout.write(READY);
  const address = { url: "http://127.0.0.1:8765/" };
  for (const [sender, frame] of [[{ mainFrame: address }, undefined], [contents, address], [contents, null]]) {
    assert.equal((await state.ask(SET_LOGIN, true, sender, frame)).ok, false);
    assert.equal((await state.ask(GET_LOGIN, undefined, sender, frame)).supported, false);
  }
  for (const value of ["true", 1, undefined, null, {}]) assert.equal((await state.ask(SET_LOGIN, value)).ok, false);
  contents.url = "https://example.com/";
  assert.equal((await state.ask(SET_LOGIN, true)).ok, false);
  assert.deepEqual(state.loginItem.calls, []);
});

test("open at login is only for the installed app", async () => {
  const state = await boot({ platform: "darwin", login: { wasOpenedAtLogin: true } });
  assert.equal(state.windows.length, 1);
  state.launcher.stdout.write(READY);
  assert.deepEqual(await state.ask(GET_LOGIN), { supported: false, on: false, reason: "Only in the installed app" });
  assert.deepEqual(await state.ask(SET_LOGIN, true), { ok: false, on: false, reason: "Only in the installed app" });
  assert.deepEqual(state.loginItem.calls, []);
});

test("a login item the system refuses or holds for approval is reported as off, with the reason", async () => {
  const refused = await boot({ ...INSTALLED, login: { accepts: false } });
  refused.launcher.stdout.write(READY);
  const answer = await refused.ask(SET_LOGIN, true);
  assert.deepEqual([answer.ok, answer.on], [false, false]);
  assert.match(answer.reason, /didn’t accept/);

  const waiting = await boot({ ...INSTALLED, login: { accepts: false, status: "requires-approval" } });
  waiting.launcher.stdout.write(READY);
  const reason = "Waiting for your approval in System Settings › General › Login Items";
  assert.deepEqual(await waiting.ask(SET_LOGIN, true), { ok: false, on: false, reason });
  assert.deepEqual(await waiting.ask(GET_LOGIN), { supported: true, on: false, reason });

  // Registered is not the same as approved.
  const registered = await boot({ ...INSTALLED, login: { openAtLogin: true, status: "requires-approval" } });
  registered.launcher.stdout.write(READY);
  assert.deepEqual(await registered.ask(GET_LOGIN), { supported: true, on: false, reason });
});

test("a start at login runs the service without a window until the Dock icon is clicked", async () => {
  const state = await boot({ ...INSTALLED, login: { openAtLogin: true, wasOpenedAtLogin: true } });
  assert.equal(state.launchers.length, 1);
  assert.equal(state.windows.length, 0);
  state.launcher.stdout.write(READY);
  assert.equal(state.windows.length, 0);
  state.app.emit("activate");
  assert.equal(state.windows.length, 1);
  assert.deepEqual(state.urls, ["http://127.0.0.1:8765/?window=mac"]);
});

test("a Dock click before the service is ready shows the start page, then the app", async () => {
  const state = await boot({ ...INSTALLED, login: { openAtLogin: true, wasOpenedAtLogin: true } });
  state.app.emit("activate");
  assert.match(state.urls[0], /^data:text\/html/);
  state.launcher.stdout.write(READY);
  assert.equal(state.windows.length, 1);
  assert.equal(state.urls.at(-1), "http://127.0.0.1:8765/?window=mac");
});

const AT_LOGIN = { ...INSTALLED, pendingDialog: true, login: { openAtLogin: true, wasOpenedAtLogin: true } };

test("a start at login whose service fails shows the error dialog and no window", async () => {
  const state = await boot(AT_LOGIN);
  await close(state.launcher, 1);
  assert.equal(state.windows.length, 0);
  assert.equal(state.dialogs.length, 1);
  assert.equal(state.dialogs[0].message, "BearPlans couldn’t start");
});

test("Try Again after a failed start at login opens one window with the app", async () => {
  const state = await boot(AT_LOGIN);
  await close(state.launcher, 1);
  state.resolveDialog(0);
  await tick();
  assert.equal(state.launchers.length, 2);
  state.launchers[1].stdout.write(READY);
  assert.equal(state.windows.length, 1);
  assert.equal(state.windows[0].webContents.url, "http://127.0.0.1:8765/?window=mac");
});

test("a Dock click while the error dialog is open shows that BearPlans couldn’t start", async () => {
  for (const wasReady of [false, true]) { // It can also stop after it was ready, which leaves a dead address.
    const state = await boot(AT_LOGIN);
    if (wasReady) state.launcher.stdout.write(READY);
    await close(state.launcher, 1);
    state.app.emit("activate");
    assert.equal(state.windows.length, 1);
    assert.match(decodeURIComponent(state.urls.at(-1)), /<h1>BearPlans couldn’t start<\/h1><p>The BearPlans service stopped \(exit 1\)/);
    state.resolveDialog(0);
    await tick();
    assert.match(decodeURIComponent(state.urls.at(-1)), /Trying again/);
    state.launchers[1].stdout.write(READY);
    assert.equal(state.windows.length, 1);
    assert.equal(state.urls.at(-1), "http://127.0.0.1:8765/?window=mac");
  }
});

test("a start by the user opens the window even when BearPlans is a login item", async () => {
  const state = await boot({ ...INSTALLED, login: { openAtLogin: true } });
  assert.equal(state.windows.length, 1);
});

test("closing the window, mini or not, is never turned into hiding it", async () => {
  for (const mini of [false, true]) {
    const state = await boot(INSTALLED);
    state.launcher.stdout.write(READY);
    if (mini) await state.setMini(true);
    let prevented = false;
    state.windows[0].emit("close", { preventDefault() { prevented = true; } });
    state.windows[0].emit("closed");
    state.app.emit("window-all-closed");
    await tick();
    assert.equal(prevented, false);
    assert.equal(state.windows.length, 1); // Nothing opens another one.
    assert.equal(state.quitCompleted, 0);
  }
});

test("a service that stops while mini shows its error at full size", async () => {
  const state = await boot({ platform: "darwin", pendingDialog: true });
  state.launcher.stdout.write(READY);
  await state.setMini(true);
  await close(state.launcher, 1);
  assertFull(state.windows[0]);
});

test("a page of the app opened in the browser is not told it is in the Mac window", async () => {
  const { launcher, windows, opened } = await boot({ platform: "darwin" });
  launcher.stdout.write(READY);
  const open = (url) => { assert.equal(windows[0].webContents.openHandler({ url }).action, "deny"); return opened.at(-1); };
  assert.equal(open("http://127.0.0.1:8765/?window=mac#feed"), "http://127.0.0.1:8765/#feed");
  assert.equal(open("http://127.0.0.1:8765/?day=2026-12-22&window=mac#plan"), "http://127.0.0.1:8765/?day=2026-12-22#plan");
  assert.equal(open("https://example.com/?window=mac"), "https://example.com/?window=mac"); // Another site's own address.
});

const TEST_NOTIFICATION = "bearplans:test-notification";
const POWER_EVENTS = ["resume", "unlock-screen", "user-did-become-active"];
const listening = (state) => POWER_EVENTS.map((name) => state.powerMonitor.listenerCount(name));

test("a start at login collects and shows what is due without a window", async () => {
  const note = { id: "1", kind: "due", title: "Due today", body: "Problem set", task_ids: [], open: "today" };
  const state = await boot({ ...INSTALLED, login: { openAtLogin: true, wasOpenedAtLogin: true }, due: [note] });
  assert.equal(state.collected.length, 0); // Not before the service is ready.
  state.launcher.stdout.write(READY);
  await tick();
  assert.equal(state.windows.length, 0);
  assert.equal(state.collected.length, 1);
  assert.equal(state.collected[0].url, "http://127.0.0.1:8765/api/notifications/collect");
  assert.equal(state.collected[0].init.headers.Origin, "http://127.0.0.1:8765");
  assert.deepEqual(state.delivered, [note]);
  assert.deepEqual(listening(state), [1, 1, 1]);
  assert.equal(state.timers.length, 1);
});

test("reminders also run on a service someone else started", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write("BearPlans is already running for /tmp/example at http://127.0.0.1:8765/ with this build.\n");
  await tick();
  assert.equal(state.collected.length, 1);
});

test("other systems never collect, since they could not show what they were handed", async () => {
  const state = await boot();
  state.launcher.stdout.write(READY);
  await tick();
  assert.equal(state.collected.length, 0);
  assert.deepEqual(listening(state), [0, 0, 0]);
  assert.equal(state.timers.length, 0);
});

test("quitting stops the reminders", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write(READY);
  await tick();
  state.app.quit();
  assert.deepEqual(listening(state), [0, 0, 0]);
  assert.equal(state.timers[0].cleared, true);
});

const JOINED = "BearPlans is already running for /tmp/example at http://127.0.0.1:8765/ with this build.\n";
const notes = (count) => Array.from({ length: count }, (_, index) => ({ id: `n${index + 1}`, title: "Private", body: "Private" }));

test("quitting between two notifications shows the few that are left, then quits", async () => {
  const state = await boot({ platform: "darwin", due: notes(3) });
  state.launcher.stdout.write(JOINED);
  await tick();
  assert.equal(state.delivered.length, 1);
  state.app.quit();
  assert.equal(state.quitCompleted, 0);
  await tick();
  assert.deepEqual(state.delivered.map((note) => note.id), ["n1", "n2", "n3"]);
  assert.equal(state.quitCompleted, 1);
  assert.equal(state.timers.find((timer) => timer.delay === 2000).cleared, true);
});

test("quitting with many notifications left logs only their number and quits", async () => {
  const state = await boot({ platform: "darwin", due: notes(6) });
  state.launcher.stdout.write(JOINED);
  await tick();
  state.app.quit();
  await tick();
  assert.equal(state.delivered.length, 1);
  assert.equal(state.quitCompleted, 1);
  assert.equal(state.logged.at(-1), "Collected but not shown: 5. BearPlans quit.\n");
});

test("a notification that hangs holds up quitting for two seconds at most", async () => {
  const state = await boot({ platform: "darwin", due: notes(1), delivers: () => new Promise(() => {}) });
  state.launcher.stdout.write(JOINED);
  await tick();
  state.app.quit();
  state.app.quit(); // Asking again neither skips the wait nor starts a second one.
  await tick();
  assert.equal(state.quitCompleted, 0);
  const limits = state.timers.filter((timer) => timer.delay === 2000);
  assert.equal(limits.length, 1);
  limits[0].callback();
  assert.equal(state.quitCompleted, 1);
  assert.equal(state.logged.at(-1), "Quit before every notification was shown.\n");
});

test("an owned service gets its one SIGTERM at once while the last notifications are shown", async () => {
  const state = await boot({ platform: "darwin", due: notes(2) });
  state.launcher.stdout.write(READY);
  await tick();
  state.app.quit();
  assert.deepEqual(state.signals, ["SIGTERM"]);
  await tick();
  assert.equal(state.delivered.length, 2);
  assert.equal(state.quitCompleted, 0); // The service has not stopped yet.
  await close(state.launcher);
  assert.equal(state.quitCompleted, 1);
  assert.deepEqual(state.signals, ["SIGTERM"]);
});

test("a service that fails stops the reminders, and Try Again starts them once", async () => {
  const state = await boot({ platform: "darwin", pendingDialog: true });
  state.launcher.stdout.write(READY);
  await close(state.launcher, 1);
  assert.deepEqual(listening(state), [0, 0, 0]);
  assert.equal(state.timers[0].cleared, true);
  state.resolveDialog(0);
  await tick();
  state.launchers[1].stdout.write(READY);
  await tick();
  assert.deepEqual(listening(state), [1, 1, 1]);
  assert.equal(state.collected.length, 2);
  assert.equal(state.timers.filter((timer) => !timer.cleared).length, 1);
});

test("the test notification shows the fixed sample, whatever the page sends", async () => {
  const state = await boot({ platform: "darwin" });
  state.launcher.stdout.write(READY);
  assert.deepEqual(await state.ask(TEST_NOTIFICATION, { title: "Other", body: "Other" }), { ok: true });
  assert.deepEqual(state.delivered, [{ title: "BearPlans", body: "This is how a reminder will look." }]);
});

test("a second test notification is refused while one is sent and for three seconds after", async () => {
  let finish;
  const state = await boot({ platform: "darwin", delivers: () => new Promise((resolve) => { finish = resolve; }) });
  state.launcher.stdout.write(READY);
  const refused = { ok: false, reason: "Wait a moment and try again." };
  const first = state.ask(TEST_NOTIFICATION);
  assert.deepEqual(await state.ask(TEST_NOTIFICATION), refused);
  finish(true);
  assert.deepEqual(await first, { ok: true });
  assert.deepEqual(await state.ask(TEST_NOTIFICATION), refused);
  assert.equal(state.delivered.length, 1);
  state.timers.find((timer) => timer.delay === 3000).callback();
  const next = state.ask(TEST_NOTIFICATION);
  finish(true);
  assert.deepEqual(await next, { ok: true });
  assert.equal(state.delivered.length, 2);
});

test("the test notification refuses other senders and other pages", async () => {
  const state = await boot({ platform: "darwin" });
  const contents = state.windows[0].webContents;
  assert.equal((await state.ask(TEST_NOTIFICATION)).ok, false); // The start page, before the service is ready.
  state.launcher.stdout.write(READY);
  const address = { url: "http://127.0.0.1:8765/" };
  for (const [sender, frame] of [[{ mainFrame: address }, undefined], [contents, address], [contents, null]]) {
    assert.equal((await state.ask(TEST_NOTIFICATION, undefined, sender, frame)).ok, false);
  }
  contents.url = "https://example.com/";
  assert.equal((await state.ask(TEST_NOTIFICATION)).ok, false);
  assert.deepEqual(state.delivered, []);
});

test("the test notification says why nothing was shown", async () => {
  const refused = await boot({ platform: "darwin", delivers: false });
  refused.launcher.stdout.write(READY);
  assert.deepEqual(await refused.ask(TEST_NOTIFICATION), { ok: false, reason: "macOS didn’t accept the notification." });
  const elsewhere = await boot();
  elsewhere.launcher.stdout.write(READY);
  assert.deepEqual(await elsewhere.ask(TEST_NOTIFICATION), { ok: false, reason: "Notifications work only on a Mac." });
  assert.deepEqual(elsewhere.delivered, []);
});
