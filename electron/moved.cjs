// The app had another name before 1.43. This is the only file that knows it: whoever used it then
// keeps everything, because the old folders are renamed once, before anything in them is opened.
const fs = require("node:fs");
const path = require("node:path");

const OLD = "apex", OLD_TITLE = "Apex", OLD_ID = "in.apex.app";
const has = (p) => fs.existsSync(p);

/** Renames a folder in one step. An old folder that cannot be moved, since a program has it open, is used where it is. */
function folder(from, to) {
  if (!has(from)) return to;
  try { fs.rmdirSync(to); } catch { /* not there, or already in use */ }
  if (has(to)) return to;
  try { fs.renameSync(from, to); return to; }
  catch (e) { console.warn("[moved] kept", from, e.message); return from; }
}

/** The database file in `dir`. Its write-ahead log goes first, so stopping halfway loses nothing: the next start goes on. */
function database(dir, name) {
  const from = path.join(dir, OLD + ".sqlite"), to = path.join(dir, name + ".sqlite");
  if (!has(from) || has(to)) return to;
  try {
    if (has(from + "-wal")) fs.renameSync(from + "-wal", to + "-wal");
    fs.renameSync(from, to);
    fs.rmSync(from + "-shm", { force: true });
    return to;
  } catch (e) {
    console.warn("[moved] kept", from, e.message);
    if (has(from) && has(to + "-wal")) fs.renameSync(to + "-wal", from + "-wal");
    return from;
  }
}

/** Rows that name the app itself: its own time, titles, tags and settings. Text people wrote is left alone. */
function rows(db, title) {
  const name = title.toLowerCase();
  const run = (sql, ...args) => { try { db.prepare(sql).run(...args); } catch { /* a table this copy does not have */ } };
  db.transaction(() => {
    for (const [table, column] of [["activity_sessions", "app"], ["activity_buckets", "app_name"], ["attention_samples", "app"]])
      for (const [was, now] of [[OLD_TITLE, title], [OLD, name], [OLD_TITLE + " Mobile", title]])
        run(`UPDATE OR IGNORE ${table} SET ${column}=? WHERE ${column}=?`, now, was);
    run("UPDATE activity_sessions SET window_title=? WHERE window_title=?", title, OLD_TITLE);
    run("UPDATE activity_sessions SET window_title=substr(window_title,1,length(window_title)-?)||? WHERE app=? AND window_title LIKE ?", OLD.length, title, title, "% - " + OLD_TITLE);
    run("UPDATE tasks SET tags=replace(tags,?,?) WHERE tags LIKE ?", `"${OLD}-import"`, `"${name}-import"`, `%"${OLD}-import"%`);
    run("UPDATE harbor_sources SET label=? WHERE label=?", "Phone journal", OLD_TITLE + " journal");
    run("UPDATE OR IGNORE settings SET key=?||substr(key,?) WHERE key LIKE ?", name, OLD.length + 1, OLD + ".%");
    run("UPDATE OR IGNORE settings SET key=? WHERE key=?", "activity.overrides." + name, "activity.overrides." + OLD);
  })();
}

/** Headings this app wrote in Obsidian notes, so a day written again replaces its part instead of repeating it. */
const headings = (text) => text.replace(`### ${OLD_TITLE} summary`, "### Day summary").replace(`## Reflection (${OLD_TITLE} AI)`, "## Reflection");

module.exports = { OLD, OLD_ID, folder, database, rows, headings };
