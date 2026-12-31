// Wi-Fi hub: the desktop serves the subset of the sync API the phone uses, on
// the local network, backed directly by the desktop database. When the cloud
// server is down the phone falls back to this, so tasks, notes, alarms,
// journal and focus keep working between phone and PC when they are on one network.
//
// Phones link once, either automatically (presenting a token the cloud
// vouches for, while the cloud is up) or with a 6-digit code shown on the
// desktop. They find the hub again after an IP change by UDP broadcast.
const crypto = require("node:crypto");
const dgram = require("node:dgram");
const http = require("node:http");
const os = require("node:os");
const db = require("./db.cjs");
const routine = require("./routine.cjs");
const wellbeing = require("./wellbeing.cjs");
const journalInbox = require("./journal-inbox.cjs");
const phoneTasks = require("./phone-tasks.cjs");
const relay = require("./relay.cjs");

const PORT = Number(process.env.ADRET_LAN_PORT) || 8788;
const DISCOVERY_PORT = PORT + 1;
const DISCOVER_MSG = "ADRET_HUB_DISCOVER";
const KEY_ENABLED = "lan.hub.enabled";
const KEY_DEVICES = "lan.hub.devices";
const KEY_NOTES = "lan.hub.notes";
const KEY_BLOCKED = "lan.hub.blocked"; // phones unlinked here; they may not let themselves back in
const KEY_AFAR = "lan.hub.afar";
const MAX_BODY = 16 * 1024 * 1024;
const CODE_TTL_MS = 10 * 60_000;

let server = null;
let udp = null;
let hooks = {};
let pairCode = null; // { code, expires, tries }
let lastError = null;

const nowIso = () => new Date().toISOString();
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
/** Tells this PC from another one on the same network. */
function hubId() {
  let id = db.getSetting("lan.hub.id");
  if (!id) db.setSetting("lan.hub.id", id = crypto.randomBytes(8).toString("hex"));
  return id;
}
const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function readJson(key, fallback) {
  try { return JSON.parse(db.getSetting(key) || "") ?? fallback; } catch { return fallback; }
}
const devices = () => readJson(KEY_DEVICES, []);
const saveDevices = (list) => db.setSetting(KEY_DEVICES, JSON.stringify(list));

// Networks that only exist inside this PC, or need more than being nearby. No phone answers there.
const VIRTUAL = /vmware|vmnet|virtualbox|vethernet|hyper-v|wsl|docker|tailscale|zerotier|wireguard|vpn|tap-|loopback/i;
function addresses(nets = os.networkInterfaces()) {
  const out = [];
  for (const [name, list] of Object.entries(nets)) {
    for (const a of list || []) {
      if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) out.push({ address: a.address, last: VIRTUAL.test(name) });
    }
  }
  return out.sort((a, b) => a.last - b.last).map((a) => a.address);
}

const QR_BYTES = 106; // what src/lib/qr.mjs can draw
/**
 * What the phone scans: `adret:<code>@<host:port>,...`, and `,#<code>@<address>` for this PC's own server.
 * Every phone reads the first part; those that know the second join the same server too.
 */
function link(code, joins, found = addresses()) {
  const hosts = found.filter((a) => /^(192\.168|10\.\d+|172\.(1[6-9]|2\d|3[01]))\./.test(a)).slice(0, 3).map((a) => `${a}:${PORT}`);
  if (!hosts.length && !joins) return null;
  const text = (list, more) => `adret:${code}@${list.join(",")}${more ? `,#${more.code}@${more.api_base}` : ""}`;
  for (const more of joins ? [joins, null] : [null]) {
    for (let n = hosts.length; n >= (more ? 0 : 1); n--) if (text(hosts.slice(0, n), more).length <= QR_BYTES) return text(hosts.slice(0, n), more);
  }
  return null;
}

/** A one-time code for the server this PC uses, or null when it has none or it does not answer in time. */
async function serverCode(wait = 2500) {
  try {
    const adminToken = db.getSetting("cloud.adminToken"), apiBase = routine.getConfig().apiBase;
    if (!adminToken || !apiBase) return null;
    const made = await Promise.race([routine.createPairingCode({ apiBase, adminToken }), new Promise((done) => { setTimeout(done, wait).unref?.(); })]);
    return made?.ok ? { code: made.code, api_base: String(apiBase).replace(/\/+$/, "") } : null;
  } catch { return null; }
}

