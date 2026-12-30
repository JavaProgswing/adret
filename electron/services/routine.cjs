// Daily check-ins, local session events and optional phone sync.
const os = require("node:os");
const db = require("./db.cjs");

const KEY_CONFIG = "routine.config.v1";
const KEY_SYNC_LAST = "routine.sync.lastAt";
const KEY_SYNC_ERROR = "routine.sync.lastError";
const KEY_USER_ARMED = "routine.userArmed.v1";
const KEY_DESKTOP_GUARD = "routine.desktopGuardEnabled.v1";
const KEY_FOCUS_LAST = "routine.focus.last";
const DEFAULT_CONFIG = {
  enabled: false,
  wakeTime: "07:00",
  wakeMode: "strict",
  sleepTime: "23:30",
  sleepMode: "strict",
  objective: "",
  linkedTaskId: "",
  closeGuard: false,
  workStart: "00:00",
  workEnd: "23:59",
  reminderEveryMinutes: 10,
  syncEnabled: false,
  apiBase: "",
  deviceToken: "",
  deviceName: `${os.hostname()} desktop`,
};

function ensureTables() {
  const handle = db._db?.();
  if (!handle) return;
  handle.exec(`
    CREATE TABLE IF NOT EXISTS routine_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      kind TEXT NOT NULL,
      at TEXT NOT NULL,
      payload TEXT NOT NULL DEFAULT '{}'
    );
    CREATE INDEX IF NOT EXISTS idx_routine_events_date ON routine_events(date);
    CREATE INDEX IF NOT EXISTS idx_routine_events_kind ON routine_events(kind);
  `);
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function nowIso() {
  return new Date().toISOString();
}

function safeJson(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function getConfig() {
  const saved = safeJson(db.getSetting(KEY_CONFIG), {});
  return normalizeConfig({ ...DEFAULT_CONFIG, ...saved });
}

function normalizeConfig(input = {}) {
  const nudge = Math.max(2, Math.min(120, Math.round(+input.reminderEveryMinutes || 10)));
  return {
    ...DEFAULT_CONFIG,
    ...input,
    enabled: input.enabled !== false && input.enabled !== "0",
    wakeTime: normalizeTime(input.wakeTime, DEFAULT_CONFIG.wakeTime),
    wakeMode: input.wakeMode === "relaxed" ? "relaxed" : "strict",
    sleepTime: normalizeTime(input.sleepTime, DEFAULT_CONFIG.sleepTime),
    sleepMode: input.sleepMode === "relaxed" ? "relaxed" : "strict",
    objective: String(input.objective || "").slice(0, 500),
    linkedTaskId: input.linkedTaskId ? String(input.linkedTaskId) : "",
    closeGuard: false,
    workStart: normalizeTime(input.workStart, DEFAULT_CONFIG.workStart),
    workEnd: normalizeTime(input.workEnd, DEFAULT_CONFIG.workEnd),
    reminderEveryMinutes: nudge,
    syncEnabled: input.syncEnabled === true || input.syncEnabled === "1",
    apiBase: String(input.apiBase || "").trim().replace(/\/+$/, ""),
    deviceToken: String(input.deviceToken || "").trim(),
    deviceName: String(input.deviceName || DEFAULT_CONFIG.deviceName).trim().slice(0, 80),
  };
}

function normalizeTime(value, fallback) {
  const v = String(value || "").trim();
  if (/^\d{2}:\d{2}$/.test(v)) return v;
  if (/^\d{1}:\d{2}$/.test(v)) return `0${v}`;
  return fallback;
}

function saveConfig(patch = {}) {
  const next = normalizeConfig({ ...getConfig(), ...patch });
  db.setSetting(KEY_CONFIG, JSON.stringify(next));
  if (Object.prototype.hasOwnProperty.call(patch, "enabled")) {
    db.setSetting(KEY_USER_ARMED, next.enabled ? "1" : "0");
  } else if (
    next.enabled &&
    (String(next.objective || "").trim() || next.linkedTaskId || next.syncEnabled)
  ) {
    db.setSetting(KEY_USER_ARMED, "1");
  }
  return next;
}

function eventRowToObject(row) {
  return {
    ...row,
    payload: safeJson(row.payload, {}),
  };
}

function logEvent(kind, payload = {}) {
  ensureTables();
  const date = payload.date || today();
  const at = payload.at || nowIso();
  const info = db._db().prepare(
    `INSERT INTO routine_events (date, kind, at, payload) VALUES (?, ?, ?, ?)`,
  ).run(date, kind, at, JSON.stringify(payload || {}));
  return eventRowToObject(
    db._db().prepare(`SELECT * FROM routine_events WHERE id = ?`).get(info.lastInsertRowid),
  );
}

function eventsForDate(date = today()) {
  ensureTables();
  return db._db()
    .prepare(`SELECT * FROM routine_events WHERE date = ? ORDER BY at DESC LIMIT 200`)
    .all(date)
    .map(eventRowToObject);
}

function getState() {
  const config = getConfig();
  return {
    config,
    armed: routineIsArmed(config),
    events: eventsForDate(),
    sync: {
      lastAt: db.getSetting(KEY_SYNC_LAST),
      lastError: db.getSetting(KEY_SYNC_ERROR),
      ready: !!(config.apiBase && config.deviceToken),
    },
  };
}

function parseMinutes(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map((x) => parseInt(x, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function minutesNow() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function hasEvent(kind, date = today()) {
  ensureTables();
  const row = db._db()
    .prepare(`SELECT 1 FROM routine_events WHERE date = ? AND kind = ? LIMIT 1`)
    .get(date, kind);
  return !!row;
}

function markDayStartedFromActivity(payload = {}) {
  // The first keyboard or mouse input is not a wake-up confirmation.
  const date=payload.date||today();
  if(payload.idleSeconds>30||hasEvent('first_activity',date))return {ok:true,already:true};
  return {ok:true,already:false,event:logEvent('first_activity',{date,at:payload.at||nowIso(),automatic:true})};
}
function desktopTimes(patch){
  const fallback=getConfig();
  const defaults={morning:false,evening:fallback.enabled&&routineIsArmed(fallback)&&desktopRoutineGuardEnabled(),wake:fallback.wakeTime,sleep:fallback.sleepTime};
  const prefs={...defaults,...safeJson(db.getSetting('routine.desktopTimes')||'{}',{})};
  if(patch){
    for(const k of ['wake','sleep'])if(Object.hasOwn(patch,k)){
      if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(patch[k]))throw Error('Choose a valid time');
      prefs[k]=patch[k];
    }
    for(const k of ['morning','evening'])if(typeof patch[k]==='boolean')prefs[k]=patch[k];
    if(prefs.morning&&prefs.evening&&prefs.wake===prefs.sleep)throw Error('Choose different times for the two check-ins.');
    db.setSetting('routine.desktopTimes',JSON.stringify(prefs));
  }
  return prefs;
}
function nextNudge() {
  if(require('./workspace-schedule.cjs').breaksOn(today()).some(b=>b.scope==='all'))return null;
  if(db.getActiveTimer?.()||new Date(db.getSetting('accountability.snoozeUntil')||0)>new Date()||
     require('./accountability.cjs').active().length||!require('./accountability.cjs').preferences().enabled)return null;
  if(['0','false'].includes(db.getSetting('notifications.enabled')))return null;
  const prefs=desktopTimes(),date=today(),clock=minutesNow();
  for(const key of ['wake','sleep']){
    if(!(key==='wake'?prefs.morning:prefs.evening))continue;
    const due=parseMinutes(prefs[key]);
    if(due==null||clock<due||clock-due>=90)continue;
    const sent='routine.nudge.'+key+'.'+date;
    if(db.getSetting(sent)||eventsForDate(date).some(e=>e.kind===key+'_done'&&!e.payload.automatic))continue;
    db.setSetting(sent,nowIso());
    logEvent('routine_nudge',{date,kind:key});
    return {key,date,title:key==='wake'?'Start your day?':'Ready to wind down?',body:'Scheduled for '+prefs[key]};
  }
  return null;
}

function routineIsArmed(config = getConfig()) {
  const marker = db.getSetting(KEY_USER_ARMED);
  if (marker === "1") return true;
  if (marker === "0") return false;
  return !!(
    String(config.objective || "").trim() ||
    config.linkedTaskId ||
    config.syncEnabled ||
    config.apiBase ||
    config.deviceToken
  );
}

function desktopRoutineGuardEnabled() {
  // Default ON — only an explicit "0" (Settings toggle) disables the guard.
  return db.getSetting(KEY_DESKTOP_GUARD) !== "0";
}

function taskForSync(taskId) {
  if (!taskId) return null;
  try {
    const tasks = db.listTasks({ kind: "all" }) || [];
    return tasks.find((t) => String(t.id) === String(taskId)) || null;
  } catch {
    return null;
  }
}

// Top open tasks + recent completions, shaped for the sync API. The phone's
// Tasks tab reads these; completions flow back via wellbeing.pullFromCloud.
function tasksPayload(linkedTask) {
  let rows = [];
  try {
    const all = (db.listTasks({ kind: "task" }) || []);
    const open = all
      .filter((t) => !t.completed)
      .sort((a, b) => (a.priority || 3) - (b.priority || 3))
      .slice(0, 60);
    // Recently-completed too, so the phone list reflects checked-off items.
    const doneRecent = all
      .filter((t) => t.completed && t.completed_at &&
        Date.now() - new Date(t.completed_at).getTime() < 7 * 86400_000)
      .slice(0, 30);
    rows = [...open, ...doneRecent];
  } catch { rows = []; }
  if (linkedTask && !rows.some((t) => t.id === linkedTask.id)) rows.push(linkedTask);
  return require("./phone-tasks.cjs").shapeAll(rows);
}

// Trimmed weekly work-hours snapshot for the phone's routine card. Null when
// no target is set (or the summary isn't available yet).
function weekWorkForSync() {
  try {
    const w = db.weekWorkSummary?.();
    if (!w || !w.targetMin) return null;
    return {
      minutes: w.minutes,
      targetHours: w.targetHours,
      behindMin: w.behindMin,
      onPace: w.onPace,
    };
  } catch {
    return null;
  }
}

// Today's learning sittings and the next contests, for the phone's Today tab.
function dayForSync(now = new Date()) {
  const out = { study: [], contests: [] };
  try {
    out.study = require("./workspace.cjs").projectSteps(db._db())
      .filter((s) => s.track && s.title)
      .map((s) => ({ title: s.title, track: s.project, minutes: s.minutes || 0, left: s.left }));
  } catch { /* no learning plan yet */ }
  try {
    out.contests = require("./contests.cjs").upcoming(+now).slice(0, 5)
      .map((c) => ({ id: c.id, title: c.name, start: new Date(c.start).toISOString(), url: c.url }));
  } catch { /* no contest list yet */ }
  // Classes, events and planned blocks of today and tomorrow. Contests have their own list.
  try {
    const plan = require("./day-plan.cjs"), { iso, plus } = require("./repeat.cjs"), { idFor } = require("./phone-tasks.cjs");
    out.blocks = [iso(now), plus(iso(now), 1)].flatMap((date) => plan.agenda(date).filter((x) => x.kind !== "contest")
      .map((x) => ({ date, title: x.title, kind: x.kind, detail: x.task_id || x.detail === "Event" ? "" : x.detail, start: plan.clock(x.start), end: plan.clock(x.end), task_id: x.task_id ? idFor(x.task_id) : null, done: !!x.done })));
  } catch { out.blocks = []; }
  try { out.tips = require("./phone-tasks.cjs").tips(); } catch { out.tips = []; }
  try { out.lists = db.taskLists().map((l) => ({ name: l.name, hue: l.hue ?? null })); } catch { out.lists = []; }
  return out;
}

async function syncNow() {
  const config = getConfig();
  if (!config.syncEnabled) return { ok: false, error: "sync-disabled" };
  if (!config.apiBase || !config.deviceToken) return { ok: false, error: "sync-not-configured" };
  // The push below replaces the cloud's tasks, so take the phone's edits first.
  try { require("./phone-tasks.cjs").adopt(await apiFetch("/tasks")); } catch { /* offline: the next sync tries again */ }
  const date = today();
  const linkedTask = taskForSync(config.linkedTaskId);
  const routineId = `desktop-${date}`;
  const objectiveId = config.objective ? `desktop-objective-${date}` : null;

  // Respect a wake/sleep time the phone (or web) set more recently than we've
  // adopted. Without this, our periodic push overwrites the server routine
  // with the desktop's own wakeTime — reverting the phone's alarm to the
  // desktop default (07:00) — and stomps the "edited on mobile" marker so the
  // pull-side adoption never catches up. Adopt-then-preserve fixes both.
  let wakeTime = config.wakeTime;
  let sleepTime = config.sleepTime;
  let routineMarker = { lastEditedBy: "desktop", editedAt: nowIso() };
  try {
    const server = await apiFetch("/routine/today");
    const pl = server?.payload || {};
    const applied = db.getSetting("routine.mobileEditApplied") || "";
    if (
      (pl.lastEditedBy === "mobile" || pl.lastEditedBy === "web") &&
      pl.editedAt &&
      pl.editedAt > applied &&
      (server.wake_time || server.sleep_time)
    ) {
      if (server.wake_time) wakeTime = server.wake_time;
      if (server.sleep_time) sleepTime = server.sleep_time;
      saveConfig({
        ...(server.wake_time ? { wakeTime: server.wake_time } : {}),
        ...(server.sleep_time ? { sleepTime: server.sleep_time } : {}),
      });
      db.setSetting("routine.mobileEditApplied", pl.editedAt);
      // Carry the phone's marker forward so this push doesn't revert it.
      routineMarker = { lastEditedBy: pl.lastEditedBy, editedAt: pl.editedAt };
    }
  } catch { /* offline / not paired — fall back to the local config below */ }

  const payload = {
    routines: [
      {
        id: routineId,
        date,
        name: "Adret daily routine",
        wake_time: wakeTime,
        sleep_time: sleepTime,
        objective_id: objectiveId,
        linked_task_id: linkedTask ? `desktop-task-${linkedTask.id}` : null,
        payload: {
          objective: config.objective,
          wakeMode: config.wakeMode,
          sleepMode: config.sleepMode,
          closeGuard: config.closeGuard,
          reminderEveryMinutes: config.reminderEveryMinutes,
          source: "desktop",
          weekWork: weekWorkForSync(),
          day: dayForSync(),
          ...routineMarker,
        },
      },
    ],
    objectives: objectiveId
      ? [
          {
            id: objectiveId,
            title: config.objective,
            kind: "daily",
            status: hasEvent("objective_done", date) ? "done" : "active",
            linked_task_id: linkedTask ? `desktop-task-${linkedTask.id}` : null,
            routine_id: routineId,
            due_date: date,
            payload: { source: "desktop" },
          },
        ]
      : [],
    tasks: tasksPayload(linkedTask),
    // Desktop use and power transitions stay on this PC.
    events: eventsForDate(date).filter(e=>['wake_done','sleep_done','objective_done'].includes(e.kind)&&!e.payload.automatic).map((event) => ({
      id: `desktop-routine-event-${event.id}`,
      kind: event.kind,
      at: event.at,
      payload: event.payload,
    })),
    wellbeing: [],
  };
  try {
    const res = await fetch(`${config.apiBase}/sync/push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.deviceToken}`,
      },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.detail || body.error || `HTTP ${res.status}`);
    db.setSetting(KEY_SYNC_LAST, nowIso());
    db.setSetting(KEY_SYNC_ERROR, "");
    return { ok: true, ...body };
  } catch (err) {
    db.setSetting(KEY_SYNC_ERROR, err.message);
    return { ok: false, error: err.message };
  }
}

async function createPairingCode({ apiBase, adminToken } = {}) {
  const base = String(apiBase || getConfig().apiBase || "").trim().replace(/\/+$/, "");
  const token = String(adminToken || "").trim();
  if (!base || !token) return { ok: false, error: "api-base-and-admin-token-required" };
  try {
    const res = await fetch(`${base}/pairing-codes`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.detail || body.error || `HTTP ${res.status}`);
    saveConfig({ apiBase: base });
    return { ok: true, ...body };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function pairDesktop({ apiBase, code, deviceName } = {}) {
  const base = String(apiBase || getConfig().apiBase || "").trim().replace(/\/+$/, "");
  const cleanCode = String(code || "").trim();
  if (!base || !cleanCode) return { ok: false, error: "api-base-and-code-required" };
  const name = String(deviceName || getConfig().deviceName || DEFAULT_CONFIG.deviceName).trim();
  try {
    const res = await fetch(`${base}/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: cleanCode,
        device_name: name,
        device_type: "desktop",
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.detail || body.error || `HTTP ${res.status}`);
    const config = saveConfig({
      apiBase: body.api_base || base,
      deviceToken: body.token,
      deviceName: name,
      syncEnabled: true,
    });
    if (body.device?.id) db.setSetting("routine.deviceId", body.device.id);
    return { ok: true, config, device: body.device };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Authed fetch against the sync API using this desktop's device token.
async function apiFetch(path, options = {}) {
  const config = getConfig();
  if (!config.apiBase || !config.deviceToken) throw new Error("not-paired");
  const res = await fetch(`${config.apiBase}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.deviceToken}`,
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.detail || body.error || `HTTP ${res.status}`);
  return body;
}

// All paired devices (phones + this desktop), with `self` marking us.
async function listDevices() {
  try {
    const body = await apiFetch("/devices");
    // Older pairings predate the persisted device id — backfill via /me.
    let selfId = body.self || db.getSetting("routine.deviceId") || null;
    if (!selfId) {
      try { selfId = (await apiFetch("/me")).id || null; } catch { /* fine */ }
    }
    if (selfId) db.setSetting("routine.deviceId", selfId);
    return { ok: true, devices: body.devices || [], self: selfId };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Unlink any paired device. Unlinking *this* desktop also clears the local
// token so the UI flips to "not paired" instead of erroring on next sync.
async function revokeDevice(deviceId) {
  try {
    const body = await apiFetch(`/devices/${deviceId}`, { method: "DELETE" });
    const selfId = db.getSetting("routine.deviceId");
    if (body.was_self || (selfId && selfId === deviceId)) {
      saveConfig({ deviceToken: "", syncEnabled: false });
      db.setSetting("routine.deviceId", "");
    }
    return { ok: true, ...body };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Publish desktop focus state (Zen mode) so the phone can mirror it with a
// mobile distraction blocker. Best-effort: never throws.
async function pushFocus({ active, title, mode, intensity, endsAt } = {}) {
  // Kept locally too, so the Wi-Fi hub can serve focus state while the cloud is down.
  db.setSetting(KEY_FOCUS_LAST, JSON.stringify({
    active: !!active, title: title || null, mode: mode || "zen",
    intensity: intensity || "strict", ends_at: endsAt || null, updated_at: nowIso(),
  }));
  try {
    await apiFetch("/focus", {
      method: "PUT",
      body: JSON.stringify({
        active: !!active,
        title: title || null,
        mode: mode || "zen",
        intensity: intensity || "strict",
        ends_at: endsAt || null,
      }),
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Current cloud focus state (incl. stop_requested_at) — used by the desktop's
// emergency-stop watcher to honour a remote kill from the phone / web.
async function getFocusState() {
  try {
    return await apiFetch("/focus");
  } catch {
    return null;
  }
}

// Ask the cloud to kill the active focus block (emergency stop from this
// device). The desktop's watcher picks it up and force-ends the local block.
async function requestFocusStop() {
  try {
    const body = await apiFetch("/focus/stop", { method: "POST" });
    return { ok: true, ...body };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

module.exports = {
  getConfig,
  saveConfig,
  getState,
  logEvent,
  eventsForDate,
  routineIsArmed,
  markDayStartedFromActivity,desktopTimes,
  nextNudge,
  syncNow,
  createPairingCode,
  pairDesktop,
  listDevices,
  revokeDevice,
  pushFocus,
  getFocusState,
  requestFocusStop,
  tasksPayload,
  weekWorkForSync,
  dayForSync,
  KEY_FOCUS_LAST,
};
