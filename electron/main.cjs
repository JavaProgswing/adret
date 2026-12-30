// Adret — Electron main process.
// Boots a BrowserWindow, wires all IPC handlers, owns all Node-side services.

const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  session,
  Notification,
  globalShortcut,
  Tray,
  Menu,
  nativeImage,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { execFile } = require("node:child_process");

const { NAME, isSelf } = require("./brand.cjs");
const moved = require("./moved.cjs");
const isDev = process.env.NODE_ENV === "development";
if (process.platform === "win32") {
  app.setAppUserModelId("dev.adret.app");
}
app.setName(NAME);
if (!app.commandLine.hasSwitch("user-data-dir")) app.setPath("userData", moved.folder(path.join(app.getPath("appData"), moved.OLD), path.join(app.getPath("appData"), NAME.toLowerCase())));

// Electron is a GUI process; spawning `chcp` here opened a short-lived cmd
// window on some Windows installs. Source and logs are already UTF-8, so no
// console code-page mutation belongs in the app startup path.

// ---- Services (lazy-loaded so startup stays snappy) --------------------------
const links = require("./services/links.cjs");
const db = require("./services/db.cjs");
const adretAssistant=require("./services/assistant.cjs");
const accountability=require("./services/accountability.cjs");
const journalDrafts = require("./services/journal-drafts.cjs").createJournalDrafts(db);
const journalMedia = require("./services/journal-media.cjs");
const journalStamps = require("./services/journal-stamps.cjs");
const journalInbox = require("./services/journal-inbox.cjs");
const journalAudio = require("./services/journal-audio.cjs");
const lanHub = require("./services/lan-hub.cjs");
ipcMain.handle("lanHub:status", () => lanHub.status());
ipcMain.handle("lanHub:setEnabled", (_e, on) => lanHub.setEnabled(!!on));
ipcMain.handle("lanHub:setAfar", (_e, on) => lanHub.setAfar(!!on));
ipcMain.handle("lanHub:newCode", () => lanHub.newCode());
ipcMain.handle("lanHub:unlink", (_e, id) => lanHub.unlink(String(id || "")));
const timetable = require("./services/timetable.cjs");
const ollama = require("./services/ollama.cjs");
const github = require("./services/github.cjs");
const backup = require("./services/backup.cjs");
const activity = require("./services/activity.cjs");
const activityTracker = require("./services/activityTracker.cjs");
const foregroundProbe = require("./services/foregroundProbe.cjs"); // shared foreground/fullscreen sampler
const wellbeing = require("./services/wellbeing.cjs");
const batteryReport = require("./services/batteryReport.cjs");
const importLinks = require("./services/importLinks.cjs");
const cp = require("./services/cp.cjs");
const routine = require("./services/routine.cjs");
const recall = require("./services/recall.cjs");
const recallModel = require("./services/recall-model.cjs");
const planner = require("./services/planner.cjs");
const notes = require("./services/notes.cjs");
const obsidianDaily = require("./services/obsidian-daily.cjs"); // daily notes + weekly reviews
const roadmap = require("./services/roadmap.cjs");
const folderLock = require("./services/folderLock.cjs");
const lock = require("./services/lock.cjs");
const taskTransfer = require("./services/taskTransfer.cjs");
const repoExport = require("./services/repoExport.cjs");

let mainWindow = null;
let tray = null;
let overlayWindow = null;
let captureWindow = null; // small quick-capture popup (#capture), kept hidden between uses
// Flipped to true only when the user picks "Quit" from the tray or
// Cmd/Ctrl+Q. Tells the close handler "this is a real quit, don't hide".
let isQuitting = false;
let routinePoll = null;
let plannerPoll = null;        // always-on planner-agent loop
let plannerLastArmed = null;   // { undoId, kind } of the last auto-armed focus
let routineCloudPullAt = 0;
// True if the OS auto-started the app at login. Used so we open the
// window minimised (or not at all if tray-mode is on) when launched
// invisibly at startup, vs full-window when the user opens the app
// from their Start menu / taskbar.
let launchedAtLogin = false;
const appOpenedAt = new Date().toISOString();
const appSessionId = `${process.pid}-${Date.now().toString(36)}`;
let appCloseLogged = false;

// Visual QA can run beside the user's installed/tray instance without
// terminating it. The opt-in environment flag is never set in normal builds.
const isolatedPreview = process.env.ADRET_ISOLATED_PREVIEW === "1";
const hasSingleInstanceLock = isolatedPreview || app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else if (!isolatedPreview) {
  app.on("second-instance", (_event, argv = [], workingDirectory = "") => {
    const attemptedAt = new Date().toISOString();
    logRoutineEvent("singleton_second_instance", {
      ...appSessionPayload(),
      attemptedAt,
    });
    if (app.isReady()) focusMainWindow();
  });
}

function createWindow() {
  // Honour "start minimised" when launched at login — open hidden if
  // the user enabled minimise-to-tray and the OS auto-launched us.
  let startHidden = false;
  try {
    const wantTray = db.getSetting("ui.minimizeToTray") === "1";
    if (launchedAtLogin && wantTray) startHidden = true;
  } catch { /* ignore */ }

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: "#0a0a0b",
    title: "Today",
    show: !startHidden,
    autoHideMenuBar: true,
    icon: getAppIcon(),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  offerSensors(mainWindow.webContents);
  mainWindow.on("blur", lockDayNotes);
  mainWindow.on("hide", lockDayNotes);
  mainWindow.on("minimize", lockDayNotes);

  if (isDev) {
    mainWindow.loadURL("http://localhost:5173");
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }

  links.keepHome(mainWindow.webContents);

  // Recall audio capture (P2): grant getDisplayMedia from the renderer with
  // system-audio loopback (Windows) and no OS picker. The recorder strips the
  // video track and keeps only the audio. Only used while a Recall session is
  // armed with audio on; the renderer simply never calls getDisplayMedia
  // otherwise.
  try {
    const { desktopCapturer } = require("electron");
    mainWindow.webContents.session.setDisplayMediaRequestHandler(
      (request, callback) => {
        desktopCapturer
          .getSources({ types: ["screen"] })
          .then((sources) => callback({ video: sources[0], audio: "loopback" }))
          .catch(() => callback({}));
      },
      { useSystemPicker: false },
    );
  } catch (e) {
    console.error("[recall] display-media handler setup failed:", e);
  }

  // Hide-to-tray instead of quitting when the close button is clicked,
  // if (a) the tray icon exists AND (b) minimise-to-tray is enabled.
  // Cmd/Ctrl+Q or tray → Quit still exits properly because they flip
  // `isQuitting` before triggering close.
  mainWindow.on("session-end",()=>logAppCloseOnce("windows-session-end"));
  mainWindow.on("close", (event) => {
    if (isQuitting) return;
    // Quitting would end the protection, so a locked block keeps Adret running out of sight.
    if (lock.until()) {
      event.preventDefault();
      if (!tray) createTray();
      mainWindow.hide();
      return;
    }
    // Tray mode first: the X only hides the window — Adret keeps running and
    // tracking, so no close reason is owed for that.
    let wantTray = false;
    try { wantTray = db.getSetting("ui.minimizeToTray") === "1"; } catch {}
    if (wantTray && tray) {
      event.preventDefault();
      logRoutineEvent("window_hidden_to_tray", {
        ...appSessionPayload(),
        source: "window-close",
        hiddenAt: new Date().toISOString(),
      });
      mainWindow.hide();
      return;
    }
    // If tray mode is off, a floating timer must not leave a hidden app running.
    if(process.platform!=="darwin"){
      event.preventDefault();
      isQuitting=true;
      setImmediate(()=>app.quit());
    }
  });
}

// Returns the app icon as a nativeImage if we can find one, else null
// (Electron falls back to its default icon). Looks for any of the common
// asset locations the build/dist process produces.
function getAppIcon() {
  const candidates = [
    path.join(__dirname, "..", "build", "icon.ico"),
    path.join(__dirname, "..", "build", "icon.png"),
    path.join(__dirname, "assets", "icon.png"),
    path.join(__dirname, "..", "dist", "icon.png"),
    path.join(__dirname, "icon.png"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const img = nativeImage.createFromPath(p);
        if (!img.isEmpty()) return img;
      }
    } catch {}
  }
  return null;
}

function getTrayIcon() {
  // The .ico holds 16 to 64 px drawings, so Windows picks the sharp one for each display.
  const file = path.join(__dirname, "assets", process.platform === "win32" ? "tray.ico" : "tray.png");
  try {
    const img = nativeImage.createFromPath(file);
    if (!img.isEmpty()) return process.platform === "win32" ? img : img.resize({ width: 18, height: 18, quality: "best" });
  } catch {}
  return getAppIcon();
}

// The tray menu is built when it opens, so it always shows the running timer,
// the next class and the open tasks of that moment.
const trayMenu = require("./services/tray-menu.cjs");
let trayTip = null;
function createTray() {
  if (tray) return;
  try {
    tray = new Tray(getTrayIcon() || nativeImage.createEmpty());
    refreshTray();
    trayTip = setInterval(refreshTray, 30_000);
    tray.on("click", () => {
      if (!mainWindow || mainWindow.isDestroyed()) return focusMainWindow();
      if (mainWindow.isVisible() && !mainWindow.isMinimized()) mainWindow.hide();
      else focusMainWindow();
    });
    tray.on("right-click", () => tray?.popUpContextMenu(buildTrayMenu()));
    // Linux only opens a menu that was set beforehand.
    if (process.platform === "linux") tray.setContextMenu(buildTrayMenu());
  } catch (err) {
    console.warn("[adret] tray init failed:", err.message);
    destroyTray();
  }
}
function destroyTray() {
  clearInterval(trayTip);
  try { tray?.destroy(); } catch {}
  tray = null;
}
function trayState() {
  const state = { now: Date.now(), timer: null, next: null, tasks: [], due: 0, pausedUntil: 0 };
  const read = (key, fn) => { try { state[key] = fn() ?? state[key]; } catch {} };
  read("timer", () => db.getActiveTimer());
  read("next", () => {
    const d = new Date(state.now), hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const c = (timetable.today()?.classes || []).filter((x) => x.start_time > hm && x.override_status !== "cancelled")
      .sort((a, b) => a.start_time.localeCompare(b.start_time))[0];
    return c && { title: c.subject, at: c.start_time, room: c.room };
  });
  read("tasks", () => db.tasksForToday().filter((t) => !t.completed && (t.kind || "task") === "task").slice(0, 5));
  read("due", () => notifier.inbox().items.filter((i) => i.due).length);
  read("saver", () => powerSaver.state().mode === "on");
  read("locked", () => lock.until());
  read("pausedUntil", () => notifier.getStatus().pausedUntil);
  return state;
}
function refreshTray() {
  try { tray?.setToolTip(trayMenu.tooltip(trayState())); } catch {}
}
function buildTrayMenu() {
  const goTo = (target) => { focusMainWindow(); if (target) emit("nav:goto", target); };
  // A refused start or stop has no window to explain itself in.
  const run = (work) => Promise.resolve().then(work)
    .then((r) => { if (r?.ok === false) throw Error(r.error || "That did not work."); })
    .catch((e) => notifier.fire({ title: "Timer unchanged", body: e.message, kind: "timer-tray" }));
  const begin = (value) => run(async () => {
    const r = await focusAssist.start(value, (p) => startTimerFromUI(null, p));
    emit("focus:changed"); refreshTray(); return r;
  });
  return Menu.buildFromTemplate(trayMenu.template(trayState(), {
    go: (route) => goTo(route && { route }),
    reminders: () => goTo({ reminders: true }),
    capture: () => { if (!showCaptureWindow()) goTo(); },
    start: (task, minutes) => begin({ title: task?.title || "Focus", outcome: task?.title || "Focus", task_id: task?.id ?? null, planned_minutes: minutes }),
    rest: (minutes) => begin({ mode: "rest", title: "Break", planned_minutes: minutes }),
    extend: (timer, minutes) => run(() => extendCurrentTimer(minutes, timer.started_at)),
    stop: (timer) => run(() => stopCurrentTimer(timer.started_at)),
    pause: (until) => notifier.pause(until),
    saver: () => powerSaver.toggle(),
    quit: () => { if (lock.until()) return; isQuitting = true; app.quit(); },
  }, (name) => {
    const img = nativeImage.createFromPath(path.join(__dirname, "assets", "menu", `${name}.png`));
    return img.isEmpty() ? undefined : img;
  }));
}

// Apply the "start with Windows" preference to the OS. Idempotent: safe
// to call on every boot to keep the registry/Login Items entry in sync.
function usesElectronDefaultRuntime() {
  const exe = path.basename(process.execPath || "").toLowerCase();
  return !!process.defaultApp || !app.isPackaged || exe === "electron.exe" || exe === "electron";
}

function quoteLoginArg(arg) {
  const value = String(arg || "");
  if (process.platform !== "win32") return value;
  if (!/\s/.test(value) || /^".*"$/.test(value)) return value;
  return `"${value.replace(/"/g, '\\"')}"`;
}

function loginLaunchArgs(minimised) {
  const args = [];
  // In development/unpackaged runs, Windows launches the Electron binary
  // directly. Electron needs the app folder as argv[1]; without it, the
  // bundled Electron sample screen appears at login.
  if (usesElectronDefaultRuntime()) {
    args.push(quoteLoginArg(app.getAppPath()));
  }
  if (minimised) args.push("--launched-at-login");
  return args;
}

function loginItemOptions(minimised) {
  return {
    path: process.execPath,
    args: loginLaunchArgs(minimised),
  };
}

function applyAutostartFromSettings() {
  // A copy with its own data folder must not change how the installed Adret starts.
  if (process.env.ADRET_DB_DIR) return;
  try {
    const want = db.getSetting("ui.autostart") === "1";
    const minimised = db.getSetting("ui.minimizeToTray") === "1";
    const loginItem = loginItemOptions(minimised);
    if (!db.getSetting("name.login")) { app.setLoginItemSettings({ name: moved.OLD_ID, openAtLogin: false, path: loginItem.path, args: loginItem.args }); db.setSetting("name.login", "1"); }
    // openAsHidden hides the window at login on macOS; on Windows we
    // approximate it by setting `--launched-at-login` and letting
    // createWindow check it.
    app.setLoginItemSettings({
      openAtLogin: want,
      openAsHidden: !!minimised,
      path: loginItem.path,
      args: loginItem.args,
      enabled: want,
    });
  } catch (err) {
    console.warn("[adret] applyAutostartFromSettings:", err.message);
  }
}

function startupStatusSnapshot() {
  const minimised = db.getSetting("ui.minimizeToTray") === "1";
  const autostart = db.getSetting("ui.autostart") === "1";
  const loginItem = loginItemOptions(minimised);
  const li = app.getLoginItemSettings(loginItem);
  const electronRuntime = usesElectronDefaultRuntime();
  const hasMismatchedStartupArgs =
    autostart && !!li.executableWillLaunchAtLogin && !li.openAtLogin;
  return {
    openAtLogin: !!li.openAtLogin,
    executableWillLaunchAtLogin: !!li.executableWillLaunchAtLogin,
    hasMismatchedStartupArgs,
    trayActive: !!tray,
    minimizeToTrayPref: minimised,
    autostartPref: autostart,
    launchMode: electronRuntime ? "electron-default" : "packaged",
    requiresAppPathArg: electronRuntime,
    expectedArgs: loginItem.args,
    appPath: app.getAppPath(),
    executable: loginItem.path,
  };
}

// Detect "launched at login" so we know whether to open the window
// hidden. Set by setLoginItemSettings({ args: ["--launched-at-login"] }).
if (process.argv.includes("--launched-at-login")) {
  launchedAtLogin = true;
}

