"use strict";
const { resolveCli } = require("../scripts/ookla");
const { execFile } = require("node:child_process");

function validate(config) {
  const c = { updateInterval: 3600000, testTimeout: 120000, historyLength: 24,
    speedtestPath: "speedtest", serverId: "", ...config };
  for (const [key, min, max] of [["updateInterval", 60000, 2147483647],
    ["testTimeout", 1000, 600000], ["historyLength", 1, 168]]) {
    if (!Number.isInteger(c[key]) || c[key] < min || c[key] > max) throw new Error(`Invalid ${key}`);
  }
  if (typeof c.speedtestPath !== "string" || !c.speedtestPath.trim()) throw new Error("Invalid speedtestPath");
  if (c.serverId !== "" && !/^\d+$/.test(String(c.serverId))) throw new Error("Invalid serverId");
  c.updateInterval = Math.max(3600000, c.updateInterval);
  return c;
}

function parseResult(raw) {
  const r = JSON.parse(raw);
  const values = [r.download?.bandwidth, r.upload?.bandwidth, r.ping?.latency];
  if (r.type !== "result" || values.some(v => typeof v !== "number" || !Number.isFinite(v) || v < 0) ||
      typeof r.server?.name !== "string") throw new Error("Invalid Speedtest result");
  return { timestamp: Date.now(), download: values[0] * 8 / 1e6,
    upload: values[1] * 8 / 1e6, ping: values[2],
    server: { name: r.server.name, location: String(r.server.location || ""), id: String(r.server.id ?? "") } };
}

function cliDiagnostic(stderr, stdout) {
  // Never log raw stdout. Test results contain private data.
  const raw = stderr?.trim() || stdout?.trim() || "";
  const messages = raw.split(/\r?\n/).slice(-3).map(line => {
    try {
      const record = JSON.parse(line);
      return record?.type === "log" ? record.message : record?.error;
    } catch { return stderr?.trim() && !line.trim().startsWith("{") ? line : ""; }
  });
  const detail = messages.filter(m => typeof m === "string" && m).join(" | ")
    .replace(/[\x00-\x1f\x7f]/g, " ").replace(/https?:\/\/\S+|\b(?:\d{1,3}\.){3}\d{1,3}\b/gi, "[redacted]")
    .slice(0, 400);
  return detail ? ": " + detail : "";
}

function run(config, callback, execute = execFile) {
  const args = ["--format=json", "--progress=no"];
  if (config.serverId !== "") args.push(`--server-id=${config.serverId}`);
  return execute(resolveCli(config.speedtestPath), args, { timeout: config.testTimeout, killSignal: "SIGKILL",
    maxBuffer: 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
    const detail = () => cliDiagnostic(stderr, stdout);
    if (error?.killed) return callback(new Error("Speedtest timed out after " + config.testTimeout + " ms" + detail()));
    if (error) {
      const failure = new Error(error.code === "ENOENT"
      ? "Ookla Speedtest CLI not found; run npm run setup in MMM-Speedtest-BODK or configure speedtestPath."
        : "Speedtest failed (" + (error.code ?? error.signal) + ")" + detail());
      failure.rateLimited = error.code === 173 || /limit reached|too many requests/i.test(failure.message);
      return callback(failure);
    }
    let result;
    try { result = parseResult(stdout); } catch { return callback(new Error("Invalid Speedtest JSON result" + detail())); }
    callback(null, result);
  });
}

// One test at a time across instances to prevent competing bandwidth measurements.
class Scheduler {
  constructor(send, runner = run, starts = new Map(), histories = new Map()) {
    this.histories = histories;
    this.starts = starts; this.send = send; this.runner = runner; this.sessions = new Map(); this.active = null;
  }
  configure(id, config) {
    const c = validate(config);
    const current = this.sessions.get(id);
    if (current && Object.keys(c).every(key => c[key] === current.config[key])) {
      this.publish(current, current.status);
      return;
    }
    this.remove(id);
    const saved = this.histories.get(id);
    const history = Array.isArray(saved) ? saved.filter(item =>
      [item?.timestamp, item?.download, item?.upload, item?.ping].every(v => Number.isFinite(v) && v >= 0) &&
      typeof item.server?.name === "string").slice(-c.historyLength) : [];
    if (Array.isArray(saved) && history.length !== saved.length) this.histories.set(id, history);
    const s = { id, config: c, history, status: "waiting", due: Date.now(), timer: null };
    const last = this.starts.get(id);
    if (Number.isFinite(last)) s.due = Math.max(s.due, last + c.updateInterval);
    this.sessions.set(id, s);
    if (s.due > Date.now() || this.active) {
      this.publish(s, "waiting");
      this.schedule(s);
    } else this.pump();
  }
  schedule(s) {
    const remaining = s.due - Date.now();
    if (remaining > 0) s.timer = setTimeout(() => this.schedule(s), Math.min(remaining, 2147483647));
    else this.pump();
  }
  publish(s, status) { s.status = status; this.send({ id: s.id, status, history: s.history, nextRun: s.due }); }
  pump() {
    if (this.active) return;
    const s = [...this.sessions.values()].find(item => item.due <= Date.now());
    if (!s) return;
    clearTimeout(s.timer);
    const interval = s.config.updateInterval;
    const started = Date.now();
    this.starts.set(s.id, started);
    this.active = s; this.publish(s, "running");
    const finish = (error, result) => {
      if (this.active !== s) return;
      this.active = null;
      if (this.sessions.get(s.id) === s) {
        if (!error) {
          s.history = [...s.history, result].slice(-s.config.historyLength);
          this.histories.set(s.id, s.history);
        }
        s.due = started + interval;
        this.publish(s, error?.rateLimited ? "rateLimited" : error ? "error" : "ready");
        if (error) console.error(`[MMM-Speedtest-BODK] ${error.message} Next test: ${new Date(s.due).toISOString()}`);
        this.schedule(s);
      }
      this.pump();
    };
    try { s.child = this.runner(s.config, finish); }
    catch (error) { finish(error); }
  }
  remove(id) {
    const s = this.sessions.get(id);
    if (!s) return;
    clearTimeout(s.timer); this.sessions.delete(id);
    // Keep the process lock until the cancelled child actually exits.
    if (this.active === s) s.child?.kill();
  }
  stop() { for (const id of this.sessions.keys()) this.remove(id); }
}
module.exports = { validate, parseResult, run, Scheduler };
