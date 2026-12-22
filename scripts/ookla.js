"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");

const hashes = {
  aarch64: "3953D231DA3783E2BF8904B6DD72767C5C6E533E163D3742FD0437AFFA431BD3",
  armhf: "E45FCDEBBD8A185553535533DD032D6B10BC8C64EEE4139B1147B9C09835D08D",
  x86_64: "5690596C54FF9BED63FA3732F818A05DBC2DB19AD36ED68F21CA5F64D5CFEEB7"
};
const arch = { arm64: "aarch64", arm: "armhf", x64: "x86_64" }[process.arch];
const directory = path.resolve(__dirname, "../.tools/ookla");
const local = path.join(directory, "1.2.0-" + arch, "speedtest");

function resolveCli(name, exists = fs.existsSync) {
  return name === "speedtest" && process.platform === "linux" && exists(local) ? local : name;
}

function unpack(bytes, targetArch, destination) {
  if (createHash("sha256").update(bytes).digest("hex").toUpperCase() !== hashes[targetArch])
    throw new Error("Ookla archive failed SHA-256 verification");
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temp = fs.mkdtempSync(path.join(path.dirname(destination), "install-"));
  try {
    execFileSync("tar", ["-xzf", "-", "-C", temp, "speedtest"], { input: bytes });
    const binary = path.join(temp, "speedtest");
    fs.chmodSync(binary, 0o755);
    fs.renameSync(binary, destination);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

async function install() {
  if (process.platform !== "linux" || !arch || process.env.SPEEDTEST_SKIP_INSTALL === "1") return;
  if (fs.existsSync(local)) return;
  try {
    const version = execFileSync("speedtest", ["--version"], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
    if (/Speedtest by Ookla/i.test(version)) return;
  } catch { /* Missing or incompatible system CLI. */ }
  const url = "https://install.speedtest.net/app/cli/ookla-speedtest-1.2.0-linux-" + arch + ".tgz";
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error("Ookla download returned HTTP " + response.status);
  unpack(Buffer.from(await response.arrayBuffer()), arch, local);
}

if (require.main === module) {
  install().then(() => {
    if (process.argv.includes("--setup")) execFileSync(resolveCli("speedtest"), [], { stdio: "inherit" });
  }).catch(error => {
    console.error("Speedtest setup failed:", error.message, error.cause?.message || "",
      "Check internet access and tar, then run npm run setup. For a custom CLI use SPEEDTEST_SKIP_INSTALL=1 npm install and configure speedtestPath.");
    process.exitCode = 1;
  });
}
module.exports = { resolveCli, unpack };
