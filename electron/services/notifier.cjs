// Native Windows notifications. The reminder list and delivery receipts
// live in SQLite. Timer warnings still use the live timer's start key.
const reminders=require('./reminders.cjs');
const contests=require('./contests.cjs');
const db = require('./db.cjs');
const timetable = require('./timetable.cjs');
const crypto = require('node:crypto');
const path = require('node:path');
const journalReminders = require('./journal-reminders.cjs');
const workspaceSchedule = require('./workspace-schedule.cjs');

let _Notification = null;       // injected from main.cjs (electron.Notification)
let _enabled = false;
let _intervalRef = null;
const alerts=require('./desktop-alert.cjs');
const toasts=require('./windows-toasts.cjs');
const POLL_MS=10000;
let _popup=null;
const method=()=>db.getSetting('notifications.method')||'auto';
const available=()=>!!(_popup&&method()!=='windows'||_Notification?.isSupported?.()&&method()!=='popup');
let last=null;
const LOOKS={ // kind: [picture, page a click opens, switch in Settings that controls it]
  class:['calendar','upcoming'],schedule:['calendar','upcoming','class'],deadline:['task','tasks'],agenda:['task','plan'],
  timer:['timer','focus'],focus:['phone','focus-activity','timer'],spotify:['play','music','timer'],
  morning:['sun','today'],evening:['moon','today'],'obsidian-weekly':['book','notes','evening'],streak:['flame','plan'],
  accountability:['timer','focus-accountability'],'activity-nudge':['laptop','focus-activity','accountability'],
  'work-pace':['chart','focus-activity','accountability'],'planner-nudge':['bulb','plan','accountability'],'planner-auto':['bulb','plan','accountability'],
  journal:['pen','journal'],personal:['bell',null],practice:['dsa','practice'],project:['cube','today'],workspace:['cube','today'],
  followup:['net','network'],limits:['shield','focus-shield'],'timer-guard':['shield','focus','timer'],contest:['medal','practice'],
  sentinel:['shield','settings'],health:['heart','fitness'],
};
const look=kind=>LOOKS[kind]||LOOKS[kind?.startsWith('timer-')?'timer':'']||['bell',null];
const switchOf=(kind,payload)=>kind==='brief'?(payload?.kind==='evening'?'evening':'morning'):look(kind)[2]||(kind?.startsWith('timer-')?'timer':kind);
function picture(kind,payload){
  let name=look(kind)[0];
  if(kind==='brief')name=payload?.kind==='evening'?'moon':'sun';
  if(kind==='contest')name=['codeforces','leetcode'].find(s=>String(payload?.url).includes(s))||name;
  if(kind==='health')name={move:'foot',bed:'moon',stress:'wind',oxygen:'drop'}[payload?.about]||name;
  return path.join(__dirname,'..','assets','alerts',name+'.png');
}
const pausedUntil=()=>{const t=+db.getSetting('notifications.pausedUntil')||0;return t>Date.now()?t:0;};
// Set by main.cjs: true while the timer is already on screen, in Adret or in the overlay.
let _timerSeen=()=>false;
const watchTimer=fn=>{_timerSeen=fn;};
// Set by main.cjs: true while a film, a game or a talk fills the screen.
let _screenTaken=()=>false;
const watchScreen=fn=>{_screenTaken=fn;};
function dispatch({title,body,kind,payload,actions,tag,ring,time,stay},result){
  const allowed=()=>kind==='test'||(_enabled&&!pausedUntil()&&_kindEnabled(switchOf(kind,payload)));
  if(!allowed()||!available())return false;
  const mode=method();
  const display=()=>kind!=='test'&&db.getSetting('notifications.private')==='1'?
    {title:'New notification',body:'Open the app to read it.',icon:picture()}:{title,body,icon:picture(kind,payload)};
  function click(action){for(const fn of _onClickHandlers){try{fn({kind,payload,action});}catch{}}}
  // Windows toasts cannot carry buttons, so anything with answers uses the Adret card. So does the timer, to match its overlay.
  const colors=db.getSetting('ui.cardColors');
  const mine=kind?.startsWith('timer-');
  const asks=(actions?.length||mine)&&_popup&&mode!=='windows';
  const show=async()=>{
    if(asks){
      if(mine)try{require('electron').shell.beep();}catch{}
      return _popup({...display(),actions,tag,colors,stay,...(db.getSetting('notifications.private')==='1'?{}:{ring,time})},click);
    }
    // Windows says "shown" even while its own notifications are off, so that is asked first.
    const off=mode!=='popup'&&toasts.state()!=='on';
    if(off&&(mode==='windows'||!_popup))throw Error('Notifications are off in Windows.');
    if(mode!=='popup'&&!off){
      try{return await alerts.windows(_Notification,display(),()=>click());}
      catch(error){if(mode==='windows'||!_popup||!allowed())throw error;}
    }
    return _popup({...display(),colors},()=>click());
  };
  function finish(channel,error){
    last={ok:!!channel,channel,at:Date.now(),kind};
    if(!channel)last.error=error?.message||'The alert could not be shown.';
    try{db.setSetting('notifications.lastDelivery',JSON.stringify(last));}catch{}
    try{result?.(last);}catch(e){console.warn('[notifier.receipt]',e.message);}
  }
  show().then(finish,e=>finish(null,e));
  return true;
}
function test(){
  return new Promise(resolve=>{
    if(!dispatch({kind:'test',title:'Notifications work',body:'Reminders will look like this.'},resolve))
      resolve({ok:false,error:'This alert method is unavailable. Choose the card on screen.'});
  });
}
const _seenKeys = new Set();
const _onClickHandlers = [];

