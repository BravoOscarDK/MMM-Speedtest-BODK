const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const { validate, parseResult, run, Scheduler } = require("../lib/speedtest");
const fixture = () => JSON.stringify({ type: "result", download: { bandwidth: 12500000 }, upload: { bandwidth: 2500000 }, ping: { latency: 8.2 }, server: { id: 123, name: "Example server", location: "Example city" } });
test("converts bytes per second to Mbit/s and retains server without IP data", () => {
  const r = parseResult(fixture()); assert.equal(r.download, 100); assert.equal(r.upload, 20);
  assert.equal(r.ping, 8.2); assert.equal(r.server.name, "Example server");
  assert.throws(() => parseResult('{}')); assert.throws(() => parseResult(fixture().replace('12500000', '-1')));
});
test("validates configuration before spawning", () => {
  assert.equal(validate({}).updateInterval, 3600000);
  assert.equal(validate({ updateInterval: 120000 }).updateInterval, 3600000);
  for (const c of [{ updateInterval: 0 }, { historyLength: 0 }, { serverId: "1;echo" }, { testTimeout: 0 }, { speedtestPath: "" }]) assert.throws(() => validate(c));
});
test("runs without shell or automatic license acceptance", () => {
  run(validate({ serverId: "123" }), (err, r) => { assert.ifError(err); assert.equal(r.download, 100); },
    (file, args, opts, callback) => {
      assert.equal(file, require("../scripts/ookla").resolveCli("speedtest")); assert.deepEqual(args, ["--format=json", "--progress=no", "--server-id=123"]);
      assert.equal(opts.timeout, 120000); callback(null, fixture());
    });
});
test("serializes instances, limits history and cancels children", () => {
  const events = [], pending = [];
  let kills = 0;
  const scheduler = new Scheduler(p => events.push(p), (c, cb) => { pending.push(cb); return { kill() { kills++; } }; });
  try {
    scheduler.configure("a", { historyLength: 1 }); scheduler.configure("b", {});
    assert.equal(pending.length, 1);
    pending.shift()(null, parseResult(fixture())); assert.equal(pending.length, 1);
    assert.equal(events.find(e => e.id === "a" && e.status === "ready").history.length, 1);
    scheduler.remove("b"); assert.equal(kills, 1);
    pending.shift()(new Error("Cancelled")); assert.equal(scheduler.active, null);
  } finally { scheduler.stop(); }
});
test("retains only the configured number of successful measurements", () => {
  let done;
  const s = new Scheduler(() => {}, (config, callback) => { done = callback; return { kill() {} }; });
  try {
    s.configure("a", { historyLength: 2 });
    for (let i = 0; i < 4; i++) {
      done(null, { ...parseResult(fixture()), ping: i });
      if (i < 3) { s.sessions.get("a").due = 0; s.pump(); }
    }
    assert.deepEqual(s.sessions.get("a").history.map(r => r.ping), [2, 3]);
  } finally { s.stop(); }
});

function frontend() {
  let definition;
  class Element {
    constructor() { this.children = []; this.style = { setProperty(key, value) { this[key] = value; } }; this.attributes = {}; }
    append(...items) { this.children.push(...items); }
    setAttribute(k, v) { this.attributes[k] = v; }
  }
  const context = vm.createContext({ Module: { register(name, value) { definition = value; } }, document: { createElementNS: () => new Element(), createElement: () => new Element() } });
  vm.runInContext(fs.readFileSync(require.resolve("../MMM-Speedtest-BODK.js"), "utf8"), context);
  definition.file = name => "modules/MMM-Speedtest-BODK/" + name;
  assert.equal(definition.getScripts()[0], "modules/MMM-Speedtest-BODK/translations.js");
  vm.runInContext(fs.readFileSync(require.resolve("../translations"), "utf8"), context);
  definition.config = { ...definition.defaults }; definition.start(); return definition;
}
test("English defaults, regional Danish and language/key fallback", () => {
  const m = frontend(); assert.equal(m.config.language, "en"); assert.equal(m.t("waiting"), "Waiting for a test…");
  m.config.language = "da-DK"; assert.equal(m.t("updated"), "Seneste test");
  m.config.language = "xx"; assert.equal(m.t("updated"), "Last test"); assert.equal(m.t("unknown"), "unknown");
});
test("renders numbers/charts independently and filters instance notifications", () => {
  const m = frontend(); m.identifier = "a"; m.updateDom = () => {};
  m.socketNotificationReceived("SPEEDTEST_STATE", { id: "b", status: "ready", history: [] }); assert.equal(m.state.status, "waiting");
  m.state = { status: "ready", history: [parseResult(fixture())] };
  const charts = root => root.children.filter(e => e.className?.startsWith("speedtest-chart"));
  assert.equal(charts(m.getDom()).length, 1);
  m.config.showGraph = false; assert.equal(charts(m.getDom()).length, 0);
  m.config.showGraph = true; m.config.showValues = false;
  const root = m.getDom(); assert.equal(charts(root).length, 1);
  assert.ok(!root.children.some(e => e.className.includes("speedtest-speeds")));
});