function issueToken(name, cloudDeviceId) {
  const token = crypto.randomBytes(24).toString("base64url");
  const list = devices().filter((d) => !cloudDeviceId || d.cloudDeviceId !== cloudDeviceId);
  const device = {
    id: "lan_" + crypto.randomBytes(6).toString("hex"),
    name: String(name || "Phone").slice(0, 80),
    type: "android",
    cloudDeviceId: cloudDeviceId || null,
    hash: sha(token),
    created_at: nowIso(),
    last_seen_at: nowIso(),
  };
  saveDevices([...list, device]);
  hooks.onChange?.();
  return { token, device };
}

function authDevice(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || "");
  if (!m) return null;
  const hash = sha(m[1].trim());
  const list = devices();
  const d = list.find((x) => x.hash === hash);
  if (!d) return null;
  return seen(d, list);
}
/** Throttles last-seen writes to one a minute. */
function seen(d, list) {
  if (Date.now() - Date.parse(d.last_seen_at || 0) > 60_000) {
    d.last_seen_at = nowIso();
    saveDevices(list);
  }
  return d;
}

const publicDevice = (d) => ({ id: d.id, name: d.name, type: d.type, created_at: d.created_at, last_seen_at: d.last_seen_at });

// ── data, in the sync API's shapes ───────────────────────────────────────────
function routineToday() {
  const cfg = routine.getConfig();
  const date = localDate();
  return {
    id: `desktop-${date}`,
    date,
    name: "Adret daily routine",
    wake_time: cfg.wakeTime || null,
    sleep_time: cfg.sleepTime || null,
    objective_id: null,
    linked_task_id: null,
    payload: {
      objective: cfg.objective || null,
      source: "desktop-hub",
      weekWork: routine.weekWorkForSync(),
      day: routine.dayForSync(),
      editedAt: db.getSetting("routine.mobileEditApplied") || null,
    },
    updated_at: nowIso(),
  };
}

const taskJson = (row) => ({ ...phoneTasks.shape(row), updated_at: row.updated_at || nowIso() });

function localTask(id) {
  const m = /^desktop-task-(\d+)$/.exec(String(id || ""));
  const localId = m ? Number(m[1]) : Number(db.getSetting("cloudtask.map." + id) || 0);
  if (!localId) return null;
  return db._db().prepare("SELECT * FROM tasks WHERE id = ?").get(localId) || null;
}

function saveTask(body) {
  const existing = body.id ? localTask(body.id) : null;
  if (existing) {
    if (body.status === "deleted") { db.deleteTask(existing.id); return { ...taskJson(existing), status: "deleted" }; }
    const patch = phoneTasks.patchFrom(body);
    const edited = body.payload?.edited_at || (patch.title && patch.title !== existing.title) || (patch.deadline !== undefined && patch.deadline !== existing.deadline);
    if (edited) db.updateTask(existing.id, patch);
    // Only "open" and "done" say anything about being finished.
    if (existing.completed ? body.status === "open" : body.status === "done") db.toggleTask(existing.id);
    return taskJson(db._db().prepare("SELECT * FROM tasks WHERE id = ?").get(existing.id));
  }
  if (!String(body.title || "").trim()) throw httpError(422, "Task title required");
  const pl = body.payload || {};
  const row = db.createTask({
    title: String(body.title).trim().slice(0, 300),
    deadline: body.due_at || null,
    category: pl.category || "Personal",
    priority: pl.priority || 3,
    recurrence_rule: pl.recurrence || null,
    estimated_minutes: pl.minutes || null,
    steps: pl.steps || null,
    look: pl.look || null,
    remind_minutes: pl.remind_minutes ?? null,
    description: pl.details || null,
    tags: [body.source || "mobile"],
    kind: "task",
    source: body.source || "mobile",
  });
  // Same mapping the cloud import uses, so this todo is never imported twice.
  if (body.id) db.setSetting("cloudtask.map." + body.id, String(row.id));
  if (body.status === "done") { db.toggleTask(row.id); phoneTasks.finishedAt(row.id, body); }
  return taskJson(db._db().prepare("SELECT * FROM tasks WHERE id = ?").get(row.id));
}

