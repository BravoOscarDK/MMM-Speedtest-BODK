const NodeHelper = require("node_helper");
const { Scheduler } = require("./lib/speedtest");
const fs = require("node:fs");
const path = require("node:path");
const directory = path.join(__dirname, "data");
const file = path.join(directory, "starts.json");

class StartTimes extends Map {
  constructor() {
    super();
    try {
      for (const [id, time] of JSON.parse(fs.readFileSync(file, "utf8"))) super.set(id, time);
    } catch (error) {
      if (error.code !== "ENOENT") console.error("[MMM-Speedtest-BODK] Cannot read start times", error.message);
    }
  }
  set(id, time) {
    super.set(id, time);
    try {
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(file + ".tmp", JSON.stringify([...this]));
      fs.renameSync(file + ".tmp", file);
    } catch (error) {
      console.error("[MMM-Speedtest-BODK] Cannot save start times", error.message);
    }
    return this;
  }
}
module.exports = NodeHelper.create({
  start() { this.scheduler = new Scheduler(payload => this.sendSocketNotification("SPEEDTEST_STATE", payload), undefined, new StartTimes()); },
  socketNotificationReceived(notification, payload) {
    if (!payload || typeof payload.id !== "string") return;
    if (notification === "SPEEDTEST_STOP") this.scheduler.remove(payload.id);
    if (notification === "SPEEDTEST_CONFIG") {
      try { this.scheduler.configure(payload.id, payload.config); }
      catch (error) {
        this.scheduler.remove(payload.id);
        console.error(`[MMM-Speedtest-BODK] ${error.message}`);
        this.sendSocketNotification("SPEEDTEST_STATE", { id: payload.id, status: "invalid", history: [] });
      }
    }
  },
  stop() { this.scheduler.stop(); }
});