// Settings keys
const KEY_ENABLED = 'notifications.enabled';
const KEY_LEAD_CLASS_MIN = 'notifications.classLeadMinutes';
const KEY_LEAD_DEADLINE_MIN = 'notifications.deadlineLeadMinutes';
// Hour-of-day for the morning digest + evening review prompts.
const KEY_MORNING_HOUR = 'notifications.morningHour';
const KEY_EVENING_HOUR = 'notifications.eveningHour';
// Per-kind toggle keys: notifications.kind.{class,deadline,timer,morning,evening,streak}
function KEY_KIND(k) { return `notifications.kind.${k}`; }

const ALL_KINDS = ['class', 'deadline', 'timer', 'morning', 'evening', 'streak', 'accountability', 'journal', 'personal', 'practice', 'project', 'followup', 'limits', 'contest', 'health'];

function _kindEnabled(k) {
  const v = db.getSetting(KEY_KIND(k));
  if (v == null) return true; // default-on
  return v === '1' || v === 'true' || v === true;
}

function _settingNum(key, fallback) {
  const v = db.getSetting(key);
  if (v == null || v === '') return fallback;
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function _classLead() { return _settingNum(KEY_LEAD_CLASS_MIN, 10); }
function _deadlineLead() { return _settingNum(KEY_LEAD_DEADLINE_MIN, 60); }
function hour(key,fallback) {
  const h=Number.parseInt(db.getSetting(key),10);
  return Number.isInteger(h)&&h>=0&&h<24?h:fallback;
}
function _morningHour() { return hour(KEY_MORNING_HOUR,8); }
function _eveningHour() { return hour(KEY_EVENING_HOUR,21); }
function _journalCount() {
  const raw = db.getSetting('notifications.journal.count');
  return raw == null ? 2 : Math.max(0, Math.min(3, parseInt(raw, 10) || 0));
}

function _checkJournal(now) {
  const count = _journalCount();
  if (!count) return;
  const date = journalReminders.localDate(now);
  let salt = db.getSetting('notifications.journal.salt');
  if (!salt) {
    salt = crypto.randomBytes(12).toString('hex');
    db.setSetting('notifications.journal.salt', salt);
  }
  let state;
  try { state = JSON.parse(db.getSetting('notifications.journal.fired') || '{}'); }
  catch { state = {}; }
  const fired = state.date === date && Array.isArray(state.slots) ? state.slots : [];
  const slot = journalReminders.dueSlot(now, journalReminders.slots(date, count, salt), fired);
  if (slot < 0) return;
  db.setSetting('notifications.journal.fired', JSON.stringify({ date, slots: [...fired, slot] }));
  const prompts = [
    'What is one thing worth remembering from today?',
    'Pause for a minute: what changed since this morning?',
    'What would you want to tell your future self?'
  ];
  fire({ title: 'A moment to journal', body: prompts[slot], kind: 'journal' });
}

function _markSeen(key) { _seenKeys.add(key); }
function _alreadySeen(key) { return _seenKeys.has(key); }

// Drop dedup keys for "old" trigger windows so we don't grow forever.
// We bucket by hour, and keep keys for the current and previous hour.
function _gcSeenKeys(nowMs) {
  if (_seenKeys.size < 200) return;
  const cutoff = Math.floor((nowMs - 2 * 3600 * 1000) / (3600 * 1000));
  for (const k of _seenKeys) {
    const m = k.match(/@h(\d+)$/);
    if (!m) continue;
    if (parseInt(m[1], 10) < cutoff) _seenKeys.delete(k);
  }
}

function fire(message){return dispatch(message);}
const pending=new Set();
function withReceipt(message,save,token=JSON.stringify([message.kind,message.payload])){
  if(pending.has(token))return false;
  pending.add(token);
  try{
    const sent=dispatch(message,status=>{pending.delete(token);if(status.ok)save();});
    if(!sent)pending.delete(token);
    return sent;
  }catch(error){pending.delete(token);throw error;}
}

withReceipt.usesReceipt=true;
function _checkClasses(now) {
  const lead = _classLead();
  const tt = timetable.today();
  if (!tt?.classes?.length) return;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  for (const c of tt.classes) {
    if (!c.start_time) continue;
    const [sh, sm] = c.start_time.split(':').map(Number);
    if (sh == null) continue;
    const startMin = (sh || 0) * 60 + (sm || 0);
    const delta = startMin - nowMin;
    if (delta >= 0 && delta <= lead && c.override_status!=='cancelled') {
      const key = crypto.createHash('sha256').update(JSON.stringify([journalReminders.localDate(now),c.id||c.subject,c.start_time])).digest('hex');
      if (reminders.delivered(key))continue;
      withReceipt({
        title: delta <= 1 ? `${c.subject} starts now` : `${c.subject} in ${delta} min`,
        body: [c.start_time+(c.end_time?' to '+c.end_time:''),c.room].filter(Boolean).join(' · '),
        kind: 'class',
        payload: { classId: c.id, subject: c.subject },
      },()=>reminders.delivered(key,+now),key);
    }
  }
}

// Time blocks: planned work says so as it starts, with a way to start it. Anything else gets ten minutes.
function _checkBlocks(now) {
  const day = journalReminders.localDate(now), clock = now.getHours() * 60 + now.getMinutes(), timer = db.getActiveTimer?.();
  for (const e of workspaceSchedule.events(day)) {
    if (e.contest || e.task_done) continue;
    const start = +e.start_time.slice(0, 2) * 60 + +e.start_time.slice(3), delta = start - clock;
    if (e.task_id ? delta > 0 || delta < -4 : delta > 10 || delta < 0) continue;
    // Already on it: nothing to say.
    if (e.task_id && timer?.task_id === e.task_id) continue;
    const key = crypto.createHash('sha256').update(JSON.stringify(['block', day, e.id, e.start_time])).digest('hex');
    if (reminders.delivered(key)) continue;
    const offer = e.task_id && !timer;
    withReceipt({
      title: e.task_id ? `Time for ${e.title}` : delta <= 1 ? `${e.title} starts now` : `${e.title} in ${delta} min`,
      body: e.task_id ? `Planned until ${e.end_time}` : `${e.start_time} to ${e.end_time}`,
      kind: 'schedule',
      actions: offer ? [{ id: 'dismiss', label: 'Not now' }, { id: 'start', label: 'Start', main: true }] : undefined,
      payload: { eventId: e.id, taskId: e.task_id || null, title: e.title, until: e.end_time },
    }, () => reminders.delivered(key, +now), key);
  }
}

function _checkTimer(now) {
  const t = db.getActiveTimer ? db.getActiveTimer() : null;
  if (!t) return;
  const total =
    ((t.planned_minutes || 0) + (t.extended_minutes || 0)) * 60;
  const elapsedSec = Math.floor((now.getTime() - new Date(t.started_at).getTime()) / 1000);
  const remainingSec = total - elapsedSec;
  // Fire once when remaining <= 60s and once when remaining <= 0 (not yet
  // auto-stopped). Keys are tied to the timer's start so a brand new
  // timer with the same kind/title gets fresh notifications.
  if (remainingSec > 0 && remainingSec <= 60) {
    const key = `timer:lowwarn:${t.started_at}`;
    if (!_alreadySeen(key) && !_timerSeen()) {
      withReceipt({
        title: '1 minute left',
        body: t.title,
        kind: 'timer-low',
        payload: { timer: t },
      },()=>_markSeen(key),key);
    }
  } else if (remainingSec <= 0) timerDone(t);
}
/** The card for a timer that ran its course. Quiet when the overlay or Adret already shows it. */
function timerDone(t) {
  const key = `timer:expired:${t.started_at}`;
  if (!_enabled || !_kindEnabled('timer') || _alreadySeen(key)) return;
  if (_timerSeen()) { _markSeen(key); return; }
  const minutes = (t.planned_minutes || 0) + (t.extended_minutes || 0);
  const work = !['rest', 'leisure'].includes(t.category);
  withReceipt({
    title: t.category === 'rest' ? 'Break over' : t.category === 'leisure' ? 'Leisure over' : 'Focus done',
    body: work || !/^(break|leisure)$/i.test(t.title || '') ? t.title : 'Ready when you are',
    kind: 'timer-expired',
    payload: { timer: t },
    ring: true, time: minutes < 60 ? minutes + 'm' : Math.floor(minutes / 60) + 'h' + (minutes % 60 ? ' ' + minutes % 60 + 'm' : ''),
    actions: work ? [{ id: 'dismiss', label: 'Dismiss' }, { id: 'break', label: 'Break' }, { id: 'again', label: 'Repeat', main: true }] : [{ id: 'dismiss', label: 'Dismiss' }, { id: 'again', label: 'Back to focus', main: true }],
  }, () => _markSeen(key), key);
}

// ─── Morning digest ─────────────────────────────────────────────────────
// Fires once per day at the configured hour. Quick at-a-glance brief:
// today's class count, deadlines this week, top open task.
function _checkMorningDigest(now) {
  const targetHour = _morningHour();
  if (now.getHours() !== targetHour) return;
  const isoToday = journalReminders.localDate(now);
  const key = `morning:${isoToday}`;
  if (briefing() || reminders.delivered(key)) return;

  const tt = timetable.today();
  const classCount = tt?.classes?.length || 0;
  const dbh = db._db();
  const weekDeadlines = dbh
    .prepare(
      `SELECT title, course_code FROM tasks
        WHERE completed = 0
          AND deadline IS NOT NULL
          AND date(deadline) >= date('now', 'localtime')
          AND date(deadline) <= date('now', '+7 days', 'localtime')
        ORDER BY deadline ASC LIMIT 3`,
    )
    .all();
  const topTask = dbh
    .prepare(
      `SELECT title FROM tasks
        WHERE completed = 0 AND COALESCE(kind,'task') = 'task'
        ORDER BY priority ASC, deadline ASC NULLS LAST LIMIT 1`,
    )
    .get();

  const parts = [];
  if (classCount) parts.push(`${classCount} class${classCount === 1 ? '' : 'es'}`);
  if (weekDeadlines.length) parts.push(`${weekDeadlines.length} deadline${weekDeadlines.length === 1 ? '' : 's'} this week`);

  withReceipt({
    title: parts.join(', ') || 'Nothing scheduled today',
    body: topTask ? `First: ${topTask.title}` : 'Pick something to start with.',
    kind: 'morning',
  }, () => reminders.delivered(key, +now), key);
}

// ─── Evening review prompt ──────────────────────────────────────────────
// Fires once per day at the configured hour. Suggests running the
// evening-review modal to wrap up.
function _checkEveningPrompt(now) {
  if(db.getSetting('accountability.settings')&&require('./nightly.cjs').enabled())return;
  const targetHour = _eveningHour();
  if (now.getHours() !== targetHour) return;
  const isoToday = journalReminders.localDate(now);
  const key = `evening:${isoToday}`;
  if (briefing() || reminders.delivered(key)) return;

  const dbh = db._db();
  const doneToday = dbh
    .prepare(
      `SELECT COUNT(*) AS c FROM tasks
        WHERE completed = 1 AND date(completed_at, 'localtime') = date(?)`,
    )
    .get(isoToday).c;
  const openCount = dbh
    .prepare(
      `SELECT COUNT(*) AS c FROM tasks
        WHERE completed = 0 AND COALESCE(kind,'task') = 'task'`,
    )
    .get().c;

  withReceipt({
    title: doneToday ? `${doneToday} done today` : 'Wrap up the day',
    body: openCount ? `${openCount} still open. Move what will not happen.` : 'Nothing left open.',
    kind: 'evening',
  }, () => reminders.delivered(key, +now), key);
}

// ─── Habit streak at-risk ───────────────────────────────────────────────
// Fires once per day at the evening hour for any habit due today that
// hasn't been ticked. Only mentions habits with an existing streak ≥ 2 so
// brand-new habits don't immediately nag.
function _checkHabitStreakAtRisk(now) {
  const targetHour = _eveningHour();
  // Fire 1h before the evening review so they're spaced out a bit.
  const fireHour = Math.max(0, targetHour - 1);
  if (now.getHours() !== fireHour) return;
  const isoToday = journalReminders.localDate(now);
  const dbh = db._db();
  // All habit-kind tasks the user has set up.
  const habits = dbh
    .prepare(`SELECT id, title FROM tasks WHERE COALESCE(kind,'task') = 'habit'`)
    .all();
  const key = `streak:${isoToday}`;
  if (reminders.delivered(key)) return;
  const atRisk = [];
  for (const h of habits) {
    const days = new Set(dbh.prepare('SELECT date FROM habit_completions WHERE task_id = ? ORDER BY date DESC LIMIT 60').all(h.id).map((r) => r.date));
    if (days.has(isoToday)) continue;
    let length = 0;
    const cursor = new Date(now);
    cursor.setDate(cursor.getDate() - 1);
    while (days.has(journalReminders.localDate(cursor))) {
      length++;
      cursor.setDate(cursor.getDate() - 1);
    }
    if (length >= 2) atRisk.push({ title: h.title, length });
  }
  if (!atRisk.length) return;
  atRisk.sort((a, b) => b.length - a.length);
  withReceipt({
    title: atRisk.length === 1 ? `${atRisk[0].title}: day ${atRisk[0].length + 1}` : `${atRisk.length} habits left today`,
    body: atRisk.length === 1 ? `Tick it tonight to keep ${atRisk[0].length} days going.` : atRisk.slice(0, 3).map((h) => `${h.title} (${h.length} days)`).join(', '),
    kind: 'streak',
  }, () => reminders.delivered(key, +now), key);
}

function tick() {
  if (!_enabled) return;
  const now = new Date();
  try {
    const kinds=Object.fromEntries(ALL_KINDS.map(k=>[k,_kindEnabled(k)]));
    const idle=process.versions.electron&&require('electron').powerMonitor.getSystemIdleTime()>120;
    reminders.check(now,{kinds,lead:_deadlineLead(),fire:withReceipt,idle,classes:()=>timetable.today()?.classes||[]});
  } catch(e){console.warn('[notifier.reminders]',e.message);}
  if (_kindEnabled('class'))    { try { _checkClasses(now);    } catch (e) { console.warn('[notifier.classes]', e.message); } }
  if (_kindEnabled('class'))    { try { _checkBlocks(now);     } catch (e) { console.warn('[notifier.blocks]', e.message); } }
  if (_kindEnabled('timer'))    { try { _checkTimer(now);      } catch (e) { console.warn('[notifier.timer]', e.message); } }
  if (_kindEnabled('morning'))  { try { _checkMorningDigest(now); } catch (e) { console.warn('[notifier.morning]', e.message); } }
  if (_kindEnabled('evening'))  { try { _checkEveningPrompt(now); } catch (e) { console.warn('[notifier.evening]', e.message); } }
  if (_kindEnabled('streak'))   { try { _checkHabitStreakAtRisk(now); } catch (e) { console.warn('[notifier.streak]', e.message); } }
  if (!workspaceSchedule.breaksOn(journalReminders.localDate(now)).some(b=>b.scope==='all') && _kindEnabled('accountability')) { try { _checkAccountability(now); } catch (e) { console.warn('[notifier.accountability]', e.message); } }
  if (_kindEnabled('journal')) { try { _checkJournal(now); } catch (e) { console.warn('[notifier.journal]', e.message); } }
  if (_kindEnabled('contest')) { try { _checkContests(now); } catch (e) { console.warn('[notifier.contests]', e.message); } }
  try { _checkWorkspace(now); } catch (e) { console.warn('[notifier.workspace]', e.message); }
  if (_kindEnabled('health')) { try { _checkHealth(now); } catch (e) { console.warn('[notifier.health]', e.message); } }
  _gcSeenKeys(now.getTime());
}

// ── Health ──
let _healthAt = 0;
function _checkHealth(now) {
  // The numbers change every few minutes at most.
  if (now - _healthAt < 60_000) return;
  _healthAt = +now;
  const health = require('./health-alerts.cjs'), timer = db.getActiveTimer?.();
  const item = health.check(now, { classes: timetable.today()?.classes || [], focusing: _screenTaken() || !!timer && !['rest', 'leisure'].includes(timer.category) });
  if (item) withReceipt({ title: item.title, body: item.body, kind: 'health', actions: item.actions, payload: { about: item.key, minutes: item.minutes } }, () => health.said({ [item.key]: +now }));
}

// ── Accountability ──────────────────────────────────────────────────────
// Two pressure valves so the day doesn't leak away untracked:
//   1. Active at the desk but NO live timer for 45+ min → "what are you
//      working on?" nudge with the top open task.
//   2. Distraction minutes today cross a threshold (default 60m, then every
//      +30m) → a blunt reminder with today's agenda.
function _checkAccountability(now) {
  if(db.getSetting('accountability.settings'))return; // Unified reminders own snooze and exceptions.
  const hour = now.getHours();
  if (hour < 9 || hour >= 23) return; // sleep hours: leave the user alone

  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const topTask = (() => {
    try {
      const open = (db.listTasks?.({ kind: 'task', completed: false }) || [])
        .sort((a, b) => (a.priority || 3) - (b.priority || 3));
      return open[0]?.title || null;
    } catch { return null; }
  })();

  // 1) No-timer nudge. Only when the desktop tracker has logged activity in
  // the last 10 minutes (user is actually at the machine).
  try {
    const NUDGE_MIN = _settingNum('accountability.timerNudgeMin', 45);
    const recentRow = db._db()
      .prepare(`SELECT MAX(ended_at) AS last FROM activity_sessions
                 WHERE date = ? AND source IN ('desktop','desktop-open')`)
      .get(todayIso);
    const lastActive = recentRow?.last ? new Date(recentRow.last).getTime() : 0;
    const atDesk = Date.now() - lastActive < 10 * 60_000;
    const timer = db.getActiveTimer?.();
    if (atDesk && !timer) {
      const lastNudge = +(db.getSetting('accountability.lastTimerNudge') || 0);
      if (Date.now() - lastNudge > NUDGE_MIN * 60_000) {
        db.setSetting('accountability.lastTimerNudge', String(Date.now()));
        fire({
          title: 'No timer running',
          body: topTask ? `Start one for ${topTask}?` : 'Start one so today has a record.',
          kind: 'accountability',
          payload: { reason: 'no-timer' },
        });
      }
    }
  } catch { /* table may be empty on first run */ }

  // 2) Distraction budget.
  try {
    const WARN_MIN = _settingNum('accountability.distractionWarnMin', 60);
    const totals = db.activityTotalsOn?.(todayIso) || {};
    const distraction = totals.distraction || 0;
    if (distraction >= WARN_MIN) {
      const lastWarnedAt = +(db.getSetting('accountability.lastDistractionWarnLevel') || 0);
      // Warn at the threshold, then every additional 30 minutes.
      const level = Math.floor((distraction - WARN_MIN) / 30);
      if (level >= lastWarnedAt) {
        db.setSetting('accountability.lastDistractionWarnLevel', String(level + 1));
        fire({
          title: `${distraction} min of distraction today`,
          body: topTask
            ? `Your limit is ${WARN_MIN} min. Next: ${topTask}`
            : `Your limit is ${WARN_MIN} min. Pick one task and start a timer.`,
          kind: 'accountability',
          payload: { reason: 'distraction-budget', minutes: distraction },
        });
      }
    } else {
      // New day / dipped back under: reset the ladder.
      db.setSetting('accountability.lastDistractionWarnLevel', '0');
    }
  } catch { /* non-fatal */ }
}

function _checkContests(now) {
  if (workspaceSchedule.breaksOn(journalReminders.localDate(now)).some(b=>b.scope==='all')) return;
  const next = contests.due(now, reminders.delivered);
  if (next) { const { key, ...message } = next; withReceipt(message, () => reminders.delivered(key, +now), key); }
}

function _checkWorkspace(now) {
  if(db.getSetting('accountability.settings'))return; // The unified prompt scheduler owns work reminders.
  if (db._db().prepare('SELECT id FROM live_timer LIMIT 1').get()) return;
  const classes = timetable.today()?.classes || [];
  for (const item of workspaceSchedule.due(now,classes)) {
    if (fire({title:`Time for ${item.title}`,body:item.next_step || `Make room for a ${item.minutes}-minute sitting.`,kind:'workspace',payload:{laneId:item.lane_id}})) workspaceSchedule.delivered(item);
  }
}

function start() {
  // Honour saved setting; default ON.
  const stored = db.getSetting(KEY_ENABLED);
  _enabled = stored == null ? true : stored === '1' || stored === 'true' || stored === true;
  if (_intervalRef) clearInterval(_intervalRef);
  _intervalRef = setInterval(tick, POLL_MS);
  // Fire one tick at boot so a class starting in <1 min still alerts.
  setTimeout(tick, 5_000);
  return { ok: true, enabled: _enabled };
}

function stop() {
  if (_intervalRef) clearInterval(_intervalRef);
  _intervalRef = null;
  return { ok: true };
}

function setEnabled(on) {
  _enabled = !!on;
  db.setSetting(KEY_ENABLED, _enabled ? '1' : '0');
  return { ok: true, enabled: _enabled };
}

function getStatus() {
  const kinds = {};
  for (const k of ALL_KINDS) kinds[k] = _kindEnabled(k);
  return {
    ok: true,
    enabled: _enabled,
    classLeadMinutes: _classLead(),
    deadlineLeadMinutes: _deadlineLead(),
    morningHour: _morningHour(),
    eveningHour: _eveningHour(),
    journalCount: _journalCount(),
    private:db.getSetting('notifications.private')==='1',pausedUntil:pausedUntil(),
    kinds,
    seenKeys: _seenKeys.size,
    polling: !!_intervalRef,method:method(),
    lastDelivery:last||JSON.parse(db.getSetting('notifications.lastDelivery')||'null'),
    supported: !!(_Notification && _Notification.isSupported && _Notification.isSupported()),
  };
}

function setLeads({ classLeadMinutes, deadlineLeadMinutes }) {
  if (classLeadMinutes != null) {
    db.setSetting(KEY_LEAD_CLASS_MIN, String(Math.max(1, +classLeadMinutes || 10)));
  }
  if (deadlineLeadMinutes != null) {
    db.setSetting(KEY_LEAD_DEADLINE_MIN, String(Math.max(5, +deadlineLeadMinutes || 60)));
  }
  return getStatus();
}

function setHour(key, h) {
  const map = { morningHour: KEY_MORNING_HOUR, eveningHour: KEY_EVENING_HOUR };
  const k = map[key];
  if (!k) return { ok: false, error: `Unknown hour key: ${key}` };
  const clamped = Math.min(23, Math.max(0, Math.floor(+h) || 0));
  db.setSetting(k, String(clamped));
  return getStatus();
}

function setKindEnabled(kind, on) {
  if (!ALL_KINDS.includes(kind)) {
    return { ok: false, error: `Unknown kind: ${kind}` };
  }
  db.setSetting(KEY_KIND(kind), on ? '1' : '0');
  return getStatus();
}

function setJournalCount(count) {
  const n = Number(count);
  if (!Number.isInteger(n) || n < 0 || n > 3) return { ok: false, error: 'Choose 0 to 3 journal prompts per day' };
  db.setSetting('notifications.journal.count', String(n));
  return getStatus();
}

// The brief replaces the plain morning and evening lines unless it is turned off.
const briefing=()=>_enabled&&db.getSetting('brief.notify')!=='0';
function pause(until){
  db.setSetting('notifications.pausedUntil',String(+until>Date.now()?+until:0));
  return getStatus();
}
function attach(NotificationClass,popup=null) { _Notification = NotificationClass; _popup=popup; }
function onClick(handler) { _onClickHandlers.push(handler); }

module.exports = {
  watchTimer,watchScreen,timerDone,pause,briefing,routeFor:kind=>look(kind)[1],
  inbox:()=>({items:reminders.inbox(),enabled:_enabled&&_kindEnabled('personal')&&available()}),
  change(input){reminders.change(input);return this.inbox();},
  setPrivate(on){db.setSetting('notifications.private',on?'1':'0');return getStatus();},
  test,
  setMethod(mode){
    if(!['auto','windows','popup'].includes(mode))throw Error('Choose an alert method');
    db.setSetting('notifications.method',mode);return getStatus();
  },
  notifyTimerEnd() { if (_enabled && _kindEnabled('timer')) _checkTimer(new Date()); },
  attach,
  start,
  stop,
  tick,
  fire,
  setEnabled,
  setLeads,
  setHour,
  setKindEnabled,
  setJournalCount,
  getStatus,
  onClick,
};