// Notes written over Wi-Fi: kept here for the phone's list, and stored on the
// desktop exactly as the cloud import does.
function saveNote(body, device) {
  const notes = readJson(KEY_NOTES, []);
  const id = body.id || "lan-note-" + crypto.randomBytes(6).toString("hex");
  const prev = notes.find((n) => n.id === id);
  const note = {
    id,
    date: String(body.date || localDate()).slice(0, 10),
    title: body.title || null,
    body: String(body.body || "").slice(0, 8000),
    kind: body.kind || "day_note",
    source: body.source || "mobile",
    payload: {},
    created_at: prev?.created_at || nowIso(),
    updated_at: nowIso(),
  };
  db.setSetting(KEY_NOTES, JSON.stringify([note, ...notes.filter((n) => n.id !== id)].slice(0, 200)));
  require("./phone-notes.cjs").receive(note);
  return note;
}

function eventsToday() {
  try {
    return new Set(db._db().prepare("SELECT kind FROM routine_events WHERE date = ?").all(localDate()).map((r) => r.kind));
  } catch { return new Set(); }
}

function dueReminders() {
  const out = [];
  const r = routineToday();
  const done = eventsToday();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const mins = (hhmm) => { const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || ""); return m ? +m[1] * 60 + +m[2] : null; };
  const wake = mins(r.wake_time);
  const sleep = mins(r.sleep_time);
  if (wake != null && !done.has("wake_done") && nowMin >= wake && nowMin <= wake + 240) {
    out.push({ kind: "wake", title: "Morning check-in - open today's plan", routine: r });
  }
  if (sleep != null && !done.has("sleep_done") && (nowMin >= sleep || nowMin <= 240)) {
    out.push({ kind: "sleep", title: "Night wind-down - wrap up cleanly", routine: r });
  }
  const today = localDate();
  const nowFull = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
  for (const t of db.listTasks({ kind: "task" }) || []) {
    if (t.completed || !t.deadline) continue;
    const due = String(t.deadline);
    if (due.slice(0, 10) > today) continue;
    const overdue = due.slice(0, 10) < today || (due.length > 10 && due.slice(0, 19) < nowFull);
    out.push({ kind: "task", title: t.title, overdue, due_at: due, task: taskJson(t) });
  }
  return out;
}

function logPhoneEvent(kind, at) {
  if (!["wake_done", "sleep_done", "objective_done"].includes(kind)) return;
  if (kind !== "objective_done" && eventsToday().has(kind)) return;
  routine.logEvent(kind, { source: "mobile", at: at || nowIso(), date: localDate() });
}

function focusState() {
  const f = readJson(routine.KEY_FOCUS_LAST, null);
  if (!f) return { active: false, title: null, mode: null, intensity: "strict", ends_at: null, stop_requested_at: null };
  let active = !!f.active;
  if (active && f.ends_at && Date.parse(f.ends_at) < Date.now()) active = false;
  return { ...f, active, stop_requested_at: f.stop_requested_at || null };
}

