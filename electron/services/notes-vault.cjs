// ───────────────────────────────────────────────────────────────────────────
// notes-vault.cjs — file-backed notes over an Obsidian vault folder.
//
// When `notes.vaultPath` points at a real folder, notes.cjs routes here instead
// of SQLite: each note is a `<title>.md` file in the vault, so the user's own
// Obsidian app is the source of truth and both edit the same files. [[wikilinks]]
// and #tags are already Obsidian-native; we parse them for backlinks/filtering.
// Optional YAML frontmatter `tags:` is merged with inline #tags.
//
// Same interface shape as the db notes helpers (id/title/body/tags/links/…) so
// the page and IPC don't care which backend is active. Here `id` IS the file's
// basename (stable while the title is unchanged).
// ───────────────────────────────────────────────────────────────────────────
const fs = require("fs");
const path = require("path");
const db = require("./db.cjs");

function vaultPath() {
  const p = db.getSetting?.("notes.vaultPath");
  if (p && fs.existsSync(p) && fs.statSync(p).isDirectory()) return p;
  return null;
}
function enabled() { return !!vaultPath(); }

// A clean note title from arbitrary text: drop wiki-link brackets (keep the
// inner words), strip #tags and filesystem-illegal chars so Obsidian filenames
// stay tidy.
function cleanTitle(text) {
  return String(text || "")
    .replace(/\[\[([^\]|#]+?)(?:\|[^\]]*)?\]\]/g, "$1")  // [[A|B]] → A
    .replace(/(?:^|\s)#[a-zA-Z0-9_\-/]+/g, "")           // drop #tags
    .replace(/[`*_>]/g, "")                               // light md
    .trim();
}
function safeName(title) {
  return cleanTitle(title).replace(/[\\/:*?"<>|#[\]]/g, "-").replace(/\s+/g, " ")
    .slice(0, 120).trim() || "Untitled";
}
function fileFor(id) { return path.join(vaultPath(), id.endsWith(".md") ? id : id + ".md"); }

// Recursively list every .md file (as vault-relative ids), skipping Obsidian's
// own folders. Obsidian vaults nest notes in subfolders, so a flat readdir
// misses most of them.
const SKIP_DIRS = new Set([".obsidian", ".trash", ".git", "node_modules"]);
function walkMd(dir, base, out) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name) || e.name.startsWith(".")) continue;
      walkMd(path.join(dir, e.name), base, out);
    } else if (e.isFile() && e.name.endsWith(".md")) {
      out.push(path.relative(base, path.join(dir, e.name)).split(path.sep).join("/"));
    }
  }
  return out;
}

function parseLinks(body) {
  const out = new Set(); const re = /\[\[([^\]|#]{1,120}?)(?:\|[^\]]*)?\]\]/g; let m;
  while ((m = re.exec(body || "")) !== null) out.add(m[1].trim());
  return [...out].filter(Boolean);
}
function parseTags(body, frontTags) {
  const out = new Set((frontTags || []).map((t) => String(t).replace(/^#/, "").trim()).filter(Boolean));
  const re = /(?:^|\s)#([a-zA-Z0-9_\-/]{1,40})/g; let m;
  while ((m = re.exec(body || "")) !== null) out.add(m[1]);
  return [...out];
}
// Split optional YAML frontmatter (--- ... ---) off the top.
function splitFront(raw) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(raw || "");
  if (!m) return { front: {}, body: raw || "" };
  const front = {};
  for (const line of m[1].split("\n")) {
    const kv = /^(\w[\w-]*):\s*(.*)$/.exec(line.trim());
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith("[") && v.endsWith("]")) v = v.slice(1, -1).split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    front[kv[1]] = v;
  }
  return { front, body: (raw || "").slice(m[0].length) };
}

function frontBlock(raw) {
  const m = /^---\n[\s\S]*?\n---\n?/.exec(raw || "");
  return m ? m[0] : "";
}
function readNote(id) {
  const fp = fileFor(id);
  if (!fs.existsSync(fp)) return null;
  const raw = fs.readFileSync(fp, "utf-8");
  const { front, body } = splitFront(raw);
  const st = fs.statSync(fp);
  const frontTags = Array.isArray(front.tags) ? front.tags : (front.tags ? String(front.tags).split(/\s+/) : []);
  const folder = path.dirname(id);
  return {
    id, title: path.basename(id, ".md"),
    folder: folder === "." ? null : folder, body,
    tags: parseTags(body, frontTags), links: parseLinks(body),
    pinned: false, source: "obsidian",
    updated_at: st.mtime.toISOString(), created_at: st.birthtime.toISOString(),
  };
}

// Searching runs on every keystroke, so unchanged files are not read again.
const seen = new Map();
function listed(id) {
  let st;
  try { st = fs.statSync(fileFor(id)); } catch { return null; }
  const fp = fileFor(id), stamp = st.mtimeMs + ":" + st.size, known = seen.get(fp);
  if (known?.stamp === stamp) return { ...known.note };
  const note = readNote(id);
  if (note) seen.set(fp, { stamp, note });
  return note && { ...note };
}
function list({ limit = 1000, tag = null } = {}) {
  const dir = vaultPath();
  const files = walkMd(dir, dir, []);
  let notes = files.map(listed).filter(Boolean);
  if (tag) notes = notes.filter((n) => n.tags.includes(tag));
  notes.sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
  return notes.slice(0, limit);
}
function get(id) {
  const note = readNote(id);
  if (!note) return null;
  // Backlinks: other files whose body links [[this title]].
  const back = list({ limit: 1000 }).filter((n) => n.id !== id && n.links.includes(note.title));
  return { ...note, backlinks: back.map((n) => ({ id: n.id, title: n.title })) };
}
// Vault-relative folder ("School/DBMS"), never escaping the vault.
function safeFolder(folder) {
  return String(folder || "").split(/[\\/]/).map((p) => p.trim().replace(/[:*?"<>|]/g, "-"))
    .filter((p) => p && p !== "." && p !== "..").join("/");
}
function inFolder(folder, name) { return folder ? `${folder}/${name}` : name; }
function create({ title, body = "", tags, folder } = {}) {
  const t = (title && title.trim()) || cleanTitle(body.split("\n")[0]).slice(0, 80) || "Untitled";
  const dir = safeFolder(folder);
  if (dir) fs.mkdirSync(path.join(vaultPath(), dir), { recursive: true });
  let base = safeName(t), id = inFolder(dir, base + ".md"), i = 1;
  while (fs.existsSync(fileFor(id))) { id = inFolder(dir, `${base} ${++i}.md`); }
  let out = body;
  if (tags && tags.length) out = `---\ntags: [${tags.join(", ")}]\n---\n` + body;
  fs.writeFileSync(fileFor(id), out, "utf-8");
  return get(id);
}
function update(id, patch = {}) {
  const cur = readNote(id);
  if (!cur) return null;
  const body = patch.body != null ? patch.body : cur.body;
  // Keep the YAML frontmatter (Obsidian properties) - the editor only sees the body.
  const front = frontBlock(fs.readFileSync(fileFor(id), "utf-8"));
  let newId = id;
  // Title change or folder move → rename the file inside the vault (Obsidian
  // updates its own links on rename; we only move the file).
  const titleChanged = patch.title != null && patch.title.trim() && patch.title.trim() !== cur.title;
  const dir = patch.folder !== undefined ? safeFolder(patch.folder) : (cur.folder || "");
  if (titleChanged || dir !== (cur.folder || "")) {
    const base = titleChanged ? safeName(patch.title) : cur.title;
    if (dir) fs.mkdirSync(path.join(vaultPath(), dir), { recursive: true });
    let cand = inFolder(dir, base + ".md"), i = 1;
    while (fs.existsSync(fileFor(cand)) && cand !== id) cand = inFolder(dir, `${base} ${++i}.md`);
    try { fs.renameSync(fileFor(id), fileFor(cand)); newId = cand; } catch {}
  }
  fs.writeFileSync(fileFor(newId), front + body, "utf-8");
  return get(newId);
}
// Adds to the end of a note and leaves everything already in the file alone.
function append(id, text) {
  if (!readNote(id)) return null;
  const raw = fs.readFileSync(fileFor(id), "utf-8"), eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const gap = !raw ? "" : /\n\s*\n$/.test(raw) ? "" : raw.endsWith("\n") ? eol : eol + eol;
  fs.appendFileSync(fileFor(id), gap + String(text).trim().replace(/\r?\n/g, eol) + eol, "utf-8");
  return get(id);
}
function remove(id) { try { fs.unlinkSync(fileFor(id)); } catch {} return { ok: true }; }
function tags() {
  const counts = new Map();
  for (const n of list({ limit: 2000 })) for (const t of n.tags) counts.set(t, (counts.get(t) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([tag, count]) => ({ tag, count }));
}
function search(query, { limit = 50 } = {}) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return list({ limit });
  return list({ limit: 2000 })
    .filter((n) => n.title.toLowerCase().includes(q) || (n.body || "").toLowerCase().includes(q) || n.tags.some((t) => t.includes(q)))
    .slice(0, limit);
}

// obsidian://open URI for the vault (vault name = folder basename).
function obsidianUri(id) {
  const vp = vaultPath();
  if (!vp) return null;
  const vault = path.basename(vp);
  const file = id.replace(/\.md$/, "");   // vault-relative path, no extension
  return `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(file)}`;
}

// Embedded previews only use raster files referenced by a saved Markdown note.
// Resolve both paths under the active vault, including symlink destinations.
async function previewImage(id, name) {
  const root=vaultPath();
  if(!root||typeof id!=='string'||typeof name!=='string')return null;
  const formats={png:'png',jpg:'jpeg',jpeg:'jpeg',gif:'gif',webp:'webp'};
  const ext=path.extname(name).slice(1).toLowerCase();
  if(!Object.hasOwn(formats,ext))return null;
  const safe=v=>v.length<500 && !v.includes(':')&&!v.includes('\0')&&!path.isAbsolute(v)&&
    !v.split(/[\\/]/).some(part=>!part||part==='..'||part.startsWith('.'));
  if(!safe(id)||!safe(name))return null;
  try{
    const dir=await fs.promises.realpath(root);
    async function bounded(file,max) {
      try {
        const real=await fs.promises.realpath(path.join(dir,file));
        const rel=path.relative(dir,real);
        if(!rel||rel.startsWith('..')||path.isAbsolute(rel))return null;
        const stat=await fs.promises.stat(real);
        return stat.isFile()&&stat.size<=max?await fs.promises.readFile(real):null;
      } catch{return null;}
    }
    const note=await bounded(id.endsWith('.md')?id:id+'.md',2*1024*1024);
    if(!note||![...note.toString().matchAll(/!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)].some(m=>m[1].trim()===name))return null;
    for(const file of new Set([path.join(path.dirname(id),name),name,path.join('attachments',name),path.join('assets',name)])){
      const bytes=await bounded(file,5*1024*1024);
      if(bytes)return 'data:image/'+formats[ext]+';base64,'+bytes.toString('base64');
    }
    // Obsidian also resolves bare filenames in nested attachment folders.
    // Require a unique match and never traverse symlinks, junctions or dot folders.
    if(path.basename(name)!==name)return null;
    const stack=[''];let match=null,remaining=12000,folders=300;
    while(stack.length){
      if(--folders<0)return null;
      const base=stack.pop();
      const entries=await fs.promises.readdir(path.join(dir,base),{withFileTypes:true});
      if((remaining-=entries.length)<0)return null;
      for(const entry of entries){
        if(entry.isSymbolicLink()||entry.name.startsWith('.')||entry.name==='node_modules')continue;
        const file=path.join(base,entry.name);
        if(entry.isDirectory()){stack.push(file);continue;}
        if(!entry.isFile()||entry.name.toLowerCase()!==name.toLowerCase())continue;
        if(match)return null;
        match=file;
      }
    }
    if(match){
      const bytes=await bounded(match,5*1024*1024);
      if(bytes)return 'data:image/'+formats[ext]+';base64,'+bytes.toString('base64');
    }
  }catch{}
  return null;
}

module.exports = {
  previewImage,
  enabled, vaultPath, list, get, create, update, append, remove, tags, search, obsidianUri,
};
