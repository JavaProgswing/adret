import {Spot} from '../ui/Art.jsx';
import JournalAssistant from '../workspace/JournalAssistant.jsx';
import {Options} from '../ui/Options.jsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import api from "../../lib/api.js";
import { MarkdownBlock } from '../../lib/markdown.jsx';
import { SegmentedTabs } from '../ui/ProductUI.jsx';
import { announceProgress, burst, cheer, celebrateOncePerDay, fromElement } from "../../lib/celebrate.js";

// Journal: one entry per day, saved as you type. The private flag keeps an
// entry out of AI summaries; the journal itself never leaves this machine
// (Obsidian only ever gets the day's numbers, not this text).
//
// Moments: "#### HH:MM" headings mark when something was written, so a day
// reads as a timeline. New writing after a gap is stamped automatically, and
// a locked journal still takes today's text and voice notes (write-only).

const PROMPTS = [
  "What mattered today?",
  "What gave or drained energy?",
  "What should tomorrow know?",
  "One thing I'm grateful for",
];
const AUTOSAVE_MS = 1200;
// Recordings roll over into a new part instead of stopping, so a long voice
// note keeps going; each part stays well under the 25 MB attachment cap.
const PART_MS = 15 * 60 * 1000;
const PART_BYTES = 22 * 1024 * 1024;
const STAMP_GAP_MS = 30 * 60 * 1000;
const STAMP_RE = /^#{4}\s+(\d{1,2}):(\d{2})\b(.*)$/;

function localIsoDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function shiftDate(iso, days) {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + days);
  return localIsoDate(d);
}
function dateLabel(value, style = "short") {
  if (!value) return "";
  const date = new Date(value + "T12:00:00");
  if (style === "full") return date.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  if (style === "month") return date.toLocaleDateString([], { month: "long", year: "numeric" });
  return date.toLocaleDateString([], { weekday: "short", day: "numeric" });
}
// SQLite datetime('now') is UTC without a zone marker.
function sqliteTime(value) {
  if (!value) return null;
  const d = new Date(String(value).replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? "" : "Z"));
  return Number.isNaN(d.getTime()) ? null : d;
}
function fmtMin(m) {
  m = Math.round(m || 0);
  const h = Math.floor(m / 60), r = m % 60;
  return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`;
}
function fmtClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(r).padStart(2, "0")}`;
}
function hhmm(date = new Date()) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
function words(text) {
  return (text.trim().match(/\S+/g) || []).length;
}
function streakFrom(dates, today) {
  const set = new Set(dates);
  let day = set.has(today) ? today : shiftDate(today, -1);
  let n = 0;
  while (set.has(day)) { n++; day = shiftDate(day, -1); }
  return n;
}
// Mirrors electron/services/journal-stamps.cjs (the main process appends
// moments while the journal is locked; the editor appends them while open).
function stampLine(at = new Date(), label = "") {
  return `#### ${hhmm(at)}${label ? ` · ${label}` : ""}`;
}
function appendMoment(body, text, at = new Date(), label = "") {
  const prev = String(body || "").replace(/\s+$/, "");
  const block = `${stampLine(at, label)}\n${String(text || "").trim()}`.replace(/\s+$/, "");
  return prev ? `${prev}\n\n${block}\n` : `${block}\n`;
}
function endsWithStamp(body) {
  const lines = String(body || "").split("\n").filter((l) => l.trim());
  return lines.length > 0 && STAMP_RE.test(lines[lines.length - 1]);
}
function parseMoments(body) {
  const lines = String(body || "").split(/\r?\n/);
  const out = [];
  lines.forEach((line, index) => {
    const m = line.match(STAMP_RE);
    if (!m || +m[1] > 23 || +m[2] > 59) return;
    const next = lines.slice(index + 1).find((l) => l.trim() && !STAMP_RE.test(l)) || "";
    out.push({
      key: `t${index}`,
      time: `${String(+m[1]).padStart(2, "0")}:${m[2]}`,
      minutes: +m[1] * 60 + +m[2],
      label: m[3].replace(/^\s*·\s*/, "").trim(),
      line: index,
      preview: next.trim().replace(/^>\s*/, "").slice(0, 60),
    });
  });
  return out;
}

