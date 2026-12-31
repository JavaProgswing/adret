// Adret — time spent in apps on the phone. The Android app sends it to the sync API, or straight to this PC on the same
// Wi-Fi, and it is kept as activity_sessions(source='mobile').

const db = require("./db.cjs");
const routine = require("./routine.cjs");

function humanizePackage(pkg) {
  const map = {
    "com.whatsapp": "WhatsApp",
    "com.instagram.android": "Instagram",
    "com.twitter.android": "Twitter",
    "com.reddit.frontpage": "Reddit",
    "com.google.android.youtube": "YouTube",
    "com.spotify.music": "Spotify",
    "com.netflix.mediaclient": "Netflix",
    "com.discord": "Discord",
    "org.telegram.messenger": "Telegram",
    "in.startv.hotstar": "Hotstar",
    "com.amazon.avod.thirdpartyclient": "Prime Video",
    "com.instagram.barcelona": "Threads",
  };
  if (map[pkg]) return map[pkg];
  const tail = pkg.split(".").pop();
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

function inferCategory(pkg) {
  // Unified override namespace with the desktop tracker: clicking the
  // category chip in Top apps writes `activity.overrides.<lowercased>`,
  // and we read the same key here so a single override works across both
  // desktop and mobile data sources. Legacy `wellbeing.overrides.*` is
  // still honoured for users with old data, but the new flow uses
  // `activity.overrides.*`.
  const lower = (pkg || "").toLowerCase();
  const newKey = db.getSetting("activity.overrides." + lower);
  if (newKey) return newKey;
  const legacy = db.getSetting("wellbeing.overrides." + pkg);
  if (legacy) return legacy;
  const distractions =
    /whatsapp|instagram|twitter|reddit|tiktok|snapchat|youtube|netflix|hotstar|discord|telegram|facebook|avod|primevideo|disney|jiocinema|crunchyroll|barcelona/i;
  if (distractions.test(pkg)) return "distraction";
  const leisure = /spotify|music|audible|kindle|books|podcast/i;
  if (leisure.test(pkg)) return "leisure";
  const productive =
    /code|editor|ide|email|mail|calendar|drive|notion|obsidian/i;
  if (productive.test(pkg)) return "productive";
  return "mobile";
}

function _isoDateLocal(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function _isoDateToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function cloudConfigured() {
  const cfg = routine.getConfig();
  return {
    paired: !!(cfg.apiBase && cfg.deviceToken),
    apiBase: cfg.apiBase || "",
    auto: db.getSetting("wellbeing.cloud.auto") === "1",
    lastSyncAt: db.getSetting("wellbeing.cloud.lastSyncAt") || null,
    lastError: db.getSetting("wellbeing.cloud.lastError") || null,
  };
}

// Phone usage rows (the sync API's wellbeing shape) → activity_sessions with
// source='mobile'. Shared by the cloud pull and the desktop Wi-Fi hub.
function writeMobileUsage(rows) {
  // OS plumbing the phone may have synced before it learned to filter:
  // launchers, system UI, IMEs, OEM service shims. Never count these.
  // NB: com.amazon.avod.thirdpartyclient is Prime Video — looks like a
  // service shim but is a real streaming app; keep it.
  const JUNK_PKG_RX = /^(android|com\.android\.systemui)$|launcher|trichrome|webview|inputmethod|packageinstaller|permissioncontroller|com\.(oplus|coloros|heytap|miui)\./i;

  const wellbeing = Array.isArray(rows) ? rows : [];
  // Group by date → package, keeping the MAX minutes per (date, package).
  // The phone reports a running daily total each sync, so taking the max
  // (rather than summing) is correct even if the same day was pushed twice.
  const byDate = new Map();
  for (const w of wellbeing) {
    const date = w.date;
    if (!date) continue;
    const pkg = w.package_name || w.window_title || "unknown";
    if (JUNK_PKG_RX.test(pkg)) continue; // drops "android 1h 57m" & friends
    const minutes = Math.round(Number(w.minutes) || 0);
    if (minutes <= 0) continue;
    if (!byDate.has(date)) byDate.set(date, new Map());
    const m = byDate.get(date);
    const prev = m.get(pkg);
    if (!prev || minutes > prev.minutes) {
      m.set(pkg, {
        minutes,
        appName: w.app_name || humanizePackage(pkg),
        phoneCategory: w.category || null,
        started_at: w.started_at || null,
        ended_at: w.ended_at || null,
      });
    }
  }

  const days = [];
  if (byDate.size === 0) return { byDate, days };
  const dbh = db._db();
  const wipe = dbh.prepare(
    `DELETE FROM activity_sessions WHERE date = ? AND source = 'mobile'`,
  );
  const tx = dbh.transaction((entries) => {
    for (const [date, pkgs] of entries) {
      wipe.run(date);
      let total = 0;
      for (const [pkg, info] of pkgs) {
        // Honour a user override first; else the desktop pattern; else the
        // category the phone inferred; else the generic 'mobile' bucket.
        const hasOverride = !!db.getSetting("activity.overrides." + pkg.toLowerCase());
        const desktopCat = inferCategory(pkg);
        const category = hasOverride
          ? desktopCat
          : desktopCat !== "mobile"
            ? desktopCat
            : info.phoneCategory || "mobile";
        db.addActivitySession({
          date,
          source: "mobile",
          app: info.appName,
          window_title: pkg,
          category,
          started_at: info.started_at,
          ended_at: info.ended_at,
          minutes: info.minutes,
        });
        total += info.minutes;
      }
      days.push({ date, count: pkgs.size, total_minutes: total });
    }
  });
  tx([...byDate.entries()]);
  return { byDate, days };
}

async function pullFromCloud({ since } = {}) {
  const cfg = routine.getConfig();
  const base = String(cfg.apiBase || "").trim().replace(/\/+$/, "");
  const token = String(cfg.deviceToken || "").trim();
  if (!base || !token) return { ok: false, error: "cloud-not-paired" };

  let body;
  try {
    const url = new URL(base + "/sync/pull");
    if (since) url.searchParams.set("since", since);
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}` },
    });
    body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.detail || body.error || `HTTP ${res.status}`);
  } catch (err) {
    db.setSetting("wellbeing.cloud.lastError", err.message);
    return { ok: false, error: err.message };
  }

  // ── Task round-trip ───────────────────────────────────────────────────
  // The phone can complete desktop tasks and quick-add its own. Cloud ids:
  //   desktop-task-<n>  → completion flows back onto local task n
  //   anything else     → phone-created; imported once (mapping kept in
  //                       settings key cloudtask.map.<cloudId>)
  // A task deleted here must leave the phone too: the server only ever hears
  // about tasks that still exist.
  try {
    const d = db._db();
    const newest = d.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'tasks'").get()?.seq || 0;
    const here = d.prepare("SELECT 1 FROM tasks WHERE id = ?");
    for (const id of deletedHere(body.tasks, (n) => !!here.get(n), newest))
      await fetch(`${base}/tasks/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    // A task that began on the phone keeps the phone's id: drop its older twin, and the row itself once it is deleted here.
    const cloudIds = new Set((body.tasks || []).map((t) => t?.id));
    for (const t of body.tasks || []) {
      const mapped = t?.id && !/^desktop-task-/.test(t.id) && Number(db.getSetting("cloudtask.map." + t.id));
      if (!mapped || mapped > newest) continue;
      const gone = here.get(mapped) ? (cloudIds.has("desktop-task-" + mapped) ? "desktop-task-" + mapped : null) : t.id;
      if (gone) await fetch(`${base}/tasks/${encodeURIComponent(gone)}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    }
  } catch { /* tried again at the next sync */ }

  const taskStats = { completed: 0, imported: 0 };
  try { taskStats.edited = require("./phone-tasks.cjs").adopt(body.tasks); } catch { /* tried again at the next sync */ }
  try {
    for (const t of Array.isArray(body.tasks) ? body.tasks : []) {
      if (!t || !t.id || !t.title) continue;
      const desktopMatch = /^desktop-task-(\d+)$/.exec(t.id);
      if (desktopMatch) {
        if (t.status === "done") {
          const local = db._db()
            .prepare("SELECT id, completed FROM tasks WHERE id = ?")
            .get(Number(desktopMatch[1]));
          if (local && !local.completed) {
            db.toggleTask(local.id);
            taskStats.completed += 1;
          }
        }
        continue;
      }
      if (t.source !== "mobile" && t.source !== "web") continue; // ignore other agents' rows
      const mapKey = "cloudtask.map." + t.id;
      const mappedId = db.getSetting(mapKey);
      if (!mappedId) {
        if (t.status === "deleted" || t.status === "archived") continue;
        const { patchFrom, stamp } = require("./phone-tasks.cjs");
        const row = db.createTask({
          ...patchFrom(t),
          title: t.title,
          deadline: t.due_at || null,
          category: t.payload?.category || "Personal",
          priority: t.payload?.priority || 3,
          tags: [t.source],
          kind: "task",
          source: t.source,
        });
        db.setSetting(mapKey, String(row.id));
        if (t.payload?.edited_at) stamp(t.id, t.payload.edited_at);
        taskStats.imported += 1;
        if (t.status === "done") { db.toggleTask(row.id); require("./phone-tasks.cjs").finishedAt(row.id, t); }
      } else if (t.status === "done") {
        const local = db._db()
          .prepare("SELECT id, completed FROM tasks WHERE id = ?")
          .get(Number(mappedId));
        if (local && !local.completed) {
          db.toggleTask(local.id);
          taskStats.completed += 1;
        }
      }
    }
  } catch { /* task import is best-effort; usage import continues */ }

  // ── Phone notes → Obsidian vault (or the day's journal entry) ─────────
  const noteStats = { imported: 0 };
  for (const n of Array.isArray(body.notes) ? body.notes : []) {
    try { if (require("./phone-notes.cjs").receive(n)) noteStats.imported += 1; }
    catch { /* one unwritable note must not stop the rest of the import */ }
  }

  // ── Routine adoption ──────────────────────────────────────────────────
  // The phone can edit wake/sleep with its clock pickers. Those edits are
  // tagged lastEditedBy:'mobile'; adopt them into the desktop config so the
  // desktop's next push doesn't overwrite them.
  try {
    const r = await fetch(base + "/routine/today", {
      headers: { Authorization: `Bearer ${token}` },
    }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
    const pl = r?.payload || {};
    if ((pl.lastEditedBy === "mobile" || pl.lastEditedBy === "web") && pl.editedAt) {
      const applied = db.getSetting("routine.mobileEditApplied") || "";
      if (pl.editedAt > applied && (r.wake_time || r.sleep_time)) {
        routine.saveConfig({
          ...(r.wake_time ? { wakeTime: r.wake_time } : {}),
          ...(r.sleep_time ? { sleepTime: r.sleep_time } : {}),
        });
        db.setSetting("routine.mobileEditApplied", pl.editedAt);
      }
    }
  } catch { /* best-effort */ }

  // ── Routine-event adoption ────────────────────────────────────────────
  // "I'm awake ✓" / "Going to bed ✓" pressed on the phone's alarm become
  // local routine_events, which silences the desktop's own nudges. The first
  // wake_done import of the day is surfaced so main can fire a morning brief.
  let wokeUp = false;
  try {
    const todayIso = _isoDateToday();
    for (const ev of Array.isArray(body.events) ? body.events : []) {
      if (ev?.kind !== "wake_done" && ev?.kind !== "sleep_done") continue;
      const evDate = ev.date ? ev.date : (ev.at ? _isoDateLocal(new Date(ev.at).getTime()) : todayIso);
      if (evDate !== todayIso) continue;
      const seenKey = `routine.phoneEvent.${ev.kind}.${todayIso}`;
      if (db.getSetting(seenKey)) continue;
      db.setSetting(seenKey, ev.at || new Date().toISOString());
      const already = db
        ._db()
        .prepare(`SELECT 1 FROM routine_events WHERE date = ? AND kind = ? AND coalesce(CASE WHEN json_valid(payload) THEN json_extract(payload,'$.automatic') END,0)=0 LIMIT 1`)
        .get(todayIso, ev.kind);
      if (!already) routine.logEvent(ev.kind, { source: "mobile", at: ev.at, date: todayIso });
      if (ev.kind === "wake_done") wokeUp = true;
    }
  } catch { /* best-effort */ }

  const { byDate, days } = writeMobileUsage(body.wellbeing);

  if (byDate.size === 0) {
    db.setSetting("wellbeing.cloud.lastSyncAt", new Date().toISOString());
    db.setSetting("wellbeing.cloud.lastError", "");
    return { ok: true, days: [], daysWritten: 0, count: 0, total_minutes: 0, top: [], tasks: taskStats, notes: noteStats, note: "no-mobile-data" };
  }
  db.setSetting("wellbeing.cloud.lastSyncAt", new Date().toISOString());
  db.setSetting("wellbeing.cloud.lastError", "");

  const todayIso = _isoDateToday();
  const today = byDate.get(todayIso);
  const todayPkgs = today
    ? [...today.entries()].map(([pkg, info]) => ({
        app: info.appName,
        minutes: info.minutes,
        category: inferCategory(pkg) !== "mobile" ? inferCategory(pkg) : info.phoneCategory || "mobile",
      }))
    : [];
  return {
    ok: true,
    source: "cloud",
    tasks: taskStats,
    notes: noteStats,
    wokeUp,
    days,
    daysWritten: days.length,
    count: todayPkgs.length,
    total_minutes: todayPkgs.reduce((s, p) => s + p.minutes, 0),
    top: todayPkgs.sort((a, b) => b.minutes - a.minutes).slice(0, 10),
  };
}

/** Server copies of tasks this database once had and no longer has. Ids it never
 *  reached are left alone: they belong to a newer copy of the data. */
function deletedHere(tasks, exists, newestId) {
  return (Array.isArray(tasks) ? tasks : []).map((t) => String(t?.id || "")).filter((id) => {
    const n = Number(/^desktop-task-(\d+)$/.exec(id)?.[1]);
    return n > 0 && n <= newestId && !exists(n);
  });
}

module.exports = {
  deletedHere, pullFromCloud, cloudConfigured, writeMobileUsage };
