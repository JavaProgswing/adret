// Morning brief + night recap. Gathers the day from local data (tasks,
// classes, focus, points, streaks), pulls related notes for the top tasks
// (retrieval over the user's Notes / Obsidian vault), adds the weather from
// Open-Meteo (keyless; only the city/coordinates leave the machine) and asks
// an on-device model to write it up. Gemini is used only if chosen (text only,
// and never note contents); a plain template is the last resort, so the card
// always renders. One cached result per day and kind.
const { NAME } = require("../brand.cjs");
const db = require("./db.cjs");
const ollama = require("./ollama.cjs");
const gemini = require("./gemini.cjs");
const timetable = require("./timetable.cjs");
const planner = require("./planner.cjs");

function setting(k, dflt = null) {
  try { const v = db.getSetting(k); return v == null || v === "" ? dflt : v; } catch { return dflt; }
}
function isoDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function shiftIso(iso, days) {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + days);
  return isoDate(d);
}
function fmtMin(m) {
  m = Math.round(m || 0);
  const h = Math.floor(m / 60), r = m % 60;
  return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`;
}
function withTimeout(promise, ms, fallback) {
  return Promise.race([promise, new Promise((r) => setTimeout(() => r(fallback), ms))]);
}

// ── weather ───────────────────────────────────────────────────────────────
const WMO = {
  0: ["Clear", "☀️"], 1: ["Mostly clear", "🌤️"], 2: ["Partly cloudy", "⛅"], 3: ["Overcast", "☁️"],
  45: ["Fog", "🌫️"], 48: ["Fog", "🌫️"], 51: ["Light drizzle", "🌦️"], 53: ["Drizzle", "🌦️"], 55: ["Heavy drizzle", "🌧️"],
  61: ["Light rain", "🌦️"], 63: ["Rain", "🌧️"], 65: ["Heavy rain", "🌧️"], 66: ["Freezing rain", "🌧️"], 67: ["Freezing rain", "🌧️"],
  71: ["Light snow", "🌨️"], 73: ["Snow", "🌨️"], 75: ["Heavy snow", "❄️"], 77: ["Snow grains", "🌨️"],
  80: ["Showers", "🌦️"], 81: ["Showers", "🌧️"], 82: ["Violent showers", "⛈️"], 85: ["Snow showers", "🌨️"], 86: ["Snow showers", "🌨️"],
  95: ["Thunderstorm", "⛈️"], 96: ["Thunderstorm, hail", "⛈️"], 99: ["Thunderstorm, hail", "⛈️"],
};
function describe(code) { return WMO[code] || ["—", "🌡️"]; }

async function getJson(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { "User-Agent": NAME + "/desktop" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(t); }
}

// Resolve and remember the city once; later calls reuse the coordinates.
async function setCity(name) {
  const q = String(name || "").trim();
  if (!q) { db.setSetting("weather.location", ""); return { ok: true, cleared: true }; }
  const g = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=${encodeURIComponent(q)}`);
  const hit = g?.results?.[0];
  if (!hit) return { ok: false, error: `Couldn't find “${q}”.` };
  const loc = { name: hit.name, admin: hit.admin1 || "", country: hit.country_code || "", lat: hit.latitude, lon: hit.longitude };
  db.setSetting("weather.location", JSON.stringify(loc));
  weatherCache = null;
  return { ok: true, location: loc };
}
function location() {
  try { return JSON.parse(setting("weather.location", "null")); } catch { return null; }
}

