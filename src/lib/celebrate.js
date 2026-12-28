// Celebrations: dependency-free confetti on a single overlay canvas, plus
// short "cheer" notes that read the moment (time of day, priority, streaks,
// an emptied list) instead of a generic "Great job!". Everything respects
// prefers-reduced-motion: the cheer still shows, the confetti does not.
import api from "./api.js";

const COLORS = ["#8b7cf6", "#5eead4", "#fbbf24", "#f472b6", "#60a5fa", "#a3e635"];
const FIRE = ["#f97316", "#fb923c", "#fbbf24", "#ef4444", "#fde68a"];

export function reducedMotion() {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

// ── confetti engine ─────────────────────────────────────────────────────
let canvas = null;
let ctx = null;
let parts = [];
let raf = 0;

function ensureCanvas() {
  if (canvas) return;
  canvas = document.createElement("canvas");
  canvas.className = "adret-confetti";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  ctx = canvas.getContext("2d");
  const size = () => {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  size();
  window.addEventListener("resize", size);
}

function tick() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  parts = parts.filter((p) => p.life > 0 && p.y < innerHeight + 40);
  for (const p of parts) {
    p.vx *= p.drag;
    p.vy = p.vy * p.drag + p.gravity;
    p.x += p.vx;
    p.y += p.vy;
    p.rot += p.spin;
    p.life -= 1;
    const fade = Math.min(1, p.life / 30);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    if (p.shape === "circle") {
      ctx.beginPath();
      ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Flat ribbons flutter by squashing one axis with the rotation.
      ctx.scale(1, Math.abs(Math.cos(p.rot * 1.7)) + 0.15);
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    }
    ctx.restore();
  }
  if (parts.length) raf = requestAnimationFrame(tick);
  else { raf = 0; ctx.clearRect(0, 0, innerWidth, innerHeight); }
}

function launch(list) {
  if (reducedMotion() || typeof document === "undefined") return;
  ensureCanvas();
  parts.push(...list);
  if (parts.length > 900) parts = parts.slice(-900);
  if (!raf) raf = requestAnimationFrame(tick);
}

const rand = (a, b) => a + Math.random() * (b - a);

// A burst from a point (a checkbox, a button). power ~1 small, ~2 big.
export function burst({ x = innerWidth / 2, y = innerHeight / 2, count = 40, power = 1, colors = COLORS, spread = Math.PI * 2, angle = -Math.PI / 2 } = {}) {
  launch(Array.from({ length: count }, () => {
    const a = angle + rand(-spread / 2, spread / 2);
    const v = rand(3, 8) * power;
    return {
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2 * power,
      gravity: 0.22, drag: 0.965, size: rand(5, 9), rot: rand(0, 6), spin: rand(-0.25, 0.25),
      color: colors[(Math.random() * colors.length) | 0], shape: Math.random() < 0.3 ? "circle" : "rect",
      life: rand(70, 120),
    };
  }));
}

// Full-width shower from the top, for the big moments.
export function rain({ count = 160, colors = COLORS } = {}) {
  launch(Array.from({ length: count }, () => ({
    x: rand(0, innerWidth), y: rand(-innerHeight * 0.4, -10), vx: rand(-1.5, 1.5), vy: rand(2, 5),
    gravity: 0.08, drag: 0.995, size: rand(6, 10), rot: rand(0, 6), spin: rand(-0.2, 0.2),
    color: colors[(Math.random() * colors.length) | 0], shape: Math.random() < 0.25 ? "circle" : "rect",
    life: rand(160, 240),
  })));
}

// Two side cannons — used for streak milestones.
export function cannons({ colors = COLORS } = {}) {
  burst({ x: 0, y: innerHeight * 0.75, count: 70, power: 2.1, colors, angle: -Math.PI / 3, spread: 0.7 });
  burst({ x: innerWidth, y: innerHeight * 0.75, count: 70, power: 2.1, colors, angle: (-2 * Math.PI) / 3, spread: 0.7 });
}

export function fromElement(el) {
  const r = el?.getBoundingClientRect?.();
  return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: innerWidth / 2, y: innerHeight / 2 };
}

