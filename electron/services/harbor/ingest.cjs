// Parsers for the material Harbor can draw comfort from. Everything stays on
// this PC. Secrets (OTPs, passwords, account numbers) and links are masked or
// dropped on the way in, the same rules the original Harbor used.
const zlib = require("node:zlib");

const SENSITIVE = /(password|passwd|\botp\b|\bpin\b|api.?key|private key|bearer\s|\btoken\b|credential|account details|\bcvv\b|aadha?r|pan number|\bupi\b|\bifsc\b)/i;
const LINK = /https?:\/\/\S+|www\.\S+|\b[\w.-]+@[\w.-]+\.\w+\b/gi;
const LONG_NUMBER = /(?<!\w)\+?\d[\d\s-]{8,}\d(?!\w)/g;
const IGNORE = /^<media omitted>|this message was deleted|^<attached:|messages and calls are end-to-end encrypted|null$/i;

function protect(text) {
  const s = String(text || "");
  if (SENSITIVE.test(s)) return "";
  return s.replace(LINK, "[link]").replace(LONG_NUMBER, "[number]").trim();
}

// ── minimal ZIP reader (stored + deflate), enough for chat exports ─────────
function unzip(buf) {
  const files = [];
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a ZIP file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + elen + clen;
    files.push({
      name, size: usize,
      read() {
        const lnlen = buf.readUInt16LE(local + 26);
        const lelen = buf.readUInt16LE(local + 28);
        const start = local + 30 + lnlen + lelen;
        const raw = buf.slice(start, start + csize);
        if (method === 0) return raw;
        if (method === 8) return zlib.inflateRawSync(raw);
        throw new Error(`Unsupported ZIP compression in ${name}`);
      },
    });
  }
  return files;
}

const isZip = (buf) => buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;

// ── WhatsApp "Export chat" text ─────────────────────────────────────────────
// Android: "23/10/26, 4:13 pm - Name: text"  iOS: "[23/10/26, 4:13:05 PM] Name: text"
const WA_LINE = /^\[?(\d{1,2})[/.](\d{1,2})[/.](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?[\s ]*([ap]\.?m\.?)?\]?\s*(?:-\s*)?([^:]{1,60}):\s?(.*)$/i;

function parseWhatsApp(buf, fileName = "") {
  let text;
  let chatName = fileName.replace(/\.(zip|txt)$/i, "").replace(/^WhatsApp Chat (with|-)\s*/i, "");
  if (isZip(buf)) {
    const txt = unzip(buf).filter((f) => /\.txt$/i.test(f.name) && !f.name.startsWith("__MACOSX"))
      .sort((a, b) => b.size - a.size)[0];
    if (!txt) throw new Error("No WhatsApp text export in this ZIP");
    text = txt.read().toString("utf8");
    chatName = txt.name.replace(/\.txt$/i, "").replace(/^WhatsApp Chat (with|-)\s*/i, "") || chatName;
  } else {
    text = buf.toString("utf8");
  }
  text = text.replace(/^﻿/, "");
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/[‎‏]/g, "");
    const m = WA_LINE.exec(line);
    if (m) {
      const [, d, mo, y, h, mi, ap, who, msg] = m;
      let hour = +h;
      if (ap) { const pm = /p/i.test(ap); if (pm && hour < 12) hour += 12; if (!pm && hour === 12) hour = 0; }
      const year = y.length === 2 ? 2000 + +y : +y;
      const at = new Date(year, +mo - 1, +d, hour, +mi);
      if (Number.isNaN(at.getTime()) || IGNORE.test(msg.trim())) { out.push(null); continue; }
      out.push({ at: at.toISOString(), who: who.trim(), text: protect(msg) });
    } else if (out.length && out[out.length - 1] && line.trim()) {
      const last = out[out.length - 1];
      last.text = (last.text + "\n" + protect(line)).slice(0, 1500);
    }
  }
  const messages = out.filter((x) => x && x.text);
  if (!messages.length) throw new Error("No messages found - is this a WhatsApp 'Export chat' file?");
  return { chatName: chatName || "WhatsApp chat", messages };
}