let weatherCache = null; // { at, value }
async function weather({ force = false } = {}) {
  const loc = location();
  if (!loc) return { ok: false, needsCity: true };
  if (!force && weatherCache && Date.now() - weatherCache.at < 30 * 60_000) return weatherCache.value;
  try {
    const w = await getJson(
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m` +
      `&hourly=precipitation_probability,temperature_2m` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset` +
      `&timezone=auto&forecast_days=2`,
    );
    const hourIdx = (w.hourly?.time || []).findIndex((t) => new Date(t) > new Date());
    const nextHours = hourIdx < 0 ? [] : (w.hourly.time || []).slice(hourIdx, hourIdx + 12).map((t, i) => ({
      time: t.slice(11, 16),
      rain: w.hourly.precipitation_probability?.[hourIdx + i] ?? null,
      temp: w.hourly.temperature_2m?.[hourIdx + i] ?? null,
    }));
    const rainy = nextHours.find((h) => (h.rain ?? 0) >= 50);
    const day = (i) => ({
      code: w.daily.weather_code[i], label: describe(w.daily.weather_code[i])[0], emoji: describe(w.daily.weather_code[i])[1],
      max: Math.round(w.daily.temperature_2m_max[i]), min: Math.round(w.daily.temperature_2m_min[i]),
      rain: w.daily.precipitation_probability_max?.[i] ?? null, uv: w.daily.uv_index_max?.[i] ?? null,
      sunrise: (w.daily.sunrise?.[i] || "").slice(11, 16), sunset: (w.daily.sunset?.[i] || "").slice(11, 16),
    });
    const value = {
      ok: true,
      place: loc.name,
      now: {
        temp: Math.round(w.current.temperature_2m), feels: Math.round(w.current.apparent_temperature),
        humidity: w.current.relative_humidity_2m, wind: Math.round(w.current.wind_speed_10m),
        label: describe(w.current.weather_code)[0], emoji: describe(w.current.weather_code)[1],
      },
      today: day(0),
      tomorrow: day(1),
      rainFrom: rainy ? rainy.time : null,
      hours: nextHours,
    };
    weatherCache = { at: Date.now(), value };
    return value;
  } catch (e) {
    return { ok: false, error: e.name === "AbortError" ? "Weather timed out" : e.message };
  }
}
function weatherLine(w, which = "today") {
  if (!w?.ok) return null;
  const d = w[which];
  const parts = [`${d.label}, ${d.min}–${d.max}°C`];
  if (which === "today") parts.unshift(`${w.now.temp}°C now (feels ${w.now.feels}°)`);
  if (d.rain != null && d.rain >= 30) parts.push(`${d.rain}% chance of rain${which === "today" && w.rainFrom ? ` from ~${w.rainFrom}` : ""}`);
  if (d.uv != null && d.uv >= 8) parts.push(`UV ${Math.round(d.uv)} — strong sun`);
  return `${w.place}: ${parts.join(", ")}`;
}

// ── context gathering ─────────────────────────────────────────────────────
function classLines(classes) {
  return (classes || [])
    .filter((c) => c.override_status !== "cancelled")
    .map((c) => `${c.start_time}–${c.end_time} ${c.subject}${c.kind && c.kind !== "theory" ? ` (${c.kind})` : ""}${c.room ? ` @ ${c.room}` : ""}`);
}
function taskLine(t) {
  const due = t.deadline ? new Date(t.deadline) : null;
  const when = due ? ` — due ${isoDate(due) === isoDate() ? `today ${due.toTimeString().slice(0, 5)}` : isoDate(due)}` : "";
  return `[P${t.priority ?? 3}] ${t.title}${when}`;
}
function pointsSummary() {
  try { return require("./points.cjs").summary({ days: 14 }); } catch { return null; }
}

// Retrieval: notes that mention what today is about, so the brief can point
// at material the user already has ("your RAG note covers chunking").
async function relatedNotes(queries) {
  let notes;
  try { notes = require("./notes.cjs"); } catch { return []; }
  const out = [];
  const seen = new Set();
  for (const q of queries.slice(0, 3)) {
    const words = String(q).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 3)
      .sort((x, y) => y.length - x.length).slice(0, 2).join(" ");
    if (!words) continue;
    let hits = [];
    try { hits = await withTimeout(notes.search(words, { limit: 2 }), 4000, []); } catch { hits = []; }
    for (const n of hits || []) {
      if (!n?.id || seen.has(n.id)) continue;
      seen.add(n.id);
      out.push({ id: n.id, title: n.title || "Untitled", forTask: q, snippet: String(n.body || "").replace(/\s+/g, " ").slice(0, 220) });
      if (out.length >= 4) return out;
    }
  }
  return out;
}