// ── cheers ──────────────────────────────────────────────────────────────
let host = null;
function ensureHost() {
  if (host) return host;
  host = document.createElement("div");
  host.className = "adret-cheers";
  host.setAttribute("role", "status");
  host.setAttribute("aria-live", "polite");
  document.body.appendChild(host);
  return host;
}

// A small note that rises from the bottom; optional single action (Undo).
export function cheer(text, { emoji = "", sub = "", action = null, ms = 4800, tone = "" } = {}) {
  if (typeof document === "undefined") return () => {};
  const el = document.createElement("div");
  el.className = "adret-cheer" + (tone ? ` ${tone}` : "");
  if (emoji) {
    const e = document.createElement("span");
    e.className = "adret-cheer-emoji";
    e.textContent = emoji;
    el.appendChild(e);
  }
  const body = document.createElement("div");
  body.className = "adret-cheer-body";
  const t = document.createElement("strong");
  t.textContent = text;
  body.appendChild(t);
  if (sub) {
    const s = document.createElement("small");
    s.textContent = sub;
    body.appendChild(s);
  }
  el.appendChild(body);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    el.classList.add("out");
    setTimeout(() => el.remove(), 260);
  };
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = action.label;
    b.onclick = () => { close(); action.onClick?.(); };
    el.appendChild(b);
  }
  const h = ensureHost();
  h.appendChild(el);
  while (h.children.length > 2) h.firstChild.remove();
  setTimeout(close, ms);
  return close;
}

// A change to tasks that can be taken back for a few seconds.
export function showUndo(label) {
  cheer(label, { ms: 6000, action: { label: "Undo", onClick: async () => { await api.quick.undo(); announceTasksChanged(); } } });
}

// Something removed from view at once and erased for good only when the message goes away.
let pendingRemoval = null;
export function undoable(label, { commit, undo, ms = 6000 }) {
  pendingRemoval?.();
  let settled = false;
  const finish = () => { if (settled) return; settled = true; clearTimeout(timer); window.removeEventListener("pagehide", finish); if (pendingRemoval === finish) pendingRemoval = null; Promise.resolve(commit()).catch((e) => console.warn("[remove]", e)); };
  const timer = setTimeout(finish, ms);
  pendingRemoval = finish;
  window.addEventListener("pagehide", finish);
  cheer(label, { ms, action: { label: "Undo", onClick: () => { if (settled) return; settled = true; clearTimeout(timer); window.removeEventListener("pagehide", finish); pendingRemoval = null; undo(); } } });
}

// Pick without repeating the last line used for the same pool.
const lastPick = new Map();
function pick(key, list) {
  if (list.length === 1) return list[0];
  let i;
  do { i = (Math.random() * list.length) | 0; } while (i === lastPick.get(key));
  lastPick.set(key, i);
  return list[i];
}

const LINES = {
  default: [
    "Done. One less thing living in your head.",
    "Checked off. Momentum is a real thing.",
    "That's progress you can point at.",
    "Nice — future you says thanks.",
    "Off the list. Breathe for a second.",
    "Small win, real win.",
  ],
  big: [
    "Big one down. That was the hard part.",
    "The scary task is gone. Everything else is lighter now.",
    "Top priority, handled.",
  ],
  late: [
    "Late is still done. It's off your plate.",
    "Finally closed — that one was weighing on you.",
  ],
  habit: [
    "Habit kept. Tiny votes for who you're becoming.",
    "Another link in the chain.",
  ],
  early: ["Early win — the day is already ahead of you.", "Done before most people start. Nice."],
  night: ["Done before bed. Sleep a little lighter.", "Closed out the day properly."],
  cleared: [
    "Everything on today's list is done. Rest is part of the plan.",
    "Clean slate. Go do something you enjoy.",
    "List cleared. Write a line in the journal while it's fresh?",
  ],
};

