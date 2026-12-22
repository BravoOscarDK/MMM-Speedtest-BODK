/* global Module, SpeedtestBodkTexts */
Module.register("MMM-Speedtest-BODK", {
  defaults: {
    language: "en", updateInterval: 3600000, testTimeout: 120000,
    speedtestPath: "speedtest", serverId: "", historyLength: 24,
    showValues: true, showGraph: "bar", showPing: true, showServer: true,
    showLastUpdate: true, showNextTest: true, width: "360px", animationSpeed: 300
  },
  getStyles() { return ["MMM-Speedtest-BODK.css"]; },
  getScripts() { return [this.file("translations.js")]; },
  start() { this.state = { status: "waiting", history: [] }; },
  notificationReceived(name) { if (name === "DOM_OBJECTS_CREATED") this.configure(); },
  configure() {
    const { updateInterval, testTimeout, speedtestPath, serverId, historyLength } = this.config;
    this.sendSocketNotification("SPEEDTEST_CONFIG", { id: this.identifier,
      config: { updateInterval, testTimeout, speedtestPath, serverId, historyLength } });
  },
  resume() { this.configure(); },
  socketNotificationReceived(name, payload) {
    if (name !== "SPEEDTEST_STATE" || payload.id !== this.identifier) return;
    this.state = payload; this.updateDom(this.config.animationSpeed);
  },
  locale() { return String(this.config.language || "en").toLowerCase().split(/[-_]/)[0] === "da" ? "da" : "en"; },
  t(key) { return SpeedtestBodkTexts[this.locale()][key] ?? SpeedtestBodkTexts.en[key] ?? key; },
  number(value) { return value.toLocaleString(this.locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }); },
  date(value) { return new Date(value).toLocaleString(this.locale(), { month: "2-digit", day: "2-digit", hourCycle: "h23", hour: "2-digit", minute: "2-digit" }); },
  getDom() {
    const root = document.createElement("div"); root.className = "speedtest-bodk"; root.style.setProperty("--speedtest-config-width", this.config.width);
    const add = (label, value, className = "") => {
      const row = document.createElement("div"); row.className = `speedtest-row ${className}`;
      const a = document.createElement("span"), b = document.createElement("span");
      a.className = "speedtest-label"; b.className = "speedtest-value";
      a.textContent = label; b.textContent = value; row.append(a, b); root.append(row); return row;
    };
    const pair = (name, fields) => {
      const row = document.createElement("div");
      row.className = "speedtest-row speedtest-" + name;
      for (const [key, value, unit] of fields) {
        const field = document.createElement("div");
        field.className = "speedtest-field speedtest-" + key;
        const part = (type, text) => {
          const span = document.createElement("span");
          span.className = "speedtest-" + type;
          span.textContent = text;
          field.append(span);
        };
        part("label", this.t(key));
        part("value", value);
        if (unit) part("unit", unit);
        row.append(field);
      }
      if (row.children.length) root.append(row);
    };
    const history = this.state.history, last = history.at(-1);
    if (this.state.status !== "ready") add("", this.t(this.state.status), "speedtest-status dimmed small");
    const showNext = this.config.showNextTest && this.state.status !== "running" && this.state.nextRun;
    if (!last) {
      if (showNext) pair("times", [["next", this.date(this.state.nextRun)]]);
      return root;
    }
    if (this.config.showValues) {
      pair("speeds", ["download", "upload"].map(key => [key, this.number(last[key]), "Mbit/s"]));
    }
    const details = [];
    if (this.config.showPing) details.push(["ping", this.number(last.ping), "ms"]);
    if (this.config.showServer) details.push(["server", [last.server.name, last.server.location].filter(Boolean).join(" \u00b7 ")]);
    pair("details", details);
    const graph = this.config.showGraph;
    if (graph && graph !== "off") {
      add(this.t("history"), String(history.length), "speedtest-history small dimmed");
      const keys = ["download", "upload"];
      const max = Math.max(1, ...history.flatMap(item => keys.map(key => item[key])));
      const legend = add(this.t("download"), this.t("upload"), "speedtest-legend small");
      legend.children[0].className += " speedtest-download";
      legend.children[1].className += " speedtest-upload";
      add("", `0–${this.number(max)} Mbit/s`, "speedtest-scale small dimmed");
      const chart = document.createElement("div"); chart.className = "speedtest-chart";
      chart.setAttribute("role", "img");
      chart.setAttribute("aria-label", keys.map(key => `${this.t(key)}: ${history.map(item => this.number(item[key])).join(", ")} Mbit/s`).join("; "));
      if (graph === "line") {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("class", "speedtest-lines");
        svg.setAttribute("viewBox", "0 0 100 100");
        svg.setAttribute("preserveAspectRatio", "none");
        for (const key of keys) {
          const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
          line.setAttribute("class", "speedtest-line speedtest-" + key);
          const points = history.map((item, index) => {
            const x = (index + 0.5) * 100 / history.length;
            return x + "," + (100 - item[key] / max * 100);
          });
          // A round zero-length segment marks the first measurement.
          if (points.length === 1) points.push(points[0]);
          line.setAttribute("points", points.join(" "));
          svg.append(line);
        }
        chart.append(svg);
      }
      for (const item of history) {
        const slot = document.createElement("div"); slot.className = "speedtest-slot";
        slot.title = `${this.date(item.timestamp)} · ${keys.map(key => `${this.t(key)}: ${this.number(item[key])} Mbit/s`).join(" · ")} · ${item.server.name}`;
        if (graph !== "line") for (const key of keys) {
          const bar = document.createElement("div"); bar.className = "speedtest-bar"; bar.style.height = `${item[key] / max * 100}%`;
          bar.className += ` speedtest-${key}`;
          slot.append(bar);
        }
        chart.append(slot);
      }
      root.append(chart);
      add(this.t("oldest"), this.t("newest"), "speedtest-timeline small dimmed");
    }
    const times = [];
    if (this.config.showLastUpdate) times.push(["updated", this.date(last.timestamp)]);
    if (showNext) {
      times.push(["next", this.date(this.state.nextRun)]);
    }
    pair("times", times);
    return root;
  }
});