async function morningContext() {
  const date = isoDate();
  const open = (() => { try { return db.tasksForToday() || []; } catch { return []; } })();
  const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
  const overdue = open.filter((t) => t.deadline && new Date(t.deadline) < startOfDay);
  const dueToday = open.filter((t) => t.deadline && isoDate(new Date(t.deadline)) === date);
  const upcoming = (() => { try { return db.tasksUpcoming(3) || []; } catch { return []; } })()
    .filter((t) => t.deadline && isoDate(new Date(t.deadline)) > date);
  const tt = (() => { try { return timetable.today(); } catch { return {}; } })();
  const top = [...open].sort((a, b) => (a.priority ?? 3) - (b.priority ?? 3)).slice(0, 3);
  const [w, notes] = await Promise.all([weather(), relatedNotes(top.map((t) => t.title))]);
  const yesterday = (() => { try { return JSON.parse(setting(`brief.evening.${shiftIso(date, -1)}`, "null")); } catch { return null; } })();
  const pts = pointsSummary();
  return {
    date,
    weekday: new Date().toLocaleDateString("en-US", { weekday: "long" }),
    now: new Date().toTimeString().slice(0, 5),
    weather: w,
    classes: classLines(tt?.classes),
    dayOrder: tt?.dayOrder ?? null,
    overdue: overdue.map(taskLine),
    dueToday: dueToday.map(taskLine),
    focusList: top.map(taskLine),
    openCount: open.length,
    soon: upcoming.slice(0, 4).map(taskLine),
    yesterdayOneThing: yesterday?.oneThing || null,
    streak: (() => { try { return db.streakStatus().streak; } catch { return 0; } })(),
    level: pts?.level?.level ?? null,
    notes,
    night: (() => { try { return require("./health-alerts.cjs").night(); } catch { return ""; } })(),
  };
}

function eveningContext() {
  const date = isoDate();
  const s = (() => { try { return db.daySummaryOn(date); } catch { return {}; } })();
  const blocks = (s.focusBlocks || []).filter((b) => b.category === "productive" && b.minutes >= 1);
  const focusMin = blocks.reduce((n, b) => n + (b.minutes || 0), 0);
  const topDistraction = (s.topApps || []).find((a) => a.category === "distraction");
  const note = (() => { try { return db.getDayNote(date); } catch { return null; } })();
  const pts = pointsSummary();
  const up = (() => { try { return timetable.upcoming(2); } catch { return []; } })();
  const tmrw = up.find((d) => d.date === shiftIso(date, 1));
  const open = (() => { try { return db.tasksForToday() || []; } catch { return []; } })();
  return {
    date,
    weekday: new Date().toLocaleDateString("en-US", { weekday: "long" }),
    done: (s.completedTasks || []).map((t) => t.title),
    stillOpen: open.slice(0, 6).map(taskLine),
    focusMin,
    focusBlocks: blocks.slice(0, 6).map((b) => `${b.title} (${fmtMin(b.minutes)})`),
    productiveMin: s.totals?.productive || 0,
    distractionMin: s.totals?.distraction || 0,
    topDistraction: topDistraction ? `${topDistraction.app || topDistraction.name} (${fmtMin(topDistraction.minutes)})` : null,
    journaled: !!String(note?.body || "").trim(),
    classesToday: classLines((() => { try { return timetable.today()?.classes; } catch { return []; } })()),
    points: pts ? { today: pts.today?.total || 0, goal: pts.goal || 80, level: pts.level?.level } : null,
    streak: (() => { try { return db.streakStatus().streak; } catch { return 0; } })(),
    tomorrow: {
      classes: classLines(tmrw?.classes),
      due: (tmrw?.deadlines || []).map((t) => `[P${t.priority ?? 3}] ${t.title}`),
    },
  };
}

// ── writing ───────────────────────────────────────────────────────────────
const BRIEF_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    text: { type: "string" },
    oneThing: { type: "string" },
  },
  required: ["headline", "text", "oneThing"],
};