// ── HTTP plumbing ────────────────────────────────────────────────────────────
function httpError(status, detail) { return Object.assign(new Error(detail), { status }); }

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(httpError(413, "Body too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); } catch { reject(httpError(400, "Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

async function verifyCloudToken(cloudToken) {
  const cfg = routine.getConfig();
  const base = String(cfg.apiBase || "").trim().replace(/\/+$/, "");
  if (!base) throw httpError(409, "Desktop is not paired with the cloud");
  const res = await fetch(base + "/me", { headers: { Authorization: `Bearer ${cloudToken}` }, signal: AbortSignal.timeout(8000) })
    .catch(() => { throw httpError(503, "Cloud unreachable - link with a code instead"); });
  if (!res.ok) throw httpError(401, "Cloud did not accept that token");
  return res.json();
}
/** Links a phone that the user's server vouches for, unless it was unlinked on this PC. */
function letIn(cloudId, name) {
  if (readJson(KEY_BLOCKED, []).includes(cloudId)) throw httpError(403, "This phone was unlinked. Scan a new code from your PC.");
  return issueToken(name, cloudId);
}

// [method, path regex, auth, handler(ctx)] — first match wins.
const routes = [
  ["GET", /^\/health$/, false, () => ({ ok: true, name: "Adret desktop hub", hub: true, id: hubId(), host: os.hostname(), time: nowIso() })],
  ["POST", /^\/pair$/, false, ({ body, base }) => {
    const code = String(body.code || "").trim();
    if (!pairCode || Date.now() > pairCode.expires) throw httpError(410, "This code has ended. Show a new one on your PC.");
    if (code !== pairCode.code) {
      if (++pairCode.tries >= 8) pairCode = null;
      throw httpError(401, "Wrong code.");
    }
    pairCode = null;
    const { token, device } = issueToken(body.device_name, null);
    return { api_base: base, hub: hubId(), name: os.hostname(), token, device: publicDevice(device) };
  }],
  ["POST", /^\/pair\/cloud$/, false, async ({ body, base }) => {
    const me = await verifyCloudToken(String(body.cloud_token || ""));
    const { token, device } = letIn(me.id, body.device_name || me.name);
    return { api_base: base, hub: hubId(), name: os.hostname(), token, device: publicDevice(device) };
  }],
  // A phone linked over Wi-Fi asks to join the server this PC syncs with, so it also works away from home.
  ["POST", /^\/server$/, true, async () => {
    const joins = await serverCode(8000);
    if (!joins) throw httpError(404, "This PC has no server");
    return joins;
  }],
  ["GET", /^\/me$/, true, ({ device }) => publicDevice(device)],
  ["GET", /^\/devices$/, true, ({ device }) => ({ self: device.id, devices: devices().map(publicDevice) })],
  ["DELETE", /^\/devices\/([\w-]+)$/, true, ({ m }) => { unlink(m[1]); return { ok: true, deleted: m[1] }; }],
  ["GET", /^\/bootstrap$/, true, ({ device }) => ({ device: publicDevice(device), routine: routineToday(), tasks: routine.tasksPayload(null) })],
  ["GET", /^\/routine\/today$/, true, () => routineToday()],
  ["PUT", /^\/routine\/today$/, true, ({ body }) => {
    routine.saveConfig({
      ...(body.wake_time ? { wakeTime: body.wake_time } : {}),
      ...(body.sleep_time ? { sleepTime: body.sleep_time } : {}),
    });
    // Mark the edit as adopted, so a later cloud pull can't revert it with an older one.
    db.setSetting("routine.mobileEditApplied", body.payload?.editedAt || nowIso());
    hooks.onChange?.();
    return routineToday();
  }],
  ["GET", /^\/tasks$/, true, () => routine.tasksPayload(null).map((t) => ({ ...t, updated_at: nowIso() }))],
  ["POST", /^\/tasks$/, true, ({ body }) => { const t = saveTask(body); hooks.onChange?.(); return t; }],
  ["DELETE", /^\/tasks\/(.+)$/, true, ({ m }) => {
    const t = localTask(decodeURIComponent(m[1]));
    if (!t) throw httpError(404, "Task not found");
    db.deleteTask(t.id);
    hooks.onChange?.();
    return { ok: true, deleted: m[1] };
  }],
  ["GET", /^\/notes$/, true, ({ query }) => readJson(KEY_NOTES, []).slice(0, Math.min(200, +query.get("limit") || 60))],
  ["POST", /^\/notes$/, true, ({ body, device }) => saveNote(body, device)],
  ["DELETE", /^\/notes\/(.+)$/, true, ({ m }) => {
    const id = decodeURIComponent(m[1]);
    const notes = readJson(KEY_NOTES, []);
    if (!notes.some((n) => n.id === id)) throw httpError(404, "Note not found");
    db.setSetting(KEY_NOTES, JSON.stringify(notes.filter((n) => n.id !== id)));
    return { ok: true, deleted: id };
  }],
  ["GET", /^\/reminders\/due$/, true, () => dueReminders()],
  ["POST", /^\/events$/, true, ({ body }) => {
    logPhoneEvent(body.kind, body.at);
    return { id: body.id || "lan-event-" + Date.now(), kind: body.kind, at: body.at || nowIso(), payload: body.payload || {} };
  }],
  ["POST", /^\/sync\/push$/, true, ({ body }) => {
    for (const e of Array.isArray(body.events) ? body.events : []) logPhoneEvent(e.kind, e.at);
    if (Array.isArray(body.wellbeing) && body.wellbeing.length) wellbeing.writeMobileUsage(body.wellbeing);
    return { ok: true };
  }],
  ["POST", /^\/wellbeing$/, true, ({ body }) => {
    const { days } = wellbeing.writeMobileUsage(Array.isArray(body) ? body : []);
    return { ok: true, ids: [], days: days.length };
  }],
  // The phone asks this often, so it also hears here that the daily limits changed.
  ["GET", /^\/focus$/, true, () => ({ ...focusState(), limits_at: require("./limits.cjs").config().at })],
  ["POST", /^\/focus\/stop$/, true, () => {
    const answer = hooks.onFocusStop?.();
    if (answer?.ok === false) throw httpError(409, answer.error);
    const at = nowIso();
    const f = readJson(routine.KEY_FOCUS_LAST, {});
    db.setSetting(routine.KEY_FOCUS_LAST, JSON.stringify({ ...f, active: false, stop_requested_at: at, updated_at: at }));
    return { ok: true, stopped_at: at };
  }],
  // Run the PC's own timer from the phone: state, start, extend, break, resume, stop.
  ["POST", /^\/focus\/control$/, true, ({ body }) => {
    const task = body.task_id ? localTask(body.task_id) : null;
    return require("./phone-focus.cjs").control({ ...body, task_id: task && !task.completed ? task.id : undefined, title: task?.title || body.title }, hooks.focus);
  }],
  ["POST", /^\/journal\/inbox$/, true, ({ body }) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date || ""))) throw httpError(422, "Bad date");
    if (!String(body.text || "").trim() && !body.audio_b64) throw httpError(422, "Empty journal entry");
    if (journalInbox.importOnce(body)) hooks.onJournal?.(1);
    return { ok: true, id: body.id };
  }],
  // Entries are imported on arrival, so nothing is ever waiting here.
  ["GET", /^\/journal\/inbox$/, true, () => []],
  ["GET", /^\/progress$/, true, () => require("./points.cjs").snapshot()],
  // Harbor answers from this PC only; these routes have no cloud twin.
  ["POST", /^\/harbor\/chat$/, true, async ({ body }) => {
    const messages = (Array.isArray(body.messages) ? body.messages : [])
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
    const res = await require("./harbor/companion.cjs").reply(messages);
    const people = require("./harbor/store.cjs").people(4).filter((p) => !p.muted).map((p) => p.name);
    return { ...res, people };
  }],
  // Search and Ask from the phone: read here, changed here, only over Wi-Fi.
  ["POST", /^\/quick\/read$/, true, async ({ body }) => {
    const text = String(body.text || "").trim().slice(0, 300);
    if (!text) return { edits: [] };
    const engine = require("./task-edit.cjs"), guide = require("./task-guide.cjs");
    const edits = engine.propose(text).filter((x) => x.changes?.length || x.add?.length)
      .slice(0, 4).map((x) => ({ label: x.label, changes: x.changes || [], add: x.add || [] }));
    if (!edits.length && body.think === true && guide.wants(text)) {
      const plan = await guide.rearrange(text);
      if (plan?.changes?.length) edits.push({ label: plan.label || "Change the plan", note: plan.note || "", changes: plan.changes, add: plan.add || [] });
    }
    // Load the model while the question is still being typed.
    if (!edits.length && /\?$|^(?:what|when|where|why|how|which|who|explain|summari[sz]e)\b/i.test(text)) require("./workspace-reflection.cjs").warm();
    const planner = require("./day-plan.cjs"), slot = edits.length ? null : require("./assistant-actions.cjs").propose(text);
    return { edits, plan: guide.wants(text), day: edits.length ? null : planner.asks(text)?.date || null,
      ...(slot?.kind === "event" ? { slot: { title: slot.title, detail: slotLine(slot) } } : {}) };
  }],
  // "Schedule gym tomorrow 7am to 8am", typed on the phone.
  ["POST", /^\/quick\/slot$/, true, ({ body }) => {
    const slot = require("./assistant-actions.cjs").propose(String(body.text || "").slice(0, 300));
    if (slot?.kind !== "event") throw httpError(422, "Say when it starts.");
    const { id } = require("./workspace-schedule.cjs").saveEvent({ title: slot.title, date: slot.date, start_time: slot.start_time, end_time: slot.end_time });
    hooks.onChange?.();
    return { ids: [id], label: `${slot.title}: ${slotLine(slot)}`, blocks: routine.dayForSync().blocks };
  }],
  // Carries out what the last answer proposed.
  ["POST", /^\/quick\/do$/, true, async ({ body, device }) => {
    const draft = proposed.get(device.id);
    if (!draft || draft.reply !== body.reply) throw httpError(409, "Ask again first.");
    const receipt = await require("./assistant.cjs").perform({ threadId: draft.thread, replyId: draft.reply, values: draft.values }, "phone:" + device.id, timerFor());
    proposed.delete(device.id);
    hooks.onChange?.();
    return { label: receipt.label, blocks: routine.dayForSync().blocks, tasks: routine.tasksPayload(null) };
  }],
  ["POST", /^\/quick\/apply$/, true, ({ body }) => {
    const res = require("./task-edit.cjs").apply({ label: String(body.label || "Changed").slice(0, 120), changes: body.changes, add: body.add });
    hooks.onChange?.();
    return { ...res, tasks: routine.tasksPayload(null) };
  }],
  ["POST", /^\/quick\/undo$/, true, () => {
    const res = require("./task-edit.cjs").undoLast();
    hooks.onChange?.();
    return { ...res, tasks: routine.tasksPayload(null) };
  }],
  ["POST", /^\/quick\/steps$/, true, ({ body }) => {
    const task = localTask(body.id);
    if (!task) throw httpError(404, "Task not found");
    return require("./task-guide.cjs").steps({ task_id: task.id, title: task.title, note: String(body.note || "").slice(0, 300) });
  }],
  ["POST", /^\/quick\/ask$/, true, async ({ body, device }) => {
    const assistant = require("./assistant.cjs");
    const say = (threadId) => assistant.chat(
      { message: String(body.text || "").slice(0, 1500), mode: "work", provider: "local", workspace: !!assistant.preferences().workspace, threadId },
      { owner: "phone:" + device.id, canReadDiary: () => false, quick: true },
    );
    let res = await say(body.thread || undefined);
    // An old chat expires after half an hour or at midnight. Carry on in a new one.
    if (!res.ok && body.thread && /has ended|fresh conversation/.test(res.error)) res = await say();
    if (!res.ok) throw httpError(409, res.error || "The PC could not answer");
    const draft = res.draft && forPhone(res.draft);
    if (draft?.kind === "do") proposed.set(device.id, { thread: res.threadId, reply: res.replyId, values: res.draft });
    return { text: draft ? "" : res.content, thread: res.threadId, reply: res.replyId, draft, next: (res.next || []).slice(0, 2) };
  }],
  // Notes, past days, saved time, protection and the journal: this PC only, never the cloud.
  ["POST", /^\/desk\/([a-z]+(?:\/[a-z]+)?)$/, true, ({ m, body, device }) => require("./phone-desk.cjs").run(m[1], body, { device, hooks, task: localTask })],
  ["POST", /^\/harbor\/calls$/, true, ({ body }) => {
    require("./harbor/store.cjs").setCalls(Array.isArray(body.calls) ? body.calls : []);
    return { ok: true };
  }],
  ["POST", /^\/focus\/sessions$/, true, ({ body }) => {
    if (!require("./focus-inbox.cjs").importSession(body)) throw httpError(422, "Bad focus session");
    hooks.onChange?.();
    return { ok: true, id: body.id };
  }],
  ["GET", /^\/focus\/sessions$/, true, () => []],
  // A focus block started on the phone: kept so the phone's blocker and the
  // desktop see the same state while offline.
  ["PUT", /^\/focus$/, true, ({ body }) => {
    db.setSetting(routine.KEY_FOCUS_LAST, JSON.stringify({
      active: !!body.active, title: body.title || null, mode: body.mode || "phone",
      intensity: body.intensity || "relaxed", ends_at: body.ends_at || null, updated_at: nowIso(),
    }));
    return { ok: true, active: !!body.active };
  }],
  ["GET", /^\/recall$/, true, () => []],
  ["GET", /^\/recall\/live$/, true, () => ({ active: false })],
];

