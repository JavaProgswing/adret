// Adret — folder lock (distraction block).
//
// A SOFT, fully reversible lock: while armed and the roadmap-goal threshold
// isn't met, a poller kills any process whose executable lives under a locked
// folder (e.g. D:\Games). It NEVER touches files — turning the lock off just
// stops the poller. The lock auto-releases once enough roadmap goals are done.
//
// Enforcement runs only while Adret is open; it auto-resumes on launch (resume())
// so a "hold" lock survives a restart. This is the same trust model as Zen —
// Adret is the enforcement agent, not the OS.
//
// Windows-only (process enumeration uses Win32_Process via PowerShell, the same
// shell-out convention as activityTracker.cjs). No-ops on other platforms.

const { execFile } = require("node:child_process");
const path = require("node:path");
const db = require("./db.cjs");
const roadmap = require("./roadmap.cjs");
let notifier = null;
try { notifier = require("./notifier.cjs"); } catch { /* optional */ }

const POLL_MS = 4000;
const KILL_COOLDOWN_MS = 15000; // don't re-taskkill the same pid every tick

// Never kill these (basename without extension, case-insensitive). Killing
// explorer/csrss/dwm would crash the desktop; killing electron/adret would kill
// the enforcer itself. Mirrors activityTracker's SYSTEM_PROCESS_RX intent.
const PROTECTED_RX =
  /^(explorer|csrss|smss|wininit|winlogon|services|lsass|dwm|fontdrvhost|svchost|taskmgr|electron|adret|conhost|runtimebroker|sihost|ctfmon|searchhost|searchapp|shellexperiencehost|startmenuexperiencehost|applicationframehost|lockapp|textinputhost|systemsettings)$/i;

let emit = null;
let escalate = null;
let timer = null;
let scanning = false;
const lastKill = new Map(); // pid -> ts

function init(emitter) { emit = emitter; }
function setHooks(hooks = {}) { if (hooks.escalate) escalate = hooks.escalate; }

// ── settings (string-only store) ───────────────────────────────────────────
function getFolders() {
  try {
    const v = db.getSetting("folderLock.folders");
    const a = v ? JSON.parse(v) : [];
    return Array.isArray(a) ? a.filter(Boolean) : [];
  } catch { return []; }
}
function setFolders(list) { db.setSetting("folderLock.folders", JSON.stringify(list || [])); }
function getThreshold() { return Math.max(0, parseInt(db.getSetting("folderLock.goalThreshold") || "3", 10) || 0); }
function getHold() { return db.getSetting("folderLock.hold") === "1"; }
function isArmed() { return db.getSetting("folderLock.active") === "1"; }

function progress() {
  const s = roadmap.stats();
  return { done: s.roadmapDone, total: s.roadmapTotal, threshold: getThreshold() };
}
function satisfied() {
  const p = progress();
  return p.threshold > 0 && p.done >= p.threshold;
}

function status() {
  return {
    armed: isArmed(),
    running: !!timer,
    folders: getFolders(),
    hold: getHold(),
    ...progress(),
    satisfied: satisfied(),
    platform: process.platform,
    supported: process.platform === "win32",
  };
}

function broadcast(channel, payload) {
  try { if (emit) emit(channel, payload); } catch { /* ignore */ }
}

// ── process enumeration (Win32_Process, with exe paths) ─────────────────────
const PS_LIST =
  "Get-CimInstance Win32_Process | Select-Object ProcessId,Name,ExecutablePath | ConvertTo-Json -Compress";
const PS_LIST_ENCODED = Buffer.from(PS_LIST, "utf16le").toString("base64");

function listProcesses() {
  return new Promise((resolve) => {
    if (process.platform !== "win32") return resolve([]);
    execFile(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
        "-ExecutionPolicy", "Bypass", "-EncodedCommand", PS_LIST_ENCODED],
      { windowsHide: true, shell: false, timeout: 15000, maxBuffer: 1024 * 1024 * 8 },
      (err, stdout) => {
        if (err) return resolve([]);
        const t = (stdout || "").trim();
        if (!t) return resolve([]);
        try {
          const parsed = JSON.parse(t);
          resolve(Array.isArray(parsed) ? parsed : [parsed]);
        } catch { resolve([]); }
      },
    );
  });
}

// True only when exePath is genuinely inside folder — path.relative, not a
// string prefix (so locking "D:\Games" never matches "D:\GamesBackup").
function isUnder(folder, exePath) {
  if (!folder || !exePath) return false;
  try {
    const rel = path.relative(path.resolve(folder), path.resolve(exePath));
    return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
  } catch { return false; }
}
function isProtected(exePath) {
  if (!exePath) return true;
  const base = String(exePath).split(/[\\/]/).pop().replace(/\.exe$/i, "");
  return PROTECTED_RX.test(base);
}