function morningPrompt(ctx, w, { includeNotes }) {
  const L = [];
  L.push(`Today is ${ctx.weekday} ${ctx.date}, it is ${ctx.now}.${ctx.dayOrder ? ` College day order ${ctx.dayOrder}.` : " No college day order (weekend/holiday)."}`);
  if (w) L.push(`Weather: ${w}.`);
  L.push(ctx.classes.length ? `Classes:\n- ${ctx.classes.join("\n- ")}` : "No classes today.");
  if (ctx.overdue.length) L.push(`Overdue:\n- ${ctx.overdue.join("\n- ")}`);
  if (ctx.dueToday.length) L.push(`Due today:\n- ${ctx.dueToday.join("\n- ")}`);
  if (ctx.focusList.length) L.push(`Highest-priority open tasks:\n- ${ctx.focusList.join("\n- ")}`);
  if (ctx.soon.length) L.push(`Coming up in the next days:\n- ${ctx.soon.join("\n- ")}`);
  if (ctx.yesterdayOneThing) L.push(`Last night the user chose this as the one thing for today: "${ctx.yesterdayOneThing}".`);
  L.push(`Task streak: ${ctx.streak} day(s).`);
  // Notes and health stay on this PC.
  if (includeNotes && ctx.night) L.push(`Last night: ${ctx.night}. Plan a lighter day if it was short.`);
  if (includeNotes && ctx.notes.length) {
    L.push(`Relevant notes the user already wrote:\n${ctx.notes.map((n) => `- "${n.title}" (for ${n.forTask}): ${n.snippet}`).join("\n")}`);
  }
  return L.join("\n\n");
}
function eveningPrompt(ctx, w) {
  const L = [];
  L.push(`It is ${ctx.weekday} evening (${ctx.date}).`);
  L.push(ctx.done.length ? `Tasks finished today:\n- ${ctx.done.join("\n- ")}` : "No tasks were finished today.");
  L.push(`Focus timer: ${fmtMin(ctx.focusMin)}${ctx.focusBlocks.length ? ` (${ctx.focusBlocks.join(", ")})` : ""}. Productive screen time ${fmtMin(ctx.productiveMin)}, distraction ${fmtMin(ctx.distractionMin)}${ctx.topDistraction ? `, mostly ${ctx.topDistraction}` : ""}.`);
  if (ctx.classesToday.length) L.push(`Classes today: ${ctx.classesToday.length}.`);
  if (ctx.stillOpen.length) L.push(`Still open:\n- ${ctx.stillOpen.join("\n- ")}`);
  L.push(`Journal written today: ${ctx.journaled ? "yes" : "no"}. Task streak: ${ctx.streak} day(s).${ctx.points ? ` Points today ${ctx.points.today}/${ctx.points.goal}.` : ""}`);
  L.push(`Tomorrow: ${ctx.tomorrow.classes.length ? `classes ${ctx.tomorrow.classes.join("; ")}` : "no classes"}${ctx.tomorrow.due.length ? `; due: ${ctx.tomorrow.due.join("; ")}` : ""}.`);
  if (w) L.push(`Tomorrow's weather: ${w}.`);
  return L.join("\n\n");
}

// Small models fill gaps with plausible inventions unless told not to.
const FACTS_ONLY = " Use only facts stated in the message. Never invent a deadline, time, note, class or weather; if something is not given, skip it without saying it is missing.";
const SYSTEM_MORNING =
  "You write a short, warm morning brief for a university student, like a thoughtful friend who read their planner. " +
  "Return JSON {headline, text, oneThing}. headline: max 8 words. text: 2-4 sentences, concrete — mention the weather only if it changes plans " +
  "(rain, heat, UV), the first class, what is due or overdue, and point to a relevant note by its title if one is given. No lists, no emojis, no hype. " +
  "oneThing: the single most important task to finish today, as a short imperative.";
const SYSTEM_EVENING =
  "You write a short end-of-day recap for a university student, honest and kind, like a coach who saw their day. " +
  "Return JSON {headline, text, oneThing}. headline: max 8 words, specific to the day. text: 3-4 sentences — name what got done, " +
  "how focus went (be honest about distraction without scolding), and what is waiting tomorrow. No lists, no emojis. " +
  "oneThing: the one thing to do first tomorrow, as a short imperative.";