// ── ChatGPT data export (conversations.json, alone or in the ZIP) ──────────
function parseChatGPT(buf) {
  let json = buf;
  if (isZip(buf)) {
    const f = unzip(buf).find((x) => /(^|\/)conversations\.json$/i.test(x.name));
    if (!f) throw new Error("No conversations.json in this ZIP (ChatGPT → Settings → Data controls → Export)");
    json = f.read();
  }
  let data;
  try { data = JSON.parse(json.toString("utf8")); } catch { throw new Error("Not a ChatGPT conversations.json"); }
  if (!Array.isArray(data)) throw new Error("Unexpected ChatGPT export format");
  const items = [];
  for (const conv of data) {
    const title = String(conv.title || "Untitled chat").slice(0, 120);
    for (const node of Object.values(conv.mapping || {})) {
      const msg = node?.message;
      if (!msg || msg.author?.role !== "user") continue;
      const parts = (msg.content?.parts || []).filter((p) => typeof p === "string");
      const text = protect(parts.join("\n")).slice(0, 2000);
      if (text.length < 12) continue;
      const t = msg.create_time || conv.create_time;
      items.push({ at: t ? new Date(t * 1000).toISOString() : null, who: "me", title, text });
    }
  }
  if (!items.length) throw new Error("No messages of yours found in this export");
  return items;
}

// ── Echo vault export (tools/echo_to_harbor.py) ─────────────────────────────
// Personal memories are the user's own words; relationship entries are kept
// but labelled, since Echo itself held them out of conversations.
function parseEcho(buf) {
  let data;
  try { data = JSON.parse(buf.toString("utf8")); } catch { throw new Error("Not an Echo export"); }
  if (data?.type !== "echo_export" || !Array.isArray(data.memories)) throw new Error("Not an Echo export");
  const items = [];
  const p = data.profile || {};
  const about = [p.about && `About me: ${p.about}`, p.hopes && `What I hope for: ${p.hopes}`, p.reflection_preferences && `How I like to be supported: ${p.reflection_preferences}`]
    .filter(Boolean).join("\n");
  if (about) items.push({ at: null, who: "me", title: "My Echo introduction", text: protect(about).slice(0, 4000) });
  for (const m of data.memories) {
    const text = protect([m.text, m.context].filter(Boolean).join("\n\n")).slice(0, 4000);
    if (text.length < 10) continue;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(m.date || "") ? `${m.date}T12:00:00` : null;
    items.push({ at: date, who: m.kind === "relationship" ? "relationship" : "me", title: String(m.title || "Echo memory").slice(0, 160), text });
  }
  return { items, displayName: String(p.display_name || "").trim() };
}

// Kind words: encouragement, care, affection (English + Hinglish). Scored,
// not judged: a higher score just means "worth reminding you of".
const WARM = [
  /love (you|u)\b|luv (you|u)|\bily\b/i, /miss(ed)? (you|u)\b/i, /proud of (you|u)/i, /take care/i,
  /you (got|can do) this|you'?ll be (fine|okay|ok)|it'?s (okay|ok|alright)|don'?t worry|dont worry/i,
  /(i'?m|im|always) (here|there) for (you|u)|call me|here if you need/i, /hug|🤗|❤|♥|💕|💖|🥺|😘|🫂/,
  /\bbeta\b|\bbacha\b|\bjaan\b|\bbabu\b|khana kha(ya|liya)|ghar kab|so happy for (you|u)|you deserve/i,
  /good night|sleep well|get well|feel better|be safe|best of luck|all the best|congrat/i,
  /thank(s| you) for|grateful for (you|u)|means a lot|you matter/i,
];
function warmth(text) {
  const s = String(text || "");
  if (s.length < 3 || s.length > 600) return 0;
  return WARM.reduce((n, rx) => n + (rx.test(s) ? 1 : 0), 0);
}

module.exports = { parseWhatsApp, parseChatGPT, parseEcho, warmth, protect, unzip };