const slotLine = (s) => `${require("./day-plan.cjs").at(s.date, new Date()).replace(/^(?:on )?./, (c) => c.slice(-1).toUpperCase())}, ${s.start_time} to ${s.end_time}`;
/** The running timer, as an answer may change it: by the same rules as the phone's own buttons. */
function timerFor() {
  const focus = (input) => require("./phone-focus.cjs").control(input, hooks.focus);
  return Object.assign(() => { throw httpError(409, "Start it from the Focus page."); },
    { more: (minutes) => focus({ action: "extend", minutes }), stop: () => focus({ action: "stop" }) });
}
// What an answer proposed, per phone, until it is carried out.
const proposed = new Map();
/** A proposal as the phone can show it: a day, a change, a task to open, a timer, or one line with one button. */
function forPhone(d) {
  if (d.kind === "plan") return { kind: "plan", date: d.date };
  if (d.kind === "edit") return { kind: "edit", label: d.label, note: d.note || "", changes: d.changes || [], add: d.add || [] };
  if (d.kind === "steps") return { kind: "open", id: phoneTasks.idFor(d.task_id), title: d.title };
  if (d.kind === "timer") return { kind: "timer", title: d.title, minutes: d.minutes || 25 };
  if (d.kind === "more") return { kind: "do", title: `${d.minutes} more minutes`, detail: d.title, tile: "timer", action: "Extend" };
  if (d.kind === "stop") return { kind: "do", title: "Stop the timer", detail: d.title, tile: "timer", action: "Stop" };
  const when = d.starts || d.due;
  if (d.kind === "event") return { kind: "do", title: d.title, detail: slotLine(d), tile: "calendar" };
  if (["task", "reminder", "project"].includes(d.kind)) return { kind: "do", title: d.title, tile: { task: "task", reminder: "bell", project: "cube" }[d.kind],
    detail: { task: "New task", reminder: "Reminder", project: "New project" }[d.kind] + (when ? ", " + new Date(when.length === 10 ? when + "T12:00:00" : when).toLocaleString([], { weekday: "short", day: "numeric", month: "short", ...(when.length > 10 ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : {}) }) : "") };
  return { kind: "none", title: d.title };
}