function parseJson(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { /* fall through */ }
  const m = String(raw).match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

async function write(kind, ctx, wLine) {
  const system = (kind === "morning" ? SYSTEM_MORNING : SYSTEM_EVENING) + FACTS_ONLY;
  const local = kind === "morning" ? morningPrompt(ctx, wLine, { includeNotes: true }) : eveningPrompt(ctx, wLine);
  const route = setting("brief.model", "auto"); // auto | local | cloud | off
  if (route !== "cloud" && route !== "off") {
    // A cold model can take most of a minute to load before it writes anything.
    const r = await ollama.chatOnDevice({ system, user: local, schema: BRIEF_SCHEMA, temperature: 0.2, numPredict: 600, signal: AbortSignal.timeout(150_000) })
      .catch((e) => ({ ok: false, error: e.message }));
    const j = r?.ok ? parseJson(r.content) : null;
    if (j?.text) return { ...j, via: "local" };
  }
  // Only when Gemini was chosen: falling back to it silently burned its quota.
  if (route === "cloud" && planner.hasGeminiKey?.()) {
    const key = planner.geminiKey?.();
    if (key) {
      // Cloud gets the same context minus the user's note contents.
      const cloud = kind === "morning" ? morningPrompt(ctx, wLine, { includeNotes: false }) : local;
      const r = await gemini.generate({ apiKey: key, model: planner.geminiModel?.(), system: system + " Output only the JSON object.", prompt: cloud, temperature: 0.5 })
        .catch((e) => ({ ok: false, error: e.message }));
      const j = r?.ok ? parseJson(r.text || r.content) : null;
      if (j?.text) return { ...j, via: "cloud" };
    }
  }
  return { ...template(kind, ctx, wLine), via: "offline" };
}

// No model available: still a useful, plain-language card.
function template(kind, ctx, wLine) {
  if (kind === "morning") {
    const bits = [];
    if (ctx.classes.length) bits.push(`${ctx.classes.length} class${ctx.classes.length === 1 ? "" : "es"}, first at ${ctx.classes[0].slice(0, 5)}.`);
    else bits.push("No classes today — a good day for deep work.");
    if (ctx.overdue.length) bits.push(`${ctx.overdue.length} overdue: start with ${ctx.overdue[0].replace(/^\[P\d\] /, "").replace(/ — due.*$/, "")}.`);
    else if (ctx.dueToday.length) bits.push(`Due today: ${ctx.dueToday.map((t) => t.replace(/^\[P\d\] /, "").replace(/ — due.*$/, "")).join(", ")}.`);
    if (ctx.notes.length) bits.push(`Your note “${ctx.notes[0].title}” is relevant.`);
    const first = (ctx.overdue[0] || ctx.dueToday[0] || ctx.focusList[0] || "").replace(/^\[P\d\] /, "").replace(/ — due.*$/, "");
    return { headline: ctx.openCount ? `${ctx.openCount} things on today's list` : "A clear day ahead", text: bits.join(" "), oneThing: first ? `Finish ${first}` : "Pick one thing that would make today count" };
  }
  const bits = [];
  bits.push(ctx.done.length ? `You finished ${ctx.done.length} task${ctx.done.length === 1 ? "" : "s"}${ctx.done[0] ? `, including ${ctx.done[0]}` : ""}.` : "No tasks closed today — rest days count too.");
  if (ctx.focusMin) bits.push(`${fmtMin(ctx.focusMin)} of focused time${ctx.distractionMin >= 30 ? `, with ${fmtMin(ctx.distractionMin)} lost to distractions` : ""}.`);
  if (ctx.tomorrow.classes.length) bits.push(`Tomorrow starts at ${ctx.tomorrow.classes[0].slice(0, 5)}.`);
  const next = (ctx.tomorrow.due[0] || ctx.stillOpen[0] || "").replace(/^\[P\d\] /, "").replace(/ — due.*$/, "");
  return { headline: ctx.done.length >= 3 ? "A solid day" : "Day's done", text: bits.join(" "), oneThing: next ? `Start with ${next}` : "Sleep well — tomorrow is open" };
}

// ── public ────────────────────────────────────────────────────────────────
async function build(kind, { force = false } = {}) {
  const date = isoDate();
  const key = `brief.${kind}.${date}`;
  if (!force) {
    try { const cached = JSON.parse(setting(key, "null")); if (cached?.text) return { ok: true, cached: true, ...cached, weather: await weather() }; } catch { /* rebuild */ }
  }
  const ctx = kind === "morning" ? await morningContext() : eveningContext();
  const w = kind === "morning" ? ctx.weather : await weather();
  const wLine = weatherLine(w, kind === "morning" ? "today" : "tomorrow");
  const out = await write(kind, ctx, wLine);
  const result = {
    kind, date, generatedAt: new Date().toISOString(),
    headline: String(out.headline || "").trim(), text: String(out.text || "").trim(), oneThing: String(out.oneThing || "").trim(),
    via: out.via,
    facts: kind === "morning"
      ? { classes: ctx.classes, overdue: ctx.overdue.length, dueToday: ctx.dueToday.length, open: ctx.openCount, streak: ctx.streak, notes: ctx.notes.map(({ id, title, forTask }) => ({ id, title, forTask })), yesterdayOneThing: ctx.yesterdayOneThing }
      : { done: ctx.done, focusMin: ctx.focusMin, distractionMin: ctx.distractionMin, topDistraction: ctx.topDistraction, journaled: ctx.journaled, points: ctx.points, streak: ctx.streak, tomorrow: ctx.tomorrow },
  };
  db.setSetting(key, JSON.stringify(result));
  return { ok: true, ...result, weather: w };
}

module.exports = { weather, setCity, location, build, template, weatherLine, morningPrompt, eveningPrompt };