test("combines download and upload by measurement on a shared scale", () => {
  const m = frontend();
  const first = parseResult(fixture());
  m.state = { status: "ready", history: [first, { ...first, download: 50, upload: 200 }] };
  const root = m.getDom(), chart = root.children.find(e => e.className === "speedtest-chart");
  assert.equal(chart.children.length, 2);
  assert.deepEqual(chart.children.map(slot => slot.children.map(bar => bar.style.height)), [["50%", "10%"], ["25%", "100%"]]);
  assert.equal(chart.children[0].children[0].className, "speedtest-bar speedtest-download");
  assert.equal(chart.children[0].children[1].className, "speedtest-bar speedtest-upload");
  assert.match(chart.attributes["aria-label"], /Download:.*Upload:/);
  assert.match(chart.children[0].title, /Download:.*Upload:.*Example server/);
  m.config.language = "da-DK";
  assert.match(m.getDom().children.find(e => e.className === "speedtest-chart").children[0].title, /100,0 Mbit\/s/);
  m.state.history = [{ ...first, download: 0, upload: 0 }];
  assert.ok(m.getDom().children.find(e => e.className === "speedtest-chart").children[0].children.every(bar => bar.style.height === "0%"));
});

test("pairs speed and detail fields and omits hidden details", () => {
  const m = frontend();
  m.state = { status: "ready", history: [parseResult(fixture())] };
  const fields = index => m.getDom().children[index].children.map(field => field.className);
  assert.deepEqual(fields(0), ["speedtest-field speedtest-download", "speedtest-field speedtest-upload"]);
  assert.deepEqual(fields(1), ["speedtest-field speedtest-ping", "speedtest-field speedtest-server"]);
  m.config.showPing = false;
  assert.deepEqual(fields(1), ["speedtest-field speedtest-server"]);
  m.config.showServer = false;
  assert.ok(!m.getDom().children.some(row => row.className.includes("speedtest-details")));
  m.config.showPing = true;
  assert.deepEqual(fields(1), ["speedtest-field speedtest-ping"]);
});

test("line chart, legacy switches and paired test times", () => {
  const m = frontend(), item = parseResult(fixture());
  m.state = { status: "ready", history: [item], nextRun: Date.now() };
  const chart = () => m.getDom().children.find(e => e.className === "speedtest-chart");
  const times = () => m.getDom().children.find(e => e.className.includes("speedtest-times"));
  assert.equal(times().children.length, 2);
  m.state.status = "running";
  assert.equal(times().children.length, 1);
  m.config.showLastUpdate = false;
  assert.equal(times(), undefined);
  for (const mode of ["off", false]) {
    m.config.showGraph = mode;
    assert.equal(chart(), undefined);
  }
  m.config.showGraph = true;
  assert.equal(chart().children[0].children.length, 2);
  m.config.showGraph = "line";
  assert.equal(chart().children[0].children[0].attributes.points, "50,0 50,0");
  m.state.history.push({ ...item, download: 50, upload: 200 });
  assert.deepEqual(chart().children[0].children.map(line => line.attributes.points),
    ["25,50 75,75", "25,90 75,0"]);
});

test("uses a 24-hour clock including midnight in both languages", () => {
  const m = frontend();
  for (const language of ["en", "da"]) {
    m.config.language = language;
    assert.match(m.date(new Date(2026, 10, 13, 0, 5)), /00[.:]05$/);
    assert.match(m.date(new Date(2026, 10, 13, 13, 30)), /13[.:]30$/);
  }
});

