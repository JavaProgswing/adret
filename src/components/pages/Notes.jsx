import {sure,askText} from '../../lib/ask.js';
import {Chevron} from '../ui/Options.jsx';
import {Options} from '../ui/Options.jsx';
import {Spot} from '../ui/Art.jsx';
import React, { useEffect, useState, useCallback, useRef } from "react";
import api from "../../lib/api.js";
import { SegmentedTabs,PageHeader } from "../ui/ProductUI.jsx";
import VaultNotes from "./VaultNotes.jsx";

// Second brain. Left rail: search + tag filter + note list. Right: editor with
// [[wiki-links]] and #tags parsed on save, a backlinks panel, and tag chips.
// Full-text (FTS5) + optional semantic search both run through api.notes.search.
// Notes save as you type; Preview renders links, tags and clickable checkboxes.
const AUTOSAVE_MS = 900;
const SORTS = [
  { key: "modified", label: "Last edited" },
  { key: "created", label: "Created" },
  { key: "name", label: "Name" },
];
const MODES = [
  { key: "edit", label: "Edit" },
  { key: "split", label: "Split" },
  { key: "preview", label: "Preview" },
];

function noteTime(n, key) {
  const v = key === "created" ? n.created_at : n.updated_at;
  const d = new Date(String(v || "").replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(v || "") ? "" : "Z"));
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}
function sortNotes(list, sort) {
  const out = [...list];
  if (sort === "relevance") return out; // search results keep their ranking
  if (sort === "name") out.sort((a, b) => (a.title || "").localeCompare(b.title || "", undefined, { numeric: true, sensitivity: "base" }));
  else out.sort((a, b) => noteTime(b, sort) - noteTime(a, sort));
  // Pinned notes stay on top in any order.
  return out.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
}
// Obsidian-style tree: folders (A-Z) first, then notes in the chosen order.
function buildTree(list, sort) {
  const root = { name: "", path: "", folders: new Map(), notes: [] };
  for (const n of list) {
    let node = root;
    const parts = String(n.folder || "").split("/").filter(Boolean);
    let acc = "";
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      if (!node.folders.has(part)) node.folders.set(part, { name: part, path: acc, folders: new Map(), notes: [] });
      node = node.folders.get(part);
    }
    node.notes.push(n);
  }
  const finish = (node) => {
    const folders = [...node.folders.values()]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }))
      .map(finish);
    const count = node.notes.length + folders.reduce((s, f) => s + f.count, 0);
    return { ...node, folders, notes: sortNotes(node.notes, sort), count };
  };
  return finish(root);
}
function loadOpenFolders() {
  try { return new Set(JSON.parse(localStorage.getItem("adret.notes.openFolders") || "[]")); } catch { return new Set(); }
}

