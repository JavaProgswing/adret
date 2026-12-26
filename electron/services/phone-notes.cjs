// Notes written on the phone or the web page. With an Obsidian vault linked
// they become files in its "Phone" folder, because that is where notes are
// kept; without one they are added to that day's journal entry.
const crypto = require("node:crypto");
const db = require("./db.cjs");
const vault = require("./notes-vault.cjs");

const FOLDER = "Phone";
const hash = (text) => crypto.createHash("sha1").update(text).digest("hex").slice(0, 16);

/** Returns true when something was written. Safe to call again with the same note. */
function receive(note) {
  const body = String(note?.body || "").trim();
  if (!note?.id || !note.date || !body) return false;
  if (note.source && note.source !== "mobile" && note.source !== "web") return false;
  const key = "cloudnote.map." + note.id, known = db.getSetting(key), sum = hash(body);
  if (known) {
    // Edited on the phone: follow the edit, unless the file was changed here too.
    let link = null;
    try { link = JSON.parse(known); } catch { return false; } // written to the journal earlier
    if (!link?.file || link.sum === sum || !vault.enabled()) return false;
    const file = vault.get(link.file);
    if (!file || hash(file.body.trim()) !== link.sum) return false;
    vault.update(link.file, { body: body + "\n" });
    db.setSetting(key, JSON.stringify({ file: link.file, sum }));
    return true;
  }
  const from = note.source === "web" ? "Web" : "Phone";
  const title = String(note.title || `${from} note`).trim().slice(0, 120);
  if (vault.enabled()) {
    const made = vault.create({ title, body: body + "\n", folder: FOLDER });
    db.setSetting(key, JSON.stringify({ file: made.id, sum }));
    return true;
  }
  const date = String(note.date).slice(0, 10), marker = `<!-- apex-mobile-note:${note.id} -->`;
  const day = db.getDayNote(date), text = String(day?.body || "");
  db.setSetting(key, date);
  if (text.includes(marker)) return false;
  const at = String(note.updated_at || note.created_at || "").slice(11, 16);
  const addition = `${marker}\n[${from}${at ? " " + at : ""}] ${title}\n${body}`;
  db.upsertDayNote({ date, body: text.trim() ? `${text.trimEnd()}\n\n${addition}` : addition, isPrivate: day?.private !== 0 });
  return true;
}

module.exports = { receive };