/** One call by a linked phone, whichever way it came. */
async function run(method, pathname, body, device, more = {}) {
  const route = routes.find(([m, rx]) => m === method && rx.test(pathname));
  if (!route) throw httpError(404, "Update the app on your PC to use this.");
  return route[3]({ body, device, m: route[1].exec(pathname), query: new URLSearchParams(), ...more });
}

async function handle(req, res) {
  const url = new URL(req.url, "http://hub");
  const send = (status, data) => {
    const text = JSON.stringify(data);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(text);
  };
  try {
    const route = routes.find(([method, rx]) => method === req.method && rx.test(url.pathname));
    if (!route) return send(404, { detail: "Not available over the Wi-Fi link" });
    const needsAuth = route[2];
    const device = needsAuth ? authDevice(req) : null;
    if (needsAuth && !device) return send(401, { detail: "Not linked - link this phone again" });
    const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await readBody(req) : {};
    const base = `http://${req.headers.host || `${addresses()[0]}:${PORT}`}`;
    send(200, await run(req.method, url.pathname, body, device, { query: url.searchParams, base }));
  } catch (e) {
    send(e.status || 500, { detail: e.message || "Hub error" });
  }
}

// ── lifecycle ────────────────────────────────────────────────────────────────
function enabled() { return db.getSetting(KEY_ENABLED) !== "0"; }

