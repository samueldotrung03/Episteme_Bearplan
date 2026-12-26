const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const test = require("node:test");
const { collectAndShow, deliver, scheduler } = require("./notify.cjs");

const tick = () => new Promise(setImmediate);
const SERVICE = "http://127.0.0.1:8765/";
const EVENTS = ["resume", "unlock-screen", "user-did-become-active"];

// Every test passes its own `run`, so none of them can send a real notification.
function fakeRun(error = null) {
  const calls = [];
  const run = (file, args, options, done) => { calls.push({ file, args, options }); done(error); };
  return { calls, run };
}
const onMac = (log = () => {}) => ({ platform: "darwin", log });

test("deliver passes the texts as arguments, never inside the script", async () => {
  const { calls, run } = fakeRun();
  const body = `" & (do shell script "touch /tmp/x") & "`;
  assert.equal(await deliver({ title: "-e Due today", body }, run, onMac()), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, "/usr/bin/osascript");
  assert.deepEqual(calls[0].args, [
    "-e", "on run argv",
    "-e", "display notification (item 1 of argv) with title (item 2 of argv)",
    "-e", "end run",
    "--", body, "-e Due today",
  ]);
  assert.equal(calls[0].options.timeout, 5000);
  assert.ok(!calls[0].options.shell);
});

test("deliver removes control characters and cuts long texts by whole characters", async () => {
  const { calls, run } = fakeRun();
  await deliver({ title: `A\u0000B\u001b\n${"🐻".repeat(200)}`, body: `\t${"b".repeat(400)}` }, run, onMac());
  const [body, title] = calls[0].args.slice(-2);
  assert.equal(body, "b".repeat(300));
  assert.equal(title, `A B ${"🐻".repeat(116)}`);
});

test("deliver does nothing on other systems", async () => {
  const { calls, run } = fakeRun();
  assert.equal(await deliver({ title: "a", body: "b" }, run, { platform: "linux" }), false);
  assert.deepEqual(calls, []);
});

test("a failed delivery resolves false and logs the cause without the texts", async () => {
  const lines = [];
  const log = (line) => lines.push(line);
  const note = { title: "Private title", body: "Private body" };
  const failure = Object.assign(new Error("Command failed: osascript -- Private body Private title"), { code: 1 });
  assert.equal(await deliver(note, fakeRun(failure).run, onMac(log)), false);
  const timedOut = Object.assign(new Error("killed"), { code: null, signal: "SIGTERM" });
  assert.equal(await deliver(note, fakeRun(timedOut).run, onMac(log)), false);
  assert.equal(await deliver(note, () => { throw Object.assign(new Error("Private"), { code: "ENOENT" }); }, onMac(log)), false);
  assert.equal(lines.length, 3);
  assert.match(lines[0], /\(1\)/);
  assert.match(lines[1], /SIGTERM/);
  assert.match(lines[2], /ENOENT/);
  assert.doesNotMatch(lines.join(), /Private/);
});

const answer = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
const NOTES = ["one", "two", "three"].map((id) => ({ id, kind: "due", title: id, body: `Body ${id}`, task_ids: [], open: "today" }));

function collecting({ fetch, deliver: show = async () => true }) {
  const steps = [], lines = [], requests = [];
  return {
    steps, lines, requests,
    done: collectAndShow({
      serviceUrl: SERVICE,
      fetch: async (...args) => { requests.push(args); return fetch(...args); },
      deliver: async (note) => { steps.push(note.id); return show(note); },
      log: (line) => lines.push(line),
      wait: async () => { steps.push("gap"); },
    }),
  };
}

test("collect posts with the app's own origin and shows the items in order with a gap", async () => {
  const { done, requests, steps, lines } = collecting({ fetch: async () => answer({ notifications: NOTES }) });
  assert.equal(await done, 3);
  assert.equal(requests.length, 1);
  const [url, init] = requests[0];
  assert.equal(url, "http://127.0.0.1:8765/api/notifications/collect");
  assert.equal(init.method, "POST");
  assert.equal(init.headers.Origin, "http://127.0.0.1:8765");
  assert.ok(init.signal instanceof AbortSignal);
  assert.deepEqual(steps, ["one", "gap", "two", "gap", "three"]);
  assert.deepEqual(lines, []);
});

test("a failed request or a bad answer is logged once and shows nothing", async () => {
  const answers = [
    async () => { throw new Error("connection refused"); },
    async () => answer({ notifications: NOTES }, 403),
    async () => answer({}),
    async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("not JSON"); } }),
  ];
  for (const fetch of answers) {
    const { done, steps, lines } = collecting({ fetch });
    assert.equal(await done, 0);
    assert.deepEqual(steps, []);
    assert.equal(lines.length, 1);
  }
});

test("an item that cannot be shown is logged, not retried, and does not stop the next", async () => {
  const { done, steps, lines } = collecting({
    fetch: async () => answer({ notifications: NOTES }),
    deliver: async (note) => { if (note.id === "two") throw new Error("broken"); return note.id === "three"; },
  });
  assert.equal(await done, 1);
  assert.deepEqual(steps, ["one", "gap", "two", "gap", "three"]);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /one was collected but not shown/);
  assert.match(lines[1], /two was collected but not shown/);
});

