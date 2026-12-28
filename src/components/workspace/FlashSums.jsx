import { More } from '../ui/Rows.jsx';
import React, { useEffect, useRef, useState } from "react";
import { LIMITS, ROUNDS, MISS_POINTS, cleanSettings, countFor, pointsFor, stepMs, makeRound, total, frameAt, onTime, explainMiss, nextSpeed } from "../../lib/flash.mjs";

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full */ } };
const LEAD_IN = 1100;
const signed = (n, i) => (n < 0 ? "\u2212" : i ? "+" : "") + Math.abs(n);
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "\u2212", "0", "\u232b"];

function Stepper({ label, value, less, more, onStep }) {
  return <div className="flash-row" role="group" aria-label={label}>
    <span>{label}</span>
    <button type="button" className="ghost" aria-label={`Decrease ${label.toLowerCase()}`} disabled={!less} onClick={() => onStep(-1)}>{"\u2212"}</button>
    <strong role="status">{value}</strong>
    <button type="button" className="ghost" aria-label={`Increase ${label.toLowerCase()}`} disabled={!more} onClick={() => onStep(1)}>+</button>
  </div>;
}

export default function FlashSums({ onBusy }) {
  const [settings, setSettings] = useState(() => cleanSettings(read("adret.flash.settings", {})));
  const [phase, setPhase] = useState("prep"); // prep, showing, answer, result
  const [match, setMatch] = useState([]); // points of the rounds played so far
  const [round, setRound] = useState(null);
  const [answer, setAnswer] = useState("");
  const [best, setBest] = useState(() => read("adret.flash.best", 0));
  const [note, setNote] = useState(""), [open, setOpen] = useState(false);
  const results = useRef([]), stage = useRef(null), input = useRef(null), main = useRef(null), raf = useRef(0);
  const score = match.reduce((a, b) => a + b, 0), over = match.length === ROUNDS;

  function change(patch) {
    const next = cleanSettings({ ...settings, ...patch });
    results.current = [];
    setSettings(next);
    write("adret.flash.settings", next);
  }
  function stop() {
    cancelAnimationFrame(raf.current);
    setPhase("prep");
  }
  // Numbers are written straight to the page once per display frame. Going
  // through React would add delay, which matters at 100 to 200 ms.
  function play(numbers, ms, worth) {
    cancelAnimationFrame(raf.current);
    document.activeElement?.blur();
    setNote("");
    setAnswer("");
    setPhase("showing");
    const onsets = [];
    let start = null, shown = "";
    const paint = (text, cls = "") => {
      const el = stage.current;
      if (!el || text === shown) return;
      shown = text;
      el.textContent = text;
      el.className = "flash-number " + cls;
    };
    const step = (now) => {
      if (start === null) start = now;
      const elapsed = now - start - LEAD_IN;
      if (elapsed < 0) paint(elapsed < -250 ? "Ready" : "", "lead");
      else {
        const f = frameAt(elapsed, ms, numbers.length);
        if (f.done) {
          setRound({ numbers, ms, worth, clean: onTime(onsets, ms, numbers.length) });
          setPhase("answer");
          return;
        }
        if (f.on) {
          if (onsets[f.index] === undefined) onsets[f.index] = now;
          paint(signed(numbers[f.index], 0));
        } else paint("");
      }
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }
  // worth 0 is a replay: it never scores.
  const start = () => play(makeRound(settings), settings.ms, pointsFor(settings));

  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  useEffect(() => { onBusy?.(phase === "showing" || phase === "answer"); }, [phase]);
  useEffect(() => { (phase === "answer" ? input : main).current?.focus(); }, [phase]);
  useEffect(() => {
    if (phase !== "showing") return;
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); stop(); } };
    const hidden = () => { if (document.hidden) { stop(); setNote("Round stopped because the window was hidden."); } };
    window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", hidden);
    return () => { window.removeEventListener("keydown", key); document.removeEventListener("visibilitychange", hidden); };
  }, [phase]);

  function press(key) {
    setAnswer((a) => key === "\u232b" ? a.slice(0, -1) : key === "\u2212" ? (a.startsWith("-") ? a.slice(1) : "-" + a) : a + key);
    input.current?.focus();
  }
  function submit(e) {
    e.preventDefault();
    if (!/^-?\d+$/.test(answer)) return;
    const given = Number(answer), right = given === total(round.numbers);
    // Replays, and rounds the computer showed late, don't score.
    const counts = round.worth > 0 && round.clean, points = right ? round.worth : MISS_POINTS;
    setRound({ ...round, given, right, points: counts ? points : null });
    setPhase("result");
    if (!counts) return;
    const played = [...match, points], sum = played.reduce((a, b) => a + b, 0);
    setMatch(played);
    if (played.length === ROUNDS && sum > best) { setBest(sum); write("adret.flash.best", sum); }
    results.current = [...results.current, right].slice(-3);
    if (settings.adapt) {
      const speed = nextSpeed(settings.ms, results.current);
      if (speed.changed) {
        change({ ms: speed.ms });
        setNote(`${speed.ms < settings.ms ? "Faster" : "Slower"} from here: ${speed.ms} ms.`);
      }
    }
  }
  function next() {
    if (over) setMatch([]);
    setNote("");
    setPhase("prep");
  }

  if (phase === "showing") return <section className="flash-sums showing" aria-label="Flash sums">
    <div className="flash-stage"><output ref={stage} className="flash-number" aria-live="off" /></div>
    <button type="button" className="ghost small" onClick={stop}>Stop</button>
  </section>;

  let running = 0;
  return <section className="flash-sums" aria-label="Flash sums">
    {phase !== "answer" && <header className="flash-score">
      <strong>{String(score).replace("-", "\u2212")}</strong>
      <span>{over ? "Final score" : `Round ${Math.min(ROUNDS, match.length + (phase === "prep" ? 1 : 0)) || 1} of ${ROUNDS}`}{best > 0 && ` \u00b7 best ${best}`}</span>
    </header>}
    {phase === "prep" && <>
      <button type="button" className="primary" ref={main} onClick={start}>Start round</button>
      {note && <p className="muted" role="status">{note}</p>}
      <p className="flash-worth">{countFor(settings)} numbers of {settings.digits} {settings.digits > 1 ? "digits" : "digit"}, {settings.ms} ms apart, for {pointsFor(settings)} points
        <button type="button" className="ghost small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Done" : "Change"}</button></p>
      {open && <div className="flash-settings">
        <Stepper label="Number of digits" value={`${settings.digits} ${settings.digits > 1 ? "digits" : "digit"}`} less={settings.digits > LIMITS.digits[0]} more={settings.digits < LIMITS.digits[1]} onStep={(d) => change({ digits: settings.digits + d })} />
        <Stepper label="Time interval" value={`${settings.ms} ms`} less={settings.ms > LIMITS.ms[0]} more={settings.ms < LIMITS.ms[1]} onStep={(d) => change({ ms: stepMs(settings.ms, d) })} />
        <Stepper label="Round length" value={`${settings.seconds} s`} less={settings.seconds > LIMITS.seconds[0]} more={settings.seconds < LIMITS.seconds[1]} onStep={(d) => change({ seconds: settings.seconds + d * 5 })} />
        <label className="flash-check"><span>Include subtraction</span><input type="checkbox" checked={settings.subtract} onChange={(e) => change({ subtract: e.target.checked })} /></label>
        <label className="flash-check"><span>Adjust speed to my results</span><input type="checkbox" checked={settings.adapt} onChange={(e) => change({ adapt: e.target.checked })} /></label>
      </div>}
    </>}
    {phase === "answer" && <form className="flash-answer" onSubmit={submit}>
      <label htmlFor="flash-total">Type out your answer</label>
      <input id="flash-total" ref={input} inputMode="numeric" autoComplete="off" value={answer} onChange={(e) => setAnswer(e.target.value.replace(/\u2212/g, "-").replace(/(?!^-)\D/g, ""))} />
      <div className="flash-keys">{KEYS.map((k) => <button type="button" className="ghost" key={k} aria-label={k === "\u232b" ? "Delete" : k === "\u2212" ? "Minus sign" : k} onClick={() => press(k)}>{k}</button>)}</div>
      <button type="submit" className="primary" disabled={!/\d/.test(answer)}>Check</button>
    </form>}
    {phase === "result" && <div className="flash-result">
      <h2 className={round.right ? "right" : "wrong"} role="status">{round.right ? "Correct" : "Not quite"}{round.points !== null && ` (${round.points > 0 ? "+" : "\u2212"}${Math.abs(round.points)})`}</h2>
      <p>{round.right ? `The total is ${total(round.numbers)}.` : <>You typed {round.given}. The total is <strong>{total(round.numbers)}</strong>.</>}</p>
      {!round.right && <p>{explainMiss(round.numbers, round.given)}</p>}
      {!round.clean && <p className="muted">Your computer showed some numbers late, so this round wasn't counted.</p>}
      {note && <p className="muted">{note}</p>}
      <div className="desk-row">
        <button type="button" className="primary" ref={main} onClick={next}>{over ? "New match" : "Next round"}</button>
        {!round.right && <button type="button" className="ghost" onClick={() => play(round.numbers, Math.min(LIMITS.ms[1], round.ms * 2), 0)}>Replay at half speed</button>}
      </div>
      <More title="Running total"><ol>{round.numbers.map((n, i) => <li key={i}><span>{signed(n, i)}</span> {running += n}</li>)}</ol></More>
    </div>}
  </section>;
}