test("CLI selection preserves overrides and falls back to PATH", () => {
  const { resolveCli, unpack } = require("../scripts/ookla");
  assert.equal(resolveCli("/custom/bin", () => true), "/custom/bin");
  assert.equal(resolveCli("speedtest", () => false), "speedtest");
  if (process.platform === "linux") assert.ok(resolveCli("speedtest", () => true).endsWith("/speedtest"));
  assert.throws(() => unpack(Buffer.from("invalid"), "armhf", "unused"), /SHA-256/);
});

test("no early retry, hourly cadence and history survive repeated configuration", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  t.mock.method(console, "error", () => {});
  const starts = [], events = [];
  let done;
  const scheduler = new Scheduler(e => events.push(e), (_, cb) => {
    starts.push(Date.now());
    done = cb;
  });
  try {
    scheduler.configure("a", {});
    t.mock.timers.tick(10000);
    done(new Error("offline"));
    const m = frontend();
    m.state = events.at(-1);
    assert.equal(m.state.nextRun, 3600000);
    assert.equal(m.getDom().children.at(-1).className, "speedtest-row speedtest-times");
    t.mock.timers.tick(300000);
    assert.deepEqual(starts, [0]);
    assert.equal(events.at(-1).nextRun, 3600000);
    t.mock.timers.tick(3290000);
    t.mock.timers.tick(20000);
    done(null, parseResult(fixture()));
    scheduler.configure("a", {});
    assert.equal(events.at(-1).history.length, 1);
    t.mock.timers.tick(3580000);
    assert.deepEqual(starts, [0, 3600000, 7200000]);
  } finally { scheduler.stop(); }
});

test("reports CLI errors without dumping results", () => {
  for (const [out, err, expected] of [
    [fixture(), "Cannot connect to 192.0.2.1", "Cannot connect to [redacted]"],
    ['{"type":"log","message":"No servers available"}', "", "No servers available"]
  ]) {
    run(validate({}), error => assert.equal(error.message, "Speedtest failed (1): " + expected),
      (_, args, options, done) => done({ code: 1 }, out, err));
  }
});

test("a restart with saved start time waits for the full hour", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 120000 });
  const starts = [];
  const s = new Scheduler(() => {}, () => { starts.push(Date.now()); }, new Map([["a", 0]]));
  try {
    s.configure("a", { updateInterval: 120000 });
    t.mock.timers.tick(3479999);
    assert.deepEqual(starts, []);
    t.mock.timers.tick(1);
    assert.deepEqual(starts, [3600000]);
  } finally { s.stop(); }
});

test("Ookla 173 displays the localized limit notice until the next hourly test", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  t.mock.method(console, "error", () => {});
  const m = frontend();
  const scheduler = new Scheduler(state => { m.state = state; }, (config, cb) =>
    run(config, cb, (_, args, options, done) => done({ code: 173 }, "", "")));
  try {
    scheduler.configure("a", {});
    const notice = () => m.getDom().children[0].children[1].textContent;
    assert.equal(notice(), "Test limit reached \u2013 waiting for Ookla");
    m.config.language = "da-DK";
    assert.equal(notice(), "Testgr\u00e6nse n\u00e5et \u2013 afventer Ookla");
    assert.equal(m.state.nextRun, 3600000);
  } finally { scheduler.stop(); }
});

test("restart restores the latest 24 successful measurements before the next test", t => {
  const PersistentMap = require("../lib/persistent-map");
  const path = require("node:path");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "speedtest-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const results = [];
  let state;
  function boot() {
    return new Scheduler(event => { state = event; }, (_, done) => {
      const result = { ...parseResult(fixture()), ping: results.length };
      results.push(result);
      done(null, result);
    }, new PersistentMap(path.join(dir, "starts.json")), new PersistentMap(path.join(dir, "history.json")));
  }
  const first = boot();
  first.configure("a", {});
  for (let i = 0; i < 24; i++) t.mock.timers.tick(3600000);
  first.stop();
  const second = boot();
  second.configure("a", {});
  assert.equal(results.length, 25);
  assert.deepEqual(state.history, results.slice(1));
  assert.equal(state.nextRun, 25 * 3600000);
  second.stop();
});
