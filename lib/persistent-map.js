"use strict";
const fs = require("node:fs");
const path = require("node:path");
class PersistentMap extends Map {
  constructor(file) {
    super();
    this.file = file;
    try {
      for (const [id, value] of JSON.parse(fs.readFileSync(file, "utf8"))) super.set(id, value);
    } catch (error) {
      if (error.code !== "ENOENT") console.error("[MMM-Speedtest-BODK] Cannot read module data", error.message);
    }
  }
  set(id, value) {
    super.set(id, value);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file + ".tmp", JSON.stringify([...this]), { mode: 0o600 });
      fs.renameSync(this.file + ".tmp", this.file);
    } catch (error) {
      console.error("[MMM-Speedtest-BODK] Cannot save module data", error.message);
    }
    return this;
  }
}
module.exports = PersistentMap;
