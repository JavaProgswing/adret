// The journal on a linked phone. The Wi-Fi link is plain HTTP, so everything here
// is sealed with AES-256-GCM under a key both sides agree on (ECDH P-256) for one
// session. The key also needs the phone's link token. That stops someone who only
// listens on the network; it cannot stop someone who already holds the token and
// can also alter traffic.
const crypto = require("node:crypto");
const db = require("./db.cjs");

const IDLE = 10 * 60_000, TRIES = 5, PAUSE = 5 * 60_000;
const sessions = new Map(); // device id → { id, ecdh key, key, open, last, seen }
const wrong = new Map();    // device id → { count, until }
const fail = (status, detail) => Object.assign(new Error(detail), { status });

function hello(device) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const id = crypto.randomBytes(12).toString("hex");
  sessions.set(device.id, { id, privateKey, key: null, open: false, last: 0, seen: Date.now() });
  return { id, pub: publicKey.export({ format: "der", type: "spki" }).toString("base64"), passcode: db.hasDayNotePasscode() };
}
function current(device, id) {
  const s = sessions.get(device.id);
  if (!s || s.id !== id || Date.now() - s.seen > IDLE) { sessions.delete(device.id); throw fail(423, "The journal is locked again."); }
  s.seen = Date.now();
  return s;
}
function seal(key, value) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final(), c.getAuthTag()]);
  return Buffer.concat([iv, body]).toString("base64");
}
function unseal(key, box) {
  try {
    const all = Buffer.from(String(box || ""), "base64"), d = crypto.createDecipheriv("aes-256-gcm", key, all.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(all.subarray(all.length - 16));
    return JSON.parse(Buffer.concat([d.update(all.subarray(12, all.length - 16)), d.final()]).toString("utf8"));
  } catch { throw fail(400, "That did not arrive intact. Try again."); }
}
/** Every message carries a number that only goes up, so a recorded one cannot be sent again. */
function fresh(s, value) {
  if (!Number.isSafeInteger(value?.n) || value.n <= s.last) throw fail(400, "That did not arrive intact. Try again.");
  s.last = value.n;
  return value;
}

function open(device, { id, pub, box }) {
  const s = current(device, id);
  const held = wrong.get(device.id);
  if (held && held.until > Date.now()) throw fail(429, `Too many tries. Wait ${Math.ceil((held.until - Date.now()) / 60_000)} min.`);
  if (!db.hasDayNotePasscode()) throw fail(409, "Set a journal passcode on your PC first.");
  if (s.key) throw fail(400, "Start again.");
  let secret;
  try { secret = crypto.diffieHellman({ privateKey: s.privateKey, publicKey: crypto.createPublicKey({ key: Buffer.from(String(pub || ""), "base64"), format: "der", type: "spki" }) }); }
  catch { throw fail(400, "Start again."); }
  s.key = Buffer.from(crypto.hkdfSync("sha256", secret, Buffer.from(device.hash, "hex"), "apex journal", 32));
  s.privateKey = null;
  const { passcode } = fresh(s, unseal(s.key, box));
  if (!db.verifyDayNotePasscode(String(passcode || ""))) {
    sessions.delete(device.id);
    const count = (held && !held.until ? held.count : 0) + 1;
    wrong.set(device.id, { count, until: count >= TRIES ? Date.now() + PAUSE : 0 });
    throw fail(401, "Wrong passcode.");
  }
  wrong.delete(device.id);
  s.open = true;
  return { box: seal(s.key, { ok: true, idle: IDLE }) };
}

const DAY = /^\d{4}-\d\d-\d\d$/;
const files = (date) => { try { return db._db().prepare("SELECT COUNT(*) n FROM day_note_attachments WHERE date=?").get(date).n; } catch { return 0; } };
const entry = (date) => {
  const row = db.getDayNote(date);
  return { date, body: String(row?.body || ""), updated_at: row?.updated_at || null, files: files(date) };
};
const actions = {
  days: () => ({ days: db.listDayNoteDates(400).map((d) => ({ date: d.date, chars: d.chars, preview: String(d.preview || "").slice(0, 120), files: d.attachments || 0 })) }),
  day: ({ date }) => entry(date),
  save({ date, base, body }, hooks) {
    const now = db.getDayNote(date), stored = String(now?.body || "");
    let next = String(body ?? "").slice(0, 400_000);
    if (stored !== String(base ?? "")) {
      const merged = require("./journal-stamps.cjs").mergeAppended(stored, String(base ?? ""), next);
      if (merged == null) return { changed: true, ...entry(date) };
      next = merged;
    }
    db.upsertDayNote({ date, body: next, isPrivate: now ? now.private !== 0 : true });
    hooks?.onJournalEdit?.(date);
    return entry(date);
  },
  lock: (_v, _h, device) => { sessions.delete(device.id); return { ok: true }; },
};
function call(device, { id, box }, hooks) {
  const s = current(device, id);
  if (!s.open) throw fail(423, "The journal is locked again.");
  const value = fresh(s, unseal(s.key, box));
  const fn = Object.hasOwn(actions, value.do) ? actions[value.do] : null;
  if (!fn) throw fail(404, "Update Apex on your PC to use this.");
  if ((value.do === "day" || value.do === "save") && !DAY.test(String(value.date))) throw fail(422, "Bad date");
  return { box: seal(s.key, fn(value, hooks, device)) };
}
module.exports = { hello, open, call, _sessions: sessions };