// From another network, through the user's own server (relay.cjs).
const afar = () => db.getSetting(KEY_AFAR) !== "0";
function place() {
  const { apiBase, deviceToken } = routine.getConfig();
  return afar() && apiBase && deviceToken ? { base: String(apiBase).replace(/\/+$/, ""), token: deviceToken } : null;
}
const relayed = {
  byId: (id) => { const list = devices(), d = list.find((x) => x.id === id); return d ? seen(d, list) : null; },
  join: (from, name) => { const { token, device } = letIn(from, name); return { token, hub: hubId(), name: os.hostname(), device: publicDevice(device) }; },
  run: (path, body, device) => run("POST", path, body, device),
  at: () => (server?.listening ? addresses().slice(0, 5).map((a) => `${a}:${PORT}`) : []),
};
let wanted = "";
/** Starts, restarts or stops the relay when the server, its token or the switch changed. */
function watchAfar() {
  const at = place(), now = at ? at.base + sha(at.token) : "";
  if (now === wanted) return;
  wanted = now;
  if (at) relay.start(place, relayed, () => hooks.onChange?.()); else relay.stop();
}
function setAfar(on) { db.setSetting(KEY_AFAR, on ? "1" : "0"); watchAfar(); return status(); }

let watching = null;
function start(h = {}) {
  hooks = h;
  watchAfar();
  if (!watching) { watching = setInterval(watchAfar, 60_000); watching.unref?.(); }
  if (!enabled() || server) return status();
  lastError = null;
  server = http.createServer((req, res) => { handle(req, res); });
  server.on("error", (e) => { lastError = e.code === "EADDRINUSE" ? `Port ${PORT} is in use` : e.message; stopServer(); hooks.onChange?.(); });
  server.listen(PORT, "0.0.0.0");
  udp = dgram.createSocket({ type: "udp4", reuseAddr: true });
  udp.on("message", (msg, rinfo) => {
    if (msg.toString("utf8").trim() !== DISCOVER_MSG) return;
    const reply = Buffer.from(JSON.stringify({ type: "adret_hub", id: hubId(), port: PORT, name: os.hostname() }));
    udp.send(reply, rinfo.port, rinfo.address);
  });
  udp.on("error", () => { try { udp.close(); } catch {} udp = null; });
  udp.bind(DISCOVERY_PORT);
  return status();
}