function firstLine(body) {
  return (body || "").split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean)?.slice(0, 80) || "";
}
// SQLite datetime('now') is UTC without a zone marker.
export function ago(value) {
  if (!value) return "";
  const d = new Date(String(value).replace(" ", "T") + (/[zZ]$/.test(value) ? "" : "Z"));
  const s = (Date.now() - d.getTime()) / 1000;
  if (!Number.isFinite(s)) return "";
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** With a linked vault, Obsidian is the editor. Without one, notes are written here. */
export default function Notes({go}) {
  const [vault,setVault]=useState(null);
  useEffect(()=>{api.notes.vaultStatus().then(v=>setVault(v||{enabled:false})).catch(()=>setVault({enabled:false}));},[]);
  if(!vault)return null;
  if(!vault.enabled)return <NoteEditor go={go}/>;
  return <VaultNotes onUnlink={async()=>{if(await sure('Unlink the vault? Your Markdown files are kept.'))setVault(await api.notes.clearVault()||{enabled:false});}}/>;
}

function NoteEditor({go}) {
  const [writingFocus,setWritingFocus]=useState(false);

  const [list, setList] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [tags, setTags] = useState([]);
  const [activeTag, setActiveTag] = useState(null);
  const [query, setQuery] = useState("");
  const [selId, setSelId] = useState(null);
  const [draft, setDraft] = useState(null); // { id, title, body, backlinks, tags, pinned }
  const [saveState, setSaveState] = useState("idle"); // idle | dirty | saving | saved | error
  const [mode,setMode]=useState(()=>localStorage.getItem('adret.notes.mode')||'preview');
  function changeMode(value){setMode(value);localStorage.setItem('adret.notes.mode',value);}
  const [stack,setStack]=useState([]);
  async function follow(id){
    if(selId&&selId!==id)setStack(prev=>[...prev.slice(-19),selId]);
    await open(id);
  } // edit | preview
  const [sort, setSort] = useState(() => {
    try { return localStorage.getItem("adret.notes.sort") || "modified"; } catch { return "modified"; }
  });
  const [openFolders, setOpenFolders] = useState(loadOpenFolders);
  const [vault, setVault] = useState({ enabled: false });
  const listRequest = useRef(0);
  const openRequest=useRef(0);
  const saveTimer = useRef(null);
  const pending = useRef(null); // { id, title, body } not yet written
  const saveInFlight = useRef(null);
  const bodyRef = useRef(null);

  useEffect(() => { api.notes?.vaultStatus?.().then((v) => setVault(v || { enabled: false })).catch(() => {}); }, []);

  const reloadList = useCallback(async () => {
    const request = ++listRequest.current;
    setListLoading(true);
    setListError("");
    try {
      const items = query.trim()
        ? await api.notes.search(query.trim(), activeTag ? 500 : 50)
        : await api.notes.list(activeTag ? { tag: activeTag, limit: 2000 } : { limit: 2000 });
      if (request === listRequest.current) {
        setList(activeTag ? (items || []).filter((note) => note.tags?.includes(activeTag)) : (items || []));
      }
    } catch (error) {
      if (request === listRequest.current) setListError(error?.message || "Could not load notes.");
    } finally {
      if (request === listRequest.current) setListLoading(false);
    }
  }, [activeTag, query]);
  const reloadTags = useCallback(async () => { setTags((await api.notes.tags()) || []); }, []);

  useEffect(() => { reloadTags(); }, [reloadTags]);

  // Debounced search.
  useEffect(() => {
    const timer = setTimeout(reloadList, query.trim() ? 220 : 0);
    return () => { clearTimeout(timer); listRequest.current++; };
  }, [query, reloadList]);

  const flush = useCallback(async () => {
    clearTimeout(saveTimer.current);
    if (saveInFlight.current) await saveInFlight.current;
    const p = pending.current;
    if (!p) return true;
    pending.current = null;
    setSaveState("saving");
    const task = (async () => {
      try {
        // An empty title means "use the first line" - never store "Untitled" for it.
        const title = p.title.trim() || firstLine(p.body) || "Untitled";
        const patch = { title, body: p.body };
        if (p.folder !== undefined) patch.folder = p.folder;
        const n = await api.notes.update(p.id, patch);
        if (n?.error || !n?.id) throw new Error(n?.error || "Could not save the note.");
        if (n.id !== p.id) {
          // Vault notes are files: a rename or move changes the id (the path).
          setSelId((cur) => (cur === p.id ? n.id : cur));
          if (pending.current?.id === p.id) pending.current = { ...pending.current, id: n.id };
        }
        setDraft((d) => (d && d.id === p.id ? { ...d, id: n.id, folder: n.folder || "", tags: n.tags || [] } : d));
        setSaveState(pending.current ? "dirty" : "saved");
        reloadTags();
        if (!query.trim()) reloadList();
        return true;
      } catch {
        if (!pending.current) pending.current = p;
        setSaveState("error");
        return false;
      }
    })();
    saveInFlight.current = task;
    try { return (await task) && !pending.current; }
    finally { if (saveInFlight.current === task) saveInFlight.current = null; }
  }, [query, reloadList, reloadTags]);

  function edit(patch) {
    setDraft((d) => {
      const next = { ...d, ...patch };
      pending.current = { id: next.id, title: next.title, body: next.body, ...(patch.folder !== undefined || pending.current?.folder !== undefined ? { folder: next.folder } : {}) };
      return next;
    });
    setSaveState("dirty");
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, AUTOSAVE_MS);
  }

  // Save on unmount / window hide.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); flush(); };
  }, [flush]);

  async function open(id) {
    if (!(await flush())) return;
    const request=++openRequest.current;
    const n = await api.notes.get(id);
    if (!n||request!==openRequest.current) return;
    try{localStorage.setItem('adret.notes.lastOpen',String(n.id));}catch{}
    setSelId(id);
    // Quick notes get their title from the first line; show the field empty
    // so it reads as the optional override it is.
    const title = n.title === firstLine(n.body) || n.title === (n.body || "").split("\n")[0].slice(0, 80).trim() ? "" : n.title;
    setDraft({ id: n.id, title, body: n.body || "", folder: n.folder || "", backlinks: n.backlinks || [], tags: n.tags || [], pinned: !!n.pinned });
    setSaveState("idle");
  }

  useEffect(()=>{try{const id=localStorage.getItem('adret.notes.lastOpen');if(id)open(id);}catch{}},[]);
  useEffect(()=>{const selected=async event=>{if(!event.detail?.id)return;try{await open(event.detail.id);setMode('edit');setQuery('');setActiveTag(null);await reloadList();}catch(e){setListError(e.message);}};window.addEventListener('adret:note-open',selected);return()=>window.removeEventListener('adret:note-open',selected);},[flush,reloadList]);

  async function newNote(title = "", folder = draft?.folder || "") {
    if (!(await flush())) return;
    const n = await api.notes.create({ title: title || "Untitled", body: "", folder: folder || null });
    if (folder) openFolder(folder);
    if (n && n.id) {
      setQuery("");
      setActiveTag(null);
      await open(n.id);
      setMode("edit");
      requestAnimationFrame(() => bodyRef.current?.focus());
    }
  }

  async function del() {
    if (!draft) return;
    if (!await sure(`Delete “${draft.title || firstLine(draft.body) || "this note"}”?`)) return;
    if (!(await flush())) return;
    clearTimeout(saveTimer.current);
    pending.current = null;
    await api.notes.delete(draft.id);
    openRequest.current++;try{localStorage.removeItem('adret.notes.lastOpen');}catch{}
    setDraft(null); setSelId(null);
    await reloadList(); await reloadTags();
  }

  async function togglePin() {
    if (!draft) return;
    if (!(await flush())) return;
    const n = await api.notes.update(draft.id, { pinned: !draft.pinned });
    if (n?.id) { setDraft((d) => ({ ...d, pinned: !!n.pinned })); reloadList(); }
  }

  // Open a note by its title ([[link]] / backlink click). Creates it if missing.
  async function openByTitle(title) {
    if(!title||/\.(?:jpe?g|png|gif|webp|svg|pdf|mp[34]|mov|wav)$/i.test(title)){
      if(vault.enabled&&await flush())api.notes.openInObsidian(draft.id);
      return;
    }
    const found = (await api.notes.search(title, 10)) || [];
    const exact = found.find((n) => n.title.toLowerCase() === title.toLowerCase());
    if(exact)return follow(exact.id);
    if(!await sure('Create the linked note “'+title+'”?'))return;
    return newNote(title);
  }

  function setFolderOpen(path, open) {
    setOpenFolders((cur) => {
      const next = new Set(cur);
      if (open) next.add(path); else next.delete(path);
      try { localStorage.setItem("adret.notes.openFolders", JSON.stringify([...next])); } catch { /* private window */ }
      return next;
    });
  }
  // Open a folder and all its parents.
  function openFolder(path) {
    const parts = String(path || "").split("/").filter(Boolean);
    let acc = "";
    for (const part of parts) { acc = acc ? `${acc}/${part}` : part; setFolderOpen(acc, true); }
  }
  function pickSort(v) {
    setSort(v);
    try { localStorage.setItem("adret.notes.sort", v); } catch { /* private window */ }
  }
  async function newFolder() {
    const name = await askText("New folder",{placeholder:"School/DBMS"});
    if (!name || !name.trim()) return;
    await newNote("", name.trim());
  }

  // Preview checkbox click: flip "- [ ]" ↔ "- [x]" on that line.
  function toggleTask(lineIndex) {
    const lines = draft.body.split("\n");
    const l = lines[lineIndex];
    if (!l) return;
    lines[lineIndex] = /\[ \]/.test(l) ? l.replace("[ ]", "[x]") : l.replace(/\[[xX]\]/, "[ ]");
    edit({ body: lines.join("\n") });
  }

  // Ctrl/Cmd+S saves now, Ctrl/Cmd+N new note, Ctrl/Cmd+E toggles preview.
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "s") { e.preventDefault(); flush(); }
      else if (k === "n") { e.preventDefault(); newNote(); }
      else if (k === "e" && draft) { e.preventDefault(); setMode((m) => (m === "edit" ? "preview" : "edit")); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const outLinks = draft ? parseLinks(draft.body) : [];
  const wordCount = draft ? (draft.body.trim().match(/\S+/g) || []).length : 0;
  const status = { dirty: "Editing…", saving: "Saving…", saved: "Saved", error: "Not saved", idle: "" }[saveState];

  async function changeVault() {
    if(!(await flush()))return;
    if(vault.enabled){if(!await sure('Unlink the vault? Your Markdown files are kept.'))return;setVault(await api.notes.clearVault()||{enabled:false});}
    else {const next=await api.notes.pickVault();if(!next?.enabled)return;setVault(next);}
    openRequest.current++;try{localStorage.removeItem('adret.notes.lastOpen');}catch{}
    setDraft(null);setSelId(null);reloadList();reloadTags();
  }
  async function askAboutNote(){if(!(await flush()))return;sessionStorage.setItem('adret.assistantStart',JSON.stringify({noteId:draft.id,message:'Help me understand and improve the selected note.'}));go?.('assistant');}
  return (
    <div className={`product-page notes-studio ${writingFocus?'library-hidden':''} ${!(list.length>0||query||listLoading||listError||draft)?'first-note':''}`}>
      <PageHeader eyebrow="Notes" actions={(list.length>0||draft)&&<><button type="button" className="ghost" aria-pressed={!writingFocus} onClick={()=>setWritingFocus(!writingFocus)}>{writingFocus?'Show library':'Hide library'}</button><button type="button" className="primary" onClick={()=>newNote()}>New note</button></>}/>
      <div className="note-studio-shell">
        {!writingFocus&&(list.length>0||query||listLoading||listError||draft)&&<aside className="note-library" aria-label="Note library">
          <input className="note-library-search" type="search" placeholder={'Search '+list.length+' notes'} aria-label="Search notes" value={query} onChange={e=>setQuery(e.target.value)}/>
          <div className="note-library-sort"><select value={sort} onChange={e=>pickSort(e.target.value)} aria-label="Sort notes">{SORTS.map(o=><option key={o.key} value={o.key}>{o.label}</option>)}</select>
            <Options dots active={!!activeTag} label="Library options" width={270}>{close=><div className="note-library-menu">
              <button type="button" className="ghost small" onClick={()=>{close();newFolder();}}>New folder</button>
              <button type="button" className="ghost small" onClick={()=>{close();setOpenFolders(new Set());}}>Collapse folders</button>
              <button type="button" className="ghost small" onClick={()=>{close();changeVault();}}>{vault.enabled?'Unlink Obsidian vault':'Connect an Obsidian vault'}</button>
              {tags.length>0&&<label>Tag<select value={activeTag||''} onChange={e=>setActiveTag(e.target.value||null)}><option value="">All tags</option>{tags.map(t=><option key={t.tag} value={t.tag}>#{t.tag} ({t.count})</option>)}</select></label>}
            </div>}</Options></div>
          <div className="note-library-list">
            {listLoading&&<p className="muted" role="status">Loading notes...</p>}
            {listError&&<p role="alert">{listError}<button className="ghost small" onClick={reloadList}>Retry</button></p>}
            {!listLoading&&!listError&&!list.length&&<p className="note-library-empty">{query?'No matching notes.':''}</p>}
            {(query.trim()||activeTag)?sortNotes(list,query.trim()?'relevance':sort).map(n=><NoteRow key={n.id} n={n} active={selId===n.id} onOpen={open} showFolder sort={sort}/>):(()=>{const tree=buildTree(list,sort);return <>{tree.folders.map(f=><FolderNode key={f.path} f={f} depth={0} openFolders={openFolders} setOpen={setFolderOpen} selId={selId} onOpen={open} onNew={folder=>newNote('',folder)} sort={sort}/>)}{tree.notes.map(n=><NoteRow key={n.id} n={n} active={selId===n.id} onOpen={open} sort={sort}/>)}</>;})()}
          </div>
        </aside>}
        <section className="note-document" aria-label="Note editor">
          {!draft?<div className="note-welcome">{list.length&&!writingFocus?<Spot name="book"/>:list.length?<div className="note-resume"><h2>Recently edited</h2>{[...list].sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at)).slice(0,5).map(n=><NoteRow key={n.id} n={n} active={false} onOpen={open} showFolder sort="updated"/>)}</div>:<Spot name="book" title="Your first note" action={<><button type="button" className="primary small" onClick={()=>newNote()}>New note</button>{!vault.enabled&&<button type="button" className="ghost small" onClick={changeVault}>Connect Obsidian</button>}</>}/>}</div>:<>
            <div className="note-document-toolbar"><div className="desk-row">
              {stack.length>0&&<button type="button" className="ghost small" aria-label="Previous note" onClick={()=>{open(stack.at(-1));setStack(a=>a.slice(0,-1));}}>←</button>}
              <SegmentedTabs items={MODES} value={mode} onChange={changeMode} label="Note mode"/></div><div className="note-document-actions"><button type="button" className="ghost small" onClick={askAboutNote}>Ask about this</button><Options dots label="Note options" width={320}><div className="note-document-details"><small>{wordCount} words · {draft.folder||'All notes'}</small><label>Move to folder<input list="note-folders" value={draft.folder||''} placeholder="All notes" onChange={e=>edit({folder:e.target.value})} onBlur={()=>{flush();if(draft.folder)openFolder(draft.folder);}}/></label><datalist id="note-folders">{[...new Set(list.map(n=>n.folder).filter(Boolean))].sort().map(f=><option key={f} value={f}/>)}</datalist><div><button type="button" className="ghost small" onClick={togglePin}>{draft.pinned?'Unpin note':'Pin note'}</button>{vault.enabled&&<button type="button" className="ghost small" onClick={async()=>{if(await flush())api.notes.openInObsidian(draft.id);}}>Open in Obsidian</button>}<button type="button" className="ghost small" onClick={del}>Delete note</button></div></div></Options></div></div>
            <div className="note-manuscript">
              {mode==='preview'?<h2 className="note-read-title">{draft.title||firstLine(draft.body)||'Untitled'}</h2>:<textarea rows={1} className="note-document-title" value={draft.title} onChange={e=>edit({title:e.target.value.replace(/[\r\n]+/g,' ')})} placeholder={firstLine(draft.body)||'Untitled note'} aria-label="Note title"/>}
              <div className={'note-panes '+mode}>{mode!=='preview'&&<textarea ref={bodyRef} className="note-document-body" aria-label="Note body" value={draft.body} onChange={e=>edit({body:e.target.value})} onBlur={()=>flush()} placeholder="Begin anywhere. Link with [[Title]], tag with #topic, or add a checklist."/>}{mode!=='edit'&&<div className="note-rendered">{draft.body.trim()?renderMarkdown(draft.body,{vaultId:vault.enabled?draft.id:null,onLink:openByTitle,onTag:t=>{setWritingFocus(false);setActiveTag(t);setQuery('');},onTask:toggleTask}):<p className="muted">No text yet.</p>}</div>}</div>
            </div>
            {(outLinks.length>0||draft.backlinks?.length>0)&&<details className="note-connections"><summary>Connected notes <small>{outLinks.length+(draft.backlinks?.length||0)}</small></summary><div>{outLinks.map(t=><button key={t} className="ghost small" onClick={()=>openByTitle(t)}>{t}</button>)}{(draft.backlinks||[]).map(n=><button key={n.id} className="ghost small" onClick={()=>follow(n.id)}>From {n.title}</button>)}</div></details>}
            {saveState==='error'&&<div className="note-save-error" role="alert">{status||'Not saved'}<button className="ghost small" onClick={flush}>Retry</button></div>}
          </>}
        </section>
      </div>
    </div>
  );
}

function excerpt(n){
  const lines=String(n.body||'').split('\n').map(l=>l.replace(/!\[\[.+?\]\]/g,'').replace(/^[\s#>*-]+(?:\[[ xX]\])?\s*/,'').replace(/[*\x60]/g,'').trim());
  return lines.find(l=>l&&l!==n.title)||n.folder||'Empty note';
}
function NoteRow({n,active,onOpen,depth=0,showFolder=false,sort='modified'}) {
  return <button className={`note-library-item ${active?'selected':''}`} style={{'--depth':depth}} onClick={()=>onOpen(n.id)} title={n.title||firstLine(n.body)||'Untitled'}><span className="note-library-item-head"><strong>{n.pinned?'• ':''}{n.title||firstLine(n.body)||'Untitled'}</strong><time>{ago(sort==='created'?n.created_at:n.updated_at)}</time></span><span className="note-library-item-preview">{showFolder&&n.folder?n.folder+' / ':''}{excerpt(n)}</span></button>;
}
function FolderNode({f,depth,openFolders,setOpen,selId,onOpen,onNew,sort}) {
  const expanded=openFolders.has(f.path);
  return <div className="note-folder"><div className="note-folder-heading" style={{'--depth':depth}}><button type="button" className="note-folder-toggle" title={f.path} aria-expanded={expanded} onClick={()=>setOpen(f.path,!expanded)}><Chevron open={expanded} side/><strong>{f.name}</strong><small>{f.count}</small></button><button type="button" className="note-folder-add" aria-label={`New note in ${f.path}`} onClick={()=>onNew(f.path)}>+</button></div>{expanded&&<>{f.folders.map(sub=><FolderNode key={sub.path} f={sub} depth={depth+1} openFolders={openFolders} setOpen={setOpen} selId={selId} onOpen={onOpen} onNew={onNew} sort={sort}/>)}{f.notes.map(n=><NoteRow key={n.id} n={n} active={selId===n.id} onOpen={onOpen} depth={depth+1} sort={sort}/>)}</>}</div>;
}

function parseLinks(body) {
  const out = new Set();
  const re = /\[\[([^\]]{1,120}?)\]\]/g;
  let m;
  while ((m = re.exec(body || "")) !== null) out.add(m[1].trim());
  return [...out].filter(Boolean);
}

// Small, safe Markdown subset → React (no HTML injection): headings, lists,
// checklists, quotes, code fences, **bold**, *italic*, `code`, [[links]],
// #tags and bare URLs.
function VaultImage({id,name,width,onLink}) {
  const [src,setSrc]=useState(null);
  useEffect(()=>{
    let active=true;
    setSrc(null);
    if(id)api.notes.previewImage(id,name).then(uri=>{if(active)setSrc(uri);}).catch(()=>{});
    return ()=>{active=false;};
  },[id,name]);
  return src?<img loading="lazy" style={{display:'block',maxWidth:'100%',maxHeight:480,objectFit:'contain'}} width={/^\d+$/.test(width)?Number(width):undefined} src={src} alt={name}/>:
    id?<button type="button" className="md-link" title="Open this note in Obsidian" onClick={()=>onLink(name)}>{name} ↗</button>:<span className="muted">Missing attachment · {name}</span>;
}
function renderInline(text, h, keyBase) {
  const out = [];
  const re = /(!?\[\[[^\]]{1,240}?\]\]|\[[^\]\n]{1,240}\]\(https?:\/\/[^\s)]+\)|\*\*(?:`[^`]*`|[^*`]|\*(?!\*))+\*\*|\*[^*\s][^*]*\*|`[^`]+`|https?:\/\/[^\s)]+|(?:^|\s)#[\w/-]+)/g;
  let last = 0, m, i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const k = `${keyBase}-${i++}`;
    if (t.startsWith("[[")||t.startsWith("![[")) {
      const [name,alias] = t.slice(t.startsWith("!")?3:2,-2).split("|").map(a=>a.trim());
      if(t.startsWith("!")&&/\.(?:jpe?g|png|gif|webp)$/i.test(name))out.push(<VaultImage key={k+name} onLink={h.onLink} id={h.vaultId} name={name} width={alias}/>);
      else
      out.push(<button key={k} type="button" className="md-link" onClick={()=>h.onLink(name.split("#")[0])}>{alias||name}</button>);
    } else if (t.startsWith("[")) {
      const at = t.lastIndexOf("](");
      out.push(<a key={k} href={t.slice(at + 2, -1)} target="_blank" rel="noreferrer">{renderInline(t.slice(1, at), h, k)}</a>);
    } else if (t.startsWith("**")) out.push(<strong key={k}>{renderInline(t.slice(2, -2), h, k)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={k}>{t.slice(1, -1)}</code>);
    else if (t.startsWith("*")) out.push(<em key={k}>{t.slice(1, -1)}</em>);
    else if (t.startsWith("http")) out.push(<a key={k} href={t} target="_blank" rel="noreferrer">{t}</a>);
    else {
      const lead = t.startsWith("#") ? "" : t[0];
      const tag = t.trim().slice(1);
      if (lead) out.push(lead);
      out.push(<button key={k} type="button" className="md-tag" onClick={() => h.onTag(tag)}>#{tag}</button>);
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function renderMarkdown(body, h) {
  const lines = body.split("\n");
  const blocks = [];
  let list = null; // { ordered, items: [] }
  let code = null;
  const flushList = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(<Tag key={`l${blocks.length}`} className={list.task ? "md-tasks" : undefined}>{list.items}</Tag>);
    list = null;
  };
  lines.forEach((raw, idx) => {
    if (code) {
      if (/^```/.test(raw)) { blocks.push(<pre key={`c${idx}`}><code>{code.join("\n")}</code></pre>); code = null; }
      else code.push(raw);
      return;
    }
    if (/^```/.test(raw)) { flushList(); code = []; return; }
    const task = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(raw);
    const bullet = /^\s*[-*]\s+(.*)$/.exec(raw);
    const num = /^\s*\d+[.)]\s+(.*)$/.exec(raw);
    if (task) {
      if (!list || list.ordered) { flushList(); list = { ordered: false, task: true, items: [] }; }
      const done = task[1] !== " ";
      list.items.push(
        <li key={idx} className={"md-task" + (done ? " done" : "")}>
          <input type="checkbox" checked={done} onChange={() => h.onTask(idx)} />
          <span>{renderInline(task[2], h, idx)}</span>
        </li>,
      );
      return;
    }
    if (bullet || num) {
      const ordered = !!num && !bullet;
      if (!list || list.ordered !== ordered) { flushList(); list = { ordered, items: [] }; }
      list.items.push(<li key={idx}>{renderInline((bullet || num)[1], h, idx)}</li>);
      return;
    }
    flushList();
    const head = /^(#{1,4})\s+(.*)$/.exec(raw);
    if (head) {
      const Tag = `h${Math.min(4, head[1].length + 1)}`;
      blocks.push(<Tag key={idx}>{renderInline(head[2], h, idx)}</Tag>);
    } else if (/^>\s?/.test(raw)) {
      blocks.push(<blockquote key={idx}>{renderInline(raw.replace(/^>\s?/, ""), h, idx)}</blockquote>);
    } else if (/^\s*(---|\*\*\*)\s*$/.test(raw)) {
      blocks.push(<hr key={idx} />);
    } else if (raw.trim()) {
      blocks.push(<p key={idx}>{renderInline(raw, h, idx)}</p>);
    }
  });
  if (code) blocks.push(<pre key="c-end"><code>{code.join("\n")}</code></pre>);
  flushList();
  return blocks;
}