if (hasSingleInstanceLock) {
app.whenReady().then(async () => {
  try {
    await db.init();
  } catch (err) {
    // Don't let a broken DB boot silently — the user needs to know why the
    // app won't open. We log and surface a dialog, then quit cleanly.
    console.error("[db] init failed:", err);
    try {
      const { dialog } = require("electron");
      dialog.showErrorBox(NAME + ": the database did not open", String(err?.stack || err));
    } catch {}
    app.exit(1);
    return;
  }
  // Existing class/goal seeds remain in db.init; the requested workspace plan
  // adds its own records once, without replacing those existing collections.
  try { workspace.initializePlan({ budget: "normal" }); }
  catch (e) { console.warn("[workspace] starter plan could not be initialized:", e.message); }
  try { db.prepareSetup(); } catch (e) { console.warn('[setup]', e.message); }
  if(!isolatedPreview) logAppOpen();
  createWindow();
  try { recall.init(emit); } catch (e) { console.error("[recall] init failed:", e); }
  // Folder lock (distraction block): resume an armed lock across restarts so a
  // "hold" lock survives a quit. Soft + reversible — only kills processes
  // launched from locked folders while goals are unmet.
  try { folderLock.init(emit); folderLock.setHooks({ escalate: flashFocusWindow }); folderLock.resume(); } catch (e) { console.error("[folderLock] init failed:", e); }
  // A focus block that was running when the app closed goes on being recorded.
  try { require("./services/recall-focus.cjs").carry(db); const running = db.getActiveTimer(); if (running) recordFocus(running); } catch (e) { console.warn("[recall] resume:", e.message); }
  try { if (db.getSetting("overlay.enabled") === "1") createOverlayWindow(); } catch (e) { console.error("[overlay] init failed:", e); }
  // Create the system-tray icon ONLY if the user opted in. We keep it
  // off by default so the app doesn't grow a tray icon nobody asked for.
  try {
    if (db.getSetting("ui.minimizeToTray") === "1") {
      createTray();
    }
  } catch {}
  // Sync the login-item entry with the saved preference.
  applyAutostartFromSettings();

  // Auto-resume activity tracker. Default = on: if the setting has never been
  // written, we still start it so "today's apps" isn't empty on first launch.
  // Only explicit "0" (user turned it off) suppresses the auto-start.
  try {
    const pref = db.getSetting("activity.tracking");
    if (pref !== "0") {
      activityTracker.start(emitTrackerEvent);
    }
  } catch (e) { console.warn("[tracker] autostart skipped:", e.message); }
  try {
    const az = db.activeZenSession?.();
    if (az) startZenMonitor();
  } catch (e) { console.warn("[zen] autoresume skipped:", e.message); }
  try {
    startRoutineMonitor();
    const power=require('electron').powerMonitor;
    power.on('suspend',()=>{if(!isolatedPreview)logRoutineEvent('desktop_suspend',{});});
    power.on('resume',()=>{if(!isolatedPreview)logRoutineEvent('desktop_resume',{});});
  } catch (e) { console.warn("[routine] monitor skipped:", e.message); }
  try {
    // Daily limits for games, feeds, videos and movies.
    if (!isolatedPreview) limitsWindow.start({
      notify: ({ title, body }) => notifier.fire({ title, body, kind: "limits" }),
      next: () => { const list = require("./services/workspace.cjs").list(); return list.projects?.find((p) => !p.done)?.title || list.tasks.find((t) => !t.completed)?.title || null; },
      // How far up the mountain the flag stands: today's focus against the daily goal.
      day: () => {
        const minutes = Math.round((focusAssist.history({ days: 1 }).totals.productive || 0) / 60), goal = Number(db.getSetting("home.focusGoal")) || 0;
        const time = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);
        return { share: Math.min(1, minutes / (goal || 180)), text: `${time(minutes)}${goal ? ` of ${time(goal)}` : ""} focused today` };
      },
      open: () => { mainWindow?.show(); mainWindow?.focus(); emit("nav:goto", { route: "today" }); },
      changed: () => emit("limits:changed"),
    });
  } catch (e) { console.warn("[limits] skipped:", e.message); }
  try {
    startPlannerMonitor();
  } catch (e) { console.warn("[planner] monitor skipped:", e.message); }
  try {
    startBriefMonitor();
  } catch (e) { console.warn("[brief] monitor skipped:", e.message); }
  // [sentinel] test feature
  try {
    sentinel.attach({ emit, notify: ({ title, body }) => notifier.fire({ title, body, kind: "sentinel" }) });
    sentinel.startRemoteWatch();
  } catch (e) { console.warn("[sentinel] skipped:", e.message); }

  // Cloud mobile-wellbeing auto-pull. If the desktop is paired and the user
  // enabled auto-sync, pull the phone's usage now and then every 15 minutes.
  try {
    startCloudWellbeingAutoSync();
    const wb = wellbeing.cloudConfigured();
    if (wb.auto && wb.paired) {
      wellbeing.pullFromCloud().catch((e) => console.warn("[wellbeing] cloud pull failed:", e.message));
    }
  } catch (e) { console.warn("[wellbeing] cloud autosync skipped:", e.message); }

  // Voice notes become seekable MP3 (and gently cleaned) in the background;
  // older WebM recordings are converted once.
  try { journalAudio.start(() => emit("journal:inbox", { count: 0 })); }
  catch (e) { console.warn("[journal-audio] skipped:", e.message); }

  // Journal entries written on the phone land in today's journal here.
  try {
    journalInbox.start((count) => {
      emit("journal:inbox", { count });
      notifier.fire({ title: "Journal", body: `${count} entr${count === 1 ? "y" : "ies"} added from your phone`, kind: "journal" });
    });
  } catch (e) { console.warn("[journal-inbox] skipped:", e.message); }

  // Focus sessions timed on the phone become focus-timer time here.
  try {
    require("./services/focus-inbox.cjs").start((count) => {
      notifier.fire({ title: "Focus logged", body: `${count} session${count === 1 ? "" : "s"} came in from your phone`, kind: "focus" });
    });
  } catch (e) { console.warn("[focus-inbox] skipped:", e.message); }

  if (!isolatedPreview) fitness.start({ emit, quiet: () => powerSaver.active() });

  // Contest times and your own ratings stay current whichever page is open.
  const keepFresh = () => {
    require("./services/contests.cjs").refresh().catch(() => {});
    try { if (cp.selfDue()) cp.fetchSelf().catch(() => {}); } catch (e) { console.warn("[cp] refresh:", e.message); }
    try { if (db.getSetting("cp.leetcode")) require("./services/lc-library.cjs").refresh().catch(() => {}); } catch (e) { console.warn("[leetcode] problems:", e.message); }
    try {
      for (const id of plugins.due()) pluginRun().sync(id).then((r) => {
        emit("plugins:changed", id);
        if (r?.newCourses) notifier.fire({ title: `New classes on ${plugins.find(id).name}`, body: `${r.courses} courses are in your schedule${r.label ? `, ${r.label.toLowerCase()}` : ""}`, kind: "schedule" });
        else if (r?.added) notifier.fire({ title: `New on ${plugins.find(id).name}`, body: `${r.added} assignment${r.added === 1 ? " is" : "s are"} in your tasks`, kind: "tasks" });
      }).catch(() => {});
    } catch (e) { console.warn("[plugins] refresh:", e.message); }
  };
  setTimeout(keepFresh, 15_000);
  // Every ten minutes, or once an hour while saving power.
  const unhurried = (work) => { let turn = 0; return () => { if (!powerSaver.active() || ++turn % 6 === 0) work(); }; };
  setInterval(unhurried(keepFresh), 10 * 60_000);

  // Publish the points snapshot so the phone shows the same level and badges.
  const pushProgress = async () => {
    const cfg = routine.getConfig();
    if (!cfg.apiBase || !cfg.deviceToken) return;
    await fetch(`${String(cfg.apiBase).replace(/\/+$/, "")}/progress`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.deviceToken}` },
      body: JSON.stringify(require("./services/points.cjs").snapshot()),
    }).catch(() => {});
  };
  setTimeout(pushProgress, 20_000);
  setInterval(unhurried(pushProgress), 10 * 60_000);

  // A change made on the phone over Wi-Fi reaches the cloud copy soon after, once.
  let pushSoon = null;
  try {
    lanHub.start({
      onChange: () => {
        emit("lanHub:changed", lanHub.status()); emit("quick:changed"); emit("focus:changed");
        clearTimeout(pushSoon);
        pushSoon = setTimeout(() => { if (routine.getConfig?.().syncEnabled) routine.syncNow().catch(() => {}); }, 8_000);
      },
      onFocusStop: () => emergencyStopFocus("emergency-remote"),
      shieldSave: (input) => { const r = saveShield(input); emit("focus:changed"); return r; },
      limitsChanged: () => emit("limits:changed"),
      shieldApps: () => shieldApps(),
      onJournalEdit: (date) => { emit("journal:inbox", { count: 1 }); scheduleDaySummary(date); },
      focus: {
        start: async (input) => { const r = await focusAssist.start(input, (p) => startTimerFromUI(null, p)); emit("focus:changed"); return r; },
        extend: (minutes, at) => extendCurrentTimer(minutes, at),
        stop: (at) => { const r = stopCurrentTimer(at); emit("focus:changed"); return r; },
      },
      onJournal: (count) => {
        emit("journal:inbox", { count });
        notifier.fire({ title: "Journal", body: "Entry added from your phone (Wi-Fi)", kind: "journal" });
      },
    });
  } catch (e) { console.warn("[lan-hub] skipped:", e.message); }

  try { startObsidianScheduler(); } catch (e) { console.warn("[obsidian] scheduler skipped:", e.message); }

  // Global Ctrl/Cmd+Shift+N — pop the quick-capture modal in the renderer
  // even when Adret is in the background. We don't bind plain Ctrl+N so we
  // don't fight common browser/OS shortcuts.
  try {
    const accelerators = ["CommandOrControl+Shift+N", "Alt+Shift+N"];
    for (const acc of accelerators) {
      globalShortcut.register(acc, () => {
        // Default: a small popup over whatever you're doing; the main window stays put.
        // capture.popup = "0" restores the old behaviour (raise Adret + in-app modal).
        if (db.getSetting("capture.popup") !== "0" && showCaptureWindow()) return;
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
          emit("quick-capture:open", { source: acc });
        }
      });
    }
  } catch (e) { console.warn("[shortcuts] register failed:", e.message); }
  try { lens.applyModule(); } catch (e) { console.warn("[lens] skipped:", e.message); }
  // Pre-create the capture popup hidden so the shortcut opens it instantly.
  setTimeout(() => {
    try { if (db.getSetting("capture.popup") !== "0") createCaptureWindow(); } catch { /* lazy fallback */ }
  }, 5000);

  // Boot the in-app notification scheduler. Polls every 10s for class
  // start-of-period, task deadlines, and live-timer expiry; respects the
  // `notifications.enabled` setting (defaults ON).
  try {
    const notifier = require("./services/notifier.cjs");
    notifier.attach(Notification,require('./services/desktop-alert.cjs').popup);
    require('./services/windows-toasts.cjs').watch();
    require('electron').powerMonitor.on('resume',()=>setTimeout(notifier.tick,1000).unref());
    notifier.watchScreen(() => foregroundProbe.isFullscreen());
    notifier.watchTimer(() => !!overlayShown?.showing() || !!mainWindow?.isFocused?.());
    notifier.onClick(({ kind, payload, action }) => {
      if (kind === "timer-expired" && action) { if (action !== "dismiss") afterTimer(action, payload?.timer).catch((e) => console.warn("[timer] next block:", e.message)); return; }
      if (kind === "timer-guard" && action) { if (action === "mine") zenIsMine(payload); return; }
      // An answer on the card is handled where the user is. Adret only opens when asked to.
      if (kind === "accountability" && action) { answerCheck({ id: payload?.eventId, action }).catch((e) => notifier.fire({ kind: "accountability", title: "That did not work", body: e.message, payload: {} })); return; }
      if (kind === "health" && action) { if (action !== "dismiss") healthBreak(action, payload?.minutes).catch((e) => console.warn("[health]", e.message)); return; }
      if (kind === "schedule" && action) { if (action === "start") startBlock(payload).catch((e) => console.warn("[block]", e.message)); return; }
      if (kind === "obsidian-weekly" && payload?.uri) { shell.openExternal(payload.uri); return; }
      if (kind === "contest" && payload?.url) { links.open(payload.url).catch(() => {}); return; }
      // Bring the main window forward on the page the alert is about.
      try {
        focusMainWindow();
        if (payload?.reminders) {
          emit("nav:goto", { reminders: true, kind: payload.kind, id: payload.id });
        } else if (kind === "deadline" && payload?.taskId) {
          emit("nav:goto", { route: "tasks", taskId: payload.taskId });
        } else if (kind === "evening" && payload?.recap) {
          emit("nav:goto", { route: "progress", recap: payload.recap });
        } else if (kind === "accountability") {
          const current = accountability.state(new Date(), true).pending;
          if (current && current.id === payload?.eventId) emit("accountability:prompt", { ...current, actions: checkActions.list(current), fromNotification: true });
          else emit("nav:goto", { route: "focus-accountability" });
        } else {
          const route = notifier.routeFor(kind);
          if (route) emit("nav:goto", { route });
          if (kind === "brief") emit("brief:open", payload || {});
        }
      } catch { /* ignore */ }
    });
    notifier.start();
    startAccountability();
  } catch (e) { console.warn("[notifier] startup skipped:", e.message); }

  // Know this PC's graphics card and memory before a model is picked.
  require("./services/ai-setup.cjs").hardware().catch((e) => console.warn("[ai] hardware:", e.message));

  // Auto-launch Ollama only when the user explicitly opts in. Starting a
  // third-party daemon on every Adret launch is expensive and surprising.
  try {
    const autoStartSetting = db.getSetting("ollama.autoStart");
    const autoStart = autoStartSetting === "true" || autoStartSetting === "1";
    if (autoStart) {
      // Fire-and-forget: don't block the UI if Ollama takes a few seconds.
      ollama.ensureRunning({ timeoutMs: 15000 })
        .then((r) => console.log("[ollama] ensureRunning:", r.ok ? (r.already ? "already up" : "launched") : `failed: ${r.error}`))
        .catch((e) => console.warn("[ollama] ensureRunning threw:", e.message));
    }
  } catch (e) { console.warn("[ollama] autostart skipped:", e.message); }

  powerSaver.start({ power: require("electron").powerMonitor, fullscreen: foregroundProbe.isFullscreen, changed: (state) => emit("power:changed", state) });

  // Load the chat model once, briefly, so its file is in memory and the first question
  // does not wait for the disk. Skipped while saving power and when another model is in use.
  setTimeout(()=>{
    try{require('./services/workspace-reflection.cjs').warm({keep:'45s'});}catch{/* optional */}
  },40000).unref();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((err) => {
  console.error("[adret] whenReady failed:", err);
  app.exit(1);
});
}

app.on("will-quit", () => {
  logAppCloseOnce("will-quit");
  try { sentinel.shutdown(); } catch { /* [sentinel] */ }
  try { lens.shutdown(); } catch { /* ignore */ }
  try { limitsWindow.shutdown(); } catch { /* ignore */ }
  try { foregroundProbe.shutdown(); } catch { /* ignore */ }
  try { globalShortcut.unregisterAll(); } catch { /* ignore */ }
  if (routinePoll) {
    clearInterval(routinePoll);
    routinePoll = null;
  }
});

app.on("window-all-closed", () => {
  // Keep the app alive when the tray is up — closing every window is
  // equivalent to "minimise to tray" in tray mode. macOS already keeps
  // the app running by convention; on Windows + Linux we now do too
  // when the user has opted into the tray.
  if (process.platform === "darwin") return;
  if (tray) return;
  app.quit();
});
app.on("before-quit", (event) => {
  // Shutting Windows down does not come through here.
  if (!isolatedPreview && hasSingleInstanceLock && lock.until()) { event.preventDefault(); isQuitting = false; mainWindow?.hide(); return; }
  if (hasSingleInstanceLock && !isolatedPreview) logAppCloseOnce("before-quit");
  isQuitting = true;
});

// Helpers to push progress events to the renderer.
function emit(channel, payload) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  } catch {}
  // Mirror to the focus overlay HUD so it reacts to timer/zen updates too.
  try {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send(channel, payload);
    }
  } catch {}
}

function emitTrackerEvent(channel, payload) {
  emit(channel, payload);
  if (channel !== "activity:nudge") return;
  try {
    notifier.fire({
      title: payload?.category === "distraction" ? `Still on ${payload?.app || "this"}?` : "Time for a short break",
      body: payload?.message || `You have been in ${payload?.app || "one app"} for a while.`,
      kind: "activity-nudge",
      payload,
    });
  } catch { /* desktop notification is best-effort */ }
}

// ── Focus overlay HUD ────────────────────────────────────────────────────────
// A small, transparent, always-on-top, click-through window that shows the
// current task timer (and today's per-task time on hover). Renders the React
// app's <Overlay> route (index.html#overlay). Off by default; toggled in
// Settings. Position is corner-anchored and remembered.
// Room for the largest size, opened. The unused part is transparent and lets clicks through.
const OVERLAY_W = 310;
const OVERLAY_H = 330;
function overlayPosition() {
  const { screen } = require("electron");
  // A screen that has been unplugged falls back to the main one.
  const chosen = db.getSetting("overlay.display");
  const wa = (screen.getAllDisplays().find((s) => String(s.id) === chosen) || screen.getPrimaryDisplay()).workArea;
  const m = 14;
  // Top positions sit below the caption-button strip (~40px) so the pill never
  // covers maximised windows' minimise/close buttons.
  const topClear = 46;
  const pos = db.getSetting("overlay.position") || "top-right";
  const right = wa.x + wa.width - OVERLAY_W - m;
  const left = wa.x + m;
  const center = wa.x + Math.round((wa.width - OVERLAY_W) / 2);
  const top = wa.y + topClear;
  const bottom = wa.y + wa.height - OVERLAY_H - m;
  switch (pos) {
    case "top-left": return { x: left, y: top };
    case "top-center": return { x: center, y: wa.y + m };
    case "bottom-left": return { x: left, y: bottom };
    case "bottom-center": return { x: center, y: bottom };
    case "bottom-right": return { x: right, y: bottom };
    default: return { x: right, y: top }; // top-right
  }
}
function placeOverlay() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const { x, y } = overlayPosition();
  // Set the size too: Windows rescales it when the screens use different zoom levels.
  overlayWindow.setBounds({ x, y, width: OVERLAY_W, height: OVERLAY_H });
}
let watchingScreens = false;
let overlayHover = null;
let overlayShown = null;
function createOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) return overlayWindow;
  if (!watchingScreens) {
    watchingScreens = true;
    const { screen } = require("electron");
    for (const change of ["display-added", "display-removed", "display-metrics-changed"]) screen.on(change, placeOverlay);
  }
  const { x, y } = overlayPosition();
  overlayWindow = new BrowserWindow({
    width: OVERLAY_W, height: OVERLAY_H, x, y, show: false,
    frame: false, transparent: true, resizable: false, movable: false,
    skipTaskbar: true, alwaysOnTop: true, focusable: false, hasShadow: false,
    fullscreenable: false, maximizable: false, minimizable: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
    },
  });
  overlayWindow.setAlwaysOnTop(true, "screen-saver");
  overlayWindow.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });
  // Click-through: pointer events pass to apps behind. The renderer flips this
  // off while the cursor is over the HUD (so hover/clicks work), back on after.
  // No `forward` here: it watches every mouse move in Windows, which slows games.
  overlayWindow.setIgnoreMouseEvents(true);
  links.keepHome(overlayWindow.webContents);
  if (isDev) overlayWindow.loadURL("http://localhost:5173#overlay");
  else overlayWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"), { hash: "overlay" });
  overlayShown=require('./services/overlay-visibility.cjs').watchOverlay(overlayWindow,{app,BrowserWindow,foregroundProbe,db,main:()=>mainWindow});
  overlayHover=require('./services/overlay-hover.cjs').watchHover(overlayWindow,{screen:require('electron').screen});
  overlayWindow.once('closed',()=>{overlayWindow=null;overlayHover=null;overlayShown=null;});
  return overlayWindow;
}
// ── Quick bar popup ─────────────────────────────────────────────────────────
// Search, ask and add from anywhere. Spotlight-style: top-centre of the display under the mouse, hides on Esc,
// on save or when it loses focus. Renders index.html#capture.
const CAPTURE_W = 720;
const CAPTURE_H = 644; // room for results and answers; the transparent rest closes the popup when clicked
function createCaptureWindow() {
  if (captureWindow && !captureWindow.isDestroyed()) return captureWindow;
  captureWindow = new BrowserWindow({
    width: CAPTURE_W, height: CAPTURE_H, show: false,
    frame: false, transparent: true, resizable: false, movable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
    fullscreenable: false, maximizable: false, minimizable: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
    },
  });
  captureWindow.setAlwaysOnTop(true, "pop-up-menu");
  captureWindow.on("blur", () => { try { captureWindow?.hide(); } catch {} });
  captureWindow.on("closed", () => { captureWindow = null; });
  links.keepHome(captureWindow.webContents);
  if (isDev) captureWindow.loadURL("http://localhost:5173#capture");
  else captureWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"), { hash: "capture" });
  return captureWindow;
}
function showCaptureWindow(open = {}) {
  try {
    const win = createCaptureWindow();
    const { screen } = require("electron");
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    win.setBounds({
      x: Math.round(wa.x + (wa.width - CAPTURE_W) / 2),
      y: Math.round(wa.y + wa.height * 0.16),
      width: CAPTURE_W, height: CAPTURE_H,
    });
    const send = () => { try { win.webContents.send("capture:open", open); } catch {} };
    if (win.webContents.isLoading()) win.webContents.once("did-finish-load", send); else send();
    win.show();
    win.focus();
    // Windows can hand over the window without its page, and then typing goes nowhere.
    win.webContents.focus();
    return true;
  } catch (e) {
    console.warn("[capture] popup failed, falling back to main window:", e.message);
    return false;
  }
}
ipcMain.handle("capture:hide", () => {
  try { if (captureWindow && !captureWindow.isDestroyed()) captureWindow.hide(); } catch {}
  return { ok: true };
});
ipcMain.handle("capture:show", () => ({ ok: showCaptureWindow() }));

// The quick bar works the same in the popup and inside Adret.
ipcMain.handle("quick:find", (_e, text) => require("./services/quick-search.cjs").find(text));
// The text is read again here, so a window can only ask for what the user typed.
ipcMain.handle("quick:apply", async (e, input) => {
  const actions = require("./services/assistant-actions.cjs");
  const draft = actions.propose(String(input?.text || ""));
  if (!draft) return { ok: false, error: "Write what to add." };
  try {
    const receipt = await actions.apply(draft, { ...draft, checkin: input?.checkin }, (p) => startTimerFromUI(e, p));
    emit("focus:changed");
    emit("quick:changed");
    return { ok: true, ...receipt };
  } catch (err) {
    return { ok: false, error: draft.kind === "reminder" && !draft.starts ? "Add a time, for example at 6pm." : err.message };
  }
});
// Changes to saved tasks. The window sends back the exact list it showed.
const changed = (r) => { if (r?.ok) { emit("focus:changed"); emit("quick:changed"); } return r; };
const attempt = async (fn) => { try { return await fn(); } catch (err) { return { ok: false, error: err.message }; } };
ipcMain.handle("quick:edit", (_e, input) => attempt(() => changed(require("./services/task-edit.cjs").apply(input))));
ipcMain.handle("quick:undo", () => attempt(() => changed(require("./services/task-edit.cjs").undoLast())));
ipcMain.handle("quick:rearrange", (_e, text) => attempt(() => require("./services/task-guide.cjs").rearrange(String(text || ""))));
ipcMain.handle("quick:steps", (_e, input) => attempt(() => require("./services/task-guide.cjs").steps(input)));
ipcMain.handle("quick:save-steps", (_e, input) => attempt(() => changed(require("./services/task-guide.cjs").saveSteps(input))));
ipcMain.handle("suggest:list", () => { try { return require("./services/suggest.cjs").list(); } catch (e) { console.warn("[suggest]", e.message); return []; } });
ipcMain.handle("suggest:hide", (_e, id) => require("./services/suggest.cjs").hide(String(id || "").slice(0, 300)));
ipcMain.handle("tasks:lists", () => db.taskLists());
ipcMain.handle("tasks:save-lists", (_e, lists) => attempt(() => ({ ok: true, lists: db.saveTaskLists(lists) })));
ipcMain.handle("tasks:typical", (_e, category) => require("./services/suggest.cjs").typical(category));
ipcMain.handle("quick:changed", () => { emit("focus:changed"); emit("quick:changed"); return { ok: true }; });
// Bring Adret forward on one item: { route } or { open: { kind, id, title } }.
ipcMain.handle("quick:open", (_e, target) => {
  try { if (captureWindow && !captureWindow.isDestroyed()) captureWindow.hide(); } catch {}
  focusMainWindow();
  const page = mainWindow?.webContents;
  if (!page) return { ok: false };
  if (page.isLoading()) page.once("did-finish-load", () => setTimeout(() => emit("nav:goto", target), 600));
  else emit("nav:goto", target);
  return { ok: true };
});

function destroyOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.close();
  overlayWindow = null;
}
ipcMain.handle("overlay:enabled", () => db.getSetting("overlay.enabled") === "1");
ipcMain.handle("overlay:toggle", (_e, on) => {
  db.setSetting("overlay.enabled", on ? "1" : "0");
  if (on) createOverlayWindow(); else destroyOverlayWindow();
  return { ok: true, enabled: !!on };
});
ipcMain.handle("overlay:setPosition", (_e, pos) => {
  db.setSetting("overlay.position", pos || "top-right");
  placeOverlay();
  if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.webContents.send("overlay:position", pos || "top-right");
  return { ok: true, position: pos };
});
ipcMain.handle("overlay:screens", () => {
  const { screen } = require("electron");
  const main = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((s, i) => ({
    id: String(s.id), main: s.id === main,
    name: (s.label || `Screen ${i + 1}`) + (s.id === main ? " (main)" : ""),
  }));
});
// Where the pill sits inside its window, so the main process can tell when the mouse is on it.
ipcMain.handle("overlay:wanted", (_e, on) => { overlayShown?.want(on); return { ok: true }; });
ipcMain.handle("overlay:shape", (_e, rect) => { overlayHover?.setShape(rect); return { ok: true }; });
// Renderer hover → make the HUD solid/interactive (false) or click-through (true).
// `follow` reports mouse moves while clicks pass through; only wanted while the mouse is on the pill.
ipcMain.handle("overlay:setIgnore", (_e, ignore, follow) => {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setIgnoreMouseEvents(!!ignore, { forward: !!ignore && !!follow });
  }
  return { ok: true };
});
// Per-task focus time today, from timer-logged activity. Drives the HUD's
// "how long on LeetCode vs prompts" breakdown.
ipcMain.handle("overlay:taskTimes", (_e, isoDate) => {
  const day = isoDate || today();
  try {
    return db._db().prepare(
      `SELECT app AS task, SUM(minutes) AS minutes
         FROM activity_sessions
        WHERE date = ? AND source = 'timer'
        GROUP BY app ORDER BY minutes DESC LIMIT 8`,
    ).all(day);
  } catch { return []; }
});

function uptimeMs() {
  const opened = Date.parse(appOpenedAt);
  return Number.isFinite(opened) ? Date.now() - opened : null;
}

function appSessionPayload(extra = {}) {
  return {
    appSessionId,
    appOpenAt: appOpenedAt,
    pid: process.pid,
    launchedAtLogin,
    packaged: app.isPackaged,
    uptimeMs: uptimeMs(),
    ...extra,
  };
}

function logRoutineEvent(kind, payload = {}) {
  try {
    return routine.logEvent(kind, payload || {});
  } catch (err) {
    console.warn(`[routine] ${kind} log skipped:`, err.message);
    return null;
  }
}

function logAppOpen() {
  logRoutineEvent("app_open", {
    ...appSessionPayload({
      openedAt: appOpenedAt,
    }),
  });
}

function logAppCloseOnce(source, extra = {}) {
  if (appCloseLogged || !hasSingleInstanceLock || isolatedPreview) return null;
  appCloseLogged = true;
  const closeAt = new Date().toISOString();
  return logRoutineEvent("app_close", {
    ...appSessionPayload({
      source,
      closeAt,
      ...extra,
    }),
  });
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function startRoutineMonitor() {
  if (routinePoll) return;
  const tick = async () => {
    try {
      const cloud = wellbeing.cloudConfigured?.();
      if (cloud?.paired && Date.now() - routineCloudPullAt > 120_000) {
        routineCloudPullAt = Date.now();
        const pulled = await wellbeing.pullFromCloud?.().catch(() => null);
        if (pulled?.ok && pulled.daysWritten > 0) {
          emit("activity:refresh", { source: "routine-pull", days: pulled.daysWritten });
        }
      }
      // Weekly-pace check: once a day after 18:00, if a weekly work-hours
      // target is set and the week is >30 min behind pace, say so — while
      // there's still evening left to close the gap.
      try {
        const d = new Date();
        if (d.getHours() >= 18) {
          const key = `activity.paceNudged.${d.toLocaleDateString("en-CA")}`;
          if (db.getSetting(key) !== "1") {
            const week = db.weekWorkSummary?.();
            if (week?.targetMin && week.behindMin > 30) {
              db.setSetting(key, "1");
              notifier.fire({
                title: "Behind on the week",
                body: `${Math.round(week.behindMin / 6) / 10}h short of ${week.targetHours}h. One block tonight helps.`,
                kind: "work-pace",
                payload: week,
              });
            } else if (week?.targetMin) {
              // On pace — mark done silently so we don't recheck all evening.
              db.setSetting(key, "1");
            }
          }
        }
      } catch { /* pace nudge is best-effort */ }
    } catch (err) {
      console.warn("[routine] nudge:", err.message);
    }
  };
  routinePoll = setInterval(tick, 60_000);
  setTimeout(tick, 6_000);
}

// ───────────────────────────────────────────────────────────────────────────
// Planner agent — the always-on "think + act" loop. Each tick asks planner.cjs
// (which applies its own enabled/throttle/confidence guardrails) whether to
// intervene. A proposal is emitted to the renderer (actionable toast) and, when
// auto-eligible, the focus block is armed immediately with a one-tap Undo.
// Actions are reversible-only (arm a Zen/timer) — the agent never edits data.
// ───────────────────────────────────────────────────────────────────────────
function armFocusFromPlanner(action) {
  // Returns an undoId identifying what we armed, or null.
  try {
    if(db.getActiveTimer()||db.activeZenSession?.())return null;
    if (action.type === "zen") {
      const session = db.startZenSession({
        title: action.title, mode: "relaxed",
        planned_minutes: action.minutes, note: "Started by the planner",
      });
      const timerRow = db.startTimer({
        kind: "study", category: "productive", title: session.title,
        description: "Planner Zen", planned_minutes: session.planned_minutes,
      });
      broadcastTimer(timerRow);
      startZenMonitor();
      broadcastZen(session, { timer: timerRow });
      routine.pushFocus?.({
        active: true, title: session.title, mode: session.mode,
        intensity: session.mode, endsAt: session.ends_at,
      }).catch?.(() => {});
      return { undoId: `zen-${session.id}`, kind: "zen", zenId: session.id };
    }
    if (action.type === "timer") {
      const row = db.startTimer({
        kind: "study", category: "productive", title: action.title,
        description: "Planner timer", planned_minutes: action.minutes,
      });
      broadcastTimer(row);
      return { undoId: `timer-${row.id || Date.now()}`, kind: "timer" };
    }
  } catch (e) {
    console.warn("[planner] arm failed:", e.message);
  }
  return null;
}

function undoPlannerArm() {
  try {
    if (!plannerLastArmed) return false;
    if (plannerLastArmed.kind === "zen") {
      db.stopZenSession?.("planner-undo");
      db.clearTimer?.();
      broadcastZen(null);
      broadcastTimer(null);
      routine.pushFocus?.({ active: false }).catch?.(() => {});
    } else if (plannerLastArmed.kind === "timer") {
      db.clearTimer?.();
      broadcastTimer(null);
    }
    plannerLastArmed = null;
    return true;
  } catch (e) {
    console.warn("[planner] undo failed:", e.message);
    return false;
  }
}

function startPlannerMonitor() {
  if (plannerPoll) return;
  const tick = async () => {
    try {
      if(accountability.active().length||new Date(db.getSetting('accountability.snoozeUntil')||0)>new Date())return;
      const proposal = await planner.decide();
      if (!proposal) return;
      // Auto-act on high-confidence, reversible proposals (user opted in).
      if (proposal.autoEligible && proposal.action?.type !== "none") {
        const armed = armFocusFromPlanner(proposal.action);
        if (armed) {
          plannerLastArmed = armed;
          emit("planner:propose", {
            ...proposal, autoArmed: true, undoId: armed.undoId,
          });
          try {
            notifier.fire({
              title: "Your plan was moved",
              body: proposal.message,
              kind: "planner-auto",
              payload: { undoId: armed.undoId },
            });
          } catch { /* notifier optional */ }
          return;
        }
      }
      // Otherwise: surface an actionable proposal for Accept/Decline/Snooze.
      emit("planner:propose", { ...proposal, autoArmed: false });
      try {
        notifier.fire({
          title: "Plan idea",
          body: proposal.message,
          kind: "planner-nudge",
          payload: { id: proposal.id },
        });
      } catch { /* notifier optional */ }
    } catch (err) {
      console.warn("[planner] tick:", err.message);
    }
  };
  plannerPoll = setInterval(tick, 60_000);
  setTimeout(tick, 20_000);   // first look ~20s after boot, not instantly
}

// --- Daily limits ---
const limits = require("./services/limits.cjs");
const limitsWindow = require("./services/limits-window.cjs");
ipcMain.handle("limits:state", () => limits.state());
ipcMain.handle("limits:save", (_e, input) => lock.refuse() || limits.save(input));

// --- Answer Lens (optional module) ---
const lens = require("./services/lens.cjs");
lens.register({ emit });

// --- [sentinel] test feature: Indian-speech capture -------------------------
const sentinel = require("./services/sentinel.cjs");
ipcMain.handle("sentinel:status", () => sentinel.status());
ipcMain.handle("sentinel:start", (_e, opts) => sentinel.start({ ...(opts || {}), source: "desktop" }));
ipcMain.handle("sentinel:stop", () => sentinel.stop("desktop"));
ipcMain.handle("sentinel:setConfig", (_e, patch) => sentinel.setConfig(patch || {}));
ipcMain.handle("sentinel:recent", (_e, opts) => sentinel.recent(opts || {}));
ipcMain.handle("sentinel:audio", (_e, file) => sentinel.readAudio(file));
ipcMain.handle("sentinel:testRemote", () => sentinel.testRemote());
ipcMain.handle("sentinel:openFolder", (_e, file) => {
  const dir = sentinel.config().dir;
  if (file) shell.showItemInFolder(file); else shell.openPath(dir);
  return { ok: true };
});
ipcMain.handle("sentinel:pickFolder", async () => {
  const r = await dialog.showOpenDialog(mainWindow, { title: "Where should Sentinel save clips?", properties: ["openDirectory", "createDirectory"] });
  if (r.canceled || !r.filePaths?.[0]) return { canceled: true };
  return { ok: true, config: sentinel.setConfig({ dir: r.filePaths[0] }) };
});

// --- morning brief / night recap ---------------------------------------------
const briefing = require("./services/briefing.cjs");
ipcMain.handle("brief:get", async (_e, { kind = "morning", force = false } = {}) => {
  try {
    const r = await briefing.build(kind === "evening" ? "evening" : "morning", { force: !!force });
    emit("brief:ready", { kind: r.kind });
    return r;
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("brief:weather", (_e, opts) => briefing.weather(opts || {}));
ipcMain.handle("brief:setCity", async (_e, name) => {
  try { return await briefing.setCity(name); } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("brief:location", () => briefing.location());
// Once a day each: a morning brief notification and a night
// recap, at the hours chosen under Notifications. Built locally, cached.
let briefPoll = null;
function startBriefMonitor() {
  if (briefPoll) return;
  const tick = async () => {
    if (!notifier.briefing()) return;
    const now = new Date();
    const day = today();
    const mins = now.getHours() * 60 + now.getMinutes();
    const { morningHour, eveningHour } = notifier.getStatus();
    let kind = null;
    if (mins >= morningHour * 60 && mins < Math.max(12, morningHour + 2) * 60 && db.getSetting("brief.notified.morning") !== day) kind = "morning";
    else if (mins >= eveningHour * 60 && !require("./services/nightly.cjs").enabled() && db.getSetting("brief.notified.evening") !== day) kind = "evening";
    if (!kind) return;
    db.setSetting(`brief.notified.${kind}`, day);
    const r = await briefing.build(kind).catch(() => null);
    if (!r?.ok) return;
    emit("brief:ready", { kind });
    const w = r.weather?.ok ? (kind === "morning"
      ? `${r.weather.now.temp}°C, ${r.weather.today.label.toLowerCase()}. `
      : `Tomorrow ${r.weather.tomorrow.max}°C. `) : "";
    notifier.fire({
      title: r.headline || (kind === "morning" ? "Your day" : "How today went"),
      body: `${w}${r.oneThing ? (kind === "morning" ? "First: " : "Tomorrow: ") + r.oneThing : r.text.slice(0, 120)}`,
      kind: "brief",
      payload: { kind },
    });
  };
  setTimeout(() => tick().catch(() => {}), 30_000);
  briefPoll = setInterval(() => tick().catch(() => {}), 5 * 60_000);
}

ipcMain.handle("planner:proposeDay", async (_e, opts) => {
  try { return await planner.proposeDay(opts || {}); }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("planner:status", () => {
  try { return planner.status(); } catch (e) { return { error: e.message }; }
});
ipcMain.handle("planner:accept", (_e, proposal) => {
  // The renderer arms the Zen/timer itself via api.zen/timer.start; here we
  // just record the response so the throttle holds.
  try { planner.noteResponse(); } catch {}
  return { ok: true };
});
ipcMain.handle("planner:decline", () => {
  try { planner.noteResponse(); } catch {}
  return { ok: true };
});
ipcMain.handle("planner:undo", () => ({ ok: undoPlannerArm() }));
ipcMain.handle("planner:setEnabled", (_e, on) => {
  try { db.setSetting("planner.enabled", on ? "1" : "0"); } catch {}
  return { ok: true, enabled: !!on };
});
// Generic notification bridge for the agent (was main-process-only before).
ipcMain.handle("agent:notify", (_e, { title, body, kind, payload } = {}) => {
  try { notifier.fire({ title, body, kind: kind || "agent", payload }); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message }; }
});

// ── Notes (second brain) ─────────────────────────────────────────────────────
ipcMain.handle("notes:list", (_e, opts) => { try { return notes.list(opts || {}); } catch { return []; } });
ipcMain.handle("notes:get", (_e, id) => { try { return notes.get(id); } catch { return null; } });
ipcMain.handle("notes:create", (_e, p) => { try { return notes.create(p || {}); } catch (e) { return { error: e.message }; } });
ipcMain.handle("notes:update", (_e, { id, patch }) => { try { return notes.update(id, patch || {}); } catch (e) { return { error: e.message }; } });
ipcMain.handle("notes:delete", (_e, id) => { try { return notes.remove(id); } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle("notes:search", async (_e, { query, limit }) => { try { return await notes.search(query, { limit }); } catch { return []; } });
const noteLists = (run) => async (_e, input) => { try { return await run(require("./services/note-lists.cjs"), input); } catch (e) { return { error: e.message }; } };
ipcMain.handle("notes:lists", noteLists((l) => l.overview()));
ipcMain.handle("notes:list-show", noteLists((l, input) => l.show(input)));
ipcMain.handle("notes:list-edit", noteLists((l, input) => l.edit(input)));
ipcMain.handle("notes:list-undo", noteLists((l) => l.undo()));
ipcMain.handle("notes:list-new", noteLists((l, title) => l.create(title)));
ipcMain.handle("notes:tags", () => { try { return notes.tags(); } catch { return []; } });
ipcMain.handle("notes:reindex", async () => { try { return await notes.reindex(); } catch (e) { return { ok: false, error: e.message }; } });
ipcMain.handle("notes:vaultStatus", () => { try { return notes.vaultStatus(); } catch { return { enabled: false }; } });
ipcMain.handle("notes:pickVault", async () => {
  try {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: "Pick your Obsidian vault folder",
      properties: ["openDirectory"],
    });
    if (r.canceled || !r.filePaths?.[0]) return notes.vaultStatus();
    db.setSetting("notes.vaultPath", r.filePaths[0]);
    return notes.vaultStatus();
  } catch (e) { return { enabled: false, error: e.message }; }
});
ipcMain.handle("notes:clearVault", () => { try { db.setSetting("notes.vaultPath", ""); } catch {} return notes.vaultStatus(); });
// Help with the notes themselves: questions across the vault, or one note summarised, quizzed or checked.
const notesAsk = require("./services/notes-ask.cjs");
const NOTES_MODEL = { numCtx: 8192, think: false, keepAlive: "15m", localOnly: true };
let notesStream = null;
ipcMain.handle("notes:ask", async (event, { request, question, noteId, task } = {}) => {
  notesStream?.abort();
  const mine = (notesStream = new AbortController());
  try {
    const note = noteId ? notes.get(noteId) : null;
    if (noteId && !note) throw new Error("This note was moved or deleted.");
    const p = task ? notesAsk.taskPrompt(task, note) : notesAsk.askPrompt(String(question || "").slice(0, 1000), notes.list({ limit: 2000 }), note);
    const model = await ollama.onDeviceModel();
    if (!model) throw new Error("Start Ollama to use AI on your notes.");
    const r = await ollama.chatStream({ ...NOTES_MODEL, model, system: p.system, messages: [{ role: "user", content: p.user }], temperature: 0.2, signal: mine.signal,
      onDelta: (text) => { if (!event.sender.isDestroyed()) event.sender.send("notes:text", { request, text }); } });
    if (r.aborted || mine.signal.aborted) return { ok: true, stopped: true };
    if (!r.ok) throw new Error(/fetch failed|ECONN/i.test(r.error) ? "Start Ollama to use AI on your notes." : r.error);
    return { ok: true, text: r.content, heading: p.heading, sources: task || noteId ? [] : notesAsk.cited(r.content, p.sources) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("notes:askStop", () => { notesStream?.abort(); });
ipcMain.handle("notes:warm", async () => ollama.warm(await ollama.onDeviceModel().catch(() => null), NOTES_MODEL));
ipcMain.handle("notes:append", (_e, { id, text } = {}) => {
  try { const n = require("./services/notes-vault.cjs").append(id, text); return n ? { ok: true, note: n } : { ok: false, error: "This note was moved or deleted." }; }
  catch (e) { return { ok: false, error: e.message }; }
});
// --- Obsidian daily notes + reviews (services/obsidian-daily.cjs) ---
async function obsidianCall(fn) {
  try { return await fn(); } catch (e) { return { ok: false, error: e.message }; }
}
ipcMain.handle("obsidian:status", () => obsidianCall(() => obsidianDaily.status()));
ipcMain.handle("obsidian:setSettings", (_e, patch) => obsidianCall(() => obsidianDaily.setSettings(patch || {})));
ipcMain.handle("obsidian:setVault", (_e, p) => obsidianCall(() => obsidianDaily.setVault(p || "")));
ipcMain.handle("obsidian:useDetectedVault", () => obsidianCall(() => {
  const v = obsidianDaily.detectVault();
  if (!v) return { ok: false, error: "Obsidian has no vault open. Open your vault in Obsidian once, or pick the folder." };
  return obsidianDaily.setVault(v);
}));
ipcMain.handle("obsidian:pickVault", () => obsidianCall(async () => {
  const r = await dialog.showOpenDialog(mainWindow, { title: "Pick your Obsidian vault folder", properties: ["openDirectory"] });
  if (r.canceled || !r.filePaths?.[0]) return obsidianDaily.status();
  return obsidianDaily.setVault(r.filePaths[0]);
}));
ipcMain.handle("obsidian:capture", (_e, p) => obsidianCall(() => obsidianDaily.capture(p?.text || "", { asTask: !!p?.asTask })));
ipcMain.handle("obsidian:writeDaySummary", (_e, iso) => obsidianCall(() => obsidianDaily.writeDaySummary(iso || today())));
ipcMain.handle("obsidian:writeWeeklyReview", (_e, p) => obsidianCall(async () => {
  const r = await obsidianDaily.writeWeeklyReview(p?.date ? new Date(p.date) : new Date());
  if (p?.open !== false) shell.openExternal(obsidianDaily.uriFor(r.note));
  return r;
}));
ipcMain.handle("obsidian:openToday", () => obsidianCall(async () => {
  shell.openExternal(await obsidianDaily.openToday());
  return { ok: true };
}));
ipcMain.handle("obsidian:open", (_e, rel) => obsidianCall(() => {
  shell.openExternal(obsidianDaily.uriFor(rel));
  return { ok: true };
}));

// Back-fill summaries for days the app was closed at night, and on Sunday evening write the
// week's review and say so once.
let obsidianSchedule = null;
function startObsidianScheduler() {
  if (obsidianSchedule) return;
  setTimeout(() => obsidianDaily.backfillSummaries().catch(() => {}), 20_000);
  obsidianSchedule = setInterval(obsidianWeeklyTick, 10 * 60 * 1000);
}
async function obsidianWeeklyTick() {
  try {
    if (!obsidianDaily.ready() || db.getSetting("obsidian.reviews.weeklyReminder") === "0") return;
    const now = new Date();
    if (now.getDay() !== 0 || now.getHours() < 19) return;
    const week = require("./services/obsidian/review.cjs").weekName(now);
    const key = `obsidian.weekly.notified.${week}`;
    if (db.getSetting(key) === "1") return;
    const r = await obsidianDaily.writeWeeklyReview(now);
    db.setSetting(key, "1");
    require("./services/notifier.cjs").fire({
      title: "Your week is ready",
      body: `Weekly review written to ${r.note}. Add what went well and what got in the way.`,
      kind: "obsidian-weekly",
      payload: { uri: obsidianDaily.uriFor(r.note) },
    });
  } catch (e) { console.warn("[obsidian] weekly review failed:", e.message); }
}

ipcMain.handle("notes:previewImage", (_e,id,name) => require("./services/notes-vault.cjs").previewImage(id,name));
ipcMain.handle("notes:openInObsidian", (_e, id) => {
  try { const uri = notes.obsidianUri(id); if (uri) { shell.openExternal(uri); return { ok: true }; } return { ok: false }; }
  catch (e) { return { ok: false, error: e.message }; }
});

function listOpenApps() {
  return new Promise((resolve) => {
    const fallback = () => {
      const fg = activityTracker.status?.().current;
      resolve(fg?.app ? [{
        app: fg.app,
        title: fg.title || "",
        category: fg.category || null,
        source: "foreground",
      }] : []);
    };
    if (process.platform !== "win32") return fallback();

    const script = `
      $ErrorActionPreference='SilentlyContinue'
      Get-Process |
        Where-Object { $_.MainWindowTitle -and $_.ProcessName } |
        Sort-Object ProcessName -Unique |
        Select-Object @{Name='app';Expression={$_.ProcessName}},
                      @{Name='title';Expression={$_.MainWindowTitle}},
                      @{Name='pid';Expression={$_.Id}} |
        ConvertTo-Json -Compress
    `;
    execFile(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
        "-ExecutionPolicy", "Bypass", "-Command", script],
      { windowsHide: true, shell: false, timeout: 2500, maxBuffer: 256 * 1024 },
      (err, stdout) => {
        if (err) return fallback();
        let rows = [];
        try {
          const parsed = JSON.parse(String(stdout || "[]").trim() || "[]");
          rows = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          rows = [];
        }
        const seen = new Set();
        resolve(rows
          .map((row) => {
            const appName = String(row?.app || "").trim();
            const title = String(row?.title || "").trim();
            const key = appName.toLowerCase();
            if (!appName || seen.has(key)) return null;
            seen.add(key);
            return {
              app: appName,
              title,
              pid: row?.pid || null,
              category: activityTracker.inferCategory?.(appName, title) || null,
              source: "open",
            };
          })
          .filter(Boolean)
          .slice(0, 80));
      },
    );
  });
}

// ---- IPC surface -------------------------------------------------------------
// Keep all channel names namespaced: <domain>:<action>. Preload mirrors these.

// --- settings ---
ipcMain.handle("settings:get", (_e, key) => db.getSetting(key));
ipcMain.handle("settings:set", (e, key, value) => {
  lock.check(key);
  const out = db.setSetting(key, value);
  // Appearance changes: tell the other windows to re-theme.
  if (String(key).startsWith("ui.")) {
    for (const w of [mainWindow, captureWindow, overlayWindow]) {
      try { if (w && !w.isDestroyed() && w.webContents !== e.sender) w.webContents.send("ui:themeChanged", { key }); } catch { /* ignore */ }
    }
  }
  if (String(key).startsWith("overlay.")) {
    if (key === "overlay.display") placeOverlay();
    try { if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.webContents.send("overlay:changed", { key }); } catch { /* ignore */ }
  }
  return out;
});
ipcMain.handle("settings:delete", (_e, key) => { lock.check(key); return db.deleteSetting(key); });

// Tray + autostart. Renderer flips these via the standard settings:set
// path, then calls window:applyStartup so the changes take effect
// immediately (tray icon appears/disappears, login-item gets written).
ipcMain.handle("window:applyStartup", () => {
  try {
    const wantTray = db.getSetting("ui.minimizeToTray") === "1";
    if (wantTray && !tray) createTray();
    else if (!wantTray && tray) {
      destroyTray();
    }
    applyAutostartFromSettings();
    return { ok: true, tray: !!tray, status: startupStatusSnapshot() };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
// Status read — Settings UI uses this to reflect the *actual* OS-level
// login-item state (vs what we wrote to settings).
ipcMain.handle("window:startupStatus", () => startupStatusSnapshot());
ipcMain.handle("settings:all", () => db.allSettings());

// --- routine guard ---
ipcMain.handle('routine:times',(_e,p)=>routine.desktopTimes(p));
ipcMain.handle('focus:wrapped',(_e,p)=>require('./services/wrapped.cjs').snapshot(p));
ipcMain.handle('focus:day',(_e,date)=>require('./services/day-recap.cjs').state(date));
ipcMain.handle("routine:state", () => routine.getState());
ipcMain.handle("routine:saveConfig", async (_e, patch) => {
  const config = routine.saveConfig(patch || {});
  if (config.syncEnabled) routine.syncNow?.().catch(() => {});
  return config;
});
ipcMain.handle("routine:mark", async (_e, kind, payload) => {
  const event = routine.logEvent(kind, payload || {});
  if (kind === "objective_done") {
    routine.syncNow?.().catch(() => {});
  }
  return event;
});
ipcMain.handle("routine:syncNow", () => routine.syncNow());
ipcMain.handle("routine:listDevices", () => routine.listDevices());
ipcMain.handle("routine:revokeDevice", (_e, id) => routine.revokeDevice(id));
ipcMain.handle("routine:createPairingCode", (_e, payload) =>
  routine.createPairingCode(payload || {}),
);
ipcMain.handle("routine:pairDesktop", (_e, payload) =>
  routine.pairDesktop(payload || {}),
);

ipcMain.handle("dialog:pickDirectory", async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory"],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
});
ipcMain.handle("dialog:pickFile", async (_e, filters) => {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: filters || [{ name: "JSON", extensions: ["json"] }],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
});

// --- tasks ---
// Workspace adds planning metadata around existing tasks; it never replaces them.
const workspace = require("./services/workspace.cjs");
const workspaceReflection = require("./services/workspace-reflection.cjs");
ipcMain.handle('practice:contests',()=>require('./services/contests.cjs').upcoming().slice(0,3));
const lcLibrary=()=>require('./services/lc-library.cjs'),lcSession=()=>require('./services/lc-session.cjs');
let lcFilling=null;
ipcMain.handle('practice:picks',async(_e,p={})=>{
  const picks=require('./services/practice-picks.cjs');
  if(p.source==='codeforces'){
    const {rows,stale,at}=await require('./services/practice-catalog.cjs').catalog({platform:'codeforces',target:p.target});
    return {...picks.codeforces({...p,bank:rows,submissions:cp.selfCached()?.codeforces?.submissions||[]}),stale,at};
  }
  // The first time, the whole list is still on its way. The page starts with the built-in problems and asks again.
  if(!lcLibrary().rows().length){
    lcFilling??=lcLibrary().refresh().catch(e=>{console.warn('[leetcode] problems:',e.message);}).finally(()=>{setTimeout(()=>{lcFilling=null;},60e3);});
    return {rows:[],filling:true};
  }
  return picks.leetcode(p);
});
ipcMain.handle('practice:search',(_e,text)=>lcLibrary().search(text));
ipcMain.handle('practice:lookup',(_e,slugs)=>lcLibrary().lookup(slugs));
ipcMain.handle('leetcode:solved',()=>lcLibrary().solvedRows());
ipcMain.handle('leetcode:state',()=>lcSession().state());
ipcMain.handle('leetcode:sync',()=>lcSession().sync());
ipcMain.handle('leetcode:signIn',()=>lcSession().signIn(mainWindow));
ipcMain.handle('leetcode:signOut',()=>lcSession().signOut());
ipcMain.handle('leetcode:forget',()=>lcSession().forget());
ipcMain.handle('leetcode:fromBrowser',()=>lcSession().fromBrowser());
ipcMain.handle('leetcode:stopBrowser',()=>lcSession().stopBrowser());
ipcMain.handle('leetcode:fromText',(_e,text)=>lcSession().fromText(text));
for (const method of ['list','record','remove','accepted']) {
  ipcMain.handle(`practice:${method}`,(_e,value)=>require('./services/practice.cjs')[method](value));
}
ipcMain.handle('study:list',()=>require('./services/study.cjs').list());
ipcMain.handle('study:change',(_e,payload)=>require('./services/study.cjs').change(payload));
for (const name of ["list", "milestones", "projectStep", "stepStatus", "nextTask", "saveLane", "saveResource", "resourceToTask", "pick", "savePerson", "review", "starterPlan", "daily", "saveProgress", "recapHistory", "saveRecap", "forgetRecap", "moveLane"]) {
  ipcMain.handle(`workspace:${name}`, (_e, ...args) => workspace[name](...args));
}
for (const name of ["taskCounts", "clearTasks", "removeLane", "clearLanes", "removeStep", "removeItem"]) {
  ipcMain.handle(`tidy:${name}`, (_e, value) => require("./services/tidy.cjs")[name](value ?? undefined));
}
ipcMain.handle("workspace:reflect", (_e, value) => workspaceReflection.reflect(value));
for (const name of ['saveSettings','saveBreak','removeBreak']) {
  ipcMain.handle(`workspace:${name}`, (_e,value) => require('./services/workspace-schedule.cjs')[name](value));
}
ipcMain.handle('workspace:coach', (_e,value) => require('./services/workspace-coach.cjs').preview(value));
ipcMain.handle('workspace:applyCoach', (_e,value) => require('./services/workspace-coach.cjs').apply(value));
ipcMain.handle("tasks:get", (_e, id) => db.listTasks({ kind: "all" }).find((t) => t.id === Number(id)) || null);
ipcMain.handle("tasks:list", (_e, filter) => db.listTasks(filter));
// What a typed line says about a task: its day, length and priority.
ipcMain.handle("tasks:read", (_e, text) => require("./services/quick-parse.cjs").task(String(text || "").slice(0, 200)));
ipcMain.handle("tasks:create", (_e, task) => db.createTask(task));
ipcMain.handle("tasks:update", (_e, id, patch) => db.updateTask(id, patch));
ipcMain.handle("tasks:delete", (_e, id) => db.deleteTask(id));
ipcMain.handle("tasks:toggle", (_e, id) => db.toggleTask(id));
ipcMain.handle("tasks:habitStreak", (_e, id) => db.habitStreak(id));
ipcMain.handle("tasks:habitStreaksFor", (_e, ids) => db.habitStreaksFor(ids || []));
ipcMain.handle("tasks:today", () => db.tasksForToday());
ipcMain.handle("tasks:upcoming", (_e, days) => db.tasksUpcoming(days ?? 7));
ipcMain.handle("tasks:completedOn", (_e, isoDate) => db.tasksCompletedOn(isoDate));
ipcMain.handle("tasks:importPreview", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: [
      {
        name: "Task files",
        extensions: ["json", "csv", "md", "txt"],
      },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, canceled: true };
  }
  try {
    return await taskTransfer.previewFile(result.filePaths[0]);
  } catch (error) {
    return { ok: false, error: error?.message || "Could not read that task file." };
  }
});
ipcMain.handle("tasks:export", async (_e, options = {}) => {
  const format = ["json", "csv", "md"].includes(options.format)
    ? options.format
    : "json";
  const kind = ["task", "habit", "interest"].includes(options.kind)
    ? options.kind
    : "all";
  const rows = db.listTasks({ kind });
  const extension = format === "md" ? "md" : format;
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "Export tasks",
    defaultPath: "adret-tasks-" + today() + "." + extension,
    filters: [
      {
        name:
          format === "json"
            ? "JSON"
            : format === "csv"
              ? "Spreadsheet CSV"
              : "Markdown checklist",
        extensions: [extension],
      },
    ],
  });
  if (result.canceled || !result.filePath) {
    return { ok: false, canceled: true };
  }
  try {
    await fs.promises.writeFile(
      result.filePath,
      taskTransfer.serialize(rows, format),
      "utf8",
    );
    return {
      ok: true,
      count: rows.length,
      fileName: path.basename(result.filePath),
    };
  } catch (error) {
    return { ok: false, error: error?.message || "Could not export tasks." };
  }
});

// --- burnout checkins ---
ipcMain.handle("checkins:today", () => db.getCheckinByDate(today()));
ipcMain.handle("checkins:upsert", (_e, payload) =>
  db.upsertCheckin({ ...payload, date: today() }),
);
ipcMain.handle("checkins:last", (_e, days) => db.lastCheckins(days ?? 14));

// --- day notes (private journal) -------------------------------------------
// Past-entry access is gated by a passcode. We hold the unlock flag in
// process memory only — it resets whenever the app restarts.
let _dayNotesUnlockedUntil = 0;
const DAY_NOTES_UNLOCK_TTL_MS = 15 * 60 * 1000; // 15 minutes
// Recordings started in this process may keep saving after the journal locks,
// and a locked journal still accepts today's new voice notes. Owning a
// recording id grants write access to that recording only — never reads.
const _ownedRecordings = new Set();
function dayNotesIsUnlocked() { return Date.now() < _dayNotesUnlockedUntil; }
function lockDayNotes() {
  if (!db.hasDayNotePasscode()) return;
  const errors = journalDrafts.flush();
  _dayNotesUnlockedUntil = 0;
  adretAssistant.clear(undefined,true);
  for (const error of errors) console.warn("[journal] draft save failed:", error.message);
  emit("journal:locked", { saveFailed: errors.length > 0 });
}
app.on("browser-window-blur", lockDayNotes);
ipcMain.on("dayNotes:stage", (event, draft) => {
  if (guardAny(draft?.date)) journalDrafts.stage(event.sender.id, draft);
});
function ownsRecording(id) { return _ownedRecordings.has(id); }
// guardAny — once a passcode is configured, EVERY day note (today included)
// needs an active unlock session. If no passcode is configured, nothing is
// gated. During the first setup we open the unlock window ourselves.
function guardAny(_date) {
  if (!db.hasDayNotePasscode()) return true;
  if (!dayNotesIsUnlocked()) return false;
  // This is an inactivity timeout. Reading or saving a note keeps an active
  // writing session open, including the save at the end of a recording.
  _dayNotesUnlockedUntil = Date.now() + DAY_NOTES_UNLOCK_TTL_MS;
  return true;
}

const assistantAccess=()=>db.hasDayNotePasscode()&&guardAny();
ipcMain.handle('assistant:quickAnswer',(_e,message)=>adretAssistant.quickAnswer(message));
ipcMain.handle('assistant:preferences',()=>adretAssistant.preferences());
ipcMain.handle('assistant:savePreferences',(_e,value)=>adretAssistant.savePreferences(value));
ipcMain.handle('assistant:guidance',(_e,value)=>adretAssistant.guidance(value));
ipcMain.handle('assistant:warm',()=>require('./services/workspace-reflection.cjs').warm());
ipcMain.handle('assistant:perform',async(e,input)=>{
  const now=()=>db.getActiveTimer()?.started_at,timer=p=>startTimerFromUI(e,p);
  timer.more=m=>now()?extendCurrentTimer(m,now()):null;
  timer.stop=()=>now()?stopCurrentTimer(now()):null;
  const receipt=await adretAssistant.perform(input,e.sender.id,timer);
  if(!receipt.dismissed)emit('focus:changed');
  return receipt;
});
ipcMain.handle('assistant:models',()=>adretAssistant.models());
ipcMain.handle('assistant:history',()=>adretAssistant.history());
ipcMain.handle('assistant:restore',(e,id)=>adretAssistant.restore(id,e.sender.id));
ipcMain.handle('assistant:forget',(e,id)=>adretAssistant.forget(id,e.sender.id));
ipcMain.handle('assistant:chat',(e,value)=>adretAssistant.chat(value,{
  owner:e.sender.id,canReadDiary:assistantAccess,
  onToken:text=>{if(!e.sender.isDestroyed())e.sender.send('assistant:partial',{request:value.request,text});},
}));
ipcMain.handle('assistant:saveReply',(e,value)=>adretAssistant.saveReply(value,{owner:e.sender.id,canReadDiary:assistantAccess}));
ipcMain.handle('assistant:cancel',(e,id)=>adretAssistant.cancel(id,e.sender.id));
ipcMain.handle('assistant:clear',(e,diaryOnly)=>adretAssistant.clear(e.sender.id,diaryOnly===true));
ipcMain.handle("dayNotes:get", (_e, date) => {
  const iso = date || today();
  if (!guardAny(iso)) return { locked: true };
  return db.getDayNote(iso);
});
const daySummaryTimers = new Map(); // date -> pending Obsidian day-summary write
ipcMain.handle("dayNotes:upsert", (_e, payload) => {
  const p = payload || {};
  const submittedDraft = { ...p };
  if (!guardAny(p.date)) {
    return { ok: false, locked: true, error: "Unlock first" };
  }
  // Moments appended while the editor was open (locked capture, quick capture)
  // are kept: if the stored body is the client's base plus extra text, the
  // extra is re-attached after the client's edits.
  let merged = false;
  if (typeof p.base === "string" && p.date) {
    const next = journalStamps.keepBoth(db.getDayNote(p.date)?.body || "", p.base, p.body);
    if (next != null) { p.body = next; merged = true; }
  }
  const saved = db.upsertDayNote(p);
  journalDrafts.saved(_e.sender.id, submittedDraft);
  scheduleDaySummary(p.date || today());
  return merged ? { ...saved, merged } : saved;
});
function scheduleDaySummary(day) {
  if (!obsidianDaily.ready() || db.getSetting("obsidian.daily.autoSummary") === "0") return;
  // The journal autosaves while typing; write the vault summary once the
  // edits settle instead of on every keystroke batch.
  clearTimeout(daySummaryTimers.get(day));
  daySummaryTimers.set(day, setTimeout(() => {
    daySummaryTimers.delete(day);
    obsidianDaily.writeDaySummary(day).catch((e) => console.warn("[obsidian] day summary failed:", e.message));
  }, 30_000));
}
// Write-only: add a timestamped moment to today's entry, locked or not.
ipcMain.handle("dayNotes:appendMoment", (_e, payload) => {
  const { text, label, at } = payload || {};
  try {
    const when = Number.isFinite(at) && Math.abs(Date.now() - at) < 86_400_000 ? new Date(at) : new Date();
    const r = db.appendDayNoteMoment(today(), text, { label, now: when });
    scheduleDaySummary(today());
    return { ok: true, ...r };
  } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle("dayNotes:list", (_e, limit) => {
  if (!guardAny()) return { locked: true, dates: [] };
  return { locked: false, dates: db.listDayNoteDates(limit ?? 60) };
});
ipcMain.handle("dayNotes:delete", (_e, date) => {
  if (!guardAny(date)) return { ok: false, locked: true };
  db.deleteDayNote(date);
  return { ok: true };
});
ipcMain.handle("dayNotes:attachments:list", (_e, date) => {
  if (!guardAny(date)) return { locked: true, items: [] };
  return { items: journalMedia.list(date) };
});
ipcMain.handle("dayNotes:attachments:addFiles", async (_e, date) => {
  if (!guardAny(date)) return { locked: true, items: [] };
  const picked = await dialog.showOpenDialog(mainWindow, {
    title: "Attach files to journal",
    properties: ["openFile", "multiSelections"],
  });
  if (picked.canceled) return { canceled: true, items: [] };
  if (!guardAny(date)) return { locked: true, items: [] };
  try {
    return { items: picked.filePaths.map((filePath) => journalMedia.addFile(date, filePath)) };
  } catch (error) {
    return { items: journalMedia.list(date), error: error.message };
  }
});
ipcMain.handle("dayNotes:attachments:addRecording", (_e, date, payload) => {
  if (!guardAny(date)) return { locked: true };
  try {
    const item = journalMedia.addRecording(date, payload);
    journalAudio.enqueue(item.id);
    return { item };
  } catch (error) { return { error: error.message }; }
});
ipcMain.handle("dayNotes:recording:begin", (_e, date, mime) => {
  // A locked journal can still take a new voice note for today (write-only).
  const capture = !guardAny(date);
  if (capture && date !== today()) return { locked: true };
  try {
    const item = journalMedia.beginRecording(date, mime);
    _ownedRecordings.add(item.id);
    return { ok: true, item, capture };
  } catch (error) { return { error: error.message }; }
});
function recordingAccess(id) {
  const item = journalMedia.getInfo(id);
  if (!item) return null;
  return ownsRecording(id) || guardAny(item.date) ? item : null;
}
ipcMain.handle("dayNotes:recording:append", (_e, id, seq, bytes) => {
  if (!recordingAccess(id)) return { locked: true };
  try { return { ok: true, ...journalMedia.appendRecording(id, seq, bytes) }; }
  catch (error) { return { error: error.message }; }
});
ipcMain.handle("dayNotes:recording:finish", (_e, id) => {
  if (!recordingAccess(id)) return { locked: true };
  try {
    const item = journalMedia.finishRecording(id);
    journalAudio.enqueue(id);
    return { ok: true, item };
  } catch (error) { return { error: error.message }; }
});
// Play the untouched recording instead of the cleaned-up MP3.
ipcMain.handle("dayNotes:attachments:original", (_e, id) => {
  const info = journalMedia.getInfo(id);
  if (!info || !guardAny(info.date)) return { error: "Recording unavailable" };
  const o = journalAudio.original(id);
  return o ? { mime: o.mime, base64: o.data.toString("base64") } : { error: "No original kept" };
});
// Re-encode one recording now (after the clean-up setting changed).
ipcMain.handle("dayNotes:attachments:reprocess", async (_e, id) => {
  const info = journalMedia.getInfo(id);
  if (!info || !guardAny(info.date)) return { error: "Recording unavailable" };
  try { await journalAudio.processAttachment(id); return { ok: true }; }
  catch (error) { return { error: error.message }; }
});
ipcMain.handle("dayNotes:recording:cancelEmpty", (_e, id) => {
  if (!recordingAccess(id)) return { locked: true };
  return { ok: journalMedia.cancelEmptyRecording(id) };
});
ipcMain.handle("dayNotes:recording:end", (_e, id) => {
  _ownedRecordings.delete(id);
  return { ok: true };
});
// Local speech-to-text for a voice note (same Whisper setup Recall uses).
ipcMain.handle("dayNotes:transcribe", async (_e, id) => {
  const info = journalMedia.getInfo(id);
  if (!info || !guardAny(info.date) || info.kind !== "audio") return { ok: false, error: "Recording unavailable" };
  const item = journalMedia.get(id);
  const os = require("node:os");
  const ext = { "audio/webm": ".webm", "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/mpeg": ".mp3", "audio/wav": ".wav" }[item.mime] || ".webm";
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "adret-journal-tx-"));
  const file = path.join(dir, `voice${ext}`);
  try {
    await fs.promises.writeFile(file, item.data);
    const r = await require("./services/recall-audio.cjs").transcribe(file, item.mime);
    if (!r.ok) return { ok: false, error: /no transcriber/.test(r.error || "") ? "Transcription needs Whisper — install it (pip install openai-whisper) or set a command in Settings → Recall." : r.error };
    return { ok: true, text: String(r.text || "").trim() };
  } finally {
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});
ipcMain.handle("dayNotes:attachments:audio", (_e, id) => {
  const item = journalMedia.get(id);
  if (!item || !guardAny(item.date) || item.kind !== "audio") return { error: "Recording unavailable" };
  return { mime: item.mime, base64: item.data.toString("base64") };
});
ipcMain.handle("dayNotes:attachments:saveAs", async (_e, id) => {
  const item = journalMedia.get(id);
  if (!item || !guardAny(item.date)) return { error: "Attachment unavailable" };
  const picked = await dialog.showSaveDialog(mainWindow, {
    title: "Save journal attachment", defaultPath: item.name,
  });
  if (picked.canceled || !picked.filePath) return { canceled: true };
  if (!guardAny(item.date)) return { error: "Unlock the journal and try again" };
  try { fs.writeFileSync(picked.filePath, item.data); return { ok: true, path: picked.filePath }; }
  catch (error) { return { error: error.message }; }
});
ipcMain.handle("dayNotes:attachments:delete", (_e, id) => {
  const item = journalMedia.get(id);
  if (!item || !guardAny(item.date)) return { error: "Attachment unavailable" };
  return { ok: journalMedia.remove(id) };
});
ipcMain.handle("dayNotes:hasPasscode", () => ({ set: db.hasDayNotePasscode() }));
ipcMain.handle("dayNotes:setPasscode", (_e, { passcode }) => {
  if (!BrowserWindow.fromWebContents(_e.sender)?.isFocused()) return {ok:false,error:'Click the window before changing the journal lock'};
  if (db.hasDayNotePasscode() && !dayNotesIsUnlocked()) return {ok:false,error:'Unlock with your current passcode or use a recovery code first'};
  try {
    db.setDayNotePasscode(passcode);
    const recoveryCode = db.resetDayNoteRecoveryCode();
    _dayNotesUnlockedUntil = Date.now() + DAY_NOTES_UNLOCK_TTL_MS;
    return { ok: true, recoveryCode };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
ipcMain.handle("dayNotes:unlock", (_e, { passcode }) => {
  if (!BrowserWindow.fromWebContents(_e.sender)?.isFocused()) {
    return { ok: false, error: "Click the window before unlocking the journal" };
  }
  if (!db.hasDayNotePasscode()) return { ok: false, error: "No passcode set" };
  if (db.verifyDayNotePasscode(passcode)) {
    _dayNotesUnlockedUntil = Date.now() + DAY_NOTES_UNLOCK_TTL_MS;
    return { ok: true, ttlMs: DAY_NOTES_UNLOCK_TTL_MS };
  }
  return { ok: false, error: "Incorrect passcode" };
});
// Locking keeps any in-progress recording saving; it only closes reads.
ipcMain.handle("dayNotes:lock", () => { lockDayNotes(); return { ok: true }; });
ipcMain.handle("dayNotes:isUnlocked", () => {
  if (_dayNotesUnlockedUntil && !dayNotesIsUnlocked()) lockDayNotes();
  return {
  unlocked: !db.hasDayNotePasscode() || dayNotesIsUnlocked(),
  passcode: db.hasDayNotePasscode(),
  remainingMs: Math.max(0, _dayNotesUnlockedUntil - Date.now()),
};});
ipcMain.handle("dayNotes:resetWithRecovery", (_e, { recoveryCode, newPasscode } = {}) => {
  if (!db.hasDayNotePasscode()) return { ok: false, error: "No passcode set" };
  if (!db.hasDayNoteRecoveryCode?.()) {
    return { ok: false, error: "No recovery code is saved for this passcode" };
  }
  if (!db.verifyDayNoteRecoveryCode?.(recoveryCode)) {
    return { ok: false, error: "Recovery code did not match" };
  }
  try {
    db.setDayNotePasscode(newPasscode);
    const nextRecoveryCode = db.resetDayNoteRecoveryCode();
    _dayNotesUnlockedUntil = Date.now() + DAY_NOTES_UNLOCK_TTL_MS;
    return { ok: true, recoveryCode: nextRecoveryCode, ttlMs: DAY_NOTES_UNLOCK_TTL_MS };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
// Emergency hard-reset path. The normal forgotten-passcode flow should use
// dayNotes:resetWithRecovery, which preserves notes. This exists only for the
// case where both passcode and recovery code are lost.
ipcMain.handle("dayNotes:resetPasscode", (_e, { confirm } = {}) => {
  if (confirm !== "DELETE") {
    return { ok: false, error: "Reset requires confirm=\"DELETE\"" };
  }
  try {
    const dbh = db._db();
    const before = dbh
      .prepare(`SELECT COUNT(*) AS c FROM day_notes`)
      .get();
    dbh.exec(`DELETE FROM day_notes`);
    db.clearDayNotePasscode?.();
    db.setSetting("dayNotes.passcodeHash", null);
    db.setSetting("dayNotes.recoveryHash", null);
    _dayNotesUnlockedUntil = 0;
    return { ok: true, deletedNotes: before?.c || 0 };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
ipcMain.handle("dayNotes:clearPasscode", (_e, { passcode }) => {
  // Require current passcode to clear, so a shoulder-surfer can't just wipe it.
  if (db.hasDayNotePasscode() && !db.verifyDayNotePasscode(passcode)) {
    return { ok: false, error: "Incorrect passcode" };
  }
  db.clearDayNotePasscode();
  _dayNotesUnlockedUntil = 0;
  adretAssistant.savePreferences({diary:false});
  emit('journal:locked', {saveFailed:false});
  return { ok: true };
});
ipcMain.handle("dayNotes:summarize", async (_e, payload) => {
  const { date, model } = payload || {};
  if (!guardAny(date || today())) return { ok: false, locked: true, error: "Unlock first" };
  const note = db.getDayNote(date || today());
  if (!note || !(note.body || "").trim()) return { ok: false, error: "empty note" };
  const prompt =
    `Summarise this personal diary entry in one concise sentence (<= 30 words), third person, factual.\n\nEntry:\n${note.body}`;
  const res = await ollama.chat({
    model: await require("./services/harbor/companion.cjs").localModel(model),
    localOnly: true,
    system: "You are a terse summariser. Output only the summary sentence, no preface.",
    user: prompt,
  });
  if (!res.ok) return res;
  const summary = String(res.content || "").trim().replace(/^["'`]|["'`]$/g, "");
  db.setDayNoteSummary(date || today(), summary);
  return { ok: true, summary };
});

// --- streak / weekly goals (replaces weekly_focus) ---
ipcMain.handle("streak:status", () => db.streakStatus());
ipcMain.handle("goals:list", () => db.listWeeklyGoals());
ipcMain.handle("goals:upsert", (_e, goal) => db.upsertWeeklyGoal(goal));
ipcMain.handle("goals:delete", (_e, id) => db.deleteWeeklyGoal(id));
ipcMain.handle("goals:incrementProgress", (_e, id, by) => db.incrementGoalProgress(id, by ?? 1));
ipcMain.handle("goals:resetWeek", () => db.resetWeeklyGoals());

// --- plugins ---
// Plugins read a college's own site. The user signs in there, Adret files what comes back.
const plugins = require("./services/plugins.cjs");
const pluginRun = () => require("./services/plugin-run.cjs");
const pluginHome = () => path.join(process.env.ADRET_DB_DIR || path.join(app.getPath("documents"), "Adret"), "plugins");
plugins.setHome(pluginHome());
let chosenPlugin = null;
const changedPlugin = (id, r) => { emit("plugins:changed", id); return r; };
ipcMain.handle("plugins:list", () => plugins.list());
ipcMain.handle("plugins:signIn", (_e, id) => pluginRun().signIn(id, mainWindow).then((r) => changedPlugin(id, r)));
ipcMain.handle("plugins:sync", (_e, id) => pluginRun().sync(id).then((r) => changedPlugin(id, r)));
ipcMain.handle("plugins:signOut", (_e, id, options) => pluginRun().signOut(id, options).then((r) => changedPlugin(id, r)));
ipcMain.handle("plugins:setOn", (_e, id, on) => changedPlugin(id, plugins.setOn(id, on)));
ipcMain.handle("plugins:setOption", (_e, id, key, value) => {
  const state = plugins.setOption(id, key, value);
  return state.connected ? pluginRun().sync(id).then((r) => changedPlugin(id, r)) : changedPlugin(id, state);
});
// Shows what a plugin asks for first; it is added only on the second call.
ipcMain.handle("plugins:choose", async () => {
  const picked = await dialog.showOpenDialog(mainWindow, { title: "Choose a plugin folder", properties: ["openDirectory"] });
  if (picked.canceled || !picked.filePaths[0]) return null;
  const { code, folder, ...about } = plugins.readFolder(picked.filePaths[0]);
  chosenPlugin = folder;
  return about;
});
ipcMain.handle("plugins:add", () => {
  if (!chosenPlugin) throw new Error("Choose the folder again.");
  const state = plugins.add(chosenPlugin);
  chosenPlugin = null;
  return changedPlugin(null, state);
});
ipcMain.handle("plugins:remove", async (_e, id) => {
  plugins.remove(id);
  await pluginRun().signOut(id);
  return changedPlugin(id, null);
});
ipcMain.handle("plugins:openFolder", () => { fs.mkdirSync(pluginHome(), { recursive: true }); return shell.openPath(pluginHome()); });

// --- schedule (timetable replacement) ---
for(const name of ['saveEvent','removeEvent'])ipcMain.handle(`schedule:${name}`,(_e,value)=>require('./services/workspace-schedule.cjs')[name](value));
ipcMain.handle("schedule:today", () => timetable.today());
ipcMain.handle("schedule:upcoming", (_e, days, startDate) => timetable.upcoming(days ?? 7,startDate));
ipcMain.handle("schedule:list", () => db.listClasses());
ipcMain.handle("insights:report", () => require("./services/insights.cjs").report());
ipcMain.handle("schedule:forDayOrder", (_e, d) => db.classesForDayOrder(d));
ipcMain.handle("schedule:upsert", (_e, row) => db.upsertClass(row));
ipcMain.handle("schedule:delete", (_e, id) => db.deleteClass(id));
ipcMain.handle("schedule:replaceAll", (_e, rows) => db.replaceAllClasses(rows));
ipcMain.handle("app:version",()=>app.getVersion());

// --- course materials (syllabi etc as Ollama context) ---
ipcMain.handle("courseMaterials:context", (_e, opts = {}) => {
  const maxChars = Math.max(500, Math.min(20_000, +opts.maxChars || 6000));
  const items = db.listCourseMaterials({ includeBody: false }) || [];
  return {
    block: db.aiContextFromCourseMaterials({ maxChars }) || "",
    items,
    included: items.filter((x) => x.include_in_ai).length,
    total: items.length,
  };
});
// --- courses read from syllabus and course plan files, and the quiz on them ---
const courseQuiz=require('./services/course-quiz.cjs');
const courseDay=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const courseTry=fn=>async(...a)=>{try{return {ok:true,...await fn(...a)};}catch(error){return {ok:false,error:error.message};}};
const courseFolder=require('./services/course-folder.cjs');
// Files just read, by a short ref. The page gets their contents, never their paths.
const courseRead=new Map();let courseRef=0,courseReader=null;
async function readCourseFiles(list,{scans=()=>true}={}){
  const files=[],known=courseQuiz.list(db._db(),courseDay());
  courseReader?.abort();const run=courseReader=new AbortController();courseRead.clear();
  for(const [i,file] of list.entries()){
    if(run.signal.aborted)break;
    emit('courses:reading',{done:i,total:list.length,name:path.basename(file.path)});
    try{
      const got=await require('./services/course-files.cjs').read(file.path,{scans:scans(file)});
      const ref=String(++courseRef);courseRead.set(ref,{...file,text:got.text});
      files.push({...courseQuiz.preview(got.text,got.name,known),ref,rel:file.rel||got.name,scanned:got.scanned});
    }catch(error){files.push({name:path.basename(file.path),error:error.message,courses:[],dates:[]});if(file.rel)courseRead.set('x'+(++courseRef),file);}
  }
  emit('courses:reading',null);
  // A loose file is matched against the saved courses and the ones found next to it.
  const all=[...files.flatMap(f=>f.courses),...known].filter(c=>c.code);
  for(const f of files)if(!f.error&&!f.courses.length)courseFolder.settle(f,courseRead.get(f.ref).text,all);
  courseFolder.mine(files,known,db.listClasses().map(c=>({code:c.code,name:c.subject})));
  return {files,stopped:run.signal.aborted};
}
const courseSaved=()=>{try{return JSON.parse(db.getSetting('courses.folder')||'null');}catch{return null;}};
function courseFolderState(){
  const saved=courseSaved();if(!saved)return null;
  const name=path.basename(saved.path)||saved.path;
  if(!fs.existsSync(saved.path))return {name,missing:true,total:0,fresh:0};
  const files=courseFolder.scan(saved.path);
  return {name,total:files.length,fresh:courseFolder.fresh(files,saved.seen).length};
}
async function readCourseFolder(root){
  const saved=courseSaved(),seen=saved?.path===root?saved.seen:{};
  const files=courseFolder.fresh(courseFolder.scan(root),seen);
  if(!files.length)throw Error(saved?.path===root?'Nothing new in this folder':'No PDF, Word, PowerPoint, Excel or text files in this folder');
  const got=await readCourseFiles(files.slice(0,courseFolder.BATCH),{scans:f=>f.likely});
  return {...got,folder:root,left:Math.max(0,files.length-courseFolder.BATCH)};
}
let coursePending='';
ipcMain.handle('courses:list',()=>courseQuiz.list(db._db(),courseDay()));
ipcMain.handle('courses:pick',courseTry(async()=>{
  const res=await dialog.showOpenDialog(mainWindow,{title:'Syllabus and course plans',properties:['openFile','multiSelections'],filters:[{name:'Course files',extensions:require('./services/course-files.cjs').TYPES}]});
  coursePending='';return res.canceled?{files:[]}:await readCourseFiles(res.filePaths.slice(0,20).map(p=>({path:p})));
}));
ipcMain.handle('courses:folder',()=>courseFolderState());
ipcMain.handle('courses:pickFolder',courseTry(async()=>{
  const res=await dialog.showOpenDialog(mainWindow,{title:'Folder with your syllabus and course plans',properties:['openDirectory']});
  if(res.canceled)return {files:[]};
  const {folder,...got}=await readCourseFolder(res.filePaths[0]);coursePending=folder;return got;
}));
ipcMain.handle('courses:refresh',courseTry(async()=>{const saved=courseSaved();if(!saved)throw Error('Choose a folder first');const {folder,...got}=await readCourseFolder(saved.path);coursePending=folder;return got;}));
ipcMain.handle('courses:forgetFolder',()=>{db.setSetting('courses.folder','');emit('courses:changed');return true;});
ipcMain.handle('courses:stopReading',()=>{courseReader?.abort();return true;});
ipcMain.handle('courses:read',courseTry(async(_e,paths)=>{coursePending='';return readCourseFiles((Array.isArray(paths)?paths:[]).filter(p=>typeof p==='string'&&path.isAbsolute(p)).slice(0,20).map(p=>({path:p})));}));
ipcMain.handle('courses:save',courseTry((_e,p={})=>{
  const result=courseQuiz.save(db._db(),{courses:p.courses||[],dates:p.dates||[]},p.tasks===false?null:x=>db.createTask({title:x.title,deadline:x.date+'T09:00:00',category:'Academics',priority:2,course_code:x.code,description:x.units.length?'Units '+x.units.join(', '):null,source:'course'}).id);
  for(const n of p.notes||[]){
    const file=courseRead.get(String(n.ref)),body=String(file?.text||n.body||'').slice(0,500_000),title=String(n.title||'').slice(0,160);
    if(!n.code||!body)continue;
    // The same file read again replaces its older text.
    const old=db.listCourseMaterials({code:n.code}).find(m=>m.source==='file'&&(file?.rel&&m.source_path?m.source_path===file.rel:m.title===title));
    db.upsertCourseMaterial({id:old?.id,course_code:n.code,course_name:n.course||null,kind:n.kind==='unit_plan'?'unit_plan':'notes',title,body,source:'file',source_path:file?.rel||null,include_in_ai:true});
  }
  if(coursePending){
    const saved=courseSaved(),seen=saved?.path===coursePending?{...saved.seen}:{};
    for(const f of courseRead.values())if(f.rel)seen[f.rel]=f.mark;
    db.setSetting('courses.folder',JSON.stringify({path:coursePending,seen}));coursePending='';
  }
  courseRead.clear();
  if(result.tasks)emit('quick:changed');
  emit('courses:changed');return result;
}));
ipcMain.handle('courses:remove',courseTry((_e,code)=>{const done=courseQuiz.remove(db._db(),String(code));for(const m of db.listCourseMaterials({code:String(code),includeBody:false}))db.deleteCourseMaterial(m.id);emit('courses:changed');return {done};}));
ipcMain.handle('courses:next',(_e,p={})=>courseQuiz.next(db._db(),{code:String(p.code),units:(p.units||[]).map(Number).filter(Boolean),count:Math.min(20,Math.max(1,+p.count||8))}));
ipcMain.handle('courses:answer',(_e,id,right)=>courseQuiz.answered(db._db(),id,!!right));
ipcMain.handle('courses:drop',(_e,id)=>courseQuiz.drop(db._db(),id));
// Writes questions one by one and says so after each. A new request replaces the old one.
let courseWriter=null;
ipcMain.handle('courses:stop',()=>{courseWriter?.abort();courseWriter=null;return true;});
ipcMain.handle('courses:write',courseTry(async(_e,p={})=>{
  courseWriter?.abort();const run=courseWriter=new AbortController(),code=String(p.code),units=(p.units||[]).map(Number).filter(Boolean),want=Math.min(20,Math.max(1,+p.count||8));
  if(!units.length)throw Error('Choose a unit');
  const notes=db.listCourseMaterials({code}).filter(m=>m.include_in_ai&&m.kind==='notes').map(m=>m.body).join('\n').slice(0,400_000);
  const chat=o=>ollama.chatOnDevice({...o,keepAlive:'15m',signal:run.signal});
  let made=0;
  for(let i=0;made<want&&i<want*3&&!run.signal.aborted;i++){
    const got=await courseQuiz.write(db._db(),{code,unit:units[i%units.length],chat,notes,signal:run.signal}).catch(error=>{if(run.signal.aborted)return {kept:0};throw error;});
    if(got.kept){made++;emit('courses:question',{code,made,want});}
  }
  if(courseWriter===run)courseWriter=null;
  return {made,stopped:run.signal.aborted};
}));

// --- in-app notifications (class starts, deadlines, timer expiry) ---
const notifier = require("./services/notifier.cjs");
ipcMain.handle('notifier:inbox',()=>notifier.inbox());
ipcMain.handle('notifier:change',(_e,value)=>notifier.change(value));
ipcMain.handle('notifier:setPrivate',(_e,value)=>notifier.setPrivate(value));
ipcMain.handle("notifier:status", async () => ({ ...notifier.getStatus(), windows: await require("./services/windows-toasts.cjs").refresh() }));
ipcMain.handle("notifier:openWindows", () => shell.openExternal("ms-settings:notifications"));
ipcMain.handle("notifier:setEnabled", (_e, on) => {const result=notifier.setEnabled(on);emit("accountability:changed");return result;});
ipcMain.handle("notifier:setLeads", (_e, opts) => notifier.setLeads(opts || {}));
ipcMain.handle("notifier:setHour", (_e, key, h) => notifier.setHour(key, h));
ipcMain.handle("notifier:setKindEnabled", (_e, kind, on) =>
  {const result=notifier.setKindEnabled(kind,on);emit("accountability:changed");return result;},
);
ipcMain.handle("notifier:setJournalCount", (_e, count) => notifier.setJournalCount(count));
ipcMain.handle("notifier:test",async()=>{await require("./services/windows-toasts.cjs").refresh();return notifier.test();});
ipcMain.handle("notifier:pause",(_e,until)=>notifier.pause(until));
ipcMain.handle("notifier:setMethod",(_e,value)=>notifier.setMethod(value));

ipcMain.handle("schedule:parseImages", async (_e, payload) => {
  return timetable.parseFromImages(payload || {});
});
ipcMain.handle("schedule:importImageRows", (_e, rows) => timetable.importFromImageRows(rows));
ipcMain.handle("schedule:setDayOrderForDate", (_e, isoDate, dayOrder) =>
  db.setDayOrderForDate(isoDate, dayOrder),
);
// legacy compatibility
ipcMain.handle("timetable:today", () => timetable.today());

// --- ollama ---
ipcMain.handle("ollama:listModels", () => ollama.listModels());
ipcMain.handle("ollama:plan", (_e, ctx) => {
  // Augment plan context with live-timer + today's effective schedule so the
  // model plans around what's actually happening right now.
  const activeTimer = db.getActiveTimer();
  const isoToday = new Date().toISOString().slice(0, 10);
  const recent = db._db()
    .prepare(
      `SELECT app, category, minutes, started_at, ended_at, note
         FROM activity_sessions
        WHERE date = ? AND source = 'timer'
        ORDER BY started_at DESC
        LIMIT 12`,
    )
    .all(isoToday);
  return ollama.planDay({
    ...(ctx || {}),
    activeTimer,
    recentTimerSessions: recent,
    nowIso: new Date().toISOString(),
  });
});
ipcMain.handle("ollama:chat", (_e, { model, system, user }) =>
  // Wrap the UI-supplied role prompt with the shared personal-context layer
  // so even Ask-Adret gets the profile + house rules.
  ollama.chat({ model, system: ollama.buildSystem(system || "You are a helpful personal assistant inside a day planner."), user }),
);

// ── Recall (timed on-device screen capture → local summary) ───────────────
ipcMain.handle("recall:start", (_e, opts) => recall.start(opts || {}));
ipcMain.handle("recall:stop", () => recall.stop("manual"));
ipcMain.handle("recall:status", () => recall.status());
ipcMain.handle("recall:summaries", (_e, limit) => recall.recentSummaries(limit));
ipcMain.handle("recall:delete", (_e, id) => recall.deleteSummary(id));
ipcMain.handle("recall:clear", () => recall.clearSummaries());
const recallHistory = require("./services/recall-history.cjs");
ipcMain.handle("scenery:day", () => require("./services/scene-day.cjs").sceneDay());
ipcMain.handle("weather:get", (_e, force) => require("./services/weather.cjs").get({ force: force === true }));
ipcMain.handle("weather:set", (_e, choice) => require("./services/weather.cjs").set(choice));
ipcMain.handle("weather:find", (_e, name) => require("./services/weather.cjs").find(name));
const fitness = require("./services/fitness.cjs");
ipcMain.handle("fitness:overview", () => fitness.overview());
ipcMain.handle("fitness:day", (_e, date) => fitness.one(date));
const healthDay = require("./services/health-day.cjs");
ipcMain.handle("fitness:around", (_e, date) => healthDay.around(String(date || "")));
ipcMain.handle("fitness:today", () => healthDay.today());
ipcMain.handle("fitness:patterns", () => require("./services/health-patterns.cjs").report());
ipcMain.handle("fitness:goal", (_e, steps) => fitness.setGoal(steps));
ipcMain.handle("fitness:devices", (_e, near) => fitness.devices(near));
ipcMain.handle("fitness:connect", (_e, watch) => fitness.connect(watch || {}));
ipcMain.handle("fitness:forget", () => fitness.forget());
ipcMain.handle("fitness:share", (_e, how) => fitness.share(how || {}));
ipcMain.handle("fitness:disconnect", () => fitness.disconnect());
ipcMain.handle("fitness:sync", () => fitness.sync());
ipcMain.handle("fitness:set-watch", (_e, patch) => fitness.setOnWatch(patch || {}));
ipcMain.handle("fitness:live", (_e, on) => (on ? fitness.startLive() : fitness.stopLive()));
const healthAlerts = require("./services/health-alerts.cjs");
ipcMain.handle("fitness:alerts", (_e, patch) => (patch ? healthAlerts.save(patch) : healthAlerts.settings()));
ipcMain.handle("fitness:alert-facts", () => healthAlerts.outlook());
// The chosen file is kept for the second try, once its password is typed.
let healthFile = "";
ipcMain.handle("fitness:import", async (_e, password) => {
  if (password === undefined) {
    const picked = await dialog.showOpenDialog(mainWindow, { title: "Older days", properties: ["openFile"], filters: [{ name: "Mi Fitness export or table", extensions: ["zip", "csv"] }] });
    if (picked.canceled) return null;
    healthFile = picked.filePaths[0];
  }
  try { return await fitness.importFile(healthFile, { password }); }
  catch (e) { if (!e.password) throw e; return { locked: true, error: password ? e.message : "" }; }
});
ipcMain.on("fitness:beat", (_e, bpm) => fitness.note(bpm));
// The page lists the heart rate sensors nearby and answers with one, or with nothing to stop looking.
let pickSensor = null;
const offerSensors = (contents) => contents.on("select-bluetooth-device", (event, found, answer) => {
  event.preventDefault();
  pickSensor = answer;
  emit("fitness:found", found.map((d) => ({ id: d.deviceId, name: d.deviceName })).filter((d) => d.name));
});
ipcMain.on("fitness:pick", (_e, id) => { pickSensor?.(String(id || "")); pickSensor = null; });
ipcMain.handle("recall:history", () => ({ ...recallHistory.history(), counts: recallHistory.counts() }));
ipcMain.handle("recall:page", (_e, at) => recallHistory.page(at));
ipcMain.handle("recall:one", (_e, id) => recallHistory.one(id));
ipcMain.handle("recall:again", async (_e, id) => {
  const r = await require("./services/recall-again.cjs").again(id);
  if (r.ok) { emit("recall:review", { id }); require("./services/recall-cloud.cjs").push(id); }
  return r;
});
ipcMain.handle("recall:blocks", (_e, blocks) => recallHistory.blocks(blocks));
ipcMain.handle("recall:clean", (_e, what) => (what === "all" ? recall.clearSummaries() : recallHistory.clean(what, recall.deleteSummary)));
// Renderer streams base64 audio chunks here while a session is armed with audio.
ipcMain.on("recall:pushAudio", (_e, b64) => { try { recall.pushAudio(b64); } catch {} });
ipcMain.on("recall:audioState", (_e, st) => { try { recall.setAudioState(st); } catch {} });
// Gemini cloud routing (P3) — key is stored encrypted via safeStorage.
ipcMain.handle("recall:setGeminiKey", (_e, key) => recallModel.setGeminiKey(key));
ipcMain.handle("recall:hasGeminiKey", () => ({ has: recallModel.hasGeminiKey(), model: recallModel.geminiModel() }));
ipcMain.handle("recall:testGeminiKey", () => recallModel.testGeminiKey());
ipcMain.handle("recall:syncNow", () => require("./services/recall-cloud.cjs").pushAll(50));

// Streaming, multi-turn chat for the interactive Ask Adret drawer. Token
// chunks are pushed to the renderer on a per-request channel; the awaited
// invoke resolves with the final assembled message. An in-flight request can
// be cancelled via ollama:chatStreamAbort using the same streamId.
const _ollamaStreamAborts = new Map();
ipcMain.handle("ollama:chatStream", async (e, payload = {}) => {
  const { streamId, model, system, messages, temperature } = payload;
  const channel = `ollama:stream:${streamId}`;
  const send = (msg) => {
    try { if (streamId && !e.sender.isDestroyed()) e.sender.send(channel, msg); } catch {}
  };
  const ctl = new AbortController();
  if (streamId) _ollamaStreamAborts.set(streamId, ctl);
  try {
    const res = await ollama.chatStream({
      model,
      system: ollama.buildSystem(system || "You are a helpful personal assistant inside a day planner."),
      messages,
      temperature,
      signal: ctl.signal,
      onDelta: (delta) => send({ delta }),
    });
    send({ done: true, ...res });
    return res;
  } catch (err) {
    send({ error: err.message });
    return { ok: false, error: err.message };
  } finally {
    if (streamId) _ollamaStreamAborts.delete(streamId);
  }
});
ipcMain.handle("ollama:chatStreamAbort", (_e, streamId) => {
  const ctl = _ollamaStreamAborts.get(streamId);
  if (ctl) { try { ctl.abort(); } catch {} _ollamaStreamAborts.delete(streamId); return { ok: true }; }
  return { ok: false };
});

// --- Harbor: comfort grounded in the user's own records (all local) --------
const harborStore = require("./services/harbor/store.cjs");
const harbor = require("./services/harbor/companion.cjs");
const harborIngest = require("./services/harbor/ingest.cjs");
function harborStatus() {
  return {
    sources: harborStore.sources(),
    senders: harborStore.senders(),
    selfNames: harborStore.selfNames(),
    people: harborStore.people(10),
    anchors: harborStore.anchors(8),
    journal: db.getSetting("harbor.journal") === "1",
      workspaceContext: db.getSetting("harbor.workspaceContext") !== "0",
    callsAt: db.getSetting("harbor.callsAt") || null,
    callMe: db.getSetting("harbor.callMe") || "",
    helplines: harbor.helplines(),
  };
}
// Harbor reads private material, so it sits behind the journal lock: a
// passcode must exist and the journal must be unlocked for any call.
function harborLocked() {
  if (!db.hasDayNotePasscode()) return { locked: true, needsPasscode: true };
  if (!guardAny()) return { locked: true };
  return null;
}
ipcMain.handle("harbor:status", () => harborLocked() || harborStatus());
ipcMain.handle("harbor:import", async (_e, kind) => {
  const gate = harborLocked(); if (gate) return gate;
  const picked = await dialog.showOpenDialog(mainWindow, {
    title: kind === "chatgpt" ? "ChatGPT export (ZIP or conversations.json)" : "WhatsApp chat exports (ZIP or TXT)",
    properties: kind === "chatgpt" ? ["openFile"] : ["openFile", "multiSelections"],
    filters: [{ name: "Exports", extensions: kind === "chatgpt" ? ["zip", "json"] : ["zip", "txt"] }],
  });
  if (picked.canceled) return { canceled: true, ...harborStatus() };
  const results = [];
  for (const file of picked.filePaths) {
    try {
      const buf = fs.readFileSync(file);
      if (buf.length > 200 * 1024 * 1024) throw new Error("File is over 200 MB");
      if (kind === "chatgpt") {
        const items = harborIngest.parseChatGPT(buf);
        results.push({ file: path.basename(file), ...harborStore.addSource("chatgpt", "ChatGPT history", items) });
      } else {
        const { chatName, messages } = harborIngest.parseWhatsApp(buf, path.basename(file));
        results.push({ file: path.basename(file), ...harborStore.addSource("whatsapp", chatName, messages.map((m) => ({ ...m, title: chatName }))) });
      }
    } catch (error) { results.push({ file: path.basename(file), error: error.message }); }
  }
  return { results, ...harborStatus() };
});
// Import a known file (drag-and-drop, or files found on this PC), skipping
// one already imported under the same name.
ipcMain.handle("harbor:importPath", (_e, kind, filePath) => {
  const gate = harborLocked(); if (gate) return gate;
  try {
    const buf = fs.readFileSync(String(filePath));
    if (kind === "chatgpt") {
      const r = harborStore.addSource("chatgpt", "ChatGPT history", harborIngest.parseChatGPT(buf));
      return { ok: true, ...r, ...harborStatus() };
    }
    const { chatName, messages } = harborIngest.parseWhatsApp(buf, path.basename(String(filePath)));
    if (harborStore.sources().some((s) => s.kind === "whatsapp" && s.label === chatName)) {
      return { ok: true, skipped: "already imported", ...harborStatus() };
    }
    const r = harborStore.addSource("whatsapp", chatName, messages.map((m) => ({ ...m, title: chatName })));
    return { ok: true, ...r, ...harborStatus() };
  } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle("harbor:removeSource", (_e, id) => {
  const gate = harborLocked(); if (gate) return gate;
  const s = harborStore.sources().find((x) => x.id === id);
  harborStore.removeSource(id);
  if (s?.kind === "journal") db.setSetting("harbor.journal", "0");
  return harborStatus();
});
ipcMain.handle("harbor:setSelfNames", (_e, names) => { const gate = harborLocked(); if (gate) return gate; harborStore.setSelfNames((names || []).map(String)); return harborStatus(); });
ipcMain.handle("harbor:setMuted", (_e, name, muted) => { const gate = harborLocked(); if (gate) return gate; harborStore.setMuted(String(name), !!muted); return harborStatus(); });
ipcMain.handle("harbor:setCallMe", (_e, name) => { const gate = harborLocked(); if (gate) return gate; db.setSetting("harbor.callMe", String(name || "").slice(0, 40)); return harborStatus(); });
// Reading the journal is opt-in, and only while it is unlocked.
ipcMain.handle("harbor:journal", (_e, on) => {
  const gate = harborLocked(); if (gate) return gate;
  if (!on) {
    for (const s of harborStore.sources().filter((x) => x.kind === "journal")) harborStore.removeSource(s.id);
    db.setSetting("harbor.journal", "0");
    return harborStatus();
  }
  if (!guardAny()) return { locked: true, ...harborStatus() };
  harbor.syncJournal();
  return harborStatus();
});
ipcMain.handle("harbor:chatStream", async (e, payload = {}) => {
  const { streamId, messages } = payload;
  const gate = harborLocked(); if (gate) return { ok: false, error: "Journal is locked", ...gate };
  const channel = `harbor:stream:${streamId}`;
  const send = (msg) => { try { if (streamId && !e.sender.isDestroyed()) e.sender.send(channel, msg); } catch {} };
  const ctl = new AbortController();
  if (streamId) _ollamaStreamAborts.set(streamId, ctl);
  try {
    // A newer journal is folded in before answering (cheap; only when opted in and unlocked).
    if (db.getSetting("harbor.journal") === "1" && guardAny()) { try { harbor.syncJournal(); } catch {} }
    const res = await harbor.reply(Array.isArray(messages) ? messages : [], { signal: ctl.signal, onDelta: (delta) => send({ delta }) });
    send({ done: true, ...res });
    return res;
  } catch (err) {
    send({ error: err.message });
    return { ok: false, error: err.message };
  } finally {
    if (streamId) _ollamaStreamAborts.delete(streamId);
  }
});
// What should I do next? Pulls all relevant state on the backend so the
// renderer can fire-and-forget without assembling 6 different fetches.
ipcMain.handle("ollama:recommend", async (_e, opts = {}) => {
  try {
    const isoToday = new Date().toISOString().slice(0, 10);
    const tasks = db.listTasks({ kind: "task", completed: false }) || [];
    const tt = timetable.today();
    const activeTimer = db.getActiveTimer();
    const recentTimerSessions = db._db()
      .prepare(
        `SELECT app, category, minutes, started_at, ended_at
           FROM activity_sessions
          WHERE date = ? AND source = 'timer'
          ORDER BY started_at DESC LIMIT 8`,
      )
      .all(isoToday);
    const todayTotals = db.activityTotalsOn(isoToday);
    const burnoutRow = db.latestBurnoutReport();
    const burnoutReport = burnoutRow
      ? { ...burnoutRow.payload, generated_at: burnoutRow.created_at }
      : null;
    const weeklyGoals = db.listWeeklyGoals();
    // Best-effort CP self snapshot from cache.
    let cpSelf = null;
    try {
      const cpRow = db.getSetting("cp.self.snapshot");
      cpSelf = cpRow ? JSON.parse(cpRow) : null;
    } catch { cpSelf = null; }

    return await ollama.recommendNow({
      classes: tt.classes || [],
      tasks,
      activeTimer,
      recentTimerSessions,
      todayTotals,
      burnoutReport,
      weeklyGoals,
      cpSelf,
      nowIso: new Date().toISOString(),
      model: opts.model,
    });
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle("ollama:burnoutSuggest", (_e, ctx = {}) => {
  // Augment renderer-supplied context with academic data so suggestions
  // are grounded in actual coursework instead of generic advice.
  try {
    const isoToday = new Date().toISOString().slice(0, 10);
    const dbh = db._db();
    // Open tasks with a course_code OR Academics category in the next 14d.
    const openAcademicTasks = dbh
      .prepare(
        `SELECT id, title, priority, deadline, course_code, category
           FROM tasks
          WHERE completed = 0
            AND (course_code IS NOT NULL OR category = 'Academics')
          ORDER BY
            CASE WHEN deadline IS NULL THEN 1 ELSE 0 END,
            deadline ASC, priority ASC LIMIT 12`,
      )
      .all();
    const upcomingDeadlines = dbh
      .prepare(
        `SELECT id, title, priority, deadline, course_code
           FROM tasks
          WHERE completed = 0
            AND deadline IS NOT NULL
            AND date(deadline) >= date(?)
            AND date(deadline) <= date(?, '+7 days')
          ORDER BY deadline ASC LIMIT 12`,
      )
      .all(isoToday, isoToday);
    const recentCompletedAcademic = dbh
      .prepare(
        `SELECT id, title, course_code FROM tasks
          WHERE completed = 1
            AND date(completed_at) = date(?)
            AND (course_code IS NOT NULL OR category = 'Academics')
          ORDER BY completed_at DESC LIMIT 8`,
      )
      .all(isoToday);
    return ollama.burnoutSuggest({
      ...ctx,
      openAcademicTasks,
      upcomingDeadlines,
      recentCompletedAcademic,
    });
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle("ollama:burnoutCheck", (_e, ctx) => ollama.burnoutCheck(ctx));
ipcMain.handle("ollama:extractTasks", (_e, opts = {}) =>
  ollama.extractTasksFromText({
    ...(opts || {}),
    courseContext:
      opts?.courseContext ??
      db.aiContextFromCourseMaterials?.({ maxChars: 5000 }) ??
      "",
  }),
);

// File → text. Handles PDFs via `pdftotext` (poppler) when available;
// falls back to base64 + Ollama vision for images. Returns the raw
// extracted text so the renderer can hand it back to extractTasks for
// structured-task synthesis.
ipcMain.handle("adret:extractFromFile", async (_e, { path: filePath, model } = {}) => {
  if (!filePath) return { ok: false, error: "no path" };
  try {
    const fsMod = require("node:fs/promises");
    const stat = await fsMod.stat(filePath);
    if (!stat || !stat.isFile()) return { ok: false, error: "not a file" };
    const ext = (filePath.split(".").pop() || "").toLowerCase();

    // PDFs: try `pdftotext -layout` first. If the binary's missing OR
    // the PDF is image-only (scanned hall ticket, syllabus screenshot
    // saved as PDF), the output will be empty / a couple of whitespace
    // characters. In that case fall back to rasterising each page with
    // `pdftoppm` and running the images through Ollama vision. That
    // covers the "image-only PDF" case which was the actual bug behind
    // "Adret says it can't see the curriculum in my Hall Ticket".
    if (ext === "pdf") {
      const { spawn } = require("node:child_process");
      const os = require("node:os");
      const path = require("node:path");
      const result = await new Promise((resolve) => {
        const chunks = [];
        const errs = [];
        const p = spawn("pdftotext", ["-layout", filePath, "-"], { windowsHide: true });
        p.stdout.on("data", (d) => chunks.push(d));
        p.stderr.on("data", (d) => errs.push(d));
        p.on("error", (err) => resolve({ ok: false, error: err.message }));
        p.on("close", (code) => {
          if (code !== 0 && chunks.length === 0) {
            resolve({ ok: false, error: errs.join("") || `pdftotext exited ${code}` });
            return;
          }
          resolve({ ok: true, text: Buffer.concat(chunks).toString("utf8") });
        });
      });

      const extractedText = result.ok ? String(result.text || "") : "";
      // Heuristic: anything under ~30 chars after stripping whitespace is
      // effectively "nothing" — almost certainly an image-only PDF.
      const cleaned = extractedText.replace(/\s+/g, "").trim();
      if (result.ok && cleaned.length >= 30) {
        return { ok: true, text: extractedText, kind: "pdf" };
      }

      // FALLBACK: PDF → PNG pages → vision. Uses pdftoppm (also poppler).
      // Cap at 5 pages so we don't blow the model's context on a 50-page
      // doc. Each page is sent as its own vision message; we concatenate
      // results into one text block.
      const tmpDir = await fsMod.mkdtemp(path.join(os.tmpdir(), "adret-pdf-"));
      const prefix = path.join(tmpDir, "page");
      const rasterised = await new Promise((resolve) => {
        const errs = [];
        // -r 150 = 150dpi, enough resolution for OCR without huge images.
        // -f 1 -l 5 = pages 1 through 5 (cap so we don't blow context).
        const p = spawn("pdftoppm", ["-r", "150", "-f", "1", "-l", "5", "-png", filePath, prefix], { windowsHide: true });
        p.stderr.on("data", (d) => errs.push(d));
        p.on("error", (err) => resolve({ ok: false, error: err.message }));
        p.on("close", (code) => {
          if (code !== 0) resolve({ ok: false, error: errs.join("") || `pdftoppm exited ${code}` });
          else resolve({ ok: true });
        });
      });

      if (!rasterised.ok) {
        // Cleanup attempt + clear error.
        try { await fsMod.rm(tmpDir, { recursive: true, force: true }); } catch {}
        return {
          ok: false,
          error: result.ok && cleaned.length === 0
            ? "This PDF has no embedded text (likely scanned). Install poppler's pdftoppm for the image-OCR fallback, or send the page as a PNG/JPG directly."
            : "Couldn't run pdftotext or pdftoppm. Install poppler (Windows: `winget install poppler-utils`, macOS: `brew install poppler`) — or send the page as a PNG/JPG directly.",
        };
      }

      // Read every generated page file (pdftoppm names them
      // <prefix>-1.png, <prefix>-2.png …) and feed each to vision.
      const files = (await fsMod.readdir(tmpDir))
        .filter((f) => f.endsWith(".png"))
        .sort();
      const visionParts = [];
      for (const f of files) {
        const full = path.join(tmpDir, f);
        const buf = await fsMod.readFile(full);
        const b64 = buf.toString("base64");
        const r = await ollama.chat({
          model,
          system:
            "You are an OCR engine. Extract every piece of textual content " +
            "you see in the image — names, registration numbers, dates, " +
            "subject codes, subject names, times, room/venue, instructions. " +
            "Preserve the original tabular layout for tables. Do NOT " +
            "summarise. Output the extracted text verbatim and nothing else.",
          user: `Extract the text from this image (PDF page).`,
          images: [b64],
          temperature: 0.1,
        });
        if (r?.ok && r.content) visionParts.push(`--- Page ${f} ---\n` + r.content);
      }
      // Cleanup.
      try { await fsMod.rm(tmpDir, { recursive: true, force: true }); } catch {}

      if (visionParts.length === 0) {
        return {
          ok: false,
          error: "Couldn't read this PDF — pdftotext returned nothing and the vision fallback produced no output. Try a clearer scan or a different model (e.g. `ollama pull llama3.2-vision`).",
        };
      }
      return {
        ok: true,
        text: visionParts.join("\n\n"),
        kind: "pdf-vision",
      };
    }

    // Images: feed straight to Ollama vision. The model returns the text
    // it sees in the image. Works on screenshots of timetables, calendar
    // photos, syllabus pages, etc.
    if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) {
      const buf = await fsMod.readFile(filePath);
      const b64 = buf.toString("base64");
      const r = await ollama.chat({
        model,
        system:
          "You are an OCR engine. Extract every piece of textual content you " +
          "see in the image — dates, times, subject names, deadlines, " +
          "instructions. Preserve the original layout where useful (tables, " +
          "lists). Do NOT summarise or rephrase. Output the extracted text " +
          "and nothing else.",
        user: "Extract the text from this image.",
        images: [b64],
        temperature: 0.1,
      });
      if (r?.ok) return { ok: true, text: r.content || "", kind: "image" };
      return { ok: false, error: r?.error || "vision extract failed" };
    }

    // Plain text — read it back verbatim.
    if (["txt", "md", "csv", "log", "json"].includes(ext)) {
      const txt = await fsMod.readFile(filePath, "utf8");
      return { ok: true, text: txt, kind: "text" };
    }

    return {
      ok: false,
      error: `Unsupported file type: ${ext}. Supported: pdf, png, jpg, txt, md, csv, json.`,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle("ollama:eveningReview", async (_e, opts = {}) => {
  // Assemble the full end-of-day context server-side so the renderer just
  // says "give me the review" — no need to gather completed tasks, time
  // totals etc. on the JSX side.
  try {
    const isoToday = new Date().toISOString().slice(0, 10);
    const dbh = db._db();
    const completedToday = dbh
      .prepare(
        `SELECT id, title, category, course_code
           FROM tasks
          WHERE completed = 1
            AND date(completed_at) = date(?)
          ORDER BY completed_at DESC LIMIT 30`,
      )
      .all(isoToday);
    const openTasks = db.listTasks({ kind: "task", completed: false }) || [];
    const checkin = db.getCheckinByDate(isoToday) || null;
    const timeTotals = db.activityTotalsOn(isoToday) || {};
    return await ollama.eveningReview({
      checkin,
      completedToday,
      timeTotals,
      openTasks,
      model: opts.model,
    });
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
// Return the best installed chat model (so the renderer can default to it).
ipcMain.handle("ollama:best", async () => ({ model: await ollama.autoPickBest() }));
// Manual "Start Ollama" button in Settings.
ipcMain.handle("ollama:start", () => ollama.ensureRunning({ timeoutMs: 15000 }));
ipcMain.handle("ollama:ping", () => ollama.ping().then((ok) => ({ ok })));
// Which models suit this PC, and getting them.
const powerSaver = require("./services/power-saver.cjs");
ipcMain.handle("power:state", () => powerSaver.state());
ipcMain.handle("power:set", (_e, mode) => powerSaver.set(mode));
ipcMain.handle("power:toggle", () => powerSaver.toggle());
const aiSetup = require("./services/ai-setup.cjs");
aiSetup.onChange((state) => emit("ai:changed", state));
ipcMain.handle("ai:state", (_e, again) => aiSetup.state({ again: again === true }));
ipcMain.handle("ai:get", (_e, names) => aiSetup.get(names));
ipcMain.handle("ai:stop", () => aiSetup.stop());
for (const name of ["start", "halt", "update", "uninstall", "remove", "rest", "settle", "clear"]) ipcMain.handle(`ai:${name}`, (_e, value) => aiSetup[name](value));
ipcMain.handle("ai:folder", async () => shell.openPath((await aiSetup.state()).folder));
ipcMain.handle("ai:move", async () => {
  const r = await dialog.showOpenDialog(mainWindow, { title: "Pick a folder for the AI models", properties: ["openDirectory", "createDirectory"] });
  return r.canceled || !r.filePaths[0] ? aiSetup.state() : aiSetup.move(r.filePaths[0]);
});
ipcMain.handle("burnout:latestReport", () => db.latestBurnoutReport());
ipcMain.handle("burnout:recent", (_e, days) => db.recentBurnoutReports(days || 7));

// --- github ---
ipcMain.handle("github:fetchUser", (_e, username) =>
  github.fetchUser(username),
);
ipcMain.handle("github:fetchRepos", (_e, username) =>
  github.fetchRepos(username),
);
ipcMain.handle("github:fetchLanguages", (_e, fullName) =>
  github.fetchLanguages(fullName),
);
ipcMain.handle("github:rateLimit", () => github.rateLimit());

// --- people / repos ---
ipcMain.handle("people:list", (_e, filter) => db.listPeople(filter));
ipcMain.handle("people:upsert", (_e, person) => db.upsertPerson(person));
ipcMain.handle("people:delete", (_e, id) => db.deletePerson(id));
ipcMain.handle("people:deleteBulk", (_e, ids) => db.deletePeople(ids));
ipcMain.handle("people:deleteAll", () => db.deleteAllPeople());
ipcMain.handle("people:findDuplicates", () => db.findDuplicateGroups());
ipcMain.handle("people:merge", (_e, { keepId, mergeIds } = {}) =>
  db.mergePeople(keepId, mergeIds || []),
);
ipcMain.handle("people:repos", (_e, personId) => db.listRepos(personId));
ipcMain.handle("people:sync", (_e, personId) => github.syncPerson(personId));

// Sync state cache — lives in the main process so it survives page
// switches in the renderer. Each sync function is wrapped in a guard
// that (a) refuses to start a second concurrent run and (b) keeps the
// latest progress snapshot so a returning UI can re-paint itself
// without waiting for the next event tick.
const _syncState = {
  gh:  { active: false, total: 0, done: 0, ok: 0, err: 0, current: null, rateLimited: false, resetAt: null, finishedAt: null, lastResult: null },
  cp:  { active: false, total: 0, done: 0, ok: 0, err: 0, current: null, finishedAt: null, lastResult: null },
};
function setSync(kind, patch) {
  _syncState[kind] = { ..._syncState[kind], ...patch };
}
ipcMain.handle("sync:status", () => _syncState);

ipcMain.handle("people:syncAll", async (_e, opts) => {
  if (_syncState.gh.active) {
    return { ok: false, error: "already-running", status: _syncState.gh };
  }
  setSync("gh", { active: true, total: 0, done: 0, ok: 0, err: 0, current: null, rateLimited: false, resetAt: null });
  emit("people:syncProgress", _syncState.gh);
  try {
    const res = await github.syncAll((p) => {
      setSync("gh", p);
      emit("people:syncProgress", _syncState.gh);
    }, opts || {});
    setSync("gh", { active: false, finishedAt: new Date().toISOString(), lastResult: res });
    emit("people:syncProgress", _syncState.gh);
    return res;
  } catch (err) {
    setSync("gh", { active: false, finishedAt: new Date().toISOString(), lastResult: { ok: false, error: err.message } });
    emit("people:syncProgress", _syncState.gh);
    return { ok: false, error: err.message };
  }
});

// --- CP (competitive programming) ---
ipcMain.handle("cp:fetchPerson", (_e, personId) => cp.fetchAllForPerson(personId));
ipcMain.handle("cp:fetchAll", async (_e, opts) => {
  if (_syncState.cp.active) {
    return { ok: false, error: "already-running", status: _syncState.cp };
  }
  setSync("cp", { active: true, total: 0, done: 0, ok: 0, err: 0, current: null });
  emit("cp:progress", _syncState.cp);
  try {
    const res = await cp.fetchAllPeople((p) => {
      setSync("cp", p);
      emit("cp:progress", _syncState.cp);
    }, opts || {});
    setSync("cp", { active: false, finishedAt: new Date().toISOString(), lastResult: res });
    emit("cp:progress", _syncState.cp);
    return res;
  } catch (err) {
    setSync("cp", { active: false, finishedAt: new Date().toISOString(), lastResult: { ok: false, error: err.message } });
    emit("cp:progress", _syncState.cp);
    return { ok: false, error: err.message };
  }
});
ipcMain.handle("cp:stats", (_e, personId) => db.listCpStats(personId));
ipcMain.handle("cp:submissions", (_e, personId, limit) =>
  db.recentCpSubmissions(personId, limit ?? 20),
);
ipcMain.handle("cp:self", () => cp.fetchSelf());
ipcMain.handle("cp:selfCached", () => cp.selfCached());
ipcMain.handle("cp:leaderboard", (_e, platform, opts) =>
  db.cpLeaderboard(platform, opts || {}),
);

// --- interests / projects (still in db; Interests page was merged into Tasks) ---
ipcMain.handle("interests:list", () => db.listInterests());
ipcMain.handle("interests:upsert", (_e, item) => db.upsertInterest(item));
ipcMain.handle("interests:delete", (_e, id) => db.deleteInterest(id));

// --- backup / restore ---
ipcMain.handle("backup:export", () => backup.exportDb());
ipcMain.handle("backup:import", lock.guard(() => backup.importDb()));
ipcMain.handle("backup:info", () => backup.dbInfo());

// --- activity / time log ---
ipcMain.handle("activity:add", (_e, entry) => activity.addEntry(entry));
// Manual backfill — user logs an activity that happened earlier today
// (library reading 2-4 pm, LeetCode 1h, video lecture 30 min, etc.) so
// it shows up in Top apps + the AI sees it next time it builds context.
// Saves as a real activity_sessions row with source='manual' and
// computed start/end timestamps.
ipcMain.handle("activity:addManual", (_e, p = {}) => {
  try {
    const dur = Math.max(1, Math.round(+p.minutes || 0));
    if (!dur) return { ok: false, error: "Duration required" };
    const title = (p.title || "").trim() || "manual activity";
    const category = p.category || "neutral";
    // Resolve start time. Caller can pass startedAtIso, or just
    // hours-ago, or omit (defaults to "ended now, ran for `dur` min").
    let startMs;
    if (p.startedAtIso) {
      const d = new Date(p.startedAtIso);
      if (!Number.isNaN(+d)) startMs = +d;
    }
    if (!startMs && Number.isFinite(+p.hoursAgo)) {
      startMs = Date.now() - (+p.hoursAgo) * 3600 * 1000 - dur * 60 * 1000;
    }
    if (!startMs) startMs = Date.now() - dur * 60 * 1000;
    const start = new Date(startMs);
    const end = new Date(startMs + dur * 60 * 1000);
    const iso = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
    db.addActivitySession({
      date: iso,
      source: "manual",
      app: title,
      window_title: p.kind || null,
      category,
      started_at: start.toISOString(),
      ended_at: end.toISOString(),
      minutes: dur,
      note: p.description || null,
    });
    return { ok: true, date: iso, startedAtIso: start.toISOString(), minutes: dur };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle("activity:list", (_e, opts) => activity.listEntries(opts));
ipcMain.handle("activity:delete", (_e, id) => activity.deleteEntry(id));
ipcMain.handle("activity:todayTotals", () => activity.todayTotals());
ipcMain.handle("activity:buckets", (_e, date) => db.listBuckets(date));
ipcMain.handle("activity:clearAll", lock.guard(() => db.clearAllActivity()));

// --- leisure timer (explicit user-declared breaks) ---
ipcMain.handle("leisure:active", () => db.activeLeisure());
ipcMain.handle("leisure:start", (_e, opts) => db.startLeisure(opts || {}));
ipcMain.handle("leisure:extend", (_e, mins) => db.extendLeisure(mins));
ipcMain.handle("leisure:stop", () => db.stopLeisure());
ipcMain.handle("leisure:recent", (_e, opts) => db.recentLeisure(opts || {}));
ipcMain.handle("schedule:clearAll", () => db.clearAllSchedule());
ipcMain.handle("activity:weekTotals", () => activity.weekTotals());
ipcMain.handle("activity:recentPushes", (_e, opts) =>
  activity.recentPushes(opts),
);
ipcMain.handle("activity:totalsOn", (_e, isoDate) => db.activityTotalsOn(isoDate));
ipcMain.handle("activity:trend", (_e, days) => db.activityTrend(days ?? 7));
ipcMain.handle("activity:weekWork", () => db.weekWorkSummary());
ipcMain.handle("activity:topApps", (_e, isoDate, limit) => db.topAppsOn(isoDate ?? today(), limit ?? 10));
ipcMain.handle("activity:topAppsRange", (_e, start, end, limit) => db.topAppsRange(start, end ?? today(), limit ?? 10));
ipcMain.handle("activity:hourProfile", (_e, start, end) => db.hourProfile(start, end ?? today()));
ipcMain.handle("topics:overview", (_e, opts) => {
  try { return require("./services/topics.cjs").overview(opts || {}); }
  catch (e) { return { error: e.message, topics: [] }; }
});
ipcMain.handle("topics:follow", (_e, key, on) => require("./services/topics.cjs").follow(key, on !== false));
ipcMain.handle("topics:saveNote", (_e, key) => {
  try { return require("./services/topics.cjs").saveNote(key); }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle("points:summary", (_e, opts) => {
  try { return require("./services/points.cjs").summary(opts || {}); }
  catch (e) { return { error: e.message }; }
});
ipcMain.handle("activity:timerStats", (_e, start, end) => {
  const rows = db.activitySessionsRange(start, end ?? today()).filter((s) => s.source === "timer");
  const st = require("./services/obsidian/review.cjs").timerStats(rows);
  return { ...st, longest: st.longest ? { title: st.longest.title, minutes: st.longest.minutes } : null };
});
ipcMain.handle("activity:focusBlocks", (_e, isoDate, limit) =>
  db.focusBlocksOn(isoDate ?? today(), limit ?? 12),
);
ipcMain.handle("activity:daySummary", (_e, isoDate) =>
  db.daySummaryOn(isoDate ?? today()),
);
ipcMain.handle("activity:feed", (_e, opts) => db.listActivityFeed(opts || {}));
ipcMain.handle("activity:openApps", () => listOpenApps());
ipcMain.handle("people:heatStrips", (_e, ids, days) =>
  db.pushHeatStripsFor(ids || [], days || 14),
);

// --- live timer (universal "what am I doing now") ---
// Singleton row in live_timer + a broadcast on change so any component can
// react. Stopping/expiring writes the elapsed time into activity_sessions
// so it shows up in Top apps / week totals.
function broadcastTimer(payload) {
  emit("timer:update", payload);
  refreshTray();
}

// Mirror productive timers to the phone's focus blocker, exactly like Zen
// does. The phone polls GET /focus and nudges/bounces distraction apps —
// so starting a plain task timer on desktop now also guards the phone
// (e.g. Instagram reels mid focus block ⇒ mobile nudge). Zen owns the
// focus channel while it's active; we never fight it from here.
function timerEndsAtIso(row) {
  const start = new Date(row.started_at).getTime();
  const totalMin = (+row.planned_minutes || 0) + (+row.extended_minutes || 0);
  if (!Number.isFinite(start) || !totalMin) return null;
  return new Date(start + totalMin * 60000).toISOString();
}
function mirrorTimerFocus(row) {
  if (db.activeZenSession?.()) return; // zen already published its block
  if (row && row.category === "productive") {
    routine.pushFocus?.({
      active: true,
      title: row.title || "Focus block",
      mode: "timer",
      intensity: "notify", // plain timer = gentle phone reminder only
      endsAt: timerEndsAtIso(row),
    }).catch?.(() => {});
  } else {
    routine.pushFocus?.({ active: false }).catch?.(() => {});
  }
}
// Auto-detect what an unnamed timer is for: fuzzy-match the foreground
// window title against open tasks (shared significant words); fall back to
// the window itself. Returns null when there's nothing usable on screen.
async function detectTimerContext() {
  try {
    const fg = await activityTracker.currentWindow?.();
    const open = (db.listTasks?.({ kind: "task" }) || [])
      .filter((t) => !t.completed)
      .sort((a, b) => (a.priority || 3) - (b.priority || 3));
    const winText = `${fg?.app || ""} ${fg?.title || ""}`.toLowerCase();
    if (winText.trim()) {
      let best = null;
      let bestScore = 0;
      for (const t of open) {
        const words = String(t.title || "").toLowerCase().split(/[^a-z0-9+#]+/)
          .filter((w) => w.length >= 4);
        const score = words.filter((w) => winText.includes(w)).length;
        if (score > bestScore) { best = t; bestScore = score; }
      }
      if (best && bestScore >= 1) {
        return { title: best.title, task_id: best.id, category: "productive" };
      }
    }
    if (fg?.title || fg?.app) {
      const label = String(fg.title || fg.app).trim().slice(0, 60);
      return {
        title: `${fg.app}${fg.title ? ` — ${label}` : ""}`.slice(0, 80),
        category: fg.category === "productive" ? "productive" : undefined,
      };
    }
    // Nothing on screen — fall back to the top open task.
    if (open[0]) return { title: open[0].title, task_id: open[0].id, category: "productive" };
  } catch { /* detection is best-effort */ }
  return null;
}

ipcMain.handle("timer:active", () => db.getActiveTimer());
// A recap of the block, when the user turned that on. The one before may still be writing its summary.
function recordFocus(timer, tries = 0) {
  const plan = require("./services/recall-focus.cjs").plan({ timer, on: db.getSetting("recall.focus") === "1" });
  if (!plan) return;
  if (!recall.status().active) { recall.start(plan); return; }
  if (tries < 8) setTimeout(() => { if (db.getActiveTimer()?.started_at === timer.started_at) recordFocus(timer, tries + 1); }, 30_000).unref?.();
}
async function startTimerFromUI(_e, p) {
  // If something is already running, finish it cleanly first.
  const existing = db.getActiveTimer();
  if (existing && p?.preserveExisting) return { ok: false, error: "A timer is already running. Finish or stop it first." };
  const activeZen = db.activeZenSession?.();
  if (activeZen?.mode === "locked" && !zenCanEnd(activeZen, "stopped")) {
    return lockedZenStopError(activeZen);
  }
  if (existing) finishTimerToActivity(existing, "interrupted");
  const params = { ...(p || {}) };
  // No title given → detect from what's on screen / the top task.
  if (!String(params.title || "").trim()) {
    const detected = await detectTimerContext();
    if (detected) {
      params.title = detected.title;
      if (detected.task_id && !params.task_id) params.task_id = detected.task_id;
      if (detected.category && !params.category) params.category = detected.category;
    }
  }
  if (activeZen) dropShield("interrupted");
  const row = db.startTimer(params);
  broadcastTimer(row);
  if (!armShield(row, params.shield)) mirrorTimerFocus(row);
  // Optional Spotify focus playlist auto-play. Defined later in the file
  // (after the spotify service is required); guarded with typeof so we
  // don't blow up if the helper hasn't loaded yet.
  if (typeof _maybeStartFocusMusic === "function") _maybeStartFocusMusic(row);
  recordFocus(row);
  return row;

}
ipcMain.handle("timer:start",startTimerFromUI);
const focusAssist=require('./services/focus-assist.cjs');
ipcMain.handle('accountability:state',()=>accountability.state());
for(const name of ['savePreferences','snooze','resume','grant','endException'])ipcMain.handle(`accountability:${name}`,(_e,value)=>{const no=['savePreferences','snooze','grant'].includes(name)&&lock.refuse();if(no)throw Error(no.error);const result=accountability[name](value);emit('accountability:changed');return result;});
const checkActions=require('./services/check-actions.cjs');
async function answerCheck(value){
  const result=await checkActions.run(value?.id,value?.action,{
    stop:at=>stopCurrentTimer(at),
    focus:async input=>focusAssist.start(input,p=>startTimerFromUI(null,p)),
    open:route=>{focusMainWindow();emit('nav:goto',{route});},
    stuck:about=>showCaptureWindow({stuck:about}),
  });
  require('./services/desktop-alert.cjs').dismiss(value?.id);
  emit('accountability:changed');emit('focus:changed');
  return result;
}
ipcMain.handle('accountability:answer',(_e,value)=>answerCheck(value));
let accountabilityPoll;
function startAccountability(){
  accountability.initialize();
  const tick=async()=>{try{
    if(attention.closely(new Date(),db.getActiveTimer()))await activityTracker.glance();
    const now=new Date(),tracker=activityTracker.status?.();
    const idleSeconds=require('electron').powerMonitor.getSystemIdleTime();
    const context={category:tracker?.running?tracker.current?.category:undefined,tracking:!!tracker?.running,
      classes:timetable.today()?.classes||[],idleSeconds,idle:idleSeconds>120};
    const item=accountability.due(now,context);
    if(!item){
      const recap=require('./services/nightly.cjs').cycle(now,context);
      if(recap)notifier.fire({kind:'evening',title:recap.title,body:recap.body,payload:{recap}});
      return;
    }
    // Over a full-screen game or film only a drift question is worth the interruption. The rest waits.
    if(foregroundProbe.isFullscreen()&&item.type!=='drift_prompt'&&!mainWindow?.isFocused())return;
    // In Adret while it is in front, otherwise a notification. Never both.
    const inside=!!mainWindow?.isFocused()&&accountability.preferences().popups;
    if(!accountability.delivered(item,now,inside?'app':'card'))return;
    if(inside)emit('accountability:prompt',{...item,actions:checkActions.list(item),at:now.toISOString()});
    else notifier.fire({kind:'accountability',title:item.title,body:item.message,actions:checkActions.list(item),tag:item.id,payload:{route:'focus-accountability',eventId:item.id}});
  }catch(error){console.warn('[accountability]',error.message);}};
  // Half a minute is enough on a calm block. Right after a detour the next look comes sooner.
  const later=ms=>{clearTimeout(accountabilityPoll);accountabilityPoll=setTimeout(async()=>{await tick();later(watchClosely()?10000:30000);},ms);accountabilityPoll.unref?.();};
  const watchClosely=()=>{try{return attention.closely(new Date(),db.getActiveTimer());}catch{return false;}};
  later(45000);
}

ipcMain.handle('focus:state',()=>focusAssist.state());
ipcMain.handle('focus:manual',(_e,value)=>{const result=focusAssist.manual(value);emit('focus:changed');return result;});
ipcMain.handle('focus:history',(_e,value)=>focusAssist.history(value));
// The buttons on the card shown when a timer runs out.
async function afterTimer(action,timer){
  if(db.getActiveTimer())return;
  let next={mode:'rest',title:'Break',planned_minutes:5};
  if(action==='again'){
    const from=new Date(Date.now()-86400000).toLocaleDateString('en-CA');
    const last=timer?.category==='productive'?timer:require('./services/session-log.cjs').history(from,today()).rows.find(r=>r.category==='productive');
    const open=last?.task_id&&db.rawTask?.(last.task_id);
    const title=last?.title||'Focus';
    next={title,outcome:title,task_id:open&&!open.completed?last.task_id:undefined,planned_minutes:Number(timer?.category==='productive'&&timer.planned_minutes)||25};
  }
  await focusAssist.start(next,p=>startTimerFromUI(null,p));emit('focus:changed');
}
// "Start" on the alert of a planned block: the timer runs to the end of the block.
async function startBlock({taskId,title,until}){
  if(db.getActiveTimer())return;
  const now=new Date(),left=+until.slice(0,2)*60+ +until.slice(3)-now.getHours()*60-now.getMinutes();
  await focusAssist.start({title,outcome:title,task_id:taskId||undefined,planned_minutes:Math.max(5,Math.min(240,left))},p=>startTimerFromUI(null,p));
  emit('focus:changed');
}
// The buttons on a health alert: a walk of so many minutes, or five away from the screen.
async function healthBreak(action,minutes){
  if(db.getActiveTimer())return;
  await focusAssist.start(action==='walk'?{mode:'rest',title:'Walk',planned_minutes:Math.min(60,Number(minutes)||20)}:{mode:'rest',title:'Break',planned_minutes:5},p=>startTimerFromUI(null,p));
  emit('focus:changed');
}
ipcMain.handle('focus:start',async(_e,value)=>{const result=await focusAssist.start(value,p=>startTimerFromUI(_e,p));emit('focus:changed');return result;});
for(const name of ['checkIn','review'])ipcMain.handle(`focus:${name}`,(_e,value)=>{const result=focusAssist[name](value);emit('focus:changed');emit('accountability:changed');return result;});


// Brings Adret forward when a locked folder is opened.
function flashFocusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.flashFrame(true);
    mainWindow.setAlwaysOnTop(true, "floating");
    setTimeout(() => {
      try { mainWindow?.setAlwaysOnTop?.(false); mainWindow?.flashFrame?.(false); } catch {}
    }, 4500);
  } catch {}
}

ipcMain.handle("timer:extend", (_e, mins, at) => extendCurrentTimer(mins, at));
function extendCurrentTimer(mins, at) {
  if(at && db.getActiveTimer()?.started_at!==at)return {ok:false,error:"Timer already ended"};
  const byMinutes = +mins || 5;
  const row = db.extendTimer(byMinutes);
  const activeZen = db.activeZenSession?.();
  if (activeZen) {
    const session = db.extendZenSession?.(byMinutes);
    broadcastZen(session, { timer: row });
  }
  broadcastTimer(row);
  mirrorTimerFocus(row); // refresh the phone's ends_at
  // Keep a focus-guard recall window in lockstep with the task timer.
  try { if (row?.category==='productive'&&recall.status()?.active&&recall.status()?.focusTask) recall.extendSession(byMinutes); } catch {}
  return row;
}
function stopCurrentTimer(expectedStart) {
  const row = db.getActiveTimer();
  if (!row || (expectedStart && row.started_at!==expectedStart)) return { ok: false, error: "Timer already ended" };
  const activeZen = db.activeZenSession?.();
  const completed = timerIsComplete(row);
  if (activeZen?.mode === "locked" && !zenCanEnd(activeZen, "stopped")) {
    return lockedZenStopError(activeZen);
  }
  const out = finishTimerToActivity(row, completed ? "completed" : "stopped");
  db.clearTimer();
  if (activeZen) finishZenSession(completed ? "completed" : "stopped", { stopTimer: false });
  else mirrorTimerFocus(null); // stand the phone blocker down
  broadcastTimer(null);
  return { ok: true, logged: out };
}
ipcMain.handle("timer:stop", (_e,at) => stopCurrentTimer(at));
ipcMain.handle("timer:cancel", () => {
  const row = db.getActiveTimer();
  if (!row) return { ok: false };
  const activeZen = db.activeZenSession?.();
  if (activeZen?.mode === "locked" && !zenCanEnd(activeZen, "cancelled")) {
    return lockedZenStopError(activeZen);
  }
  // Cancel = discard. Only log if more than 60s elapsed so accidental
  // cancels don't pollute the activity stream.
  const logged = Date.now()-Date.parse(row.started_at)>=60000 ? finishTimerToActivity(row, "cancelled") : null;
  if (!logged) focusAssist.discard(row);
  db.clearTimer();
  if (activeZen) finishZenSession("cancelled", { stopTimer: false });
  else mirrorTimerFocus(null);
  broadcastTimer(null);
  return { ok: true, logged };
});

function timerRemainingSeconds(timer) {
  if (!timer) return 0;
  const start = new Date(timer.started_at).getTime();
  const totalSeconds = Math.max(
    0,
    ((+timer.planned_minutes || 0) + (+timer.extended_minutes || 0)) * 60,
  );
  if (!Number.isFinite(start)) return totalSeconds;
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - start) / 1000));
  return Math.ceil(totalSeconds - elapsedSeconds);
}

function timerIsComplete(timer) {
  return timerRemainingSeconds(timer) <= 0;
}

function zenCanEnd(session, reason = "stopped") {
  if (!session || session.mode !== "locked") return true;
  if (reason === "completed" || reason === "expired" || reason === "shutdown") return true;
  const endsAt = new Date(session.ends_at).getTime();
  return Number.isFinite(endsAt) && Date.now() >= endsAt;
}

function lockedZenStopError(session) {
  return {
    ok: false,
    locked: true,
    error: lock.words(session.ends_at),
    session,
  };
}

function finishTimerToActivity(timer, reason) {
  const saved = focusAssist.finish(timer,reason);
  // A timer-linked check must end before a break begins, even on early stop.
  try { if (recall.status()?.active && recall.status()?.focusTask) recall.stop(reason); } catch {}
  if (!saved) return null;
  const minutes = Math.round(saved.minutes);
  const now = new Date(saved.ended_at);
  // Obsidian daily note: one "## Focus" line per finished block (no-op unless enabled).
  obsidianDaily.logFocus({
    title: timer.title, kind: timer.kind,
    category: timer.category || db.categoryForTimerKind(timer.kind),
    startedAt: timer.started_at, endedAt: now.toISOString(), minutes, reason,
  }).catch((e) => console.warn("[obsidian] focus log failed:", e.message));
  // Renderer celebrates finished blocks; send today's productive timer total
  // so it can mark hour milestones.
  let todayMinutes = minutes;
  try {
    todayMinutes = db._db().prepare(`SELECT COALESCE(SUM(minutes), 0) AS m FROM activity_sessions
      WHERE date = ? AND source = 'timer' AND category = 'productive'`).get(today()).m;
  } catch { /* best-effort */ }
  if (reason === "completed" || reason === "expired") try { require("./services/notifier.cjs").timerDone(timer); } catch (e) { console.warn("[notifier.timer]", e.message); }
  emit("focus:finished", {
    title: timer.title || null, kind: timer.kind || null,
    category: timer.category || db.categoryForTimerKind(timer.kind),
    planned: (+timer.planned_minutes || 0) + (+timer.extended_minutes || 0),
    seconds: saved.seconds, minutes, reason: reason || "stopped", todayMinutes,
  });
  return saved;
}

// --- Zen mode ---------------------------------------------------------------
// Watches what is in front during a protected block. A relaxed one reminds; a strict or locked one
// covers the screen until the page is closed or put away.
let zenPoll = null;
const shield = require("./services/shield.cjs");
const zenCover = require("./services/zen-cover.cjs");
let zenLastViolationAt = 0;
let zenLastViolationKey = "";
let zenCandidate = null;
// Looks more often after a distraction, until the task has had a few steady minutes.
const zenWatch = require("./services/close-watch.cjs").create();

function broadcastZen(payload, extra = {}) {
  emit("zen:update", { session: payload, ...extra });
}

function isAdretWindow(fg) {
  const appName = String(fg?.app || "").toLowerCase().replace(/\.exe$/, "");
  return isSelf(appName) || appName === "electron";
}

// A solved puzzle opens one place, an app or a single site, for a few minutes. Never in a locked block.
let zenPass = null;
let zenBlocked = null;
// Places you said belong to this block, when it only reminds.
let zenMine = { session: null, places: [] };
function zenPuzzle(input) {
  const puzzle = require("./services/puzzle.cjs");
  const session = db.activeZenSession?.();
  if (!session || session.mode === "locked" || !zenBlocked) return { expired: true };
  const about = `zen:${session.id}:${zenBlocked}`;
  const r = input?.id ? puzzle.answer(input.id, input.choice) : puzzle.begin(about);
  if (r.done && r.about === about) {
    zenPass = { session: session.id, place: zenBlocked, until: Date.now() + 5 * 60_000 };
    return r;
  }
  return r.expired ? puzzle.begin(about) : r;
}

function zenIsMine({ session, place } = {}) {
  if (!place || db.activeZenSession?.()?.id !== session) return;
  if (zenMine.session !== session) zenMine = { session, places: [] };
  zenMine.places.push(place);
}

function zenViolationReason(session, fg) {
  if (!session || !fg || isAdretWindow(fg)) return null;
  const open = [];
  if (session.mode !== "locked" && zenPass?.session === session.id && Date.now() < zenPass.until) open.push(zenPass.place);
  if (session.mode === "relaxed" && zenMine.session === session.id) open.push(...zenMine.places);
  return shield.reasonWith(session, fg, open, { skip: shield.config().skip, exempt: session.mode === "locked" ? undefined : accountability.allowsApp });
}

const nobodyHere = () => { try { return require("electron").powerMonitor.getSystemIdleTime() > 120; } catch { return false; } };
// One reminder at a time, gone as soon as you are back.
const ZEN_CARD = "zen-reminder";
const hideZenCard = () => { try { require("./services/desktop-alert.cjs").dismiss(ZEN_CARD); } catch { /* nothing on screen */ } };

function startZenMonitor() {
  if (zenPoll) return;
  const run = zenPoll = {};
  const next = () => {
    run.timer = setTimeout(async () => {
      try { await zenTick(); } catch (err) { console.warn("[zen] tick:", err.message); }
      if (zenPoll === run) next();
    }, zenWatch.poll);
  };
  next();
  zenTick().catch((err) => console.warn("[zen] initial tick:", err.message));
}

function stopZenMonitorIfIdle() {
  if (!zenPoll) return;
  if (db.activeZenSession?.()) return;
  clearTimeout(zenPoll.timer);
  zenPoll = null;
  zenWatch.reset();
  hideZenCard();
  zenCover.hide();
  zenLastViolationAt = 0;
  zenLastViolationKey = "";
  zenCandidate = null;
}

async function zenTick() {
  const session = db.activeZenSession?.();
  if (!session) {
    stopZenMonitorIfIdle();
    return;
  }

  if (session.remaining_seconds <= 0) {
    // The timer ends in the same second. Its own ending also tells the user.
    const timer = db.getActiveTimer();
    if (timer && timerIsComplete(timer)) return;
    finishZenSession("completed", { stopTimer: true });
    return;
  }

  const fg = await activityTracker.currentWindow?.();
  if (db.activeZenSession()?.id !== session.id) return;
  if (zenCover.showing()) {
    // It waits for an answer, and goes once something else is in front.
    if (fg && !isAdretWindow(fg) && !zenViolationReason(session, fg)) zenCover.hide();
    return;
  }
  const reason = zenViolationReason(session, fg);
  // Adret's own window in front says nothing about the task.
  zenWatch.look(session.id, !reason, Date.now(), !fg || isAdretWindow(fg) || nobodyHere());
  if (!reason) {
    if (zenCandidate) hideZenCard();
    zenCandidate = null;
    return;
  }

  const topic = attention.topic({exe:fg.app,title:fg.title});
  const place = shield.place(session, fg, reason);
  const key = [session.id, reason, place.key].join('|');
  // Ignore a quick tab switch, but keep explicit blocked-app rules immediate.
  if (reason === 'distraction') {
    const last = zenCandidate;
    zenCandidate = {key, at:Date.now()};
    if (last?.key !== key || zenCandidate.at-last.at > 3*zenWatch.poll) return;
  } else zenCandidate = {key, at:Date.now()};
  const now = Date.now();
  // The cover comes back as soon as the page does. A reminder that often would only be noise.
  const cooldown = session.mode === 'relaxed' ? Math.max(30_000, zenWatch.again) : 0;
  if (key === zenLastViolationKey && now - zenLastViolationAt < cooldown) {
    return;
  }
  zenLastViolationKey = key;
  zenLastViolationAt = now;
  zenBlocked = place.key;
  zenWatch.flag(session.id);

  // The site or a coarse label, as in App activity. Never the page's own title.
  const label = place.site || topic;
  const foreground = { ...fg, title: label, place: place.name, site: place.site };
  const updated = db.recordZenViolation?.({
    app: fg.app,
    title: label,
    reason,
    category: fg.category,
  });
  const payload = { session: updated, foreground, reason };
  emit("zen:violation", payload);
  broadcastZen(updated, { violation: { foreground, reason } });

  if (updated?.mode === "strict" || updated?.mode === "locked") {
    zenCover.show(updated, { app: fg.app, title: fg.title, hwnd: fg.hwnd, place: place.name, site: place.site }, { solve: zenPuzzle, focus: focusMainWindow });
  } else {
    hideZenCard();
    notifier.fire({ title: `Back to ${updated?.title || "your task"}?`, body: `${place.name} is not part of this block.`, kind: "timer-guard", tag: ZEN_CARD,
      payload: { session: session.id, place: place.key }, actions: [{ id: "dismiss", label: "Back to it", main: true }, { id: "mine", label: "It’s for this" }] });
  }
}

function finishZenSession(reason = "stopped", { stopTimer = true, force = false } = {}) {
  const current = db.activeZenSession?.();
  // `force` is the emergency-stop escape hatch: it ends even a locked Zen.
  if (!force && current?.mode === "locked" && !zenCanEnd(current, reason)) {
    broadcastZen(current);
    return lockedZenStopError(current);
  }
  const ended = db.stopZenSession?.(reason);
  if (!ended) return null;
  // The recap of this block ends with it. One started by hand keeps running.
  try { if (recall.status()?.active && recall.status()?.focusTask) recall.stop(reason); } catch {}
  // Tell the phone the focus block is over so its blocker stands down.
  routine.pushFocus?.({ active: false }).catch?.(() => {});
  if (stopTimer) {
    const timer = db.getActiveTimer?.();
    if (timer) finishTimerToActivity(timer, reason);
    db.clearTimer?.();
    broadcastTimer(null);
  }
  broadcastZen(null, { ended });
  stopZenMonitorIfIdle();
  return ended;
}

ipcMain.handle("zen:active", () => db.activeZenSession?.() || null);
/** Publishes a protected block, so the phone blocks for as long and as strictly. */
function pushShield(session) {
  routine.pushFocus?.({ active: true, title: session.title, mode: session.mode, intensity: session.mode, endsAt: session.ends_at }).catch?.(() => {});
}
/** Puts the saved rules on a running focus timer. Returns the session, or null when none apply. */
function armShield(timer, mode = shield.config().mode) {
  if (!timer || timer.category !== "productive" || !["relaxed", "strict", "locked"].includes(mode)) return null;
  if (timerIsComplete(timer)) return null;
  // Same start and length as the timer, so both end together.
  const session = db.startZenSession({ mode, title: timer.title || "Focus", started_at: timer.started_at,
    planned_minutes: (+timer.planned_minutes || 0) + (+timer.extended_minutes || 0), ...shield.lists() });
  startZenMonitor();
  broadcastZen(session, { timer });
  pushShield(session);
  return session;
}
/** Takes the rules off and leaves the timer running. The caller tells the phone what comes next. */
function dropShield(reason) {
  const ended = db.stopZenSession(reason);
  broadcastZen(null, { ended });
  stopZenMonitorIfIdle();
}
ipcMain.handle("shield:state", () => shield.state());
ipcMain.handle("shield:save", (_e, input = {}) => attempt(() => saveShield(input)));
function saveShield(input = {}) {
  const session = db.activeZenSession?.(), timer = db.getActiveTimer?.();
  if (session?.mode === "locked" && !zenCanEnd(session)) return { ok: false, error: lock.words(session.ends_at) };
  const saved = shield.save(input);
  // A running timer follows the change at once. Locking it needs its own yes.
  if (timer?.category === "productive") {
    const now = session?.mode || "off", mode = input.mode === undefined || (saved.mode === "locked" && input.lockNow !== true) ? now : saved.mode;
    if (mode === "off") {
      if (session) { dropShield("stopped"); mirrorTimerFocus(timer); }
    } else if (!session || session.mode !== mode) armShield(timer, mode);
    else broadcastZen(db.updateZenRules(session.id, shield.lists()));
  }
  return { ok: true, ...shield.state() };
}
// Programs to choose from: open now first, then the ones used lately.
ipcMain.handle("shield:apps", () => shieldApps());
async function shieldApps() {
  const from = new Date(Date.now() - 21 * 86400000), day = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, "0")}-${String(from.getDate()).padStart(2, "0")}`;
  const open = await listOpenApps(), used = db.topAppsRange(day, today(), 50).filter((a) => !/phone|mobile|android/i.test(a.sources || ""));
  const seen = new Set([NAME.toLowerCase(), "electron", "explorer", "applicationframehost", "textinputhost", "systemsettings", "idle (away)"]), rows = [];
  for (const [items, isOpen] of [[open, true], [used, false]]) for (const { app } of items) {
    const key = String(app || "").toLowerCase().replace(/\.exe$/, "");
    if (!key || seen.has(key) || /^com\.|[\\/]/.test(key)) continue;
    seen.add(key);
    rows.push({ app: key, open: isOpen });
  }
  return rows.slice(0, 40);
}

// ── Emergency stop ─────────────────────────────────────────────────────────
// Kill whatever focus is running — plain timer AND/OR Zen, bypassing even a
// locked Zen. Reachable three ways: the desktop button (focus:emergencyStop),
// or a remote request from the phone that the watcher below picks up.
function emergencyStopFocus(reason = "emergency") {
  const zen = db.activeZenSession?.();
  const timer = db.getActiveTimer?.();
  const stopped = { zen: !!zen, timer: !!timer };
  // Only a locked block costs one. Everything else can be stopped the usual way.
  if (zen && !zenCanEnd(zen, reason) && !require("./services/emergency-stop.cjs").spend()) {
    // A phone that already cleared its own copy learns that the block goes on.
    pushShield(zen);
    broadcastZen(zen);
    return { ok: false, error: `Today's emergency stops are used up. This block ends at ${new Date(zen.ends_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.` };
  }
  if (zen) {
    // force:true → ends a locked Zen too; stopTimer:true also clears the timer.
    finishZenSession(reason, { stopTimer: true, force: true });
  } else if (timer) {
    finishTimerToActivity(timer, reason);
    db.clearTimer?.();
    mirrorTimerFocus(null);
    broadcastTimer(null);
  } else {
    // Nothing local, but still clear the cloud flag so phones reflect it.
    routine.pushFocus?.({ active: false }).catch?.(() => {});
  }
  emit("focus:stopped", { reason, ...stopped });
  return { ok: true, stopped };
}
ipcMain.handle("focus:emergencyStop", () => emergencyStopFocus("emergency-desktop"));

// Watcher: while a local timer or Zen is running, poll the cloud focus row for
// a stop_requested_at (set by POST /focus/stop from any device) and honour it.
// PUT /focus clears the flag on every real publish, so a fresh block can never
// be killed by a stale request, and we only act on a timestamp we haven't seen.
let lastHandledStopAt = "";
function focusStopTick() {
  // A slow first launch can reach this before the database is open.
  if (!db._db()) return;
  const timer = db.getActiveTimer?.(), zen = db.activeZenSession?.();
  if (!timer && !zen) return;
  const blockStart = timer?.started_at || zen?.started_at;
  const identity = JSON.stringify([timer?.started_at,zen?.id]);
  routine.getFocusState?.().then((f) => {
    const at = f?.stop_requested_at;
    const currentTimer=db.getActiveTimer?.(),currentZen=db.activeZenSession?.();
    if (identity!==JSON.stringify([currentTimer?.started_at,currentZen?.id]))return;
    if (at && at !== lastHandledStopAt && at > lastHandledStopAt &&
        Number.isFinite(Date.parse(at)) && Date.parse(at)>=Date.parse(blockStart)) {
      lastHandledStopAt = at;
      emergencyStopFocus("emergency-remote");
    }
  }).catch(() => {});
}
setInterval(focusStopTick, 6000);

// live_timer persists through restarts. Expire it here even with no renderer.
setInterval(() => {
  try {
    if (!app.isReady() || !db._db()) return;
    const row=db.getActiveTimer();
    if (!row || !timerIsComplete(row)) return;
    try { if (timerRemainingSeconds(row)>-90) notifier.notifyTimerEnd(); } catch (e) { console.warn('[timer.notify]',e.message); }
    stopCurrentTimer(row.started_at);
  } catch (e) { console.warn('[timer.expiry]',e.message); }
}, 1000).unref();

// --- per-date class overrides (cancel/move/replace/add for one day) ---
ipcMain.handle("schedule:overridesForDate", (_e, isoDate) =>
  db.listClassOverrides(isoDate),
);
ipcMain.handle("schedule:setOverride", (_e, isoDate, classId, patch) =>
  db.setClassOverride(isoDate, classId, patch || {}),
);
ipcMain.handle("schedule:addExtraClass", (_e, isoDate, payload) =>
  db.addExtraClass(isoDate, payload || {}),
);
ipcMain.handle("schedule:clearOverride", (_e, isoDate, classId) => {
  db.clearClassOverride(isoDate, classId || null);
  return { ok: true };
});
ipcMain.handle("schedule:deleteOverrideById", (_e, id) => {
  db.deleteClassOverrideById(id);
  return { ok: true };
});

// --- desktop active-window tracker ---
const attention=require('./services/attention.cjs');
let appIcons;
ipcMain.handle('tracker:icons',(_e,names)=>(appIcons??=require('./services/app-icons.cjs').fromSystem(app)).get(names));
ipcMain.handle('tracker:breakdown',(_e,days,date)=>attention.breakdown(days,date||undefined));
ipcMain.handle('tracker:options',(_e,p)=>{if(!p)return attention.options();const no=lock.refuse();if(no)throw Error(no.error);return attention.configure(p);});
ipcMain.handle("tracker:start", () => activityTracker.start(emitTrackerEvent));
ipcMain.handle("tracker:stop", lock.guard(() => activityTracker.stop()));
ipcMain.handle("tracker:status", () => activityTracker.status());
// Currently open windows (focused first), deduped per exe with inferred
// category — Zen's app picker uses this so you can allow/block what's
// literally on screen right now, not just today's tracked apps.
ipcMain.handle("tracker:openApps", async () => {
  try {
    const [wins, current] = await Promise.all([
      activityTracker.getVisibleWindows(),
      activityTracker.currentWindow(),
    ]);
    const byExe = new Map();
    if (current?.app) {
      byExe.set(String(current.app).toLowerCase(), {
        app: current.app,
        title: current.title || "",
        focused: true,
        category: current.category || activityTracker.inferCategory(current.app, current.title || ""),
      });
    }
    for (const w of wins || []) {
      if (!w.exe) continue;
      const key = String(w.exe).toLowerCase();
      const prev = byExe.get(key);
      // Keep the focused instance's title when an app has multiple windows.
      if (!prev || (w.focused && !prev.focused)) {
        byExe.set(key, {
          app: w.exe,
          title: w.title || "",
          focused: !!w.focused,
          category: activityTracker.inferCategory(w.exe, w.title || ""),
        });
      }
    }
    return [...byExe.values()].sort((a, b) => (b.focused ? 1 : 0) - (a.focused ? 1 : 0));
  } catch {
    return [];
  }
});
ipcMain.handle("tracker:categorize", (_e, app, category) => {
  const no = lock.refuse();
  if (no) return no;
  // Two-step override:
  //   1. Persist the rule so future tracker ticks (and mobile syncs) pick
  //      up the new category.
  //   2. Retroactively rewrite the last 30 days of activity_sessions for
  //      that app so the user sees the change reflected immediately in
  //      Top apps + the daily category breakdown. Works for desktop exes
  //      AND android package names (the storage key/value is generic).
  db.setSetting("activity.overrides." + String(app).toLowerCase(), category);
  const r = db.reclassifyAppCategory(app, category, { days: 30 });
  return { ok: true, updated: r.updated };
});

// --- roadmap import + folder lock ---
// Import goals from a roadmap-tracker HTML file → kind:'task' rows tagged
// 'roadmap'. The renderer picks the file via dialog:pickFile, then calls this.
ipcMain.handle("roadmap:import", (_e, filePath) => roadmap.importFromFile(filePath));
ipcMain.handle("roadmap:stats", () => roadmap.stats());

ipcMain.handle("folderLock:status", () => folderLock.status());
ipcMain.handle("folderLock:start", () => folderLock.start());
ipcMain.handle("folderLock:stop", lock.guard(() => folderLock.stop()));
ipcMain.handle("folderLock:arm", (_e, cfg) => folderLock.arm(cfg || {}));
ipcMain.handle("folderLock:setConfig", lock.guard((_e, cfg) => folderLock.setConfig(cfg || {})));
ipcMain.handle("folderLock:addFolder", async () => {
  const res = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] });
  if (res.canceled || !res.filePaths[0]) return folderLock.status();
  const r = folderLock.addFolder(res.filePaths[0]);
  return { ...folderLock.status(), error: r.ok ? null : r.error };
});
ipcMain.handle("folderLock:removeFolder", lock.guard((_e, p) => { folderLock.removeFolder(p); return folderLock.status(); }));

// --- mobile wellbeing (ADB) ---
ipcMain.handle("wellbeing:devices", () => wellbeing.devices());
ipcMain.handle("wellbeing:diagnose", () => wellbeing.diagnose());
ipcMain.handle("wellbeing:syncNow", () => wellbeing.syncNow());

// --- mobile wellbeing (cloud — no USB) ---
// Pulls the phone's Digital Wellbeing usage from the shared sync API and
// writes it into activity_sessions(source='mobile'). Credentials are shared
// with the routine guard's desktop pairing.
ipcMain.handle("wellbeing:cloudStatus", () => wellbeing.cloudConfigured());
ipcMain.handle("wellbeing:pullCloud", async (_e, opts) => {
  const res = await wellbeing.pullFromCloud(opts || {});
  if (res?.ok) emit("activity:refresh", { source: "manual-pull", days: res.daysWritten || 0 });
  return res;
});
ipcMain.handle("wellbeing:setCloudAuto", async (_e, on) => {
  db.setSetting("wellbeing.cloud.auto", on ? "1" : "0");
  startCloudWellbeingAutoSync();
  // Kick an immediate pull when enabling so the user sees data right away.
  if (on) { try { await wellbeing.pullFromCloud(); } catch {} }
  return wellbeing.cloudConfigured();
});

// Background pull loop — re-checks the setting each tick and self-gates, so a
// single interval covers enable/disable without teardown bookkeeping.
let _cloudWellbeingTimer = null;
const CLOUD_WELLBEING_INTERVAL_MS = 15 * 60_000;
function startCloudWellbeingAutoSync() {
  if (_cloudWellbeingTimer) return;
  const cycle = async () => {
    try {
      const status = wellbeing.cloudConfigured();
      if (status.auto && status.paired) {
        // Push first (tasks/routine up), then pull (phone usage + phone task
        // completions down) so each cycle is a full round-trip.
        try {
          if (routine.getConfig?.().syncEnabled) await routine.syncNow();
        } catch { /* push is best-effort */ }
        const pulled = await wellbeing.pullFromCloud();
        // Fresh phone rows landed — tell the dashboard to repaint the graph
        // and phone filter instead of waiting for a manual refresh.
        if (pulled?.ok) emit("activity:refresh", { source: "cloud-pull", days: pulled.daysWritten || 0 });
      }
    } catch { /* non-fatal */ }
  };
  _cloudWellbeingTimer = setInterval(cycle, CLOUD_WELLBEING_INTERVAL_MS);
  // The phone should not wait a whole interval for today's plan after a start.
  setTimeout(cycle, 20_000).unref?.();
  if (_cloudWellbeingTimer.unref) _cloudWellbeingTimer.unref();
}

// --- battery-report-derived desktop screen time (Windows only) ---
ipcMain.handle("battery:supported", () => ({ ok: true, supported: batteryReport.supported() }));
ipcMain.handle("battery:run", (_e, duration) => batteryReport.run(duration ?? 14));
ipcMain.handle("battery:latest", () => batteryReport.latest());
ipcMain.handle("battery:syncToActivity", (_e, duration) =>
  batteryReport.syncToActivity({ duration: duration ?? 14 }),
);


// --- import by link ---
ipcMain.handle("import:preview", (_e, url) => importLinks.previewUrl(url));
ipcMain.handle("import:commit", (_e, list) => importLinks.importCandidates(list));

// --- repo detail + Ollama summary ---
ipcMain.handle("repo:exportAll", async (_e, options = {}) => {
  const format = options.format === "md" ? "md" : "json";
  const extension = format === "md" ? "md" : "json";

  try {
    const snapshot = repoExport.buildSnapshot();
    if (!snapshot.stats.repositories) {
      return {
        ok: false,
        error: "No cached repositories yet. Sync GitHub from the People page first.",
      };
    }

    const result = await dialog.showSaveDialog(mainWindow, {
      title:
        format === "md"
          ? "Export GitHub catalog for ChatGPT"
          : "Export GitHub repository catalog",
      defaultPath: `adret-github-repos-${today()}.${extension}`,
      filters: [
        {
          name: format === "md" ? "ChatGPT-ready Markdown" : "Structured JSON",
          extensions: [extension],
        },
      ],
    });
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true };
    }

    const expectedSuffix = `.${extension}`;
    const filePath = result.filePath.toLowerCase().endsWith(expectedSuffix)
      ? result.filePath
      : result.filePath + expectedSuffix;
    await fs.promises.writeFile(
      filePath,
      repoExport.serialize(snapshot, format),
      "utf8",
    );
    return {
      ok: true,
      format,
      fileName: path.basename(filePath),
      peopleCount: snapshot.stats.people_with_cached_repositories,
      repoCount: snapshot.stats.repositories,
      summaryCount: snapshot.stats.repositories_with_ai_summary,
    };
  } catch (error) {
    return {
      ok: false,
      error: error?.message || "Could not export the GitHub repository catalog.",
    };
  }
});

ipcMain.handle("repo:detail", async (_e, repoId) => {
  try {
    const detail = await github.fetchRepoDetail(repoId);
    const cached = db.getRepoSummary(repoId);
    return { ok: true, ...detail, about: repoStudy.about(detail.readme), cached: cached?.payload ?? null, cachedModel: cached?.model ?? null };
  } catch (err) {
    return { ok: false, error: err.message, code: err.code };
  }
});
ipcMain.handle("repo:summarize", async (_e, { repoId, ownRepos, model }) => {
  try {
    const detail = await github.fetchRepoDetail(repoId);
    const res = await ollama.summarizeRepo({
      repo: { ...detail.repo, languages: Object.keys(detail.languages || {}) },
      readme: detail.readme,
      ownRepos: ownRepos || [],
      paths: detail.paths || [],
      manifests: detail.manifests || {},
      treeTruncated: !!detail.treeTruncated,
      model,
    });
    if (res.ok && typeof repoId === "number") db.saveRepoSummary(repoId, res, res.model || model || null);
    return res;
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle("repo:listByPerson", (_e, personId) => db.listRepos(personId));
// Topic search across cached repos (local + person-attributed).
ipcMain.handle("repo:searchLocal", (_e, q, limit) =>
  db.searchAllRepos(q, limit || 80),
);

// Batch-summarize repos that either have no AI summary or were summarized
// before the latest push. Lets "Browse repos" become semantic — the
// stored payload includes oneliner / architecture / tech_stack which
// searchAllRepos folds into its match hay. Emits a progress event per
// repo so a UI can show the queue burning down.
ipcMain.handle(
  "repo:summarizeAll",
  async (event, { force, max, model } = {}) => {
    try {
      const dbh = db._db();
      const rows = dbh
        .prepare(
          `SELECT r.id, r.name, r.full_name, r.pushed_at, rs.created_at AS summarized_at
             FROM repos r
             LEFT JOIN repo_summaries rs ON rs.repo_id = r.id
            ORDER BY r.pushed_at DESC NULLS LAST`,
        )
        .all();
      // Stale = never summarized OR pushed after last summary.
      const stale = rows.filter((r) => {
        if (force) return true;
        if (!r.summarized_at) return true;
        if (!r.pushed_at) return false;
        return r.pushed_at > r.summarized_at;
      });
      const limit = Math.max(1, Math.min(50, +max || 10));
      const queue = stale.slice(0, limit);
      const results = [];
      for (let i = 0; i < queue.length; i++) {
        const r = queue[i];
        try { event.sender.send("repo:summarizeProgress", { i, total: queue.length, current: r.name }); } catch {}
        try {
          const detail = await github.fetchRepoDetail(r.id);
          const res = await ollama.summarizeRepo({
            repo: { ...detail.repo, languages: Object.keys(detail.languages || {}) },
            readme: detail.readme,
            ownRepos: [],
            paths: detail.paths || [],
            manifests: detail.manifests || {},
            treeTruncated: !!detail.treeTruncated,
            model,
          });
          if (res?.ok) {
            db.saveRepoSummary(r.id, res, res.model || model || null);
            results.push({ id: r.id, ok: true });
          } else {
            results.push({ id: r.id, ok: false, error: res?.error });
          }
        } catch (err) {
          results.push({ id: r.id, ok: false, error: err.message });
        }
      }
      try { event.sender.send("repo:summarizeProgress", { i: queue.length, total: queue.length, done: true }); } catch {}
      return {
        ok: true,
        totalStale: stale.length,
        processed: queue.length,
        remaining: Math.max(0, stale.length - queue.length),
        results,
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },
);
ipcMain.handle("repo:summarizeStats", () => {
  const dbh = db._db();
  const total = dbh.prepare("SELECT COUNT(*) AS c FROM repos").get().c;
  const withSummary = dbh
    .prepare(
      `SELECT COUNT(*) AS c FROM repos r
         JOIN repo_summaries rs ON rs.repo_id = r.id
        WHERE r.pushed_at IS NULL OR rs.created_at >= r.pushed_at`,
    )
    .get().c;
  return { total, withSummary, stale: total - withSummary };
});
// Public GitHub search — "what has the community built for this topic".
ipcMain.handle("repo:searchPublic", (_e, q, opts) =>
  github.searchPublicRepos(q, opts || {}),
);

// File tree + content for the interactive walkthrough panel. Cheap calls
// — github.fetchTree caches via the underlying ETag, so repeat hits are
// effectively free.
ipcMain.handle("repo:tree", async (_e, fullName) => {
  try {
    const tree = await github.fetchTree(fullName);
    if (!tree) return { ok: false, error: "Tree not available" };
    const paths = (tree.tree || [])
      .filter((n) => n.type === "blob")
      .map((n) => ({ path: n.path, size: n.size || 0 }));
    return { ok: true, paths, truncated: !!tree.truncated };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle(
  "repo:fileContent",
  async (_e, { fullName, path, maxBytes } = {}) => {
    try {
      const text = await github.fetchFileContent(fullName, path, maxBytes || 16000);
      return { ok: true, content: text || "" };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },
);
// Study a repository: route, sections, explanations, checks, saved progress.
const repoStudy = require("./services/repo-study.cjs");
const studyFiles = new Map(); // "owner/name/path" -> sections, so moving back is instant
async function studyFile(fullName, path) {
  const key = fullName + "/" + path;
  if (!studyFiles.has(key)) {
    const text = await github.fetchFileContent(fullName, path, 400000);
    if (text === null) throw new Error("GitHub did not return this file. It may be too large or not text.");
    if (text.includes("\0")) throw new Error("This is not a text file.");
    if (studyFiles.size > 60) studyFiles.delete(studyFiles.keys().next().value);
    studyFiles.set(key, repoStudy.sections(path, text));
  }
  return studyFiles.get(key);
}
const studyHandle = (name, run) => ipcMain.handle(name, async (event, args) => {
  try { return { ok: true, ...(await run(args || {}, event)) }; } catch (err) { return { ok: false, error: err.message }; }
});
async function studyContext({ fullName, path, part, why }) {
  const file = await studyFile(fullName, path);
  if (!file.parts[part]) throw new Error("This section no longer exists.");
  const repo = await github.findRepo(fullName).catch(() => ({ full_name: fullName }));
  return { repo, path, why, file, part: file.parts[part] };
}
async function studyJson(prompt, model) {
  explainer.stop(true);
  const r = await ollama.chat({ ...STUDY_MODEL, ...prompt, model, temperature: 0.2 });
  if (!r.ok) throw new Error(r.error);
  return JSON.parse(r.content);
}
studyHandle("study-repo:list", () => ({ items: repoStudy.list(db._db()) }));
studyHandle("study-repo:hide", ({ fullName }) => { repoStudy.hide(db._db(), fullName); return { items: repoStudy.list(db._db()) }; });
studyHandle("study-repo:remove", ({ fullName }) => { repoStudy.remove(db._db(), fullName); return { items: repoStudy.list(db._db()) }; });
studyHandle("study-repo:open", async ({ ref }) => {
  const repo = await github.findRepo(ref), tree = await github.fetchTree(repo.full_name);
  if (!tree?.tree) throw new Error("This repository is empty or not available.");
  const files = tree.tree.filter((n) => n.type === "blob").map((n) => ({ path: n.path, size: n.size || 0 }));
  const { name, full_name, description, url, language, stars, topics } = repo;
  return { repo: { name, full_name, description, url, language, stars, topics }, files, truncated: !!tree.truncated, ...repoStudy.open(db._db(), repo, files) };
});
studyHandle("study-repo:file", async ({ fullName, path }) => ({ ...(await studyFile(fullName, path)), saved: repoStudy.saved(db._db(), fullName, path) }));
studyHandle("study-repo:place", (args) => { repoStudy.place(db._db(), args); return {}; });
studyHandle("study-repo:mark", (args) => ({ done: repoStudy.mark(db._db(), args) }));
const STUDY_MODEL = { numCtx: 8192, think: false, keepAlive: "20m" };
const explainer = require("./services/study-ahead.cjs").createExplainer(({ model, system, user }, opts) =>
  ollama.chatStream({ ...STUDY_MODEL, model, system, messages: [{ role: "user", content: user }], temperature: 0.3, ...opts }));
const studyKey = (a) => [a.fullName, a.path, a.part, a.model, a.simpler ? "simpler" : "", a.question || ""].join("\n");
const studyPrompt = (args) => async () => {
  const c = await studyContext(args);
  return { model: args.model, ...(args.question ? repoStudy.askPrompt(c, String(args.question).slice(0, 1000)) : repoStudy.explainPrompt(c, args.simpler)) };
};
studyHandle("study-repo:explain", async (args, event) => {
  const r = await explainer.get(studyKey(args), studyPrompt(args), (text) => { if (!event.sender.isDestroyed()) event.sender.send("study-repo:text", { id: args.id, text }); });
  if (r.text && !args.question) {
    const c = await studyContext(args);
    repoStudy.mark(db._db(), { fullName: args.fullName, path: args.path, part: args.part, title: c.part.title, total: c.file.parts.length, explanation: r.text });
  }
  return r;
});
studyHandle("study-repo:ahead", async (args) => { await explainer.ahead(studyKey(args), studyPrompt(args)); return {}; });
studyHandle("study-repo:stop", ({ all } = {}) => { explainer.stop(all); return {}; });
// Loading a model from disk can take half a minute, so it starts when a repository opens.
studyHandle("study-repo:warm", async ({ model }) => { if (model) await ollama.warm(model, STUDY_MODEL); return {}; });
studyHandle("study-repo:check", async (args) => studyJson(repoStudy.checkPrompt(await studyContext(args)), args.model));
studyHandle("study-repo:grade", async (args) => studyJson(repoStudy.gradePrompt(await studyContext(args), args.question, args.expected, String(args.answer).slice(0, 2000)), args.model));
studyHandle("study-repo:recap", async ({ fullName, route, model }) => studyJson(repoStudy.recapPrompt(db._db(), await github.findRepo(fullName), route), model));
function savedReposOf(username) {
  const me = db._db().prepare("SELECT id FROM people WHERE LOWER(github_username) = LOWER(?)").get(username);
  return me ? db.listRepos(me.id) || [] : [];
}
studyHandle("study-repo:explore", () => repoStudy.explore(db._db(), (db.getSetting("github.username") || "").trim()));
studyHandle("study-repo:mine", async () => {
  const username = (db.getSetting("github.username") || "").trim();
  if (!username) return { items: [] };
  const saved = savedReposOf(username), rows = saved.length ? saved : (await github.fetchRepos(username, { includeForks: false })) || [];
  return { items: rows.map((r) => ({ name: r.name, full_name: r.full_name || username + "/" + r.name })) };
});
// Public projects on the same subject, with the reason each one matched.
studyHandle("study-repo:similar", async ({ ref }) => {
  let repo = await github.findRepo(ref);
  const known = repoStudy.terms(repo);
  if (known.topics.length + known.about.length < 4) repo = { ...repo, readme: repoStudy.opening(await github.fetchReadme(repo.full_name).catch(() => "")) };
  const subject = repoStudy.terms(repo);
  if (!subject.topics.length && !subject.about.length) return { items: [], thin: true };
  const queries = repoStudy.queries(repo);
  if (!queries.length) return { items: [], thin: true };
  const results = await Promise.all(queries.map((q) => github.searchPublicRepos(q, { limit: 20 })));
  if (results.every((r) => !r.ok)) throw new Error(results[0].error);
  return { items: repoStudy.rank(repo, results.flatMap((r) => r.items || [])) };
});
// Multi-signal similarity scoring. We don't just look at the primary
// language — we score each of the user's repos against the target on:
//   - languages overlap (count of shared, weighted by surface area)
//   - topics overlap (GitHub `topics` array — strong framework signal)
//   - keyword overlap in name + description (catches "react", "express",
//     "nextjs", "tauri" etc. when topics aren't set)
// Topics + name keywords are heavier signals than a shared language alone,
// so a user's React project compared to a target React project beats two
// random Python repos that just happen to share `python`.

// `topics` may arrive as either an array (live GitHub) or a JSON-encoded
// TEXT string (from the DB). Coerce to an array of lowercase strings.
function asTopicsArray(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.filter(Boolean).map((s) => String(s).toLowerCase());
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v);
      return Array.isArray(parsed)
        ? parsed.filter(Boolean).map((s) => String(s).toLowerCase())
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function scoreSimilarity(target, mine) {
  const tLangs = new Set((target.languages || []).map((s) => s.toLowerCase()));
  const tTopics = new Set(asTopicsArray(target.topics));
  const tKeywords = new Set(
    (
      (target.name || "") + " " +
      (target.description || "") + " " +
      [...tTopics].join(" ")
    )
      .toLowerCase()
      .split(/[^a-z0-9+]+/)
      .filter((w) => w.length >= 3),
  );

  const mLangs = mine.language ? [mine.language.toLowerCase()] : [];
  const mTopics = asTopicsArray(mine.topics);
  const mKeywords = (
    (mine.name || "") + " " +
    (mine.description || "") + " " +
    mTopics.join(" ")
  )
    .toLowerCase()
    .split(/[^a-z0-9+]+/)
    .filter((w) => w.length >= 3);

  const overlapLangs = mLangs.filter((l) => tLangs.has(l));
  const overlapTopics = mTopics.filter((t) => tTopics.has(t));
  const ignored = new Set(['the','for','from','and','with','this','that','using','project','app','based','built','tool','your','you','are','into','web','https','com','www','github','http',...overlapTopics,...overlapLangs]);
  const overlapKeywords = [...new Set(mKeywords.filter(k => tKeywords.has(k) && !ignored.has(k)))];

  // Score: language=2, topic=4, keyword=1. Topics are the strongest
  // framework signal so they get the biggest weight.
  const score =
    overlapLangs.length * 2 +
    overlapTopics.length * 4 +
    overlapKeywords.length * 1;

  return { score, overlapLangs, overlapTopics, overlapKeywords };
}

ipcMain.handle(
  "repo:similarToMine",
  async (_e, { repoId, myUsername } = {}) => {
    try {
      const detail = await github.fetchRepoDetail(repoId);
      const targetMeta = {
        name: detail?.repo?.name || "",
        description: detail?.repo?.description || "",
        languages: [...new Set([...Object.keys(detail?.languages || {}),detail?.repo?.language].filter(Boolean))],
        topics: detail?.repo?.topics || [],
      };
      const username = (myUsername || db.getSetting("github.username") || "")
        .trim();
      if (!username) {
        return {
          ok: false,
          error: "no-username",
          message: "Set your GitHub username in Settings → Integrations → GitHub.",
        };
      }

      // 1) Fast path — DB lookup if the user is already a person + synced.
      let myRepos = savedReposOf(username);

      // 2) Fallback — live GitHub fetch. Cheap (one API call) and always
      // current. We don't try to persist these because they're "yours";
      // we just want to render the compare panel.
      let liveFetched = false;
      if (!myRepos.length) {
        try {
          const live = await github.fetchRepos(username, { includeForks: false });
          myRepos = (live || []).map((r) => ({
            id: r.id || `live-${r.name}`,
            name: r.name,
            full_name: r.full_name,
            description: r.description,
            url: r.html_url || r.url,
            language: r.language,
            topics: r.topics || [],
            stars: r.stargazers_count ?? r.stars ?? 0,
            forks: r.forks_count ?? r.forks ?? 0,
            pushed_at: r.pushed_at,
          }));
          liveFetched = true;
        } catch (err) {
          return {
            ok: false,
            error: "github-fetch-failed",
            message: `Could not fetch ${username}'s repos: ${err.message}`,
          };
        }
      }

      const matches = myRepos
        .filter(r => !detail.repo?.full_name || r.full_name?.toLowerCase() !== detail.repo.full_name.toLowerCase())
        .map((r) => {
          // Some DB rows have topics as a JSON string column; parse it.
          let topics = r.topics;
          if (typeof topics === "string") {
            try { topics = JSON.parse(topics); } catch { topics = []; }
          }
          if (!Array.isArray(topics)) topics = [];
          const sim = scoreSimilarity(targetMeta, { ...r, topics });
          return {
            repo: { ...r, topics },
            ...sim,
          };
        })
        .filter((m) => m.score > 0)
        .sort((a, b) => b.score - a.score || (b.repo.stars || 0) - (a.repo.stars || 0))
        .slice(0, 12);

      return {
        ok: true,
        matches,
        target: targetMeta,
        viaLive: liveFetched,
        myUsername: username,
        myRepoCount: myRepos.length,
      };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },
);

// Pull a deeper compare between the target repo and one of the user's
// repos. Fetches both repos' tree + manifests + READMEs, then asks
// Ollama to produce a structured comparison: shared patterns, what each
// does differently, what the user's repo could borrow. Optional
// follow-up Q&A keeps the conversation grounded in BOTH project contexts.
ipcMain.handle(
  "repo:compareWithMine",
  async (_e, { repoId, mineFullName, history, question, model } = {}) => {
    try {
      const targetDetail = await github.fetchRepoDetail(repoId);
      // Mine is identified by full_name (live or DB). Find a repoId if the
      // DB has it; otherwise fetch tree + readme directly.
      const dbh = db._db();
      const myRow = mineFullName
        ? dbh
            .prepare("SELECT id FROM repos WHERE LOWER(full_name) = LOWER(?)")
            .get(mineFullName)
        : null;
      let mineDetail;
      if (myRow) {
        mineDetail = await github.fetchRepoDetail(myRow.id);
      } else if (mineFullName) {
        // Live path — assemble the same shape from primitive fetches.
        const [tree, readme, languages] = await Promise.all([
          github.fetchTree(mineFullName).catch(() => null),
          github.fetchReadme(mineFullName).catch(() => null),
          github.fetchLanguages(mineFullName).catch(() => ({})),
        ]);
        mineDetail = {
          repo: { full_name: mineFullName, name: mineFullName.split("/")[1] },
          paths: tree?.tree
            ? tree.tree.filter((n) => n.type === "blob").map((n) => n.path).slice(0, 200)
            : [],
          readme,
          languages,
          manifests: {},
        };
      } else {
        return { ok: false, error: "no mineFullName" };
      }

      // Run the comparison. If `question` is set, treat it as a chat
      // follow-up; otherwise produce the initial structured comparison.
      const r = await ollama.compareRepos({
        target: {
          ...targetDetail.repo,
          languages: Object.keys(targetDetail.languages || {}),
          paths: targetDetail.paths || [],
          readme: targetDetail.readme,
          manifests: targetDetail.manifests || {},
        },
        mine: {
          ...mineDetail.repo,
          languages: Object.keys(mineDetail.languages || {}),
          paths: mineDetail.paths || [],
          readme: mineDetail.readme,
          manifests: mineDetail.manifests || {},
        },
        history: history || [],
        question: question || null,
        model,
      });
      return r;
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },
);
// Live commits via the GitHub API for the push-card expand panel.
// Defaults to the last 14 days; capped at 20 commits per call.
ipcMain.handle("repo:recentCommits", async (_e, { fullName, days, limit } = {}) => {
  try {
    return { ok: true, ...(await github.recentCommits(fullName, { days, limit })) };
  } catch (err) {
    return { ok: false, error: err.message, code: err.code };
  }
});
// Project Q&A — gathers the same rich context as summarizeRepo + recent
// commits and asks Ollama. The renderer keeps the conversation; we just
// answer the latest question.
let repoChat = null;
ipcMain.handle("repo:chatStop", () => { repoChat?.abort(); });
ipcMain.handle("repo:chat", async (event, { repoId, fullName, question, history, model, request } = {}) => {
  repoChat?.abort();
  const mine = (repoChat = new AbortController());
  explainer.stop(true);
  try {
    let detail = null;
    let cachedSummary = null;
    if (repoId) {
      detail = await github.fetchRepoDetail(repoId);
      const cached = db.getRepoSummary(repoId);
      cachedSummary = cached?.payload || null;
    } else if (fullName) {
      const dbh = db._db();
      const repo = dbh.prepare(`SELECT * FROM repos WHERE full_name = ?`).get(fullName);
      if (repo) detail = await github.fetchRepoDetail(repo.id);
    }
    const repoForCtx = detail?.repo
      ? { ...detail.repo, languages: Object.keys(detail.languages || {}) }
      : { full_name: fullName };

    // Recent commits for grounding "what's been done" questions.
    let recentCommits = [];
    try {
      recentCommits = await github.fetchCommits(repoForCtx.full_name, { limit: 25 });
    } catch { /* swallow */ }

    // A question that names files gets their code, not a guess from their names.
    const files = [];
    for (const path of repoStudy.named(question, detail?.paths || [])) {
      const text = await github.fetchFileContent(repoForCtx.full_name, path, 200000).catch(() => null);
      if (text && !text.includes("\0")) files.push({ path, text });
    }
    return await ollama.chatAboutRepo({
      files,
      signal: mine.signal,
      onDelta: (text) => { if (!event.sender.isDestroyed()) event.sender.send("repo:chatText", { request, text }); },
      repo: repoForCtx,
      readme: detail?.readme || null,
      paths: detail?.paths || [],
      manifests: detail?.manifests || {},
      treeTruncated: !!detail?.treeTruncated,
      recentCommits,
      cachedSummary,
      history,
      question,
      model,
    });
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Per-commit chat — fetches the commit detail (with diffs) and asks Ollama.
ipcMain.handle("commit:detail", async (_e, { fullName, sha } = {}) => {
  try {
    const detail = await github.fetchCommitDetail(fullName, sha);
    if (!detail) return { ok: false, error: "Commit not found or not accessible." };
    return { ok: true, ...detail };
  } catch (err) {
    return { ok: false, error: err.message, code: err.code };
  }
});
ipcMain.handle("commit:chat", async (_e, { fullName, sha, question, history, model } = {}) => {
  try {
    const commit = await github.fetchCommitDetail(fullName, sha);
    if (!commit) return { ok: false, error: "Commit not found." };
    const dbh = db._db();
    const repoRow = dbh.prepare(`SELECT * FROM repos WHERE full_name = ?`).get(fullName);
    return await ollama.chatAboutCommit({
      repo: repoRow || { full_name: fullName },
      commit,
      history,
      question,
      model,
    });
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// CP per-person Ollama summary. Caller passes a personId; we pull the
// stats + cached recent submissions and ask the model for topics +
// strengths. For "self" the renderer can pass personId=null and the
// snapshot from cp.self.
ipcMain.handle("cp:summarize", async (_e, { personId, name, model } = {}) => {
  try {
    let person, stats = {}, submissions = [];
    if (personId) {
      const dbh = db._db();
      person = dbh.prepare(`SELECT id, name FROM people WHERE id = ?`).get(personId);
      stats = (db.listCpStats?.(personId) || []).reduce((acc, row) => {
        try { acc[row.platform] = JSON.parse(row.stats || '{}'); } catch {}
        return acc;
      }, {});
      // recentCpSubmissions takes positional args (personId, limit). Earlier
      // code passed an object which made better-sqlite3 throw "Too few
      // parameter values were provided" because the prepared statement
      // ended up with NaN as the LIMIT.
      submissions = db.recentCpSubmissions?.(personId, 60) || [];
    } else {
      person = { name: name || "you" };
      try {
        const raw = db.getSetting("cp.self.snapshot");
        if (raw) stats = JSON.parse(raw);
      } catch { /* ignore */ }
      // Self has no person_id row; skip submissions to avoid the same bug.
      submissions = [];
    }
    return await ollama.summarizeCpActivity({ person, stats, submissions, model });
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Ask Ollama "what changed in the last N days" — given live commits.
ipcMain.handle("repo:summarizeRecentChanges", async (_e, {repoId,fullName,days,commits}={}) => {
  const repo=db._db().prepare('SELECT full_name FROM repos WHERE id=?').get(repoId);
  if(!repo||repo.full_name!==fullName)return {ok:false,error:'Refresh this repository and try again.'};
  if(!Array.isArray(commits)){
    const since=new Date(Date.now()-Math.max(1,Math.min(90,+days||14))*86400000).toISOString();
    try{commits=await github.fetchCommits(fullName,{since,limit:30});}
    catch{return {ok:false,error:'Could not load commits from GitHub.'};}
  }
  return require('./services/commit-summary.cjs').summarize(repo,commits);
});

// --- spotify (oauth + transport) ---
const spotify = require("./services/spotify.cjs");
ipcMain.handle("spotify:connect", () =>
  spotify.connect({ BrowserWindow, session }),
);
ipcMain.handle("spotify:disconnect", () => spotify.disconnect());
ipcMain.handle("spotify:status", () => spotify.status());
ipcMain.handle("spotify:nowPlaying", () => spotify.nowPlaying());
ipcMain.handle("spotify:play", (_e, uri) => spotify.play(uri));
ipcMain.handle("spotify:pause", () => spotify.pause());
ipcMain.handle("spotify:next", () => spotify.next());
ipcMain.handle("spotify:previous", () => spotify.previous());
ipcMain.handle("spotify:myPlaylists", (_e, limit) => spotify.myPlaylists(limit));
ipcMain.handle("spotify:searchPlaylists", (_e, q, limit) =>
  spotify.searchPlaylists(q, limit),
);
ipcMain.handle("spotify:setFocusPlaylist", (_e, p) =>
  spotify.setFocusPlaylist(p || {}),
);
ipcMain.handle("spotify:setAutoPlayFocus", (_e, on) =>
  spotify.setAutoPlayFocus(!!on),
);
ipcMain.handle("spotify:setClientId", (_e, id) => spotify.setClientId(id));
ipcMain.handle("spotify:playFocusPlaylist", () => spotify.playFocusPlaylist());
ipcMain.handle("spotify:devices", () => spotify.devices());
ipcMain.handle("spotify:setShuffle", (_e, on) => spotify.setShuffle(!!on));
ipcMain.handle("spotify:setRepeat", (_e, state) => spotify.setRepeat(state));
ipcMain.handle("spotify:setVolume", (_e, v) => spotify.setVolume(v));
ipcMain.handle("spotify:seek", (_e, ms) => spotify.seek(ms));
ipcMain.handle("spotify:transferTo", (_e, id, startPlaying) =>
  spotify.transferTo(id, !!startPlaying),
);
ipcMain.handle("spotify:queue", (_e, uri) => spotify.addToQueue(uri));
ipcMain.handle("spotify:recent", (_e, n) => spotify.recent(n));
ipcMain.handle("spotify:topTracks", (_e, n) => spotify.topTracks(n));
ipcMain.handle("spotify:likedSongs", (_e, n) => spotify.likedSongs(n));
ipcMain.handle("spotify:isTrackSaved", (_e, uri) => spotify.isTrackSaved(uri));
ipcMain.handle("spotify:saveTrack", (_e, uri) => spotify.saveTrack(uri));
ipcMain.handle("spotify:unsaveTrack", (_e, uri) => spotify.unsaveTrack(uri));

// ── Playlist Manager IPC handlers ─────────────────────────────────────────
// All long-running ops accept an onProgress callback that pushes live
// updates to the renderer via `spotify:progress` so the UI can show a bar.
function _spProg(event) {
  return (p) => { try { event.sender.send("spotify:progress", p); } catch { /* win closed */ } };
}
ipcMain.handle("spotify:exportSyncLiked", (e, opts) =>
  spotify.exportSyncLiked(opts || {}, _spProg(e)));
ipcMain.handle("spotify:sortPlaylist", (e, opts) =>
  spotify.sortPlaylist(opts || {}, _spProg(e)));
ipcMain.handle("spotify:audioDashboard", (e, opts) =>
  spotify.audioDashboard(opts || {}, _spProg(e)));
ipcMain.handle("spotify:detectPlaylistDuplicates", (e, opts) =>
  spotify.detectPlaylistDuplicates(opts || {}, _spProg(e)));
ipcMain.handle("spotify:removeExactDuplicates", (e, opts) =>
  spotify.removeExactDuplicates(opts || {}, _spProg(e)));
ipcMain.handle("spotify:applyMoodArc", (e, opts) =>
  spotify.applyMoodArc(opts || {}, _spProg(e)));
ipcMain.handle("spotify:backupPlaylist", (e, opts) =>
  spotify.backupPlaylist(opts || {}, _spProg(e)));
ipcMain.handle("spotify:listBackups", () => spotify.listBackups());
ipcMain.handle("spotify:restorePlaylist", (e, opts) =>
  spotify.restorePlaylist(opts || {}, _spProg(e)));
ipcMain.handle("spotify:smartFilter", (e, opts) =>
  spotify.smartFilter(opts || {}, _spProg(e)));
ipcMain.handle("spotify:crossPlaylistDupes", (e) =>
  spotify.crossPlaylistDupes(_spProg(e)));
ipcMain.handle("spotify:mergePlaylists", (e, opts) =>
  spotify.mergePlaylists(opts || {}, _spProg(e)));
ipcMain.handle("spotify:timeMachine", (e, opts) =>
  spotify.timeMachine(opts || {}, _spProg(e)));
ipcMain.handle("spotify:createFocusPlaylist", (e, opts) =>
  spotify.createFocusPlaylist(opts || {}, _spProg(e)));

// Auto-play the focus playlist when a productive timer starts, if the
// user opted in. Hooked here (not in the timer service) so we don't
// couple Spotify into the core data layer.
//
// Spotify's Web API can only control playback on an *active* device.
// If nothing is open we try to wake the desktop app (best-effort) and
// retry once. If that still fails, we surface a real notification so
// the user knows WHY the music didn't start instead of silently dying.
async function _maybeStartFocusMusic(timerRow) {
  try {
    if (!timerRow) return;
    if (db.getSetting("spotify.autoPlayFocus") !== "1") return;
    const productiveKinds = new Set(["task", "study", "habit"]);
    const isProductive =
      timerRow.category === "productive" ||
      productiveKinds.has(timerRow.kind);
    if (!isProductive) return;
    const uri = db.getSetting("spotify.focusPlaylistUri");
    if (!uri) return;

    let r = await spotify.play(uri);
    if (!r?.ok && (r?.code === "NO_DEVICES" || r?.code === "NO_ACTIVE_DEVICE")) {
      // No reachable Spotify session -- try to wake the desktop app,
      // wait a couple seconds for it to register, then retry.
      try { await shell.openExternal("spotify:"); } catch { /* may not be installed */ }
      await new Promise((res) => setTimeout(res, 2500));
      r = await spotify.play(uri);
    }

    if (!r?.ok) {
      const reason =
        r?.code === "PREMIUM_REQUIRED"
          ? "Spotify Premium is required for remote playback."
          : r?.code === "NO_DEVICES" || r?.code === "NO_ACTIVE_DEVICE"
            ? "Open Spotify on your desktop or phone, then start the timer again."
            : (r?.error || "Could not start the focus playlist.");
      console.warn("[spotify.autoPlay] failed:", reason);
      try {
        notifier.fire({
          title: "Focus music did not start",
          body: reason,
          kind: "spotify",
        });
      } catch { /* notifier may be off */ }
    } else {
      console.log(
        "[spotify.autoPlay] started focus playlist on",
        r.device || "active device",
      );
    }
  } catch (e) {
    console.warn("[spotify.autoPlay]", e.message);
  }
}

// --- external links ---
ipcMain.handle("ext:open", (_e, url) => links.open(url));
ipcMain.handle("ext:openSpotify", async () => {
  // Try the desktop app first (spotify:), fall back to the web player.
  try {
    await shell.openExternal("spotify:");
    return { ok: true, app: true };
  } catch {
    try {
      await shell.openExternal("https://open.spotify.com");
      return { ok: true, app: false };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }
});

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