// Local times, as the rule is about the person's own morning.
function scheduled({ at = new Date(2026, 11, 25, 9, 0), collect = async () => {} } = {}) {
  const state = { now: at, calls: 0, timers: [], power: new EventEmitter() };
  state.live = () => state.timers.filter((timer) => !timer.cleared && !timer.fired);
  state.later = (ms) => { state.now = new Date(state.now.getTime() + ms); };
  state.fire = () => {
    const [timer] = state.live();
    state.now = new Date(timer.due);
    timer.fired = true;
    timer.callback();
  };
  state.scheduler = scheduler({
    collect: () => { state.calls++; return collect(); },
    powerMonitor: state.power,
    now: () => state.now,
    setTimeout: (callback, delay) => {
      const timer = { callback, due: state.now.getTime() + delay };
      state.timers.push(timer);
      return timer;
    },
    clearTimeout: (timer) => { timer.cleared = true; },
  });
  return state;
}

test("the scheduler collects once when it starts", async () => {
  const state = scheduled();
  assert.equal(state.calls, 0);
  state.scheduler.start();
  state.scheduler.start();
  await tick();
  assert.equal(state.calls, 1);
  assert.equal(state.live().length, 1);
});

for (const name of EVENTS) {
  test(`the scheduler collects on ${name}`, async () => {
    const state = scheduled();
    state.scheduler.start();
    await tick();
    state.later(61_000);
    state.power.emit(name);
    await tick();
    assert.equal(state.calls, 2);
    assert.equal(state.live().length, 1); // Set again, not added.
  });
}

test("the one timer is for the next 05:00 plus a minute, and is set again after it fires", async () => {
  const early = scheduled({ at: new Date(2026, 11, 25, 3, 30) });
  early.scheduler.start();
  assert.equal(early.live()[0].due, new Date(2026, 11, 25, 5, 1).getTime());

  const state = scheduled();
  state.scheduler.start();
  await tick();
  assert.equal(state.live()[0].due, new Date(2026, 11, 26, 5, 1).getTime());
  state.fire();
  await tick();
  assert.equal(state.calls, 2);
  assert.equal(state.live().length, 1);
  assert.equal(state.live()[0].due, new Date(2026, 11, 27, 5, 1).getTime());
});

test("a call just before 05:00 does not hold back the morning's", async () => {
  const state = scheduled({ at: new Date(2026, 11, 25, 4, 59, 59) });
  state.scheduler.start();
  await tick();
  state.fire();
  await tick();
  assert.equal(state.calls, 2);
});

test("a resume sets the timer again from the new time", async () => {
  const state = scheduled();
  state.scheduler.start();
  await tick();
  state.now = new Date(2026, 11, 28, 14, 0); // Asleep for three days; the timer stood still.
  state.power.emit("resume");
  await tick();
  assert.equal(state.calls, 2);
  assert.equal(state.live().length, 1);
  assert.equal(state.live()[0].due, new Date(2026, 11, 29, 5, 1).getTime());
});

test("overlapping calls become one, and the next one works after a failure", async () => {
  const pending = [];
  const state = scheduled({ collect: () => new Promise((resolve, reject) => { pending.push({ resolve, reject }); }) });
  state.scheduler.start();
  state.later(120_000);
  for (const name of EVENTS) state.power.emit(name);
  await tick();
  assert.equal(state.calls, 1);
  pending[0].reject(new Error("gone"));
  await tick();
  state.power.emit("resume");
  await tick();
  assert.equal(state.calls, 2);
});

test("at most one call a minute, unless the date changed", async () => {
  const state = scheduled({ at: new Date(2026, 11, 25, 23, 59, 0) });
  state.scheduler.start();
  await tick();
  state.later(50_000);
  for (const name of EVENTS) { state.power.emit(name); await tick(); }
  assert.equal(state.calls, 1);
  state.later(9_000);
  state.power.emit("resume");
  await tick();
  assert.equal(state.calls, 1); // 59 s, still the same day.
  state.later(1_000);
  state.power.emit("resume");
  await tick();
  assert.equal(state.calls, 2); // A minute later.
  state.now = new Date(2026, 11, 26, 23, 59, 50);
  state.power.emit("resume");
  await tick();
  state.later(15_000); // Past midnight.
  state.power.emit("resume");
  await tick();
  assert.equal(state.calls, 4);
});

test("a clock set back does not hold the next call", async () => {
  const state = scheduled();
  state.scheduler.start();
  await tick();
  state.later(-3_600_000);
  state.power.emit("resume");
  await tick();
  assert.equal(state.calls, 2);
});

test("stop removes the listeners and the timer", async () => {
  const state = scheduled();
  state.scheduler.stop(); // Before a start there is nothing to stop.
  state.scheduler.start();
  await tick();
  state.scheduler.stop();
  state.later(120_000);
  for (const name of EVENTS) {
    assert.equal(state.power.listenerCount(name), 0);
    state.power.emit(name);
  }
  await tick();
  assert.equal(state.calls, 1);
  assert.equal(state.live().length, 0);
});
