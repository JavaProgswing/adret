import {Tile} from '../ui/Art.jsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../lib/api.js';
import { MarkdownBlock } from '../../lib/markdown.jsx';
import { PageHeader } from '../ui/ProductUI.jsx';
import { Options, usePage } from '../ui/Options.jsx';
import { ago, renderMarkdown } from './Notes.jsx';

// Writing happens in Obsidian. Here the same notes can be found, read, and
// worked on with a local model; it changes a file only when asked to.
const TASKS = [['summary', 'Summarise'], ['quiz', 'Quiz me'], ['gaps', 'Find gaps'], ['clean', 'Clean up']];
const BOX = /^\s*[-*]\s+\[([ xX])\]\s+(.+)$/;
/** Notes that hold a checklist: how far along each is and what comes next. */
const checklists = (notes) => notes.map((n) => {
  const items = n.body.split('\n').map((l) => BOX.exec(l)).filter(Boolean), next = items.find((m) => m[1] === ' ');
  return { n, total: items.length, done: items.filter((m) => m[1] !== ' ').length, next: next?.[2].replace(/[*`]/g, '').replace(/:$/, '') };
}).filter((c) => c.total > 1 && c.next).slice(0, 6);

export default function VaultNotes({ onUnlink }) {
  const [list, setList] = useState(null), [query, setQuery] = useState(''), [note, setNote] = useState(null), [error, setError] = useState('');
  const [question, setQuestion] = useState(''), [reply, setReply] = useState(null); // { ask, text, sources, task, busy, saved }
  const request = useRef(null), opening = useRef(0), main = useRef(null);

  const load = useCallback(async () => {
    try { setList((query.trim() ? await api.notes.search(query.trim(), 200) : await api.notes.list({ limit: 2000 })) || []); } catch (e) { setError(e.message); }
  }, [query]);
  useEffect(() => { const t = setTimeout(load, query.trim() ? 200 : 0); return () => clearTimeout(t); }, [load]);
  const show = useCallback(async (id) => {
    const at = ++opening.current, found = await api.notes.get(id);
    if (at !== opening.current) return;
    if (!found) { setError('This note was moved or deleted.'); setNote(null); return load(); }
    setNote(found); setError('');
  }, [load]);
  // Coming back from Obsidian shows what was just written there.
  useEffect(() => {
    const back = () => { load(); if (note) show(note.id); };
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, [load, show, note?.id]);
  useEffect(() => {
    api.notes.warm?.();
    const off = api.notes.onText?.((e) => { if (e.request === request.current) setReply((r) => r && { ...r, text: r.text + e.text }); });
    const open = (e) => { if (e.detail?.id) pick(e.detail.id); };
    window.addEventListener('apex:note-open', open);
    try { const wanted = localStorage.getItem('apex.notes.lastOpen'); if (wanted) { localStorage.removeItem('apex.notes.lastOpen'); pick(wanted); } } catch { /* storage off */ }
    return () => { off?.(); request.current = null; api.notes.askStop?.(); window.removeEventListener('apex:note-open', open); };
  }, []);

  function clear() { request.current = null; api.notes.askStop(); setReply(null); }
  function pick(id) { clear(); setQuestion(''); show(id); main.current?.scrollTo?.(0, 0); }
  function close() { clear(); opening.current++; setNote(null); }
  async function run(ask, task) {
    const id = crypto.randomUUID(); request.current = id;
    setError(''); setQuestion(''); setReply({ ask, text: '', sources: [], task, busy: true });
    const r = await api.notes.ask({ request: id, question: task ? undefined : ask, task, noteId: note?.id }).catch((e) => ({ ok: false, error: e.message }));
    if (request.current !== id || r.stopped) return;
    if (!r.ok) { setReply(null); setError(r.error); if (!task) setQuestion(ask); return; }
    setReply({ ask, text: r.text, heading: r.heading, sources: r.sources, task, busy: false });
  }
  async function append() {
    const r = await api.notes.append(note.id, `## ${reply.heading || reply.ask}\n\n${reply.text}`);
    if (!r.ok) return setError(r.error);
    setNote(r.note); setReply((x) => ({ ...x, saved: true })); load();
  }
  async function create(title, body = '', folder = note?.folder) {
    const made = await api.notes.create({ title, body, folder: folder || null });
    if (!made?.id) return setError(made?.error || 'Could not create the note.');
    load(); api.notes.openInObsidian(made.id);
    return made;
  }
  async function tick(index) {
    const now = await api.notes.get(note.id), lines = now?.body.split('\n'), line = lines?.[index];
    if (!line || line !== note.body.split('\n')[index]) return show(note.id); // edited in Obsidian meanwhile
    lines[index] = line.includes('[ ]') ? line.replace('[ ]', '[x]') : line.replace(/\[[xX]\]/, '[ ]');
    setNote(await api.notes.update(note.id, { body: lines.join('\n') }));
  }
  async function follow(title) {
    const found = ((await api.notes.search(title, 20)) || []).find((n) => n.title.toLowerCase() === title.toLowerCase());
    if (found) pick(found.id); else api.notes.openInObsidian(note.id);
  }

  const [rows, pager] = usePage(list || [], 12, query);
  const full = (list || []).filter((n, _i, all) => n.body.length > 300 && all.filter((x) => x.title === n.title).length === 1), lists = checklists(list || []);
  const starters = ['What was I working on last?', full[0] && `Quiz me on ${full[0].title}`, full[1] && `What do my notes say about ${full[1].title}?`].filter(Boolean);
  return <div className="product-page vault-notes">
    <PageHeader eyebrow="Notes" actions={<>
      <button type="button" className="primary" onClick={() => create('Untitled')}>New note</button>
      <Options dots label="Notes options" width={210}>{(done) => <button type="button" className="ghost small" onClick={() => { done(); onUnlink(); }}>Unlink Obsidian vault</button>}</Options>
    </>} />
    <div className="vault-shell">
      <aside aria-label="Your notes">
        <input type="search" aria-label="Search notes" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
        {list && !list.length && <p className="muted">{query ? 'No matching notes.' : 'No notes yet.'}</p>}
        {rows.map((n) => <button key={n.id} type="button" className="vault-row" aria-current={note?.id === n.id || undefined} onClick={() => pick(n.id)}>
          <strong>{n.title}</strong><small>{[n.folder?.split('/').pop(), ago(n.updated_at)].filter(Boolean).join(' · ')}</small></button>)}
        {pager}
      </aside>
      <section ref={main} aria-label={note ? note.title : 'Overview'}>
        {note && <header className="vault-head">
          <h2>{note.title}</h2>
          <button type="button" className="ghost small" onClick={() => api.notes.openInObsidian(note.id)}>Edit in Obsidian ↗</button>
          <button type="button" className="ghost small" aria-label="Close note" onClick={close}>×</button>
        </header>}
        <form className="vault-ask" onSubmit={(e) => { e.preventDefault(); if (question.trim()) run(question.trim()); }}>
          <input aria-label={note ? 'Ask about this note' : 'Ask your notes'} placeholder={note ? 'Ask about this note' : 'Ask your notes'} value={question} maxLength={1000} onChange={(e) => setQuestion(e.target.value)} />
          {reply?.busy ? <button type="button" className="ghost" onClick={clear}>Stop</button> : question.trim() && <button className="primary">Ask</button>}
        </form>
        {!reply && <div className="vault-help">{note
          ? TASKS.map(([key, label]) => <button key={key} type="button" className="ghost small" onClick={() => run(label, key)}>{label}</button>)
          : starters.map((q) => <button key={q} type="button" className="ghost small" onClick={() => run(q)}>{q}</button>)}</div>}
        {error && <p role="alert">{error}</p>}
        {reply && <article className="vault-reply" aria-live="polite">
          <header><strong>{reply.ask}</strong>{!reply.busy && <button type="button" className="ghost small" aria-label="Clear the answer" onClick={clear}>×</button>}</header>
          {reply.text ? <MarkdownBlock text={reply.text} /> : <div className="rs-wait" role="status" aria-label="Reading your notes"><i /><i /><i /></div>}
          {!reply.busy && <div className="vault-help">
            {reply.sources.map((s) => <button key={s.id} type="button" className="ghost small" onClick={() => pick(s.id)}>[{s.n}] {s.title}</button>)}
            {note && <button type="button" className="ghost small" disabled={reply.saved} onClick={append}>{reply.saved ? 'Added' : 'Add to this note'}</button>}
            <button type="button" className="ghost small" onClick={() => create(note ? `${note.title} - ${reply.heading || reply.ask}`.slice(0, 100) : reply.ask.slice(0, 80), reply.text)}>Save as a new note</button>
          </div>}
        </article>}
        {!note && !reply && lists.length > 0 && <section className="work-list"><header><h2>Checklists</h2></header>
          {lists.map((c) => <article className="work-row" key={c.n.id}><Tile of={[c.n.title, c.n.folder]} other="task" />
            <button type="button" className="row-open" onClick={() => pick(c.n.id)}><strong>{c.n.title}</strong><small>Next: {c.next}</small></button>
            <span className="work-side"><span className="work-progress"><progress max={c.total} value={c.done} aria-label={'Done in ' + c.n.title} /><small>{c.done}/{c.total}</small></span></span>
          </article>)}</section>}
        {note && <div className="note-rendered">{note.body.trim() ? renderMarkdown(note.body, { vaultId: note.id, onLink: follow, onTag: (t) => setQuery(t), onTask: tick }) : <p className="muted">This note is empty.</p>}</div>}
        {note?.backlinks?.length > 0 && <div className="vault-help"><small>Linked from</small>{note.backlinks.map((n) => <button key={n.id} type="button" className="ghost small" onClick={() => pick(n.id)}>{n.title}</button>)}</div>}
      </section>
    </div>
  </div>;
}