function stopServer() {
  try { server?.close(); } catch {}
  try { udp?.close(); } catch {}
  server = null;
  udp = null;
}

function setEnabled(on) {
  db.setSetting(KEY_ENABLED, on ? "1" : "0");
  if (on) start(hooks); else stopServer();
  return status();
}

async function newCode() {
  const joins = await serverCode();
  watchAfar();
  db.setSetting(KEY_BLOCKED, "[]"); // someone is linking phones on purpose
  pairCode = { code: String(crypto.randomInt(0, 1_000_000)).padStart(6, "0"), expires: Date.now() + CODE_TTL_MS, tries: 0, joins };
  return status();
}

function unlink(id) {
  const gone = devices().find((d) => d.id === id)?.cloudDeviceId;
  if (gone) db.setSetting(KEY_BLOCKED, JSON.stringify([...new Set([...readJson(KEY_BLOCKED, []), gone])].slice(-50)));
  saveDevices(devices().filter((d) => d.id !== id));
  hooks.onChange?.();
  return status();
}

function status() {
  return {
    enabled: enabled(),
    running: !!server?.listening,
    port: PORT,
    addresses: addresses(),
    error: lastError,
    devices: devices().map(publicDevice),
    afar: { on: afar(), state: relay.state(), server: !!routine.getConfig().deviceToken },
    code: pairCode && Date.now() < pairCode.expires ? { code: pairCode.code, link: link(pairCode.code, pairCode.joins), server: !!pairCode.joins, expiresAt: new Date(pairCode.expires).toISOString() } : null,
  };
}

module.exports = { start, setEnabled, setAfar, newCode, unlink, status, link, addresses, _handle: handle, _hooks: (h) => { hooks = h; }, PORT };
