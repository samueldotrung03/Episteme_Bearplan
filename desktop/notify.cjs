// Mac notifications: when to ask the service what is due, and how to show it.
//
// `deliver` is the only part that knows how a notification reaches the screen. macOS refuses
// Electron's `Notification` from an app that is only ad-hoc signed, so it goes through osascript.
// Once the app is properly signed, replace the body of `deliver` and nothing else.

const { execFile } = require("node:child_process");

const DELIVER_TIMEOUT_MS = 5000;
const COLLECT_TIMEOUT_MS = 10000;
const GAP_MS = 1000;           // between two notifications, so each is seen
const FLOOR_MS = 60000;        // at most one question to the service in this time
const MAX_TITLE = 120;
const MAX_BODY = 300;
const POWER_EVENTS = ["resume", "unlock-screen", "user-did-become-active"];

// The texts arrive as arguments. They are never part of the script, so they cannot run as one.
const SCRIPT = ["on run argv", "display notification (item 1 of argv) with title (item 2 of argv)", "end run"];

// Cut by whole characters, so an emoji at the limit is not split.
const clean = (text, limit) => [...String(text ?? "").replace(/\p{Cc}+/gu, " ").trim()].slice(0, limit).join("");

/** Shows one notification. Resolves whether macOS took it; never rejects. */
function deliver({ title, body }, run = execFile, { platform = process.platform, log = console.error } = {}) {
  if (platform !== "darwin") return Promise.resolve(false);
  return new Promise((resolve) => {
    const failed = (error) => {
      // The error's own message repeats the whole command, with the person's task titles in it.
      log(`Notification not shown: osascript failed (${error.signal || (error.code ?? "unknown error")}).`);
      resolve(false);
    };
    try {
      run("/usr/bin/osascript", [...SCRIPT.flatMap((line) => ["-e", line]), "--", clean(body, MAX_BODY), clean(title, MAX_TITLE)],
        { timeout: DELIVER_TIMEOUT_MS }, (error) => { if (error) failed(error); else resolve(true); });
    } catch (error) {
      failed(error);
    }
  });
}

/** Asks the service what is due now and shows it. Resolves how many were shown; never rejects. */
async function collectAndShow({ serviceUrl, fetch, deliver, log, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  let notes;
  try {
    const response = await fetch(`${serviceUrl}api/notifications/collect`, {
      method: "POST",
      headers: { Accept: "application/json", Origin: new URL(serviceUrl).origin }, // The service refuses changes from other origins.
      signal: AbortSignal.timeout(COLLECT_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`the service answered ${response.status}`);
    notes = (await response.json()).notifications;
    if (!Array.isArray(notes)) throw new Error("the service sent no list");
  } catch (error) {
    log(`Notifications not collected: ${error.message}`);
    return 0;
  }
  // The service has handed these out and will not offer them again. One that fails to show is
  // lost: it is logged and not retried, because a late or repeated reminder is worse than none.
  let shown = 0;
  for (const [index, note] of notes.entries()) {
    if (index) await wait(GAP_MS);
    let ok = false;
    try {
      ok = await deliver(note);
    } catch {
      // Reported below, like a delivery that says no.
    }
    if (ok) shown++;
    else log(`Notification ${note?.id} was collected but not shown. It is not retried.`);
  }
  return shown;
}

/** 05:01 local time, today or tomorrow: the service has nothing before 05:00. The extra minute
 * keeps this call clear of the floor after one made just before 05:00. */
function nextMorning(from) {
  const next = new Date(from);
  next.setHours(5, 1, 0, 0);
  if (next <= from) next.setDate(next.getDate() + 1);
  return next;
}

/** Calls `collect` when started, when the person comes back to the Mac, and each morning. */
function scheduler({ collect, powerMonitor, now = () => new Date(), setTimeout = globalThis.setTimeout, clearTimeout = globalThis.clearTimeout }) {
  let timer = null;
  let started = false;
  let running = false;
  let last = null;

  async function run() {
    const at = new Date(now());
    if (running) return;
    // An age below zero means the clock was set back, which must not hold the next call.
    const age = last ? at - last : Infinity;
    if (age >= 0 && age < FLOOR_MS && at.toDateString() === last.toDateString()) return;
    last = at;
    running = true;
    try {
      await collect();
    } catch {
      // collectAndShow logs its own failures. The next event asks again.
    } finally {
      running = false;
    }
  }

  function arm() {
    if (timer !== null) clearTimeout(timer);
    const from = new Date(now());
    timer = setTimeout(wake, nextMorning(from) - from);
  }

  // Timers stand still while the Mac sleeps, so every wake sets the timer again.
  function wake() {
    arm();
    void run();
  }

  return {
    start() {
      if (started) return;
      started = true;
      for (const name of POWER_EVENTS) powerMonitor.on(name, wake);
      wake();
    },
    stop() {
      if (!started) return;
      started = false;
      for (const name of POWER_EVENTS) powerMonitor.removeListener(name, wake);
      clearTimeout(timer);
      timer = null;
    },
  };
}

module.exports = { deliver, collectAndShow, scheduler };
