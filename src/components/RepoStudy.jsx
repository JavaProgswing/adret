import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../lib/api.js';
import { MarkdownBlock } from '../lib/markdown.jsx';
import { tokenLines } from '../lib/tokens.mjs';
import { Pieces } from './ui/CodeBlock.jsx';
import '../styles/study.css';

const call = async (name, args) => {
  const r = await api.repo.study(name, args);
  if (!r?.ok) throw Error(r?.error || 'Something went wrong. Try again.');
  return r;
};
// Small models often drop the dash in front of "Line 12:".
const tidy = (text) => text.replace(/^[ \t]*(?:[-*•]\s+)?(\**Lines? \d)/gm, '- $1');
// "Line 12" and "Lines 4-9" become links to those lines. Code and links the model wrote itself stay as they are.
const linked = (text) => tidy(text).replace(/`[^`]*`|\[[^\]]*\]\([^)]*\)|\*\*(Lines? (\d+)(?:\s*(?:-|–|to)\s*(\d+))?)(:?)\*\*|\b(Lines? (\d+)(?:\s*(?:-|–|to)\s*(\d+))?)/g,
  (all, a, af, at, colon, b, bf, bt) => (a || b ? `[${a || b}](#line-${af || bf}-${at || bt || af || bf})${colon || ''}` : all));
const short = (path) => path.split('/').pop();

const Code = React.memo(function Code({ file, name, part, goal, onPart }) {
  const box = useRef(null), lines = useMemo(() => tokenLines(file.text, name), [file, name]);
  useEffect(() => {
    const el = box.current?.querySelector('[data-now]');
    if (el) box.current.scrollTop = el.offsetTop - 12;
  }, [file, part]);
  // A line named in the explanation: bring it into view and light it up for a moment.
  useEffect(() => {
    const rows = goal && [...box.current.querySelectorAll('.rs-line')].slice(goal.from - 1, goal.to);
    if (!rows?.length) return;
    rows[0].scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    rows.forEach((r) => r.classList.add('lit'));
    const t = setTimeout(() => rows.forEach((r) => r.classList.remove('lit')), 2200);
    return () => { clearTimeout(t); rows.forEach((r) => r.classList.remove('lit')); };
  }, [goal]);
  return <div className={'rs-code' + (file.lang === 'text' ? ' prose' : '')} ref={box} tabIndex={0} aria-label="File">
    {file.parts.map((p, i) => <section key={p.from} data-now={i === part || undefined} onClick={() => i !== part && onPart(i)} title={i === part ? undefined : 'Go to ' + p.title}>
      {lines.slice(p.from, p.to + 1).map((line, k) => <div key={k} className="rs-line"><i>{p.from + k + 1}</i><code><Pieces line={line} /></code></div>)}
    </section>)}
  </div>;
});

function Check({ at, model, onRight, children }) {
  const [quiz, setQuiz] = useState(null), [answer, setAnswer] = useState(''), [grade, setGrade] = useState(null), [shown, show] = useState(false), [busy, setBusy] = useState(''), [error, setError] = useState('');
  const run = async (label, fn) => { setBusy(label); setError(''); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(''); } };
  const start = () => run('Writing a question…', async () => { setGrade(null); setAnswer(''); show(false); setQuiz(await call('check', { ...at, model })); });
  const submit = (e) => { e.preventDefault(); run('Reading your answer…', async () => { const g = await call('grade', { ...at, model, question: quiz.question, expected: quiz.answer, answer }); setGrade(g); if (g.verdict === 'right') onRight(); }); };
  if (!quiz) return <div className="rs-check"><div className="rs-actions"><button className="ghost small" disabled={!!busy || !model} onClick={start}>{busy || 'Test me'}</button>{children}</div>{error && <p role="alert">{error}</p>}</div>;
  return <form className="rs-check open" onSubmit={submit}>
    <strong>{quiz.question}</strong>
    <textarea aria-label="Your answer" rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="One or two sentences in your own words" />
    {grade && <p role="status" data-verdict={grade.verdict}><strong>{{ right: 'Right.', partly: 'Partly.', no: 'Not yet.' }[grade.verdict]}</strong> {grade.feedback}</p>}
    {shown && <p>{quiz.answer}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="rs-actions">
      {grade?.verdict !== 'right' && <button className="primary small" disabled={!!busy || !answer.trim()}>{busy || 'Check my answer'}</button>}
      {!shown && grade && grade.verdict !== 'right' && <button type="button" className="ghost small" onClick={() => show(true)}>Show the answer</button>}
      {grade && <button type="button" className="ghost small" disabled={!!busy} onClick={start}>Another question</button>}
    </div>
  </form>;
}

/** Read straight from the code, so there is something to look at before the explanation. */
function Outline({ part }) {
  if (!part.uses?.length && !part.defines?.length) return null;
  return <dl className="rs-outline">
    {part.defines?.length > 0 && <><dt>Defines</dt><dd>{part.defines.map((d) => <span key={d.name + d.line}><code>{d.name}</code> line {d.line}</span>)}</dd></>}
    {part.uses?.length > 0 && <><dt>Uses</dt><dd>{part.uses.map((u) => <code key={u}>{u}</code>)}</dd></>}
  </dl>;
}

function Finish({ repo, route, model, onProject, onBack }) {
  const [recap, setRecap] = useState(null), [error, setError] = useState(''), [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true; setError('');
    call('recap', { fullName: repo.full_name, route, model }).then((r) => live && setRecap(r)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [repo.full_name, model, attempt]);
  return <div className="rs-finish">
    <h3>How it fits together</h3>
    {!recap && !error && <p role="status">Putting your reading together…</p>}
    {error && <p role="alert">{error} <button className="ghost small" onClick={() => retry((n) => n + 1)}>Try again</button></p>}
    {recap && <>
      <p className="subtle">Written by {model} from the sections you read. Check it against the code.</p>
      <ol>{recap.flow.map((x, i) => <li key={i}>{x}</li>)}</ol>
      <h3>Ideas to reuse</h3><ul>{recap.ideas.map((x, i) => <li key={i}>{x}</li>)}</ul>
      <h3>Build a small version yourself</h3><ol>{recap.build.map((x, i) => <li key={i}>{x}</li>)}</ol>
    </>}
    <div className="rs-actions">{recap && <button className="primary" onClick={() => onProject(repo, recap.build[0])}>Add to my projects</button>}<button className="ghost" onClick={onBack}>Back to the code</button></div>
  </div>;
}

export default function RepoStudy({ repo, model, modelMessage, onProject, start }) {
  const [study, setStudy] = useState(null), [at, setAt] = useState(null), [file, setFile] = useState(null), [saved, setSaved] = useState({});
  const [text, setText] = useState(''), [thinking, setThinking] = useState(false), [chat, setChat] = useState([]), [question, setQuestion] = useState('');
  const [noting, setNoting] = useState(false), [goal, setGoal] = useState(null);
  const [error, setError] = useState(''), [aiError, setAiError] = useState(''), [find, setFind] = useState(''), [finished, finish] = useState(false), [attempt, retry] = useState(0);
  const stream = useRef(0), noteTimer = useRef(null), side = useRef(null);
  const name = study?.repo.full_name, stop = study?.route.find((s) => s.path === at?.path), part = file?.parts[at?.part];

  useEffect(() => {
    let live = true; setStudy(null); setError('');
    call('open', { ref: repo.id ?? repo.full_name }).then((s) => { if (!live) return; setStudy(s); if (start) setAt({ path: start, part: 0 }); else if (s.path) setAt({ path: s.path, part: s.part }); else setError('No readable code was found here.'); }).catch((e) => live && setError(e.message));
    return () => { live = false; stream.current++; api.repo.study('stop', { all: true }); };
  }, [repo.id, repo.full_name, attempt]);

  useEffect(() => {
    if (!at?.path) return;
    let live = true; setFile(null); setError('');
    call('file', { fullName: name, path: at.path }).then((f) => {
      if (!live) return;
      setSaved(Object.fromEntries(f.saved.map((r) => [r.part, r])));
      if (at.part >= f.parts.length) setAt({ path: at.path, part: 0 });
      setFile(f);
    }).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [name, at?.path]);

  useEffect(() => api.repo.onStudyText(({ id, text: more }) => {
    if (id !== stream.current) return;
    setChat((c) => (c.at(-1)?.open ? [...c.slice(0, -1), { ...c.at(-1), a: c.at(-1).a + more }] : c));
    setText((t) => (stream.kind === 'explain' ? t + more : t));
  }), []);

  const spot = part && { fullName: name, path: at.path, part: at.part, why: stop?.why };
  const explain = useCallback(async (simpler) => {
    if (!model || !spot) return;
    const id = ++stream.current; stream.kind = 'explain';
    setText(''); setAiError(''); setThinking(true);
    try { const r = await call('explain', { ...spot, id, model, simpler }); if (id === stream.current && r.text) { setText(r.text); setSaved((s) => ({ ...s, [spot.part]: { ...s[spot.part], explanation: r.text } })); } }
    catch (e) { if (id === stream.current) setAiError(e.message); }
    finally { if (id === stream.current) setThinking(false); }
  }, [model, name, at?.path, at?.part, !!part]);

  // On arrival: show the saved explanation, or write one. The short wait skips sections only passed through.
  useEffect(() => {
    if (!part) return;
    stream.current++; api.repo.study('stop');
    setChat([]); setQuestion(''); setAiError(''); setThinking(false); setNoting(false);
    const old = saved[at.part]?.explanation;
    setText(old || ''); setGoal(null);
    if (side.current) side.current.scrollTop = 0;
    if (old) return;
    const t = setTimeout(() => explain(false), 120);
    return () => clearTimeout(t);
  }, [file, at?.part, model]);

  const go = (path, p = 0) => { finish(false); setAt({ path, part: p }); };
  const mark = async (values) => { const r = await call('mark', { ...spot, title: part.title, total: file.parts.length, ...values }).catch((e) => setError(e.message)); if (r) setStudy((s) => ({ ...s, done: r.done })); };
  const place = (path, p) => call('place', { repo: study.repo, route: study.route, path, part: p }).catch(() => {});
  const setDone = (done) => { setSaved((s) => ({ ...s, [at.part]: { ...s[at.part], done } })); place(at.path, at.part); return mark({ done }); };
  const index = study ? study.route.findIndex((s) => s.path === at?.path) : -1;
  const isRead = (s) => { const d = study.done[s.path]; return !!d?.total && d.done >= d.total; };
  // After the last file, go back to whatever was skipped before finishing.
  const following = study && (study.route.slice(index + 1).find((s) => !isRead(s)) || study.route.find((s, i) => i !== index && !isRead(s)));
  const lastPart = file && at.part === file.parts.length - 1, lastFile = study && !following;
  // While this section is being read, the next explanation is written.
  const upcoming = !file || !text || thinking ? null : !lastPart ? (saved[at.part + 1]?.explanation ? null : { path: at.path, part: at.part + 1, why: stop?.why }) : following ? { path: following.path, part: 0, why: following.why } : null;
  const ahead = upcoming && upcoming.path + ':' + upcoming.part;
  useEffect(() => {
    if (!ahead || !model) return;
    const t = setTimeout(() => api.repo.study('ahead', { fullName: name, model, ...upcoming }), 300);
    return () => clearTimeout(t);
  }, [ahead, model, name]);
  async function next() {
    await setDone(true);
    if (!lastPart) { place(at.path, at.part + 1); return setAt({ path: at.path, part: at.part + 1 }); }
    if (lastFile) return finish(true);
    const to = following.path;
    place(to, 0); go(to);
  }
  const back = () => (at.part ? setAt({ path: at.path, part: at.part - 1 }) : index > 0 && go(study.route[index - 1].path));
  function note(value) {
    const here = { ...spot, title: part.title, total: file.parts.length };
    setSaved((s) => ({ ...s, [at.part]: { ...s[at.part], note: value } }));
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => { place(here.path, here.part); call('mark', { ...here, note: value }).catch((e) => setError(e.message)); }, 500);
  }
  function toLine(e) {
    const m = e.target.closest?.('a')?.getAttribute('href')?.match(/^#line-(\d+)-(\d+)$/);
    if (!m) return;
    e.preventDefault(); e.stopPropagation(); setGoal({ from: +m[1], to: Math.max(+m[1], +m[2]) });
  }
  async function ask(e) {
    e.preventDefault();
    const q = question.trim(); if (!q || !model) return;
    const id = ++stream.current; stream.kind = 'ask';
    setThinking(false); setQuestion(''); setAiError(''); setChat((c) => [...c.map((x) => ({ ...x, open: false })), { q, a: '', open: true }]);
    try { const r = await call('explain', { ...spot, id, model, question: q }); if (id === stream.current && r.text) setChat((c) => [...c.slice(0, -1), { q, a: r.text }]); }
    catch (err) { if (id === stream.current) { setAiError(err.message); setChat((c) => c.slice(0, -1)); setQuestion(q); } }
  }

  if (error && !study) return <p role="alert">{error} <button className="ghost small" onClick={() => retry((n) => n + 1)}>Try again</button></p>;
  if (!study) return <p role="status">Finding the main files…</p>;
  const read = study.route.filter(isRead).length, hasNote = noting || !!saved[at?.part]?.note;
  const others = find.trim() ? study.files.filter((f) => f.path.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 40) : [];
  return <div className="rs">
    <nav className="rs-route" aria-label="Reading route">
      <header><strong>{read} of {study.route.length} files read</strong></header>
      <ol>{study.route.map((s, i) => { const d = study.done[s.path], full = isRead(s); return <li key={s.path}>
        <button aria-current={!finished && s.path === at?.path ? 'step' : undefined} data-done={full || undefined} title={s.path} onClick={() => go(s.path)}>
          <i>{full ? '✓' : i + 1}</i><span><b>{short(s.path)}</b><small>{s.why}</small>{d?.done > 0 && !full && <small>{d.done} of {d.total} sections</small>}</span></button></li>; })}</ol>
      {read > 0 && !finished && model && <button className="ghost small" onClick={() => finish(true)}>Summarise what I read</button>}
      <input type="search" aria-label="Find another file" placeholder={`Find in ${study.files.length} files`} value={find} onChange={(e) => setFind(e.target.value)} />
      {find.trim() && <ul>{others.length ? others.map((f) => <li key={f.path}><button title={f.path} onClick={() => { go(f.path); setFind(''); }}><span>{f.path}</span></button></li>) : <li><small>No file matches.</small></li>}</ul>}
    </nav>
    {finished ? <Finish repo={{ ...repo, ...study.repo }} route={study.route} model={model} onProject={onProject} onBack={() => finish(false)} /> : <>
      <main className="rs-file">
        <header><code title={at?.path}>{at?.path}</code>{file && <small>Section {at.part + 1} of {file.parts.length}</small>}</header>
        {error ? <p role="alert">{error}</p> : file ? <Code file={file} name={at.path} part={at.part} goal={goal} onPart={(p) => setAt({ path: at.path, part: p })} /> : <p role="status">Opening {short(at?.path || '')}…</p>}
      </main>
      <aside className="rs-side">
        {part && <>
          <div className="rs-stream" ref={side} onClickCapture={toLine}>
            <h3>{part.title}</h3>
            {!model && <p className="subtle">{modelMessage || 'Start Ollama for explanations.'} You can still read and take notes.</p>}
            {!text && <Outline part={part} />}
            {thinking && !text && <div className="rs-wait" role="status" aria-label="Writing the explanation"><i /><i /><i /></div>}
            {text && <MarkdownBlock text={linked(text)} />}
            {aiError && <p role="alert">{aiError} <button className="ghost small" onClick={() => explain(false)}>Try again</button></p>}
            {chat.map((c, i) => <div key={i} className="rs-ask"><strong>{c.q}</strong>{c.a ? <MarkdownBlock text={linked(c.a)} /> : <p role="status">Thinking…</p>}</div>)}
            {text && !thinking && <Check key={at.path + at.part} at={spot} model={model} onRight={() => setDone(true)}>
              <button type="button" className="ghost small" onClick={() => explain(true)}>Simpler</button>
              {!hasNote && <button type="button" className="ghost small" onClick={() => setNoting(true)}>Add a note</button>}
            </Check>}
            {hasNote && <label className="rs-note">My note<textarea autoFocus={noting} rows={2} value={saved[at.part]?.note || ''} onChange={(e) => note(e.target.value)} placeholder="What I want to remember" /></label>}
          </div>
          <form className="rs-form" onSubmit={ask}><input aria-label="Ask about this section" placeholder="Ask about this section" value={question} onChange={(e) => setQuestion(e.target.value)} disabled={!model} /><button className="ghost small" disabled={!model || !question.trim()}>Ask</button></form>
          <footer className="rs-actions"><button className="ghost" onClick={back} disabled={!at.part && index <= 0}>Back</button><button className="primary" onClick={next}>{lastPart ? (lastFile ? 'Finish' : 'Got it, next file') : 'Got it, next'}</button></footer>
        </>}
      </aside>
    </>}
  </div>;
}
