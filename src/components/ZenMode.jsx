import AppIcon from './ui/AppIcon.jsx';
import {localDay} from './workspace/WorkspaceControls.jsx';
import Fold from './ui/Fold.jsx';
import React, { useEffect, useMemo, useState } from "react";
import api from "../lib/api.js";
import { prettyAppName } from "../lib/appName.js";

const QUICK_MINUTES = [15, 25, 50, 90];
const LOCKED_QUICK_MINUTES = [5, 15, 25, 50, 90];
const MODE_OPTIONS = [
  {
    key: "relaxed",
    label: "Monitor",
    desc: "Send a notification when you drift.",
  },
  {
    key: "strict",
    label: "Shield",
    desc: "Bring Apex to the front when a distraction persists.",
  },
  {
    key: "locked",
    label: "Locked",
    desc: "Keep Shield on until the timer ends.",
  },
];
const PROFILES = [
  { key: "deep", label: "Deep", name: "Apex Focus - Deep Work" },
  { key: "flow", label: "Flow", name: "Apex Focus - Flow" },
  { key: "calm", label: "Calm", name: "Apex Focus - Calm Study" },
];

export default function ZenMode({ onChanged, onActiveChange, openSignal = 0, hideIdle = false, onExit }) {
  const [active, setActive] = useState(null);
  const [history, setHistory] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [mode, setMode] = useState("strict");
  const [minutes, setMinutes] = useState(50);
  const [title, setTitle] = useState("Deep work");
  const [profile, setProfile] = useState("deep");
  const [allowed, setAllowed] = useState([]);
  const [allowedText, setAllowedText] = useState("");
  const [blocked, setBlocked] = useState([]);
  const [blockedText, setBlockedText] = useState("");
  const [allowedSearch, setAllowedSearch] = useState("");
  const [blockedSearch, setBlockedSearch] = useState("");
  const [recentApps, setRecentApps] = useState([]);
  const [attentionApps, setAttentionApps] = useState([]);
  const [activeTimer, setActiveTimer] = useState(null);
  // Off by default — building/playing a Spotify playlist on every Zen start
  // was producing "Focus music skipped" noise whenever no device was active.
  // The choice persists in settings.
  const [createMusic, setCreateMusic] = useState(false);
  useEffect(() => {
    api.settings?.get?.("zen.createMusic").then((v) => {
      if (v === "1") setCreateMusic(true);
    }).catch(() => {});
  }, []);
  function persistCreateMusic(on) {
    setCreateMusic(on);
    api.settings?.set?.("zen.createMusic", on ? "1" : "0").catch(() => {});
  }
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [message, setMessage] = useState(null);
  const [violation, setViolation] = useState(null);
  const [playlistState, setPlaylistState] = useState(null);
  const [lastSummary, setLastSummary] = useState(null);
  const [expanded, setExpanded] = useState(false);
  // P7: latest Recall check-in verdict during a strict/locked Zen session.
  const [checkin, setCheckin] = useState(null);
  // P7: the final Recall review (fires after the session ends) — persists so the
  // verdict is visible post-session, not just as a fleeting pill.
  const [review, setReview] = useState(null);
  const [reviewOpen, setReviewOpen] = useState(false); // long AI summary hidden by default

  useEffect(() => {
    // Load session state immediately, but don't enumerate every open Windows
    // app until the user actually opens the Zen composer.
    refresh({ scanOpenApps: false });
    const offUpdate = api.zen?.onUpdate?.((payload) => {
      const next = payload?.session || null;
      setActive(next);
      if (next) setReview(null); // fresh session → drop the previous review
      if (payload?.timer !== undefined) setActiveTimer(payload.timer || null);
      onActiveChange?.(!!next, next);
      if (payload?.violation) setViolation(payload.violation);
      if (payload?.playlist) setPlaylistState(payload.playlist);
      if (payload?.ended) {
        setLastSummary(payload.ended);
        setViolation(null);
        setCheckin(null);
        loadHistory();
      }
      onChanged?.();
    });
    const offViolation = api.zen?.onViolation?.((payload) => {
      setViolation({
        foreground: payload?.foreground,
        reason: payload?.reason,
      });
    });
    const offTimer = api.timer?.onUpdate?.((t) => setActiveTimer(t || null));
    const offCheckin = api.recall?.onCheckin?.((c) => { if (c?.status) setCheckin(c); });
    const offReview = api.recall?.onReview?.((r) => {
      if (r?.focus_task) setReview({ verdict: r.verdict || null, next: r.next_step || null, summary: r.summary || "", task: r.focus_task, at: r.ended_at });
    });
    const offProgress = api.spotify?.onProgress?.((p) => setProgress(p));
    return () => {
      offUpdate?.();
      offViolation?.();
      offTimer?.();
      offCheckin?.();
      offReview?.();
      offProgress?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Re-pull the open-window list each time the composer opens so the app
  // picker reflects what's actually on screen right now, not at mount.
  useEffect(() => {
    if (expanded) refresh({ scanOpenApps: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  useEffect(() => {
    if (openSignal > 0) setExpanded(true);
  }, [openSignal]);

  async function refresh({ scanOpenApps = expanded } = {}) {
    const today = localDay();
    const [z, h, apps, tracker, timer, open] = await Promise.all([
      api.zen?.active?.().catch(() => null),
      api.zen?.history?.(6).catch(() => []),
      api.activity?.topApps?.(today, 14).catch(() => []),
      api.tracker?.status?.().catch(() => null),
      api.timer?.active?.().catch(() => null),
      scanOpenApps
        ? api.activity?.openApps?.().catch(() => [])
        : Promise.resolve([]),
    ]);
    setActive(z || null);
    setActiveTimer(timer || null);
    onActiveChange?.(!!z, z || null);
    setHistory(h || []);

    const openApps = (Array.isArray(open) ? open : [])
      .filter((w) => w && w.app)
      .map((w) => ({
        app: w.app,
        category: w.category || "open",
        title: w.title || "",
      }));
    
    const nextRecent = productiveRecentApps(apps, tracker);
    const recentMap = new Map();
    for (const a of openApps) recentMap.set(a.app.toLowerCase(), a);
    for (const a of nextRecent) {
      if (!recentMap.has(a.app.toLowerCase())) recentMap.set(a.app.toLowerCase(), a);
    }
    setRecentApps(Array.from(recentMap.values()));

    const attnRecent = attentionRecentApps(apps, tracker);
    const attnMap = new Map();
    for (const a of openApps) if(a.category==="distraction")attnMap.set(a.app.toLowerCase(), a);
    for (const a of attnRecent) {
      if (!attnMap.has(a.app.toLowerCase())) attnMap.set(a.app.toLowerCase(), a);
    }
    // A distracting tab does not make the whole browser a block candidate.
    setAttentionApps(Array.from(attnMap.values()).filter(a=>
      !/^(brave|chrome|firefox|msedge|opera|vivaldi|arc|safari|explorer|apex)(\.exe)?$/i.test(a.app)
    ));
  }

  async function loadHistory() {
    const h = await api.zen?.history?.(6).catch(() => []);
    setHistory(h || []);
  }

  function syncAllowedText(text) {
    setAllowedText(text);
    setAllowed(parseApps(text));
  }

  function toggleApp(app) {
    const exists = allowed.some((x) => x.toLowerCase() === app.toLowerCase());
    const next = exists
      ? allowed.filter((x) => x.toLowerCase() !== app.toLowerCase())
      : [...allowed, app];
    setAllowed(next);
    setAllowedText(next.join(", "));
  }

  function syncBlockedText(text) {
    setBlockedText(text);
    setBlocked(parseApps(text));
  }

  function toggleBlockedApp(app) {
    const exists = blocked.some((x) => x.toLowerCase() === app.toLowerCase());
    const next = exists
      ? blocked.filter((x) => x.toLowerCase() !== app.toLowerCase())
      : [...blocked, app];
    setBlocked(next);
    setBlockedText(next.join(", "));
  }

  async function start() {
    if(['leisure','rest'].includes(activeTimer?.category)){setMessage('Finish your break or leisure timer first.');return;}
    if(busy)return;
    if(!activeTimer&&(!Number.isInteger(minutes)||minutes<5||minutes>600)){setMessage('Enter 5 to 600 minutes.');return;}
    if(allowed.some(app=>blocked.some(b=>b.toLowerCase()===app.toLowerCase()))){
      setMessage('Remove the duplicate app from either list.');return;
    }
    if(mode==='locked'&&!confirm('Locked protection cannot be stopped until time runs out. Start now?'))return;
    setBusy(true);
    setMessage(null);
    setProgress(null);
    setLastSummary(null);
    setReview(null);
    setReviewOpen(false);
    let playlist = null;
    const selectedProfile = PROFILES.find((p) => p.key === profile) || PROFILES[0];
    try {
      if (createMusic && api.spotify?.createFocusPlaylist) {
        setPlaylistState({ ok: null, status: "building" });
        const r = await api.spotify.createFocusPlaylist({
          profile,
          sourceType: "all",
          name: selectedProfile.name,
          maxTracks: 64,
        });
        if (r?.ok && r.playlistUri) {
          playlist = r;
          setPlaylistState({
            ok: true,
            status: "ready",
            playlistName: r.playlistName,
            matched: r.matched,
            warning: null,
            preview: r.preview || [],
          });
          setMessage(`${r.created ? "Created" : "Updated"} ${r.playlistName} with ${r.matched} tracks.`);
        } else if (r?.error) {
          const friendly = spotifyPlaylistError(r);
          setPlaylistState({
            ok: false,
            status: "skipped",
            error: friendly,
            reconnect: !!r.reconnect,
            code: r.code || null,
          });
          setMessage("Music skipped: " + friendly);
        } else {
          setPlaylistState({ ok: false, status: "skipped", error: "No matching tracks found." });
          setMessage("Music skipped: no matching tracks found.");
        }
      } else {
        setPlaylistState(null);
      }

      const remainingFromTimer = activeTimer ? timerRemainingMinutes(activeTimer) : null;
      const session = await api.zen.start({
        mode,
        title: activeTimer?.title || title.trim() || "Deep work",
        profile,
        allowed_apps: allowed,
        blocked_apps: blocked,
        planned_minutes: remainingFromTimer || minutes,
        bind_existing_timer: !!activeTimer,
        timer_id: activeTimer?.id,
        playlist_id: playlist?.playlistId || null,
        playlist_uri: playlist?.playlistUri || null,
        playlist_name: playlist?.playlistName || null,
        created_playlist: !!playlist?.created,
      });
      if (session?.locked || session?.ok === false) {
        setMessage(session.error || "Locked focus is already active.");
        if (session.session) setActive(session.session);
        return;
      }
      setActive(session || null);
      onActiveChange?.(!!session, session || null);
      onChanged?.();
    } catch(error) {
      setMessage(error.message||"Could not start protection.");
    } finally {
      setBusy(false);
      setProgress(null);
      loadHistory();
    }
  }

  async function stop(reason = "stopped") {
    const ended = await api.zen?.stop?.(reason);
    if (ended?.locked || ended?.ok === false) {
      setMessage(ended.error || "Locked focus can only stop when the timer finishes.");
      if (ended.session) {
        setActive(ended.session);
        onActiveChange?.(true, ended.session);
      }
      return;
    }
    setActive(null);
    onActiveChange?.(false, null);
    setViolation(null);
    if (ended) setLastSummary(ended);
    onChanged?.();
    loadHistory();
  }

  async function reconnectSpotify() {
    setMessage("Opening Spotify reconnect...");
    const r = await api.spotify?.connect?.();
    if (r?.ok) {
      setPlaylistState(null);
      setMessage("Spotify reconnected. Start the shield again to build the focus playlist.");
    } else {
      setMessage("Spotify reconnect failed: " + (r?.error || "unknown"));
    }
  }

  async function extend(mins) {
    const z = await api.zen?.extend?.(mins);
    setActive(z || null);
    onActiveChange?.(!!z, z || null);
    onChanged?.();
  }

  function reuseLastSetup() {
    const source = lastSummary || {};
    const rememberedMode = ["relaxed", "strict", "locked"].includes(source.mode)
      ? source.mode
      : "strict";
    setTitle(review?.task || source.title || "Deep work");
    setMode(rememberedMode);
    syncAllowedText((source.allowed_apps||[]).join(", "));
    syncBlockedText((source.blocked_apps||[]).join(", "));
    setMinutes(Math.max(5, Number(source.planned_minutes) || 50));
    setLastSummary(null);
    setReview(null);
    setReviewOpen(false);
    setExpanded(true);
  }

  async function addReviewNextStep() {
    const next = String(review?.next || "").trim();
    if (!next) return;
    await api.tasks.create({
      title: next,
      description: `Next step from focus review: ${review?.task || lastSummary?.title || "Focus block"}`,
      category: "Deep work",
      priority: 2,
      estimated_minutes: 25,
      tags: ["focus-review", "apex"],
      links: [],
    });
    setMessage("Next step added to Tasks.");
  }

  const remaining = useMemo(() => {
    if (!active?.ends_at) return 0;
    return Math.max(0, Math.ceil((new Date(active.ends_at).getTime() - now) / 1000));
  }, [active, now]);

  const elapsedPct = useMemo(() => {
    if (!active) return 0;
    const total = Math.max(1, (active.planned_minutes || 1) * 60);
    return Math.min(100, Math.max(0, ((total - remaining) / total) * 100));
  }, [active, remaining]);

  if (active) {
    const isLocked = active.mode === "locked";
    const activeModeMeta = MODE_OPTIONS.find((option) => option.key === active.mode) || MODE_OPTIONS[1];
    const activeAllowed = active.allowed_apps || [];
    const activeBlocked = active.blocked_apps || [];
    return (
      <>
        <section className={`zen-panel active mode-${active.mode}`}>
          <div className="zen-meter" style={{ "--zen-progress": `${elapsedPct}%` }} />
          <div className="zen-active-main">
            <div>
              <div className="zen-kicker">
                Distraction shield
                <span className={`zen-mode-pill ${active.mode}`}>{activeModeMeta.label}</span>
              </div>
              <h2 className="zen-title">{active.title}</h2>
              <div className="zen-meta">
                <span>{zenPlaylistLabel(active, playlistState)}</span>
                <span>{active.violations || 0} distraction{active.violations === 1 ? "" : "s"} detected</span>
                {checkin?.status && (
                  <span
                    title={checkin.why || checkin.next || ""}
                    style={{ color: checkin.status === "drifted" ? "var(--bad)" : "var(--ok)", fontWeight: 600 }}
                  >
                    {checkin.status === "drifted"
                      ? `Refocus${checkin.next ? " — " + checkin.next : ""}`
                      : "Checkpoint: on track"}
                    {checkin.count ? ` · check-in ${checkin.count}` : ""}
                  </span>
                )}
                {isLocked && <span className="zen-meta-locked">🔒 locked to timer</span>}
              </div>
            </div>
            <div className="zen-clock">
              <strong>{fmtClock(remaining)}</strong>
              <small className="muted">remaining</small>
            </div>
          </div>
          <div className="zen-active-bottom">
            <div className="zen-apps">
              {activeAllowed.slice(0, 8).map((app) => (
                <span key={`allowed-${app}`} className="zen-app-chip"><AppIcon app={app} size={18}/>{prettyAppName(app)}</span>
              ))}
              {activeBlocked.slice(0, 8).map((app) => (
                <span key={`blocked-${app}`} className="zen-app-chip blocked"><AppIcon app={app} size={18}/>{prettyAppName(app)}</span>
              ))}
              {activeAllowed.length === 0 && activeBlocked.length === 0 && (
                <span className="zen-app-chip muted">watching distracting apps</span>
              )}
            </div>
            <div className="row zen-actions">
              <button className="ghost small" onClick={() => extend(10)}>+10m</button>
              <button className="ghost small" onClick={() => extend(25)}>+25m</button>
              {isLocked ? (
                <span className="zen-lock-tag" title="Locked focus ends only when the timer reaches zero">Locked until timer ends</span>
              ) : (
                <button className="ghost small" onClick={() => stop("stopped")}>End focus</button>
              )}
            </div>
          </div>
        </section>
        {violation && active.mode !== "relaxed" && (
          <ZenStrictOverlay
            violation={violation}
            mode={active.mode}
            onDismiss={() => setViolation(null)}
          />
        )}
      </>
    );
  }

  return (
    <>
      {(lastSummary || review) && (
        <FocusVerdictCard
          summary={lastSummary}
          review={review}
          open={reviewOpen}
          onToggle={() => setReviewOpen((value) => !value)}
          onReuse={reuseLastSetup}
          onAddNext={addReviewNextStep}
          onDismiss={() => {
            setLastSummary(null);
            setReview(null);
            setReviewOpen(false);
          }}
        />
      )}
      {!expanded ? (
        hideIdle ? null : <ZenIdle
          title={title}
          mode={mode}
          setMode={setMode}
          minutes={minutes}
          setMinutes={setMinutes}
          setExpanded={setExpanded}
          start={start}
          busy={busy}
          progress={progress}
          message={message}
          setMessage={setMessage}
          playlistState={playlistState}
          onReconnectSpotify={reconnectSpotify}
          activeTimer={activeTimer}
        />
      ) : (
        <ZenComposer
          title={title}
          setTitle={setTitle}
          mode={mode}
          setMode={setMode}
          minutes={minutes}
          setMinutes={setMinutes}
          profile={profile}
          setProfile={setProfile}
          createMusic={createMusic}
          setCreateMusic={persistCreateMusic}
          allowed={allowed}
          allowedText={allowedText}
          syncAllowedText={syncAllowedText}
          toggleApp={toggleApp}
          blocked={blocked}
          blockedText={blockedText}
          syncBlockedText={syncBlockedText}
          toggleBlockedApp={toggleBlockedApp}
          recentApps={recentApps}
          attentionApps={attentionApps}
          allowedSearch={allowedSearch}
          setAllowedSearch={setAllowedSearch}
          blockedSearch={blockedSearch}
          setBlockedSearch={setBlockedSearch}
          activeTimer={activeTimer}
          progress={progress}
          message={message}
          setMessage={setMessage}
          playlistState={playlistState}
          onReconnectSpotify={reconnectSpotify}
          history={history}
          busy={busy}
          start={start}
          onCollapse={onExit||(()=>setExpanded(false))}
        />
      )}
    </>
  );
}

function ZenIdle({
  title,
  mode,
  setMode,
  minutes,
  setMinutes,
  setExpanded,
  start,
  busy,
  progress,
  message,
  setMessage,
  playlistState,
  onReconnectSpotify,
  activeTimer,
}) {
  const modeMeta = MODE_OPTIONS.find((m) => m.key === mode) || MODE_OPTIONS[1];
  const timerMinutes = activeTimer ? timerRemainingMinutes(activeTimer) : null;
  return (
    <section className="zen-panel zen-panel-compact">
      <div className="zen-quick">
        <div className="zen-quick-main">
          <div className="zen-kicker">Distraction shield</div>
          <strong className="zen-quick-title">
            {activeTimer?.title || title || "Lock in"}
          </strong>
          <small className="muted">
            {activeTimer
              ? timerMinutes
                ? `Protecting current timer - about ${timerMinutes}m left`
                : "Protecting current timer"
              : modeMeta.desc}
          </small>
        </div>
        <div className="zen-segment">
          {MODE_OPTIONS.map((m) => (
            <button
              key={m.key}
              type="button"
              className={mode === m.key ? "active" : ""}
              onClick={() => setMode(m.key)}
              title={m.desc}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="zen-quick-minutes">
          {(mode === "locked" ? [5, 10, 25, 50, 90] : [25, 50, 90]).map((m) => (
            <button
              key={m}
              type="button"
              className={minutes === m ? "chip active" : "chip"}
              onClick={() => setMinutes(m)}
              disabled={!!activeTimer}
              title={activeTimer ? "Zen will use the current timer's remaining time" : undefined}
            >
              {m}m
            </button>
          ))}
        </div>
        <button className="ghost small" onClick={() => setExpanded(true)}>
          Tune
        </button>
        <button className="primary small" onClick={start} disabled={busy || !minutes}>
          {busy ? "Starting..." : activeTimer?"Protect timer":mode==="locked"?"Start locked":mode==="relaxed"?"Start monitoring":"Start shield"}
        </button>
      </div>
      <PlaylistStatus state={playlistState} compact onReconnect={onReconnectSpotify} />
      {(progress || message) && (
        <div className="zen-status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            {progress?.message || message}
            {progress?.total > 0 && (
              <span> {Math.round((progress.current / progress.total) * 100)}%</span>
            )}
          </div>
          {!progress && message && (
            <button className="ghost small" style={{ marginLeft: 8, padding: '2px 6px' }} onClick={() => setMessage?.(null)}>✕</button>
          )}
        </div>
      )}
    </section>
  );
}

function ZenComposer({
  title,
  setTitle,
  mode,
  setMode,
  minutes,
  setMinutes,
  profile,
  setProfile,
  createMusic,
  setCreateMusic,
  allowed,
  allowedText,
  syncAllowedText,
  toggleApp,
  blocked,
  blockedText,
  syncBlockedText,
  toggleBlockedApp,
  recentApps,
  attentionApps,
  allowedSearch,
  setAllowedSearch,
  blockedSearch,
  setBlockedSearch,
  activeTimer,
  progress,
  message,
  setMessage,
  playlistState,
  onReconnectSpotify,
  history,
  busy,
  start,
  onCollapse,
}) {
  const modeMeta = MODE_OPTIONS.find((m) => m.key === mode) || MODE_OPTIONS[1];
  const durationOptions = mode === "locked" ? LOCKED_QUICK_MINUTES : QUICK_MINUTES;
  const timerMinutes = activeTimer ? timerRemainingMinutes(activeTimer) : null;
  const allApps = Array.from(new Map([...recentApps, ...attentionApps].map(a => [a.app.toLowerCase(), a])).values());
  return (
    <section className="zen-panel shield-setup">
      <div className="zen-compose">
        <div className="zen-compose-head">
          <div>
            <h2 className="zen-title">Distraction protection</h2>
          </div>
          <div className="zen-compose-actions">
            <div className="zen-segment">
              {MODE_OPTIONS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={mode===m.key} className={mode === m.key ? "active" : ""}
                  onClick={() => setMode(m.key)}
                  title={m.desc}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={`zen-mode-note mode-${mode}`}>
          <span>{modeMeta.desc}</span>
        </div>

        {activeTimer&&<p className="protect-existing">{['leisure','rest'].includes(activeTimer.category)?
          'Finish your break or leisure timer before starting protection.':
          'Protect '+activeTimer.title+' · '+timerMinutes+' min left'}</p>}
        <div className="zen-grid">
          {!activeTimer&&<div className="shield-fields"><div className="zen-field wide">
            <label htmlFor="shield-title">Focus on</label>
            <input
              id="shield-title" value={activeTimer?.title || title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={!!activeTimer}
              title={activeTimer ? "Zen will use the active timer title" : undefined}
            />
          </div>
          <div className="zen-field">
            <label htmlFor="shield-minutes">Minutes</label>
            <div className="zen-duration-row">
              {durationOptions.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={minutes === m ? "chip active" : "chip"}
                  onClick={() => setMinutes(m)}
                  disabled={!!activeTimer}
                >
                  {m}m
                </button>
              ))}
              <input
                type="number"
                min={5}
                max={600}
                id="shield-minutes" step={1}
                value={timerMinutes || minutes}
                onChange={(e) => setMinutes(e.target.value===""?"":Number(e.target.value))}
                disabled={!!activeTimer}
                title={activeTimer ? "Extend the timer first if you want a longer locked block" : "Custom minutes"}
              />
            </div>
          </div>
          </div>}
          <div className="shield-policy">
            <div><strong>{allowed.length?'Only selected apps':'Automatic detection'}</strong>
              <p>{allowed.length?'Other apps trigger protection. Blocked titles still take priority.':'Checks the active app and window title for distractions. Recognized study videos and coursework are allowed.'}</p>
            </div>
            {history?.length>0&&(history[0].allowed_apps?.length>0||history[0].blocked_apps?.length>0)&&
              <button className="ghost small" onClick={()=>{
                syncAllowedText((history[0].allowed_apps||[]).join(', '));
                syncBlockedText((history[0].blocked_apps||[]).join(', '));
              }}>Use last rules</button>}
          </div>
          <Fold name="shield.allowed" className="wide" title="Limit to selected apps" summary={allowed.map(prettyAppName).join(', ')||'Optional'}>
          <div className="zen-field wide">
            <input
              aria-label="Allowed apps" value={allowedText}
              onChange={(e) => syncAllowedText(e.target.value)}
              placeholder={
                mode === "relaxed"
                  ? "Optional: relaxed mode can leave this blank"
                  : "Only these apps stay in bounds; pick from productive recents below"
              }
            />
            <div className="zen-search-row" style={{ marginTop: 8, marginBottom: 8 }}>
              <input
                type="search"
                className="small"
                placeholder="Search open or recent apps..."
                value={allowedSearch}
                onChange={(e) => setAllowedSearch(e.target.value)}
              />
            </div>
            <div className="zen-suggestions">
              {!recentApps.some(a=>a.category==="productive") && (
                <small className="muted">
                  Productive open/recent apps appear here after the tracker records activity.
                </small>
              )}
              {(allowedSearch ? allApps : recentApps.filter(a=>a.category==="productive"))
                .filter((app) => !allowedSearch || app.app.toLowerCase().includes(allowedSearch.toLowerCase()))
                .slice(0, 20)
                .map(({ app, minutes: appMinutes, category }) => {
                const on = allowed.some((x) => x.toLowerCase() === app.toLowerCase());
                return (
                  <button
                    key={`allowed-${app}`}
                    type="button"
                    className={on ? "on" : ""}
                    onClick={() => toggleApp(app)}
                    title={`${app} - ${category || "productive"}`}
                  >
                    <AppIcon app={app} size={18}/>{prettyAppName(app)}
                    {appMinutes ? <small>{Math.round(appMinutes)}m</small> : null}
                  </button>
                );
              })}
            </div>
          </div>
          </Fold>
          <Fold name="shield.blocked" className="wide" title={mode==='relaxed'?'Apps to monitor':'Blocked apps'} summary={blocked.map(prettyAppName).join(', ')||'Optional'}>
          <div className="zen-field wide">
            <input
              aria-label="Blocked apps" value={blockedText}
              onChange={(e) => syncBlockedText(e.target.value)}
              placeholder={
                mode === "locked"
                  ? "e.g. Valorant, Discord, Steam - locked mode blocks these until done"
                  : "App names separated by commas"
              }
            />
            {attentionApps.length > 0 && (
              <button
                type="button"
                className="ghost small"
                style={{ marginTop: 8 }}
                title="Add every currently-open / recent distraction app to the block list"
                onClick={() => {
                  const names = new Map(blocked.map((b) => [b.toLowerCase(), b]));
                  attentionApps.forEach((a) => names.set(a.app.toLowerCase(), a.app));
                  syncBlockedText(Array.from(names.values()).join(", "));
                }}
              >
                ⊘ Block open distractions ({attentionApps.length})
              </button>
            )}
            <div className="zen-search-row" style={{ marginTop: 8, marginBottom: 8 }}>
              <input
                type="search"
                className="small"
                placeholder="Search open or recent apps..."
                value={blockedSearch}
                onChange={(e) => setBlockedSearch(e.target.value)}
              />
            </div>
            <div className="zen-suggestions">
              {attentionApps.length === 0 && (
                <small className="muted">
                  Distracting open/recent apps appear here after the tracker records activity.
                </small>
              )}
              {(blockedSearch ? allApps : attentionApps)
                .filter((app) => !blockedSearch || app.app.toLowerCase().includes(blockedSearch.toLowerCase()))
                .slice(0, 20)
                .map(({ app, minutes: appMinutes, category }) => {
                const on = blocked.some((x) => x.toLowerCase() === app.toLowerCase());
                return (
                  <button
                    key={`blocked-${app}`}
                    type="button"
                    className={on ? "on danger" : ""}
                    onClick={() => toggleBlockedApp(app)}
                    title={`${app} - ${category || "attention"}`}
                  >
                    <AppIcon app={app} size={18}/>{prettyAppName(app)}
                    {appMinutes ? <small>{Math.round(appMinutes)}m</small> : null}
                  </button>
                );
              })}
            </div>
          </div>
          </Fold>
          <Fold name="shield.music" className="wide" title="Focus playlist" summary={createMusic?profile:'Off'}>
          <div className="zen-field">
            <div className="zen-profile-row">
              {PROFILES.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  className={profile === p.key ? "active" : ""}
                  onClick={() => setProfile(p.key)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <label className="zen-check">
              <input
                type="checkbox"
                checked={createMusic}
                onChange={(e) => setCreateMusic(e.target.checked)}
              />
              <span>Create and play focus playlist</span>
            </label>
            <PlaylistStatus state={playlistState} onReconnect={onReconnectSpotify} />
          </div>
          </Fold>
        </div>

        {(progress || message) && (
          <div className="zen-status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              {progress?.message || message}
              {progress?.total > 0 && (
                <span> {Math.round((progress.current / progress.total) * 100)}%</span>
              )}
            </div>
            {!progress && message && (
              <button className="ghost small" style={{ marginLeft: 8, padding: '2px 6px' }} onClick={() => setMessage?.(null)}>✕</button>
            )}
          </div>
        )}

        <div className="zen-footer">
          <button className="ghost small" onClick={onCollapse}>Back to timer</button>
          <button className="primary zen-start" onClick={start} disabled={busy||(!activeTimer&&!minutes)||['leisure','rest'].includes(activeTimer?.category)}>
            {busy ? "Starting..." : activeTimer?"Protect timer":mode==="locked"?"Start locked":mode==="relaxed"?"Start monitoring":"Start shield"}
          </button>
        </div>
      </div>
    </section>
  );
}

function ZenStrictOverlay({ violation, mode, onDismiss }) {
  const [wait, setWait] = useState(3);
  const appName = prettyAppName(violation.foreground?.app) || "Blocked app";
  const locked = mode === "locked";
  useEffect(() => {
    setWait(3);
    const id = setInterval(() => setWait((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(id);
  }, [violation]);
  return (
    <div className="zen-lock-scrim">
      <div className="zen-lock-panel intrusive">
        <div className="zen-lock-eyebrow">
          {locked ? "Locked focus" : "Outside Zen"}
        </div>
        <h3>{appName}</h3>
        <p className="zen-lock-copy">
          {locked
            ? "Locked mode keeps blocked apps out until the timer finishes."
            : "This app is outside the focus lane. Step back to an allowed app or dismiss after the short pause."}
        </p>
        <div className="zen-lock-context">
          <span>{violation.foreground?.title || violation.reason || "Focus guard triggered"}</span>
        </div>
        <button className="primary" onClick={onDismiss} disabled={wait > 0}>
          {wait > 0 ? `Ready in ${wait}` : "Back to focus"}
        </button>
      </div>
    </div>
  );
}

// One post-focus decision card. It works immediately from local timer data,
// then enriches itself when Recall's AI review arrives instead of rendering a
// second competing summary.
function FocusVerdictCard({ summary, review, open, onToggle, onReuse, onAddNext, onDismiss }) {
  const events = summary?.violation_events || [];
  const start = summary?.started_at ? new Date(summary.started_at) : null;
  const end = summary?.ended_at ? new Date(summary.ended_at) : new Date();
  const actualMinutes = start
    ? Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000))
    : Number(summary?.planned_minutes) || 0;
  const distractionCount = Number(summary?.violations) || events.length || 0;
  const topDistractions = summarizeViolations(events);
  const drifted = review?.verdict === "drifted" || distractionCount >= 3;
  const clean = review?.verdict === "on-track" && distractionCount <= 1;
  const verdict = drifted ? "Needs a reset" : clean || distractionCount === 0 ? "Clean block" : "Mostly focused";
  const tone = drifted ? "reset" : verdict === "Clean block" ? "clean" : "steady";
  const next = review?.next || (drifted
    ? "Shrink the next block and block the app that pulled you away."
    : distractionCount
      ? "Repeat the block and remove the main distraction before starting."
      : "Keep the same setup for your next important block.");
  const hasDetails = !!review?.summary || events.length > 0;
  return (
    <section className={`zen-panel focus-verdict tone-${tone}`}>
      <div className="focus-verdict-main">
        <div className="focus-verdict-status" aria-hidden>{tone === "clean" ? "✓" : tone === "reset" ? "↺" : "•"}</div>
        <div className="focus-verdict-copy">
          <div className="zen-kicker">Focus result {review ? "· AI reviewed" : ""}</div>
          <div className="focus-verdict-title-row">
            <h3>{verdict}</h3>
            <span>{actualMinutes} min</span>
            <span>{distractionCount} distraction{distractionCount === 1 ? "" : "s"}</span>
          </div>
          <strong>{review?.task || summary?.title || "Focus block"}</strong>
          <p>{next}</p>
        </div>
        <div className="focus-verdict-actions">
          {review?.next && <button type="button" className="primary small" onClick={onAddNext}>Add next step</button>}
          <button type="button" className="ghost small" onClick={onReuse}>Repeat</button>
          {hasDetails && <button type="button" className="ghost xsmall" onClick={onToggle}>{open ? "Hide details" : "Details"}</button>}
          <button type="button" className="ghost xsmall" onClick={onDismiss} aria-label="Dismiss focus result" title="Dismiss">×</button>
        </div>
      </div>
      {open && hasDetails && (
        <div className="focus-verdict-details">
          {review?.summary && <p>{review.summary}</p>}
          {topDistractions && <small>Main distraction{topDistractions.includes(",") ? "s" : ""}: {topDistractions}</small>}
          {events.slice(0, 5).map((event, i) => (
            <div key={`${event.at}-${i}`} className="zen-summary-event">
              <span>{prettyAppName(event.app) || event.app || "App"}</span>
              <small className="muted">{event.reason || "Outside focus"} · {event.at ? shortTime(event.at) : ""}</small>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function PlaylistStatus({ state, compact = false, onReconnect }) {
  if (!state) return null;
  if (state.status === "building") {
    return (
      <div className={"zen-playlist-status" + (compact ? " compact" : "")}>
        Building focus playlist...
      </div>
    );
  }
  if (state.ok === true) {
    return (
      <div className={"zen-playlist-status ok" + (compact ? " compact" : "")}>
        Focus music ready{state.device ? ` on ${state.device}` : state.playlistName ? ` - ${state.playlistName}` : ""}
        {state.warning ? <small>{state.warning}</small> : null}
      </div>
    );
  }
  if (state.ok === false) {
    return (
      <div className={"zen-playlist-status warn" + (compact ? " compact" : "")}>
        <span>Music skipped: {state.error}</span>
        {state.reconnect && onReconnect ? (
          <button type="button" className="ghost xsmall" onClick={onReconnect}>
            Reconnect Spotify
          </button>
        ) : null}
      </div>
    );
  }
  return null;
}

function parseApps(text) {
  return String(text || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 16);
}

function spotifyPlaylistError(result) {
  if (result?.code === "SPOTIFY_RECONNECT_SCOPES" || result?.reconnect) {
    return "Spotify needs playlist write permission. Reconnect Spotify once, then start Zen again.";
  }
  const raw = String(result?.error || "Could not build the focus playlist.").trim();
  if (/Spotify 403/i.test(raw)) {
    return "Spotify denied that music request. Apex will keep Zen running; reconnect Spotify if playlist creation keeps failing.";
  }
  return raw;
}

function productiveRecentApps(rows, tracker) {
  const out = [];
  const push = (entry) => {
    const app = String(entry?.app || "").trim();
    if (!app) return;
    const category = entry?.category || "productive";
    if (category !== "productive") return;
    const srcs = (entry?.sources || entry?.source || "").toString();
    if (srcs.includes("mobile") && !srcs.includes("desktop")) return;
    const key = app.toLowerCase();
    if (out.some((x) => x.app.toLowerCase() === key)) return;
    out.push({
      app,
      category,
      minutes: Math.max(0, Math.round(+entry?.minutes || 0)),
    });
  };

  if (tracker?.current?.category === "productive") {
    push({
      app: tracker.current.app,
      category: tracker.current.category,
      minutes: tracker.current.minutes,
    });
  }
  for (const row of rows || []) push(row);
  return out.slice(0, 12);
}

function attentionRecentApps(rows, tracker) {
  const out = [];
  const push = (entry) => {
    const app = String(entry?.app || "").trim();
    if (!app) return;
    const category = entry?.category || "neutral";
    if (category !== "distraction") return;
    const srcs = (entry?.sources || entry?.source || "").toString();
    if (srcs.includes("mobile") && !srcs.includes("desktop")) return;
    const key = app.toLowerCase();
    if (out.some((x) => x.app.toLowerCase() === key)) return;
    out.push({
      app,
      category,
      minutes: Math.max(0, Math.round(+entry?.minutes || 0)),
    });
  };

  if (tracker?.current?.category && tracker.current.category !== "productive") {
    push({
      app: tracker.current.app,
      category: tracker.current.category,
      minutes: tracker.current.minutes,
    });
  }
  for (const row of rows || []) push(row);
  return out.slice(0, 12);
}

function timerRemainingMinutes(timer) {
  if (!timer?.started_at) return null;
  const total = ((+timer.planned_minutes || 0) + (+timer.extended_minutes || 0)) * 60;
  const started = new Date(timer.started_at).getTime();
  if (!Number.isFinite(started)) return Math.max(1, Math.ceil(total / 60) || 1);
  const elapsed = Math.max(0, Math.floor((Date.now() - started) / 1000));
  return Math.max(1, Math.ceil(Math.max(0, total - elapsed) / 60));
}

function zenPlaylistLabel(active, playlistState) {
  if (playlistState?.ok === true && playlistState.device) return `Playing on ${playlistState.device}`;
  if (playlistState?.ok === false) return "Focus music skipped";
  return active.playlist_name || "No focus playlist";
}

function summarizeViolations(events) {
  const counts = new Map();
  for (const e of events || []) {
    const name = prettyAppName(e.app) || e.app;
    if (!name) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([name, count]) => `${name}${count > 1 ? ` x${count}` : ""}`)
    .join(", ");
}

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function shortTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}