// 899.8 → "15:00": round the total first, so seconds never read "60".
function clockOf(seconds) {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default function Journal({ go }) {
  const today = localIsoDate();
  const [selected, setSelected] = useState(today);
  const [dates, setDates] = useState([]);
  const [body, setBody] = useState("");
  const [summary, setSummary] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);
  const [helper,toggleHelper]=useState(false);
  const [locked, setLocked] = useState(false);
  const [hasPasscode, setHasPasscode] = useState(false);
  const [view, setView] = useState("write");
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPass, setNewPass] = useState("");
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [saveState, setSaveState] = useState("idle"); // idle | dirty | saving | saved | error
  const [savedAt, setSavedAt] = useState(null);
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [facts, setFacts] = useState(null);
  const [attachments, setAttachments] = useState([]);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordBytes, setRecordBytes] = useState(0);
  const [recordPart, setRecordPart] = useState(1);
  const [playback, setPlayback] = useState(null);
  const [autoStamp, setAutoStamp] = useState(true);
  const [cleanAudio, setCleanAudio] = useState(true);
  const [lockLeftMs, setLockLeftMs] = useState(null);
  const [lockError,setLockError]=useState(''),[captureMode,setCaptureMode]=useState(false),[savingCapture,setSavingCapture]=useState(false);
  const passRef=useRef(null),captureGuard=useRef(false);
  const [captureText, setCaptureText] = useState("");
  const [captureMsg, setCaptureMsg] = useState("");
  const [transcribing, setTranscribing] = useState(null);
  const textRef = useRef(null);
  const recordingRef = useRef(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const bodyRef = useRef(body);
  bodyRef.current = body;
  const privateRef = useRef(isPrivate);
  privateRef.current = isPrivate;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const datesRef = useRef([]);
  // The latest unsaved edit, so a day switch / unmount can flush it.
  const pending = useRef(null);
  const timer = useRef(null);
  const saveInFlight = useRef(null);
  // The body as last loaded/saved — sent with each save so moments added
  // elsewhere meanwhile (locked capture, quick capture) are merged, not lost.
  const savedBody = useRef("");
  const lastTypedAt = useRef(0);
  const accessEpoch = useRef(0);

  useEffect(() => {
    const conceal = (result) => {
      if (!hasPasscode && typeof result?.saveFailed !== "boolean") return;
      if (typeof result?.saveFailed === "boolean") setHasPasscode(true);
      // Main has committed the staged edit. Do not replay an old base after
      // unlocking: that could overwrite a moment merged during the lock.
      if (result?.saveFailed === false) pending.current = null;
      toggleHelper(false);
      accessEpoch.current++;
      lockedRef.current = true;
      setLocked(true);
      setBody("");
      setSummary("");
      setDates([]);
      setQuery("");
      setAttachments([]);
      setPlayback(null);
      setPasscode("");setCaptureText("");setLockError("");setMessage("");setCaptureMsg("");setCaptureMode(false);
      setRecoveryCode("");
      setNewPass("");
      if (result?.saveFailed) setMessage("Your latest edit is still waiting to save. Unlock to retry.");
      clearTimeout(timer.current);
    };
    const onBlur = () => { conceal(); if (hasPasscode) api.dayNotes.lock().catch(() => {}); };
    const off = api.dayNotes.onLocked?.(conceal);
    window.addEventListener("blur", onBlur);
    return () => { off?.(); window.removeEventListener("blur", onBlur); };
  }, [hasPasscode]);

  const reloadIndex = useCallback(async () => {
    const epoch = accessEpoch.current;
    const index = await api.dayNotes.list(366);
    if (epoch !== accessEpoch.current) return;
    if (!index?.locked) setDates(index?.dates || []);
  }, []);
  const reloadAttachments = useCallback(async (date) => {
    const epoch = accessEpoch.current;
    const result = await api.dayNotes.attachments.list(date);
    if (epoch !== accessEpoch.current) return;
    if (result?.locked) { setLocked(true); setAttachments([]); setPlayback(null); return; }
    if (selectedRef.current === date) setAttachments(result?.items || []);
  }, []);

  useEffect(() => {
    api.settings?.get?.("journal.autoStamp").then((v) => setAutoStamp(v !== "0")).catch(() => {});
    api.settings?.get?.("journal.audio.enhance").then((v) => setCleanAudio(v !== "0")).catch(() => {});
    return () => {
      const state = recordingRef.current;
      if (state) state.stopRequested = true;
      if (state?.recorder?.state === "recording") state.recorder.stop();
      if (state?.stream) state.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);
  useEffect(() => {
    const timerId = recording ? setInterval(() => {
      const state = recordingRef.current;
      if (!state) return;
      setRecordSeconds(Math.floor((Date.now() - state.sessionStart) / 1000));
      const partElapsed = Date.now() - state.startedAt;
      if ((partElapsed >= PART_MS || state.savedBytes >= PART_BYTES) && state.recorder.state === "recording") {
        state.rollover = true;
        state.recorder.stop();
      }
    }, 1000) : null;
    return () => clearInterval(timerId);
  }, [recording]);
  useEffect(() => () => { if (playback?.url) URL.revokeObjectURL(playback.url); }, [playback]);
  useEffect(() => { if (locked) { setAttachments([]); setPlayback(null); } }, [locked]);

  // The passcode lock is an inactivity timeout kept by the main process.
  // Poll it so the page locks on time (and can warn just before).
  useEffect(() => {
    if (!hasPasscode || locked) { setLockLeftMs(null); return undefined; }
    const check = async () => {
      const s = await api.dayNotes.isUnlocked().catch(() => null);
      if (!s) return;
      if (!s.unlocked) { if (!pending.current) setLocked(true); else flush(); }
      else setLockLeftMs(s.remainingMs ?? null);
    };
    check();
    const id = setInterval(check, 20_000);
    return () => clearInterval(id);
  }, [hasPasscode, locked]); // eslint-disable-line react-hooks/exhaustive-deps

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (saveInFlight.current) await saveInFlight.current;
    const p = pending.current;
    if (!p) return true;
    pending.current = null;
    setSaveState("saving");
    const task = (async () => {
      try {
        const result = await api.dayNotes.upsert({ ...p, base: p.base ?? savedBody.current });
        if (result?.locked) {
          if (!pending.current) pending.current = p;
          setLocked(true);
          return false;
        }
        if (result?.error || !result) throw new Error(result?.error || "Could not save this entry.");
        const wasEmpty = !String(savedBody.current || "").trim();
        if (selectedRef.current === p.date) {
          if (wasEmpty && p.date === localIsoDate() && String(result.body ?? p.body).trim()) firstWordsToday();
          savedBody.current = result.body ?? p.body;
          if (result.merged) {
            // Carry the merged-in moments into any edit typed during the save.
            const extra = result.body.slice(String(p.body || "").trimEnd().length);
            if (pending.current) {
              pending.current.body = pending.current.body.trimEnd() + extra;
              setBody(pending.current.body);
            } else setBody(result.body);
          }
          // An edit queued during this save was based on what just landed.
          if (pending.current?.date === p.date) pending.current.base = savedBody.current;
        }
        setSaveState(pending.current ? "dirty" : "saved");
        setSavedAt(new Date());
        reloadIndex();
        return true;
      } catch (error) {
        if (!pending.current) pending.current = p;
        setSaveState("error");
        setMessage(error?.message || "Could not save this entry.");
        return false;
      }
    })();
    saveInFlight.current = task;
    try { return (await task) && !pending.current; }
    finally { if (saveInFlight.current === task) saveInFlight.current = null; }
  }, [reloadIndex]);

  // First words in today's entry: a small, once-a-day acknowledgement.
  function firstWordsToday() {
    celebrateOncePerDay("journal", () => {
      const dayList = new Set(datesRef.current.map((d) => d.date));
      dayList.add(localIsoDate());
      const n = streakFrom([...dayList], localIsoDate());
      burst({ ...fromElement(textRef.current), count: 30, power: 0.9, colors: ["#8b7cf6", "#c4b5fd", "#f0abfc"] });
      cheer(n >= 2 ? `Journal · day ${n} in a row` : "Today's page is started", {
        emoji: "✍️",
        sub: n >= 7 ? "A week of writing. Future you will reread this." : "Even three lines are enough. Keep going if it flows.",
      });
    });
    announceProgress();
  }

  function queue(nextBody, nextPrivate = privateRef.current) {
    pending.current = { date: selectedRef.current, body: nextBody, isPrivate: nextPrivate, base: pending.current?.base ?? savedBody.current };
    api.dayNotes.stage?.(pending.current);
    setSaveState("dirty");
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, AUTOSAVE_MS);
  }

  // Save on unmount and when the window is hidden.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); flush(); };
  }, [flush]);

  // Ctrl/Cmd+S saves now; Alt+T stamps the current time.
  const stampRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); flush(); }
      if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === "t" && !lockedRef.current) { e.preventDefault(); stampRef.current?.(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flush]);

  const loadNote = useCallback(async (date) => {
    const epoch = accessEpoch.current;
    const note = await api.dayNotes.get(date);
    if (epoch !== accessEpoch.current) return null;
    if (note?.locked) { setLocked(true); return null; }
    if (selectedRef.current !== date) return null;
    savedBody.current = note?.body || "";
    lastTypedAt.current = sqliteTime(note?.updated_at)?.getTime() || 0;
    setBody(pending.current?.date === date ? pending.current.body : (note?.body || ""));
    setSummary(note?.summary || "");
    setIsPrivate(pending.current?.date === date ? pending.current.isPrivate : note?.private !== 0);
    setSavedAt(sqliteTime(note?.updated_at));
    setSaveState(note ? "saved" : "idle");
    return note;
  }, []);

  // Phone entries arrive while this page is open: show them without a reload,
  // unless an unsaved edit is waiting (its save merges them in anyway).
  useEffect(() => api.dayNotes.onInbox?.(() => {
    const date = selectedRef.current;
    if (!pending.current) loadNote(date);
    reloadAttachments(date);
    reloadIndex();
  }), [loadNote, reloadAttachments, reloadIndex]);

  useEffect(() => {
    let alive = true;
    const epoch = accessEpoch.current;
    (async () => {
      try {
        const [index, passState] = await Promise.all([api.dayNotes.list(366), api.dayNotes.hasPasscode()]);
        if (!alive || epoch !== accessEpoch.current) return;
        setHasPasscode(Boolean(passState?.set));
        if (index?.locked) { setLocked(true); setDates([]); return; }
        setLocked(false);
        setDates(index?.dates || []);
        await loadNote(selected);
        if (!alive) return;
        setMessage("");
        await reloadAttachments(selected);
      } catch (error) {
        if (alive) setMessage(error?.message || "Journal could not be loaded.");
      }
    })();
    return () => { alive = false; };
  }, [selected, reloadAttachments, loadNote]);

  // What the day looked like, from the tracker and tasks (for jogging memory).
  useEffect(() => {
    let alive = true;
    setFacts(null);
    api.activity?.daySummary?.(selected).then((s) => {
      if (!alive || !s) return;
      const t = s.totals || {};
      const blocks = (s.focusBlocks || []).filter((b) => (b.minutes || 0) >= 5);
      const top = (s.topApps || []).find((a) => a.category === "productive") || (s.topApps || [])[0];
      setFacts({
        productive: t.productive || 0,
        distraction: t.distraction || 0,
        done: (s.completedTasks || []).map((x) => x.title).filter(Boolean),
        blocks,
        top: top ? (top.app || top.name || "") : "",
      });
    }).catch(() => {});
    return () => { alive = false; };
  }, [selected]);

  async function switchTo(date) {
    if (date === selected) return;
    toggleHelper(false);
    if (recording) { setMessage("Stop the recording before changing days."); return; }
    if (!(await flush())) return;
    setPlayback(null);
    setAttachments([]);
    setSelected(date);
  }

  async function unlock(event) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      setLockError("");
      const result = await api.dayNotes.unlock(passcode);
      if (!result?.ok) {
        setPasscode("");
        setLockError(!result?.error || /incorrect|match|invalid/i.test(result.error) ? "Incorrect passcode. Try again." : result.error);
        passRef.current?.focus();
        return;
      }
      setCaptureMode(false);setCaptureText("");
      setPasscode("");
      setLocked(false);
      setCaptureMsg("");
      await reloadIndex();
      await loadNote(selected);
      await reloadAttachments(selected).catch(() => {});
      if (pending.current) await flush();
    } catch (e) {setLockError(e.message);setMessage(e.message);} finally {
      setBusy(false);
    }
  }

  async function lockJournal() {
    if (!(await flush())) return;
    await api.dayNotes.lock();
    setBody("");
    setSummary("");
    setAttachments([]);
    setPlayback(null);
    setLocked(true);
  }

  async function summarize() {
    if (!body.trim()) return;
    if (!(await flush())) return;
    setBusy(true);
    setMessage("Writing a one-line summary…");
    try {
      const model = await api.settings.get("ollama.model");
      const result = await api.dayNotes.summarize({ date: selected, model });
      if (result?.ok) { setSummary(result.summary || ""); setMessage(""); }
      else setMessage(result?.error || "Summary needs local AI (Ollama).");
    } catch (error) {
      setMessage(error?.message || "Summary needs local AI (Ollama).");
    } finally {
      setBusy(false);
    }
  }

  async function removeEntry() {
    if (recording) { setMessage("Stop the recording first."); return; }
    if (!confirm("Delete this journal entry and all its recordings and attachments? This cannot be undone.")) return;
    if (!(await flush())) return;
    const result = await api.dayNotes.delete(selected);
    if (result?.locked) { setLocked(true); return; }
    clearTimeout(timer.current);
    pending.current = null;
    savedBody.current = "";
    setBody("");
    setSummary("");
    setAttachments([]);
    setPlayback(null);
    setSaveState("idle");
    setSavedAt(null);
    await reloadIndex();
  }

  async function attachFiles() {
    if (!(await flush())) return;
    try {
      const result = await api.dayNotes.attachments.addFiles(selected);
      if (result?.locked) { setLocked(true); return; }
      if (result?.error) setMessage(result.error);
      await Promise.all([reloadAttachments(selected), reloadIndex()]);
    } catch (error) { setMessage(error?.message || "Could not attach files."); }
  }

  // Put a moment at the end of the open entry and park the caret under it.
  function insertMoment(text = "", label = "", at = new Date()) {
    const next = appendMoment(bodyRef.current, text, at, label);
    lastTypedAt.current = Date.now();
    setBody(next);
    queue(next);
    requestAnimationFrame(() => {
      const el = textRef.current;
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = next.length;
      el.scrollTop = el.scrollHeight;
    });
  }
  stampRef.current = () => insertMoment();

  // A moment that may land while the editor is locked or showing another
  // day: the main process appends it to today's entry directly.
  async function recordMoment(text, label, at, date) {
    if (!lockedRef.current && date === selectedRef.current) { insertMoment(text, label, at); return; }
    if (date !== localIsoDate()) return;
    await api.dayNotes.appendMoment(text, label, at.getTime()).catch(() => {});
    if (!lockedRef.current && !pending.current && selectedRef.current === date) await loadNote(date).catch(() => {});
  }

  async function startRecording({ stream: reuse = null, part = 1, sessionStart = Date.now() } = {}) {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setMessage("Microphone recording is unavailable on this device."); return;
    }
    let stream = reuse;
    let recordingId = null;
    // A locked journal records into today (write-only); otherwise the open day.
    const date = lockedRef.current ? localIsoDate() : selectedRef.current;
    try {
      stream = stream || await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const access = await api.dayNotes.recording.begin(date, recorder.mimeType || "audio/webm");
      if (access?.locked) { setLocked(true); stream.getTracks().forEach((track) => track.stop()); setRecording(false); return; }
      if (!access?.ok) throw new Error(access?.error || "Could not start saving this recording.");
      recordingId = access.item.id;
      const state = { recorder, stream, id: recordingId, date, seq: 0, writeQueue: Promise.resolve(),
        writeError: null, savedBytes: 0, startedAt: Date.now(), sessionStart, part,
        rollover: false, stopRequested: false };
      recordingRef.current = state;
      recorder.ondataavailable = (event) => {
        if (!event.data?.size) return;
        const chunk = event.data;
        const seq = state.seq++;
        state.writeQueue = state.writeQueue.then(async () => {
          if (state.writeError) return;
          try {
            const result = await api.dayNotes.recording.append(state.id, seq, new Uint8Array(await chunk.arrayBuffer()));
            if (!result?.ok) throw new Error(result?.error || "Could not save a recording piece.");
            state.savedBytes = result.size_bytes;
            setRecordBytes(result.size_bytes);
          } catch (error) {
            state.writeError = error;
            if (recorder.state === "recording") recorder.stop();
          }
        });
      };
      recorder.onerror = () => setMessage("Microphone recording failed.");
      recorder.onstop = async () => {
        let continueNext = false;
        try {
          await state.writeQueue;
          if (!state.savedBytes) {
            await api.dayNotes.recording.cancelEmpty(state.id);
            setMessage(state.writeError?.message || "No audio was recorded.");
            return;
          }
          if (state.writeError) {
            setMessage(`${state.writeError.message} Saved audio can be recovered below.`);
            return;
          }
          const result = await api.dayNotes.recording.finish(state.id);
          if (!result?.ok) throw new Error(result?.error || "Could not finish the recording.");
          const length = fmtClock((Date.now() - state.startedAt) / 1000);
          await recordMoment(`🎙 ${result.item?.name || "Voice note"} · ${length}${state.part > 1 ? ` · part ${state.part}` : ""}`,
            "Voice note", new Date(state.startedAt), state.date);
          continueNext = state.rollover && !state.stopRequested;
          setMessage(continueNext ? `Part ${state.part} saved — still recording.` : "Voice note saved.");
          if (!continueNext) { burst({ x: innerWidth / 2, y: innerHeight * 0.6, count: 24, power: 0.8 }); announceProgress(); }
          if (lockedRef.current) setCaptureMsg(continueNext ? `Part ${state.part} saved — still recording.` : `Voice note saved to today at ${hhmm(new Date(state.startedAt))}.`);
        } catch (error) { setMessage(`${error?.message || "Could not finish the recording."} Saved audio can be recovered below.`); }
        finally {
          if (!continueNext) stream.getTracks().forEach((track) => track.stop());
          if (recordingRef.current === state) recordingRef.current = null;
          await api.dayNotes.recording.end(state.id).catch(() => {});
          if (!lockedRef.current) await Promise.all([reloadAttachments(state.date), reloadIndex()]).catch(() => {});
          if (continueNext) startRecording({ stream, part: state.part + 1, sessionStart: state.sessionStart });
          else setRecording(false);
        }
      };
      recorder.start(2000);
      if (part === 1) { setRecordSeconds(0); setMessage("Recording — saved every few seconds, keeps going past 15 min."); }
      setRecordBytes(0);
      setRecordPart(part);
      setRecording(true);
      if (!lockedRef.current) await reloadAttachments(date).catch(() => {});
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      if (recordingId) {
        await api.dayNotes.recording.cancelEmpty(recordingId).catch(() => {});
        await api.dayNotes.recording.end(recordingId).catch(() => {});
      }
      if (recordingRef.current?.id === recordingId) recordingRef.current = null;
      setRecording(false);
      setMessage(error?.name === "NotAllowedError" ? "Microphone access was denied." :
        error?.message || "Could not start the microphone.");
    }
  }
  function stopRecording() {
    const state = recordingRef.current;
    if (!state) return;
    state.stopRequested = true;
    if (state.recorder.state === "recording") state.recorder.stop();
  }
  async function recoverRecording(item) {
    try {
      const result = await api.dayNotes.recording.finish(item.id);
      if (result?.locked) { setLocked(true); return; }
      if (!result?.ok) throw new Error(result?.error || "Could not recover the recording.");
      await reloadAttachments(selected);
      setMessage("Saved audio recovered. Check that it plays.");
    } catch (error) { setMessage(error?.message || "Could not recover the recording."); }
  }

  async function playRecording(item, { original = false } = {}) {
    const key = original ? `${item.id}:original` : item.id;
    if (playback?.id === key) { setPlayback(null); return; }
    try {
      const result = original
        ? await api.dayNotes.attachments.original(item.id)
        : await api.dayNotes.attachments.audio(item.id);
      if (result?.error) throw new Error(result.error);
      const raw = atob(result.base64);
      const bytes = Uint8Array.from(raw, (character) => character.charCodeAt(0));
      setPlayback({ id: key, url: URL.createObjectURL(new Blob([bytes], { type: result.mime })) });
    } catch (error) { setMessage(error?.message || "Could not play recording."); }
  }
  async function transcribe(item) {
    setTranscribing(item.id);
    setMessage("Transcribing locally… (long notes take a while)");
    try {
      const result = await api.dayNotes.transcribe(item.id);
      if (!result?.ok) { setMessage(result?.error || "Could not transcribe."); return; }
      if (!result.text) { setMessage("No speech found in that recording."); return; }
      const at = sqliteTime(item.created_at) || new Date();
      insertMoment(result.text.split(/\n+/).map((l) => `> ${l.trim()}`).join("\n"), "Transcript", at);
      setMessage("Transcript added to the entry.");
    } finally { setTranscribing(null); }
  }

  async function saveAttachment(item) {
    const result = await api.dayNotes.attachments.saveAs(item.id);
    if (result?.error) setMessage(result.error);
  }
  async function removeAttachment(item) {
    if (!confirm(`Remove "${item.name}" from this journal day?`)) return;
    const result = await api.dayNotes.attachments.delete(item.id);
    if (result?.error) { setMessage(result.error); return; }
    if (playback?.id === item.id) setPlayback(null);
    await Promise.all([reloadAttachments(selected), reloadIndex()]);
  }

  function insert(text) {
    const el = textRef.current;
    const sep = body && !body.endsWith("\n\n") ? (body.endsWith("\n") ? "\n" : "\n\n") : "";
    const next = body + sep + text;
    lastTypedAt.current = Date.now();
    setBody(next);
    queue(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = next.length;
      el.scrollTop = el.scrollHeight;
    });
  }

  // Typing at the end of today's entry after a quiet spell opens a new
  // stamped moment first, so the day keeps its timeline without effort.
  function onType(e) {
    const el = e.target;
    let next = el.value;
    const prev = body;
    const typed = next.slice(prev.length);
    if (autoStamp && selected === today && next.startsWith(prev) && typed.trim() &&
        el.selectionEnd === next.length && Date.now() - lastTypedAt.current >= STAMP_GAP_MS && !endsWithStamp(prev)) {
      const head = prev.replace(/\s+$/, "");
      next = (head ? head + "\n\n" : "") + stampLine() + "\n" + typed.replace(/^\s+/, "");
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = next.length; });
    }
    lastTypedAt.current = Date.now();
    setBody(next);
    queue(next);
  }
  function jumpToLine(line) {
    const el = textRef.current;
    if (!el) return;
    const lines = body.split("\n");
    const offset = lines.slice(0, line).reduce((n, l) => n + l.length + 1, 0);
    el.focus();
    el.setSelectionRange(offset, offset + (lines[line] || "").length);
    const lh = parseFloat(getComputedStyle(el).lineHeight) || 25;
    el.scrollTop = Math.max(0, line * lh - 60);
  }
  function toggleCleanAudio(value) {
    setCleanAudio(value);
    api.settings?.set?.("journal.audio.enhance", value ? "1" : "0");
    setMessage(value
      ? "New voice notes get a gentle clean-up (rumble, hiss, levels). Originals are always kept."
      : "New voice notes are only made seekable, with no clean-up.");
  }
  function toggleAutoStamp(value) {
    setAutoStamp(value);
    api.settings?.set?.("journal.autoStamp", value ? "1" : "0");
  }

  async function saveCapture(event) {
    event?.preventDefault?.();
    const text = captureText.trim();
    if (!text || captureGuard.current) return;
    captureGuard.current=true;setSavingCapture(true);setCaptureMsg('');
    try {
      const result=await api.dayNotes.appendMoment(text);
      if(!result?.ok){setCaptureMsg(result?.error||'Could not save. Try again.');return;}
      setCaptureText('');
      setCaptureMsg(result.time?'Saved at '+result.time:'Saved to today’s entry');
    } catch(e){setCaptureMsg(e.message);} finally{captureGuard.current=false;setSavingCapture(false);}
  }

  datesRef.current = dates;
  const writtenDates = useMemo(() => dates.map((d) => d.date), [dates]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = dates.filter((d) => d.date !== today);
    if (!q) return list;
    return list.filter((d) => (d.preview || "").toLowerCase().includes(q) || dateLabel(d.date, "full").toLowerCase().includes(q));
  }, [dates, query, today]);
  const groups = useMemo(() => {
    const out = [];
    for (const d of filtered) {
      const key = d.date.slice(0, 7);
      if (!out.length || out[out.length - 1].key !== key) out.push({ key, label: dateLabel(d.date, "month"), items: [] });
      out[out.length - 1].items.push(d);
    }
    return out;
  }, [filtered]);
  const todayEntry = dates.find((d) => d.date === today);
  // Written moments plus recordings, in time order.
  const timeline = useMemo(() => {
    const text = parseMoments(body).filter((m) => m.label !== "Voice note");
    const audio = attachments.filter((a) => a.kind === "audio").map((a) => {
      const at = sqliteTime(a.created_at);
      return at ? { key: a.id, time: hhmm(at), minutes: at.getHours() * 60 + at.getMinutes(), label: "Voice", audio: a } : null;
    }).filter(Boolean);
    return [...text, ...audio].sort((a, b) => a.minutes - b.minutes);
  }, [body, attachments]);

  const statusText =
    saveState === "saving" ? "Saving…"
      : saveState === "dirty" ? "Editing…"
        : saveState === "error" ? "Not saved"
          : savedAt ? `Saved ${savedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
            : "";
  const recordLabel = `■ Stop ${fmtClock(recordSeconds)}${recordPart > 1 ? ` · part ${recordPart}` : ""} · ${(recordBytes / 1024 / 1024).toFixed(1)} MB`;

  if (locked) {
    const quick=captureMode||recording;
    return <div className="product-page journal-page">
      <div className="journal-lock-wrap">
        <section className="journal-lock-card journal-gate">
          <h2><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v4"/></svg>Journal locked</h2>
          {!quick?<form key="unlock" onSubmit={unlock}>
            <div className="gate-fields">
              <input type="password" ref={passRef} autoFocus autoComplete="off" aria-label="Journal passcode" placeholder="Passcode"
                aria-invalid={!!lockError} aria-describedby="journal-error" value={passcode} onChange={e=>{setPasscode(e.target.value);setLockError('');}}/>
              <button className="primary" type="submit" disabled={busy||!passcode}>{busy?'Unlocking…':'Unlock'}</button>
            </div>
            <div id="journal-error" role="alert">{lockError}</div>
            <div className="block-between">
              <button type="button" className="ghost small" disabled={busy} onClick={()=>{setPasscode('');setLockError('');setMessage('');setCaptureMode(true);}}>Quick entry</button>
              <button type="button" className="link-button" onClick={()=>{sessionStorage.setItem('apex.settings.tab','assistant');go('settings');}}>Passcode recovery</button>
            </div>
          </form>:<form key="quick" onSubmit={saveCapture}>
            <div className="block-between"><strong>Today · {new Date().toLocaleDateString([],{day:'numeric',month:'short'})}</strong>
              <button type="button" className="ghost small" disabled={recording||savingCapture} onClick={()=>setCaptureMode(false)}>Back to unlock</button></div>
            <textarea autoFocus disabled={savingCapture} value={captureText} aria-label="Add to today's journal" rows={4}
              onChange={e=>{setCaptureText(e.target.value);setCaptureMsg('');}}
              onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter')saveCapture(e);}} placeholder="Write a time-stamped entry…"/>
            <div className="block-between">
              <button type="button" className={recording?'primary small journal-recording':'ghost small'} onClick={()=>recording?stopRecording():startRecording()}>{recording?recordLabel:'Voice note'}</button>
              <button type="submit" className="primary small" disabled={savingCapture||!captureText.trim()}>{savingCapture?'Saving…':'Save entry'}</button>
            </div>
            <div role="status">{captureMsg||message}</div>
          </form>}
        </section>
      </div>
    </div>;
  }

  const factChips = [];
  if (facts) {
    if (facts.productive >= 5) factChips.push({ label: `${fmtMin(facts.productive)} focused`, text: `Focused for ${fmtMin(facts.productive)}${facts.top ? `, mostly ${facts.top}` : ""}.` });
    if (facts.blocks.length) factChips.push({ label: `${facts.blocks.length} timer block${facts.blocks.length === 1 ? "" : "s"}`, text: `Timer blocks: ${facts.blocks.slice(0, 5).map((b) => `${b.title} (${fmtMin(b.minutes)})`).join(", ")}.` });
    if (facts.done.length) factChips.push({ label: `${facts.done.length} task${facts.done.length === 1 ? "" : "s"} done`, text: `Done: ${facts.done.slice(0, 6).join(", ")}.` });
    if (facts.distraction >= 10) factChips.push({ label: `${fmtMin(facts.distraction)} drift`, text: `Lost ${fmtMin(facts.distraction)} to distractions.`, tone: "bad" });
  }
  const lockSoon = hasPasscode && lockLeftMs != null && lockLeftMs < 3 * 60 * 1000;

  const weekStart=shiftDate(selected,-((new Date(selected+'T12:00:00').getDay()+6)%7));
  const weekDays=Array.from({length:7},(_,i)=>shiftDate(weekStart,i));

  return (
    <div className="product-page journal-book">
      <header className="diary-header">
        <div className="page-heading-copy"><h1>Journal</h1></div>
        <div className="diary-header-actions">
          {recording&&<button type="button" className="primary small journal-recording" onClick={stopRecording}>{recordLabel}</button>}
          <Options label="Entries" width={390}>{close=><aside className="diary-library" aria-label="Journal entries">
          <input
            type="search"
            className="diary-search" data-first
            placeholder="Search entries"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search journal entries"
          />
          <button
            type="button"
            className={"diary-entry-card" + (selected === today ? " active" : "")}
            onClick={() => {close();switchTo(today);}}
          >
            <span className="journal-date-row-head">
              <b>Today</b>
              {!todayEntry && <small className="journal-new">new</small>}
            </span>
            {todayEntry?.preview && <span className="journal-preview">{todayEntry.preview}</span>}
          </button>
          {groups.map((g) => (
            <div key={g.key} className="journal-group">
              <div className="journal-group-label">{g.label}</div>
              {g.items.map((entry) => (
                <button
                  type="button"
                  key={entry.date}
                  className={"diary-entry-card" + (selected === entry.date ? " active" : "")}
                  onClick={()=>{close();switchTo(entry.date);}}
                >
                  <span className="journal-date-row-head">
                    <b>{dateLabel(entry.date)}</b>
                    {entry.attachments > 0 && <small className="journal-shared" title={`${entry.attachments} recording/file${entry.attachments === 1 ? "" : "s"}`}>♫ {entry.attachments}</small>}
                    {entry.private === 0 && <small className="journal-shared" title="AI summaries allowed">AI</small>}
                  </span>
                  <span className="journal-preview">{entry.preview || <i className="muted">Empty</i>}</span>
                </button>
              ))}
            </div>
          ))}
          {query && !filtered.length && <div className="muted journal-empty">Nothing matches “{query}”.</div>}
          {!query && !dates.length && <div className="muted journal-empty">Your entries will collect here.</div>}
        </aside>}</Options>
          {(!hasPasscode||recoveryCode)&&<Options label="Set a passcode" width={390}><section className="journal-privacy-panel product-panel">
        
        <p>The passcode locks Journal in Apex. It does not encrypt files. Private entries stay out of automatic summaries.</p>
        {!hasPasscode&&<form onSubmit={async e=>{e.preventDefault();try{const res=await api.dayNotes.setPasscode(newPass);if(res?.ok===false)throw Error(res.error);setNewPass('');setHasPasscode(true);setRecoveryCode(res.recoveryCode||'');setMessage('Journal lock enabled.');}catch(e){setMessage(e.message||'Could not set the passcode.');}}}>
          <label>New journal passcode<input aria-label="New journal passcode" type="password" autoComplete="new-password" value={newPass} minLength={4} onChange={e=>setNewPass(e.target.value)} required/></label>
          <button type="submit" className="primary" disabled={newPass.length<4}>Enable journal lock</button>
        </form>}
        {recoveryCode&&<div className="journal-recovery" role="status"><strong>Keep this recovery code somewhere safe</strong><code>{recoveryCode}</code><p>It can reset your passcode. It will not be shown again.</p><button className="ghost small" onClick={()=>setRecoveryCode('')}>I've stored it safely</button></div>}
      </section></Options>}
          {hasPasscode && <button type="button" className="ghost small" onClick={lockJournal}>Lock</button>}
        </div>
      </header>

      <div className="diary-week-strip" aria-label="Journal week"><button type="button" className="ghost small" aria-label="Previous journal week" onClick={()=>switchTo(shiftDate(selected,-7))}>‹</button><div>{weekDays.map(date=><button type="button" key={date} className={date===selected?'selected':''} disabled={date>today} onClick={()=>switchTo(date)} aria-label={dateLabel(date,'full')} aria-pressed={date===selected}><small>{new Date(date+'T12:00:00').toLocaleDateString([],{weekday:'short'})}</small><strong>{new Date(date+'T12:00:00').getDate()}</strong><i className={writtenDates.includes(date)?'has-entry':''}/></button>)}</div><button type="button" className="ghost small" aria-label="Next journal week" disabled={shiftDate(weekStart,7)>today} onClick={()=>switchTo(shiftDate(selected,7)>today?today:shiftDate(selected,7))}>›</button></div>
      <div className={"diary-workspace"+(helper?" with-reflection":"")}>
        <article className="diary-paper">
          <div className="diary-paper-heading">
            <h2>{new Date(selected+'T12:00:00').toLocaleDateString([],{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</h2>
            <div className="diary-tools">
              {(message||lockSoon||['error','saving'].includes(saveState))&&<small role="status" aria-live="polite" className={saveState==='error'?'bad':''}>
                {message||(lockSoon?'Locks in '+Math.max(1,Math.ceil(lockLeftMs/60000))+' min. Type to stay.':statusText)}</small>}
              {selected!==today&&<button className="ghost small" onClick={()=>switchTo(today)}>Today</button>}
              {view==='read'&&<button type="button" className="ghost small" onClick={()=>setView('write')}>Write</button>}
              <button type="button" aria-expanded={helper} className="ghost small" onClick={()=>toggleHelper(!helper)}>Assistant</button>
              {!recording&&<button type="button" className="ghost small" onClick={startRecording}>Voice note</button>}
              <Options dots label="Entry options" width={300}>{close=><div className="diary-menu">
                <button type="button" className="ghost small" onClick={()=>{close();setView('write');requestAnimationFrame(()=>insertMoment());}}>Insert the time</button>
                {factChips.map(c=><button key={c.label} type="button" className="ghost small" onClick={()=>{close();insert(c.text);}}>Insert “{c.label}”</button>)}
                <details><summary>Writing prompts</summary>{PROMPTS.map(prompt=><button type="button" className="ghost small" key={prompt} onClick={()=>{close();insert(`### ${prompt}\n`);}}>{prompt}</button>)}</details>
                <button type="button" className="ghost small" onClick={()=>{close();attachFiles();}} disabled={recording}>Attach files</button>
                {view!=='read'&&<button type="button" className="ghost small" disabled={!body.trim()} onClick={async()=>{close();await flush();setView('read');}}>Reading view</button>}
                <hr/>
                <label>Go to<input type="date" aria-label="Journal date" max={today} value={selected} onChange={e=>{if(e.target.value){switchTo(e.target.value);close();}}}/></label>
                <label><input type="checkbox" checked={autoStamp} onChange={e=>toggleAutoStamp(e.target.checked)}/> Add the time after a break</label>
                <label><input type="checkbox" checked={isPrivate} onChange={e=>{setIsPrivate(e.target.checked);queue(body,e.target.checked);}}/> Keep out of AI summaries</label>
                <label><input type="checkbox" checked={cleanAudio} onChange={e=>toggleCleanAudio(e.target.checked)}/> Clean up voice notes</label>
                <hr/>
                <button type="button" className="ghost small" onClick={()=>{close();summarize();}} disabled={busy||!body.trim()}>Summarise locally</button>
                <button type="button" className="ghost small danger" onClick={()=>{close();removeEntry();}} disabled={!writtenDates.includes(selected)}>Delete this entry</button>
              </div>}</Options>
            </div>
          </div>

          {timeline.length > 0 && (
            <details className="diary-moments"><summary>{timeline.length} {timeline.length===1?'moment':'moments'} in this entry</summary><nav className="journal-timeline" aria-label="Moments in this entry">
              {timeline.map((m) => (
                <button key={m.key} type="button" className={"journal-moment" + (m.audio ? " audio" : "")}
                  onClick={() => {if(m.audio)playRecording(m.audio);else{setView('write');requestAnimationFrame(()=>jumpToLine(m.line));}}}
                  title={m.audio ? `Play ${m.audio.name}` : (m.preview || m.label || "Jump to this moment")}>
                  <b>{m.time}</b>
                  <span>{m.audio ? "♫ voice" : (m.label || m.preview || "…")}</span>
                </button>
              ))}
            </nav></details>
          )}

          {view==='read'?<div className="diary-reading"><MarkdownBlock text={body||"Nothing written for this day yet."}/></div>:<><textarea
            ref={textRef}
            className="diary-textarea"
            value={body}
            onChange={onType}
            onBlur={() => flush()}
            placeholder={selected === today ? "Start writing…" : "Nothing written for this day."}
            aria-label={"Journal entry for " + dateLabel(selected, "full")}
          />{!body&&!attachments.length&&<Spot name="book"/>}

          </>}

          {(attachments.length>0||playback)&&<section className="journal-media">
            {attachments.length ? <div className="journal-media-list">{attachments.map((item) => {
              const live = recordingRef.current?.id === item.id;
              const at = sqliteTime(item.created_at);
              return (
                <div className="journal-media-item" key={item.id}>
                  <span className="journal-media-icon" aria-hidden>{item.kind === "audio" ? "♫" : "↗"}</span>
                  <div className="journal-media-name">
                    <strong>{item.name}</strong>
                    <small>
                      {at ? `${hhmm(at)} · ` : ""}
                      {item.duration_seconds ? `${clockOf(item.duration_seconds)} · ` : ""}
                      {((live ? recordBytes : item.size_bytes) / 1024 / 1024).toFixed(1)} MB
                      {item.kind === "audio" && item.recording_state === "complete" && !item.audio_processed ? " · converting…" : ""}
                      {item.audio_processed === 2 ? " · cleaned" : ""}
                      {item.recording_state === "recording" ? (live ? " · recording…" : " · saved in pieces") : ""}
                    </small>
                  </div>
                  {item.recording_state === "recording" && !live && item.size_bytes > 0 &&
                    <button type="button" className="ghost small" onClick={() => recoverRecording(item)}>Recover</button>}
                  {item.kind === "audio" && item.size_bytes > 0 && !live && <button type="button" className="ghost small" onClick={() => playRecording(item)}>{playback?.id === item.id ? "Close" : "Play"}</button>}
                  {item.audio_processed > 0 && <button type="button" className="ghost small" title="Play the recording before conversion and clean-up"
                    onClick={() => playRecording(item, { original: true })}>{playback?.id === `${item.id}:original` ? "Close" : "Original"}</button>}
                  {item.kind === "audio" && item.recording_state !== "recording" && item.size_bytes > 0 &&
                    <button type="button" className="ghost small" onClick={() => transcribe(item)} disabled={!!transcribing}
                      title="Speech to text with local Whisper">{transcribing === item.id ? "Transcribing…" : "Transcribe"}</button>}
                  {item.size_bytes > 0 && !live && <button type="button" className="ghost small" onClick={() => saveAttachment(item)}>Save copy</button>}
                  <button type="button" className="ghost small" onClick={() => removeAttachment(item)}
                    disabled={live} aria-label={`Remove ${item.name}`}>✕</button>
                  {(playback?.id === item.id || playback?.id === `${item.id}:original`) && <audio className="journal-audio-player" controls autoPlay src={playback.url} />}
                </div>
              );
            })}</div> : null}
            {playback && !attachments.some((a) => playback.id.startsWith(a.id)) && <audio className="journal-audio-player" controls autoPlay src={playback.url} />}
          </section>}

          {summary && (
            <div className="journal-summary">
              <span>Summary</span>
              <p>{summary}</p>
            </div>
          )}

        </article>
          {helper&&<JournalAssistant key={selected} date={selected} flush={flush} hasPasscode={hasPasscode}
            insert={text=>{setView('write');insert('**Reflection**\n\n'+text);}} close={()=>toggleHelper(false)}
            privacy={async()=>{if(await flush()){sessionStorage.setItem('apex.settings.tab','assistant');go('settings');}}}/>}
      </div>
    </div>
  );
}
