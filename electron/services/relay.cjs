// Reaching this PC from another network. The PC keeps one request open on the user's own
// sync server, and a phone's asks come back on it. Asks and answers are sealed (seal.cjs),
// so the server passes on boxes it cannot open. What a phone may do here is decided by the
// same routes as over Wi-Fi (lan-hub.cjs).
const crypto = require("node:crypto");
const { pair, agree, seal, unseal, BROKEN } = require("./seal.cjs");

const LABEL = "adret relay", IDLE = 12 * 3600_000, MOST = 24;
const MAY = /^\/(desk\/[a-z]+(\/[a-z]+)?|quick\/[a-z]+|focus\/control|harbor\/(chat|calls))$/;
const sessions = new Map(); // id → { key, from, device, seen: numbers already used, at }

/**
 * Opens one box and returns the one to send back.
 * hub: { byId(id), join(from, name), run(path, body, device), at() }
 */
async function answer({ from, name, box }, hub) {
  let ask;
  try { ask = JSON.parse(box); } catch { return JSON.stringify({ again: true }); }
  if (ask.pub) {
    // A phone that already holds a link token proves it by the key it ends up with.
    const device = ask.lan ? hub.byId(String(ask.lan)) : null;
    const mine = pair(), id = crypto.randomBytes(12).toString("hex");
    let key;
    try { key = agree(mine.privateKey, ask.pub, device ? Buffer.from(device.hash, "hex") : Buffer.alloc(0), LABEL); }
    catch { return JSON.stringify({ again: true }); }
    for (const [k, s] of sessions) if (Date.now() - s.at > IDLE) sessions.delete(k);
    while (sessions.size >= MOST) sessions.delete(sessions.keys().next().value);
    sessions.set(id, { key, from, device: device?.id || null, seen: new Set(), at: Date.now() });
    return JSON.stringify({ id, pub: mine.pub, known: !!device });
  }
  const s = sessions.get(String(ask.id));
  if (!s || s.from !== from || Date.now() - s.at > IDLE) return JSON.stringify({ again: true });
  let msg;
  try { msg = unseal(s.key, ask.box); } catch { sessions.delete(String(ask.id)); return JSON.stringify({ again: true }); }
  const reply = (status, data) => JSON.stringify({ box: seal(s.key, { n: msg.n, status, data, at: hub.at() }) });
  // A recorded message cannot be sent again.
  if (!Number.isSafeInteger(msg.n) || s.seen.has(msg.n)) return reply(400, { detail: BROKEN });
  s.seen.add(msg.n); s.at = Date.now();
  try {
    if (msg.path === "/join") return reply(200, hub.join(from, name));
    const device = s.device && hub.byId(s.device);
    if (!device) return reply(401, { detail: "Not linked - link this phone again" });
    if (!MAY.test(String(msg.path))) return reply(404, { detail: "Not available from another network" });
    return reply(200, await hub.run(msg.path, msg.body || {}, device));
  } catch (e) { return reply(e.status || 500, { detail: e.message || "Hub error" }); }
}

const WAIT_S = 25, REST = 20_000, OLD_SERVER = 30 * 60_000;
let run = 0, state = "off"; // off | on | waiting (server not reachable) | old (server without the relay)

/** place: () => ({ base, token }) or null when there is no server or it is switched off. */
function start(place, hub, onState = () => {}) {
  const mine = ++run;
  const say = (next) => { if (next !== state && mine === run) { state = next; onState(next); } };
  const rest = (ms) => new Promise((done) => { setTimeout(done, ms).unref?.(); });
  (async () => {
    let failed = 0;
    while (mine === run) {
      const at = place();
      if (!at) { say("off"); return; }
      const headers = { Authorization: `Bearer ${at.token}`, "Content-Type": "application/json" };
      try {
        const res = await fetch(`${at.base}/relay/next?wait=${WAIT_S}`, { headers, signal: AbortSignal.timeout((WAIT_S + 15) * 1000) });
        if (res.status === 404) { say("old"); await rest(OLD_SERVER); continue; }
        if (!res.ok) throw new Error("HTTP " + res.status);
        const { asks = [] } = await res.json();
        failed = 0; say("on");
        for (const ask of asks) {
          answer(ask, hub).then((box) => fetch(`${at.base}/relay/answer`, { method: "POST", headers, body: JSON.stringify({ id: ask.id, box }), signal: AbortSignal.timeout(30_000) }))
            .catch(() => {});
        }
      } catch { say("waiting"); await rest(Math.min(REST, 2000 * 2 ** failed++)); }
    }
  })();
}
const stop = () => { run++; state = "off"; };

module.exports = { start, stop, answer, state: () => state, _sessions: sessions };
