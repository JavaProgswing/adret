// Notes written on the phone or the web page. They join the other notes in the
// "Phone" folder: as files with an Obsidian vault linked, in Adret without one.
const crypto = require("node:crypto");
const db = require("./db.cjs");
const notes = require("./notes.cjs");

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
    if (!link?.file || link.sum === sum) return false;
    const kept = notes.get(link.file);
    if (!kept || hash(String(kept.body || "").trim()) !== link.sum) return false;
    notes.update(link.file, { body: body + "\n" });
    db.setSetting(key, JSON.stringify({ file: link.file, sum }));
    return true;
  }
  const title = String(note.title || (note.source === "web" ? "Web note" : "Phone note")).trim().slice(0, 120);
  const made = notes.create({ title, body: body + "\n", folder: FOLDER });
  db.setSetting(key, JSON.stringify({ file: made.id, sum }));
  return true;
}

module.exports = { receive };
