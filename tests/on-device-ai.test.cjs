const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");

const svc = (n) => path.resolve(__dirname, "../electron/services", n + ".cjs");
const LIVE = process.env.ADRET_LIVE_OLLAMA === "1";

// Loads the real briefing/planner/ollama services over a stubbed database.
function load(t, { settings = {}, fetch } = {}) {
  const geminiCalls = [];
  const names = ["db", "ollama", "planner", "briefing", "gemini", "timetable", "notes"];
  const before = names.map((n) => require.cache[svc(n)]);
  const realFetch = global.fetch, realLoad = Module._load;
  const all = { "recall.geminiKeyEnc": "eA==", "ollama.model": "gpt-oss:120b-cloud", ...settings };
  const known = {
    getSetting: (k) => all[k] ?? null,
    setSetting: (k, v) => { all[k] = v; },
    tasksForToday: () => [{ id: 7, title: "DBMS assignment 3", priority: 1, estimated_minutes: 50, deadline: null }],
  };
  const db = new Proxy(known, { get: (o, k) => (k in o ? o[k] : () => []) });
  const put = (n, exports) => { require.cache[svc(n)] = { id: svc(n), filename: svc(n), loaded: true, exports }; };
  for (const n of names) delete require.cache[svc(n)];
  put("db", db);
  put("gemini", { generate: async (a) => { geminiCalls.push(a); return { ok: true, content: '{"headline":"h","text":"cloud text","oneThing":"o","summary":"s","plan":[]}', model: "gemini:x" }; } });
  put("timetable", new Proxy({}, { get: () => () => [] }));
  put("notes", { search: async () => [] });
  Module._load = function (id, ...rest) {
    if (id === "electron") return { app: { getPath: () => "" }, safeStorage: { decryptString: () => "k" } };
    return realLoad.call(this, id, ...rest);
  };
  global.fetch = async (url, options) => {
    url = String(url);
    if (!url.startsWith("http://127.0.0.1:11434")) throw Error("offline in tests");
    return fetch ? fetch(url, options) : realFetch(url, options);
  };
  t.after(() => {
    global.fetch = realFetch;
    Module._load = realLoad;
    names.forEach((n, i) => { if (before[i]) require.cache[svc(n)] = before[i]; else delete require.cache[svc(n)]; });
  });
  return { briefing: require(svc("briefing")), planner: require(svc("planner")), ollama: require(svc("ollama")), geminiCalls };
}
function fakeOllama(models, used, reply) {
  return async (url, options) => {
    if (url.endsWith("/api/tags")) return { ok: true, json: async () => ({ models: models.map((name) => ({ name })) }) };
    const body = JSON.parse(options.body);
    used.push(body);
    if (!reply) return { ok: false, status: 500, text: async () => "boom" };
    return { ok: true, json: async () => ({ message: { content: JSON.stringify(reply) } }) };
  };
}
const MODELS = ["gpt-oss:120b-cloud", "nomic-embed-text:latest", "qwen3:4b", "qwen3:4b-instruct-2507-q4_K_M"];

test("a cloud model pinned in Settings is swapped for one on this PC", async (t) => {
  const used = [];
  const { briefing, planner, geminiCalls } = load(t, { fetch: fakeOllama(MODELS, used, {
    headline: "h", text: "local text", oneThing: "o", summary: "s",
    plan: [{ taskId: 7, title: "DBMS assignment 3", start: "23:59", duration: 25, reason: "r" }],
  }) });
  assert.equal((await briefing.build("evening", { force: true })).via, "local");
  assert.equal((await planner.proposeDay()).via, "local");
  assert.deepEqual([...new Set(used.map((b) => b.model))], ["qwen3:4b-instruct-2507-q4_K_M"]);
  assert.equal(geminiCalls.length, 0);
});

test("a local failure ends offline, never at Gemini", async (t) => {
  const used = [];
  const { briefing, planner, geminiCalls } = load(t, { fetch: fakeOllama(MODELS, used, null) });
  assert.equal((await briefing.build("morning", { force: true })).via, "offline");
  assert.notEqual((await planner.proposeDay()).via, "cloud");
  assert.ok(used.length >= 2);
  assert.equal(geminiCalls.length, 0);
});

test("only cloud models installed means no model, not a cloud call", async (t) => {
  const used = [];
  const { ollama } = load(t, { fetch: fakeOllama(MODELS.slice(0, 2), used, {}) });
  assert.equal((await ollama.chatOnDevice({ user: "hi" })).ok, false);
  assert.equal(used.length, 0);
});

test("auto-pick prefers this PC, and a pinned model still wins", async (t) => {
  const { ollama } = load(t, { settings: { "ollama.model": "" }, fetch: fakeOllama(MODELS, [], {}) });
  assert.equal(await ollama.autoPickBest(), "qwen3:4b-instruct-2507-q4_K_M");
  assert.equal(await ollama.resolveModel(), "qwen3:4b-instruct-2507-q4_K_M");
  assert.equal(await ollama.resolveModel("gpt-oss:120b-cloud"), "gpt-oss:120b-cloud");
});

test("choosing Cloud still uses Gemini", async (t) => {
  const { briefing, geminiCalls } = load(t, { settings: { "brief.model": "cloud" }, fetch: fakeOllama(MODELS, [], null) });
  assert.equal((await briefing.build("evening", { force: true })).via, "cloud");
  assert.equal(geminiCalls.length, 1);
});

test("live: brief and plan from the installed model", { skip: !LIVE }, async (t) => {
  const { briefing, planner, ollama, geminiCalls } = load(t);
  console.log("model", await ollama.onDeviceModel());
  for (const kind of ["morning", "evening"]) {
    const at = Date.now(), r = await briefing.build(kind, { force: true });
    console.log(kind, r.via, Date.now() - at, "ms", JSON.stringify(r.text));
    assert.equal(r.via, "local");
  }
  const at = Date.now(), p = await planner.proposeDay();
  console.log("plan", p.via, Date.now() - at, "ms", p.aiError || "", JSON.stringify(p.plan?.slice(0, 3)));
  assert.equal(p.via, "local");
  assert.equal(geminiCalls.length, 0);
});
