// Sentinel mode (test feature): keep only the parts of what the microphone
// hears that are speech in an Indian language, as audio + transcript on disk.
//
// The heavy lifting is a Python worker (electron/sentinel/sentinel_worker.py)
// run with the local-voice-agent virtualenv (silero-vad + faster-whisper);
// everything stays on this machine. This module starts/stops the worker,
// relays its events, and - only if the user allowed it here - lets a paired
// phone arm or disarm it through the Apex cloud (/sentinel). The cloud sees
// on/off and counts, never audio or text.
//
// Safeguards: off by default, phone control needs a desktop opt-in, a
// notification + in-app indicator whenever it listens, and an automatic stop
// after `sentinel.maxHours`.
const { app } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const db = require("./db.cjs");
const routine = require("./routine.cjs");

const DEFAULTS = {
  dir: fs.existsSync("D:\\") ? "D:\\ApexSentinel" : path.join(os.homedir(), "Documents", "ApexSentinel"),
  python: path.join(os.homedir(), "projects", "local-voice-agent", ".venv", "Scripts", "python.exe"),
  model: "small",
  pre: "2.5",
  post: "2.5",
  keepEnglish: "0",
  translate: "0",
  remote: "0",
  maxHours: "8",
  inputDevice: "",
};

function setting(key) {
  const v = db.getSetting(`sentinel.${key}`);
  return v == null || v === "" ? DEFAULTS[key] : v;
}
function config() {
  return Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, setting(k)]));
}
function setConfig(patch = {}) {
  for (const [k, v] of Object.entries(patch)) {
    if (k in DEFAULTS) db.setSetting(`sentinel.${k}`, v == null ? "" : String(v));
  }
  return config();
}

let emit = () => {};
let notify = () => {};
function attach({ emit: e, notify: n } = {}) {
  if (e) emit = e;
  if (n) notify = n;
}

let proc = null;
const state = {
  running: false,
  startedAt: null,
  source: null,        // "desktop" | "phone"
  until: null,         // ISO auto-stop time
  device: null,
  model: null,
  speaking: false,
  level: 0,
  silentSince: null,   // mic delivering digital silence (muted / blocked)
  saved: 0,
  skipped: 0,
  queue: 0,
  lastSegment: null,
  error: null,
  out: null,
};
let stopTimer = null;

function publicState() {
  return { ...state, config: config(), workerPath: workerPath() };
}
function update(patch) {
  Object.assign(state, patch);
  emit("sentinel:update", publicState());
}

// The worker ships inside app.asar; Python can't read from there, so copy it
// to userData whenever the bundled copy changes.
function workerPath() {
  return path.join(app.getPath("userData"), "sentinel", "sentinel_worker.py");
}
function ensureWorker() {
  const src = path.join(__dirname, "..", "sentinel", "sentinel_worker.py");
  const code = fs.readFileSync(src, "utf8");
  // userData is on the system drive; if that's full, use the clip folder.
  for (const dest of [workerPath(), path.join(setting("dir"), ".worker", "sentinel_worker.py")]) {
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (!fs.existsSync(dest) || fs.readFileSync(dest, "utf8") !== code) fs.writeFileSync(dest, code, "utf8");
      return dest;
    } catch { /* try the next location */ }
  }
  throw new Error("Couldn't write the Sentinel worker (is the disk full?)");
}

function start({ source = "desktop", minutes = null } = {}) {
  if (proc) return { ok: true, already: true, state: publicState() };
  const cfg = config();
  if (!fs.existsSync(cfg.python)) {
    update({ error: `Python not found at ${cfg.python}. Set it in Settings → Sentinel.` });
    return { ok: false, error: state.error };
  }
  try { fs.mkdirSync(cfg.dir, { recursive: true }); } catch (e) {
    update({ error: `Can't write to ${cfg.dir}: ${e.message}` });
    return { ok: false, error: state.error };
  }
  const limitMin = Math.max(1, Math.min(+minutes || +cfg.maxHours * 60 || 480, 24 * 60));
  let worker;
  try { worker = ensureWorker(); } catch (e) { update({ error: e.message }); return { ok: false, error: e.message }; }
  const args = [
    "-u", worker,
    "--out", cfg.dir,
    "--pre", String(+cfg.pre || 2.5),
    "--post", String(+cfg.post || 2.5),
    "--model", cfg.model,
    "--max-minutes", String(limitMin),
  ];
  if (cfg.keepEnglish === "1") args.push("--keep-english");
  if (cfg.translate === "1") args.push("--translate");
  if (cfg.inputDevice) args.push("--input-device", cfg.inputDevice);

  proc = spawn(cfg.python, args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
  const startedAt = new Date();
  update({
    running: true, startedAt: startedAt.toISOString(), source,
    until: new Date(startedAt.getTime() + limitMin * 60_000).toISOString(),
    saved: 0, skipped: 0, queue: 0, error: null, speaking: false, level: 0, silentSince: null,
    out: cfg.dir, model: null, device: null,
  });
  notify({
    title: "Sentinel is listening",
    body: `${source === "phone" ? "Started from your phone. " : ""}Saving Indian-language speech to ${cfg.dir}. Stops by ${new Date(state.until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`,
  });

  let buf = "";
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onEvent(line);
    }
  });
  let errTail = "";
  proc.stderr.setEncoding("utf8");
  proc.stderr.on("data", (d) => { errTail = (errTail + d).slice(-2000); });
  proc.on("exit", (code) => {
    proc = null;
    clearTimeout(stopTimer);
    const failed = code && code !== 0 && !state.error;
    update({
      running: false, speaking: false,
      error: failed ? `Worker exited (${code}): ${errTail.split("\n").filter((l) => l && !/warn/i.test(l)).slice(-2).join(" ")}` : state.error,
    });
    reportStatus(true);
  });
  // Belt and braces: the worker also enforces --max-minutes.
  stopTimer = setTimeout(() => stop("time-limit"), limitMin * 60_000 + 30_000);
  reportStatus(true);
  return { ok: true, state: publicState() };
}