const STREAK_MILESTONES = { 3: "Three days — it's becoming a pattern.", 7: "A full week. That's a habit now.",
  14: "Two weeks straight. Seriously consistent.", 21: "21 days. This is just who you are now.",
  30: "A whole month. Wow.", 50: "50 days. Legendary consistency.", 100: "100-day streak. 💯" };

export function streakMilestone(n) { return STREAK_MILESTONES[n] || null; }

function localIso(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Notify open pages that tasks changed outside them (undo from a cheer).
export function announceTasksChanged() {
  window.dispatchEvent(new CustomEvent("adret:tasks-changed"));
}

// Toggle a task and celebrate fitting the moment. `anchor` is the element
// (checkbox) the burst comes from. Returns the toggled row.
export async function toggleTaskWithCheer(task, anchor) {
  const wasDone = !!task.completed;
  const before = wasDone ? null : await api.streak?.status?.().catch(() => null);
  const row = await api.tasks.toggle(task.id);
  announceProgress();
  if (wasDone) return row;

  const at = fromElement(anchor);
  const hour = new Date().getHours();
  const overdue = task.deadline && new Date(task.deadline) < new Date(new Date().setHours(0, 0, 0, 0));
  const [after, open] = await Promise.all([
    api.streak?.status?.().catch(() => null),
    api.tasks.today?.().catch(() => null),
  ]);
  const undo = {
    label: "Undo",
    onClick: async () => { await api.tasks.toggle(task.id); announceTasksChanged(); },
  };

  const cleared = Array.isArray(open) && open.length === 0;
  const streakUp = before && after && after.streak > before.streak;
  const milestone = streakUp && streakMilestone(after.streak);

  if (milestone) {
    cannons({ colors: FIRE });
    cheer(`${after.streak}-day streak!`, { emoji: "🔥", sub: milestone, action: undo, ms: 6500, tone: "fire" });
  } else if (cleared) {
    burst({ ...at, count: 50 });
    rain();
    cheer("All clear for today", { emoji: "🎉", sub: pick("cleared", LINES.cleared), action: undo, ms: 6500 });
  } else if (streakUp) {
    burst({ ...at, count: 55, colors: FIRE, power: 1.3 });
    cheer(after.streak === 1 ? "Streak started" : `Streak alive — day ${after.streak}`, {
      emoji: "🔥",
      sub: after.streak === 1 ? "Day one. Do one thing tomorrow and it's a chain." : "First win of the day keeps the chain going.",
      action: undo, tone: "fire",
    });
  } else {
    const key = task.priority <= 1 ? "big" : overdue ? "late" : task.kind === "habit" ? "habit"
      : hour < 9 ? "early" : hour >= 22 ? "night" : "default";
    burst({ ...at, count: key === "big" ? 70 : 34, power: key === "big" ? 1.5 : 1 });
    const left = Array.isArray(open) ? open.length : null;
    cheer(pick(key, LINES[key]), {
      emoji: key === "big" ? "💪" : key === "habit" ? "🌱" : "✓",
      sub: left ? `${left} left today` : "",
      action: undo,
    });
  }
  return row;
}

// Goals: a tiny pop per +1, a real party when the weekly target is reached.
export function celebrateGoal(goal, nextProgress, anchor) {
  const at = fromElement(anchor);
  if (nextProgress >= goal.target && (goal.progress || 0) < goal.target) {
    burst({ ...at, count: 80, power: 1.6 });
    cheer(`Weekly goal hit: ${goal.title}`, { emoji: "🏆", sub: `${goal.target}/${goal.target} — that's the week's promise kept.` });
  } else {
    burst({ ...at, count: 12, power: 0.6 });
  }
}

// Once per day, on the first sight of a finished class day.
export function celebrateOncePerDay(key, fn) {
  const k = `adret.celebrated.${key}`;
  const today = localIso();
  try { if (localStorage.getItem(k) === today) return false; localStorage.setItem(k, today); } catch { /* ignore */ }
  fn();
  return true;
}

// Something worth points happened (task, focus block, journal). The app-wide
// milestone watcher re-reads points shortly after.
export function announceProgress() {
  window.dispatchEvent(new CustomEvent("adret:progress"));
}

// ── focus blocks ────────────────────────────────────────────────────────
const FOCUS_LINES = [
  "Block complete. Your attention held — that's the hard part.",
  "Focus block done. Let your eyes rest on something far away.",
  "Done. Stand up, stretch, drink some water.",
  "That's real deep work in the bank.",
];
const HOUR_MARKS = [60, 120, 180, 240, 300, 360];

// A finished timer block (main emits focus:finished). Completed blocks get
// confetti and a break offer; stopping early still gets acknowledged.
export function celebrateFocus(p, { startBreak } = {}) {
  if (!p || p.category !== "productive" || !(p.minutes >= 1)) return;
  if (p.reason === "cancelled" || p.reason === "emergency") return;
  const prev = (p.todayMinutes || 0) - p.minutes;
  const mark = HOUR_MARKS.filter((m) => prev < m && p.todayMinutes >= m).pop();
  const hours = mark ? mark / 60 : 0;
  const title = p.title ? ` on ${p.title}` : "";
  const breakAction = startBreak ? { label: "Break 5m", onClick: () => startBreak(5) } : null;
  if (p.reason === "completed" || p.reason === "expired") {
    if (mark) {
      cannons();
      cheer(`${hours} hour${hours === 1 ? "" : "s"} of focus today`, { emoji: "🧠", sub: `${p.minutes}m${title} just now. ${hours >= 4 ? "Protect your evening." : "Keep the rhythm."}`, action: breakAction, ms: 7000 });
    } else {
      burst({ x: innerWidth / 2, y: innerHeight * 0.35, count: p.minutes >= 45 ? 90 : 55, power: 1.4 });
      cheer(`${p.minutes}m${title}`, { emoji: "⏱", sub: pick("focus", FOCUS_LINES), action: breakAction, ms: 6500 });
    }
  } else if (p.minutes >= 10) {
    cheer(`Logged ${p.minutes}m${title}`, { emoji: "✓", sub: mark ? `That makes ${hours}h today.` : "Stopping early still counts. It's in today's log." });
  }
}

// ── milestones: level, achievements, daily points goal ────────────────────
const SNAP_KEY = "adret.milestones";
// Compare the points summary with what was last seen and celebrate the
// difference. The first run only records, so installs don't throw a party.
export async function checkMilestones() {
  const s = await api.points?.summary?.({ days: 14 }).catch(() => null);
  if (!s || s.error) return;
  let prev = null;
  try { prev = JSON.parse(localStorage.getItem(SNAP_KEY) || "null"); } catch { /* ignore */ }
  const earned = (s.achievements || []).filter((a) => a.earned);
  const today = s.today?.date;
  const goalHit = (s.today?.total || 0) >= (s.goal || 80);
  const snap = { level: s.level?.level || 1, earned: earned.map((a) => a.id), goalDay: goalHit ? today : prev?.goalDay || null };
  try { localStorage.setItem(SNAP_KEY, JSON.stringify(snap)); } catch { /* ignore */ }
  if (!prev) return;
  const fresh = earned.filter((a) => !(prev.earned || []).includes(a.id));
  if (snap.level > (prev.level || 1)) {
    cannons();
    cheer(`Level ${snap.level}`, { emoji: "⭐", sub: `${s.total} points all-time. Next level at ${s.level.next}.`, ms: 7000 });
  } else if (fresh.length) {
    burst({ x: innerWidth / 2, y: innerHeight * 0.3, count: 80, power: 1.5 });
    cheer(`Achievement: ${fresh[0].label}`, { emoji: "🏅", sub: fresh[0].detail, ms: 7000 });
  } else if (goalHit && prev.goalDay !== today) {
    burst({ x: innerWidth - 120, y: 40, count: 60, power: 1.2, angle: Math.PI / 2 });
    cheer(`Daily goal: ${s.today.total} points`, { emoji: "🎯", sub: "Everything after this is a bonus." });
  }
}