// Refuse to lock dangerous roots (drive root / Windows / Program Files).
function isDangerousFolder(p) {
  if (!p) return true;
  const n = path.resolve(p).toLowerCase().replace(/[\\/]+$/, "");
  if (/^[a-z]:$/.test(n)) return true; // drive root, e.g. "c:"
  const win = (process.env.SystemRoot || "c:\\windows").toLowerCase().replace(/[\\/]+$/, "");
  const pf = (process.env.ProgramFiles || "c:\\program files").toLowerCase().replace(/[\\/]+$/, "");
  const pf86 = (process.env["ProgramFiles(x86)"] || "c:\\program files (x86)").toLowerCase().replace(/[\\/]+$/, "");
  if (n === win || n.startsWith(win + path.sep)) return true;
  if (n === pf || n === pf86) return true;
  return false;
}

function killPid(pid) {
  return new Promise((resolve) => {
    execFile("taskkill", ["/PID", String(pid), "/F", "/T"], { windowsHide: true, timeout: 8000 }, (err) => {
      resolve(!err);
    });
  });
}

async function tick() {
  if (scanning || !isArmed()) return;
  if (satisfied()) { release("goals-complete"); return; }
  const folders = getFolders();
  if (!folders.length) return;
  scanning = true;
  try {
    const procs = await listProcesses();
    const now = Date.now();
    const blocked = [];
    for (const p of procs) {
      const exe = p.ExecutablePath;
      if (!exe || isProtected(exe)) continue;
      const hit = folders.find((f) => isUnder(f, exe));
      if (!hit) continue;
      const pid = p.ProcessId;
      const last = lastKill.get(pid) || 0;
      if (now - last < KILL_COOLDOWN_MS) continue;
      lastKill.set(pid, now);
      const killed = await killPid(pid);
      blocked.push({ name: p.Name || path.basename(exe), exe, folder: hit, killed });
    }
    if (blocked.length) {
      const p = progress();
      const left = Math.max(0, p.threshold - p.done);
      const names = [...new Set(blocked.map((b) => b.name))].join(", ");
      const body = `${names} blocked — finish ${left} more goal${left === 1 ? "" : "s"} to unlock.`;
      try { notifier?.fire?.({ title: "Folder locked", body, kind: "folderlock", payload: { blocked } }); } catch { /* ignore */ }
      try { escalate?.(); } catch { /* ignore */ }
      broadcast("folderLock:blocked", { blocked, ...p });
    }
    if (lastKill.size > 500) {
      for (const [k, v] of lastKill) if (now - v > KILL_COOLDOWN_MS * 4) lastKill.delete(k);
    }
  } finally {
    scanning = false;
  }
}

function start() {
  db.setSetting("folderLock.active", "1");
  if (!timer && process.platform === "win32") {
    timer = setInterval(() => { tick().catch(() => {}); }, POLL_MS);
    tick().catch(() => {});
  }
  broadcast("folderLock:update", status());
  return status();
}

function release(reason) {
  if (timer) { clearInterval(timer); timer = null; }
  db.setSetting("folderLock.active", "0");
  lastKill.clear();
  const st = status();
  broadcast("folderLock:released", { reason, ...st });
  if (reason === "goals-complete") {
    try { notifier?.fire?.({ title: "Folder lock released", body: "Goals done — your folders are unlocked.", kind: "folderlock" }); } catch { /* ignore */ }
  }
  return st;
}

// User-initiated stop. Refused while hold mode is on and goals aren't done.
function stop() {
  if (getHold() && !satisfied()) {
    return { ok: false, reason: "hold", message: "Hold mode is on — finish the goals before unlocking.", ...status() };
  }
  return { ok: true, ...release("manual") };
}

function arm(cfg = {}) {
  if (Array.isArray(cfg.folders)) setFolders(cfg.folders);
  if (cfg.goalThreshold != null) db.setSetting("folderLock.goalThreshold", String(Math.max(0, parseInt(cfg.goalThreshold, 10) || 0)));
  if (cfg.hold != null) db.setSetting("folderLock.hold", cfg.hold ? "1" : "0");
  return start();
}

function addFolder(p) {
  if (!p) return { ok: false, error: "No folder." };
  if (isDangerousFolder(p)) return { ok: false, error: "That folder is too risky to lock (system or drive root)." };
  const list = getFolders();
  const norm = path.resolve(p);
  if (!list.some((f) => path.resolve(f).toLowerCase() === norm.toLowerCase())) list.push(norm);
  setFolders(list);
  return { ok: true, folders: list };
}
function removeFolder(p) {
  const norm = path.resolve(p || "").toLowerCase();
  setFolders(getFolders().filter((f) => path.resolve(f).toLowerCase() !== norm));
  return { ok: true, folders: getFolders() };
}

function setConfig(cfg = {}) {
  if (cfg.goalThreshold != null) db.setSetting("folderLock.goalThreshold", String(Math.max(0, parseInt(cfg.goalThreshold, 10) || 0)));
  if (cfg.hold != null) db.setSetting("folderLock.hold", cfg.hold ? "1" : "0");
  if (isArmed() && satisfied()) release("goals-complete");
  else if (isArmed()) broadcast("folderLock:update", status());
  return status();
}

// Resume an armed lock on app launch.
function resume() {
  if (!isArmed()) return;
  if (satisfied()) { release("goals-complete"); return; }
  start();
}

module.exports = {
  init, setHooks, status, start, stop, arm,
  addFolder, removeFolder, setConfig, resume, listProcesses,
};