function onEvent(line) {
  let ev;
  try { ev = JSON.parse(line); } catch { return; }
  switch (ev.event) {
    case "listening": update({ device: ev.device, out: ev.out }); break;
    case "model": update({ model: ev.name + (ev.fallback ? " (low memory fallback)" : "") }); break;
    case "status": {
      // A microphone that returns exact zeros is muted or blocked by Windows
      // privacy settings; say so instead of silently recording nothing.
      const silent = ev.level === 0;
      const silentSince = silent ? (state.silentSince || new Date().toISOString()) : null;
      update({ speaking: ev.speaking, level: ev.level, saved: ev.saved, skipped: ev.skipped, queue: ev.queue, silentSince });
      break;
    }
    case "segment":
      update({ lastSegment: { at: ev.started_at, language: ev.language_name, seconds: ev.seconds, text: ev.text, unclear: ev.unclear, path: ev.path }, saved: state.saved + 1 });
      emit("sentinel:segment", ev);
      reportStatus();
      break;
    case "skipped": update({ skipped: state.skipped + 1 }); break;
    case "error": update({ error: friendlyError(ev.message) }); break;
    default: break;
  }
}

// Worker errors are often the machine, not Sentinel; say what to do.
function friendlyError(msg = "") {
  if (/not enough free memory|malloc|MemoryError/i.test(msg)) {
    return "Windows is out of memory for the speech model. Free RAM (close apps, WSL) and make sure C: has free space for the page file, or pick a smaller model.";
  }
  if (/os error 112|not enough space on the disk|No space left/i.test(msg)) {
    return "A drive is full. Free space on C: (and check the Sentinel folder's drive).";
  }
  return msg;
}

function stop(reason = "desktop") {
  if (!proc) return { ok: true, already: true };
  try { proc.stdin.write("stop\n"); } catch { /* already closing */ }
  const p = proc;
  // Give the worker time to finish transcribing what it already captured.
  setTimeout(() => { if (p.exitCode == null) p.kill(); }, 120_000);
  update({ stopping: reason });
  return { ok: true };
}

// ── recent captures (read back from the dated folders) ─────────────────────
function recent({ days = 3, limit = 60 } = {}) {
  const dir = config().dir;
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const index = path.join(dir, day, "index.jsonl");
    if (!fs.existsSync(index)) continue;
    const rows = fs.readFileSync(index, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    for (const r of rows.reverse()) out.push({ ...r, day, path: path.join(dir, day, r.file) });
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}
function readAudio(file) {
  const dir = path.resolve(config().dir);
  const full = path.resolve(file);
  if (!full.startsWith(dir + path.sep) || !full.endsWith(".flac")) return { error: "Not a Sentinel clip" };
  return { mime: "audio/flac", base64: fs.readFileSync(full).toString("base64") };
}

// ── phone control via the Apex cloud ────────────────────────────────────────
async function cloud(pathname, options = {}) {
  const cfg = routine.getConfig();
  if (!cfg.apiBase || !cfg.deviceToken) throw new Error("not-paired");
  const res = await fetch(`${cfg.apiBase}${pathname}`, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.deviceToken}`, ...(options.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.detail || `HTTP ${res.status}`);
  return body;
}

let lastReport = 0;
async function reportStatus(force = false) {
  if (setting("remote") !== "1") return;
  if (!force && Date.now() - lastReport < 15_000) return;
  lastReport = Date.now();
  try {
    await cloud("/sentinel/status", {
      method: "PUT",
      body: JSON.stringify({
        running: state.running, started_at: state.startedAt, until: state.until,
        saved: state.saved, skipped: state.skipped, mic_silent: !!state.silentSince, error: state.error,
      }),
    });
  } catch { /* offline: next tick retries */ }
}

let lastHandled = "";
let pollTimer = null;
async function pollRemote() {
  if (setting("remote") !== "1") return;
  let s;
  try { s = await cloud("/sentinel"); } catch { return; }
  const stamp = s?.requested_at || "";
  if (!stamp || stamp === lastHandled) { reportStatus(); return; }
  lastHandled = stamp;
  if (s.armed && !state.running) start({ source: "phone", minutes: s.minutes || null });
  else if (!s.armed && state.running) stop("phone");
  else reportStatus(true);
}
function startRemoteWatch() {
  if (pollTimer) return;
  pollTimer = setInterval(() => pollRemote().catch(() => {}), 10_000);
  setTimeout(() => pollRemote().catch(() => {}), 5_000);
}
async function testRemote() {
  try { return { ok: true, cloud: await cloud("/sentinel") }; }
  catch (e) { return { ok: false, error: e.message === "not-paired" ? "Pair this desktop first (Settings → Mobile)." : e.message.includes("404") ? "The Apex cloud doesn't have Sentinel yet — redeploy the sync API." : e.message }; }
}

function shutdown() {
  clearInterval(pollTimer);
  if (proc) { try { proc.stdin.write("stop\n"); } catch { /* ignore */ } }
}

module.exports = { attach, start, stop, status: publicState, config, setConfig, recent, readAudio, startRemoteWatch, testRemote, shutdown, DEFAULTS };
