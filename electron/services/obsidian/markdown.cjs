// ───────────────────────────────────────────────────────────────────────────
// obsidian/markdown.cjs — pure helpers for writing into an Obsidian vault.
//
// No fs, no electron: everything here is string-in/string-out so it is unit
// tested (tests/obsidian.test.cjs). obsidian-daily.cjs does the file I/O.
//  - formatMoment(): the moment.js tokens people use in Obsidian's daily-note
//    "Date format" setting (YYYY-MM-DD, ddd, Do, [literal], ...).
//  - appendUnderHeading() / replaceSection(): surgical edits that keep the
//    user's own text, never duplicate generated blocks, ignore ``` fences.
//  - resolveInVault(): refuses note paths that escape the vault.
// ───────────────────────────────────────────────────────────────────────────
const path = require("node:path");

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const pad = (n, w = 2) => String(n).padStart(w, "0");

function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return n + ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
}

/** ISO-8601 week number and week-year for a local date. */
function isoWeek(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = (d.getDay() + 6) % 7; // Mon=0
  d.setDate(d.getDate() - day + 3); // Thursday of this week
  const year = d.getFullYear();
  const firstThursday = new Date(year, 0, 4);
  const firstDay = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDay + 3);
  const week = 1 + Math.round((d - firstThursday) / (7 * 24 * 3600 * 1000));
  return { year, week };
}

function dayOfYear(date) {
  const start = new Date(date.getFullYear(), 0, 1);
  return Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86400000) + 1;
}

/** Format a date with moment.js tokens. Unknown characters pass through. */
function formatMoment(date, format) {
  const tokens = [
    ["YYYY", () => String(date.getFullYear())],
    ["YY", () => pad(date.getFullYear() % 100)],
    ["MMMM", () => MONTHS[date.getMonth()]],
    ["MMM", () => MONTHS[date.getMonth()].slice(0, 3)],
    ["MM", () => pad(date.getMonth() + 1)],
    ["M", () => String(date.getMonth() + 1)],
    ["DDDD", () => pad(dayOfYear(date), 3)],
    ["DD", () => pad(date.getDate())],
    ["Do", () => ordinal(date.getDate())],
    ["D", () => String(date.getDate())],
    ["dddd", () => DAYS[date.getDay()]],
    ["ddd", () => DAYS[date.getDay()].slice(0, 3)],
    ["ww", () => pad(isoWeek(date).week)],
    ["WW", () => pad(isoWeek(date).week)],
    ["w", () => String(isoWeek(date).week)],
    ["W", () => String(isoWeek(date).week)],
    ["gggg", () => String(isoWeek(date).year)],
    ["GGGG", () => String(isoWeek(date).year)],
    ["HH", () => pad(date.getHours())],
    ["mm", () => pad(date.getMinutes())],
    ["Q", () => String(Math.floor(date.getMonth() / 3) + 1)],
  ];

  let out = "";
  let i = 0;
  while (i < format.length) {
    if (format[i] === "[") {
      const end = format.indexOf("]", i + 1);
      if (end > i) {
        out += format.slice(i + 1, end);
        i = end + 1;
        continue;
      }
    }
    const hit = tokens.find(([t]) => format.startsWith(t, i));
    if (hit) {
      out += hit[1]();
      i += hit[0].length;
    } else {
      out += format[i];
      i += 1;
    }
  }
  return out;
}

function ensureMd(rel) {
  return /\.md$/i.test(rel) ? rel : `${rel}.md`;
}

/** Vault-relative daily note path ("Daily/2026-10-18.md"), forward slashes. */
function dailyNotePath(date, folder, format) {
  const name = formatMoment(date, format || "YYYY-MM-DD");
  const f = String(folder || "").replace(/^[\\/]+|[\\/]+$/g, "");
  return ensureMd((f ? `${f}/${name}` : name).replace(/\\/g, "/"));
}

/** Absolute path for a vault-relative note; throws if it escapes the vault. */
function resolveInVault(vault, rel) {
  const root = path.resolve(vault) + path.sep;
  const full = path.resolve(root, ensureMd(String(rel)).replace(/\//g, path.sep));
  if (!full.toLowerCase().startsWith(root.toLowerCase())) {
    throw new Error(`Note path "${rel}" is outside the vault.`);
  }
  return full;
}

/** obsidian://open link (vault = folder name). */
function openUri(vault, rel) {
  const name = path.basename(path.resolve(vault));
  const file = ensureMd(rel).slice(0, -3);
  return `obsidian://open?vault=${encodeURIComponent(name)}&file=${encodeURIComponent(file)}`;
}

/** Wikilink target for a vault-relative note ("Daily/2026-10-18"). */
function linkTarget(rel) {
  return ensureMd(rel).slice(0, -3);
}

function headingLevel(line) {
  const m = /^(#{1,6}) \S/.exec(line);
  return m ? m[1].length : 0;
}

function splitLines(doc) {
  const lines = String(doc || "").replace(/\r\n/g, "\n").split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines;
}
const joinLines = (lines) => lines.join("\n") + "\n";
const isFence = (line) => line.trimStart().startsWith("```");

/** [start, end) of the section under `heading` (next same-or-higher heading or EOF); [-1,-1] if absent. */
function findSection(lines, heading) {
  const level = headingLevel(heading);
  const title = heading.replace(/^#+/, "").trim().toLowerCase();
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    if (isFence(lines[i])) fence = !fence;
    if (fence || headingLevel(lines[i]) !== level) continue;
    if (lines[i].replace(/^#+/, "").trim().toLowerCase() !== title) continue;

    let inner = false;
    for (let j = i + 1; j < lines.length; j++) {
      if (isFence(lines[j])) inner = !inner;
      const l = headingLevel(lines[j]);
      if (!inner && l > 0 && l <= level) return [i, j];
    }
    return [i, lines.length];
  }
  return [-1, -1];
}

/**
 * Append lines to the section's own list - before its first sub-heading, else at its end -
 * creating the section at the end of the document when missing.
 */
function appendUnderHeading(doc, heading, newLines) {
  const lines = splitLines(doc);
  let [start, end] = findSection(lines, heading);

  if (start < 0) {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    if (lines.length) lines.push("");
    lines.push(heading, ...newLines);
    return joinLines(lines);
  }

  const level = headingLevel(heading);
  for (let i = start + 1; i < end; i++) {
    if (headingLevel(lines[i]) > level) { end = i; break; }
  }
  let at = end;
  while (at > start + 1 && !lines[at - 1].trim()) at--;
  lines.splice(at, 0, ...newLines);
  return joinLines(lines);
}

/** Replace a section's body (or add the section). Running it twice gives the same document. */
function replaceSection(doc, heading, body) {
  const lines = splitLines(doc);
  const [start, end] = findSection(lines, heading);
  if (start < 0) return appendUnderHeading(doc, heading, body);
  const insert = [...body];
  if (end < lines.length) insert.push("");
  lines.splice(start + 1, end - start - 1, ...insert);
  return joinLines(lines);
}

/** Typed text → Markdown list lines. "[] x" / "todo: x" → task; extra lines indent under the first. */
function captureLines(text, now, asTask = false) {
  const raw = String(text || "").replace(/\r\n/g, "\n").split("\n").map((l) => l.trimEnd());
  while (raw.length && !raw[0].trim()) raw.shift();
  while (raw.length && !raw[raw.length - 1].trim()) raw.pop();
  if (!raw.length) return [];

  let first = raw[0].trim();
  let task = asTask;
  for (const prefix of ["- [ ] ", "[ ] ", "[] ", "todo: ", "TODO: ", "todo "]) {
    if (first.startsWith(prefix)) { first = first.slice(prefix.length).trim(); task = true; break; }
  }
  if (first.startsWith("- ")) first = first.slice(2);

  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return [task ? `- [ ] ${first}` : `- ${time} ${first}`, ...raw.slice(1).map((l) => (l.trim() ? `  ${l.trimStart()}` : "  "))];
}

/** Obsidian core "Templates" variables in a daily-note template. */
function applyTemplate(template, date, title) {
  return String(template || "")
    .replace(/\{\{\s*title\s*\}\}/g, title)
    .replace(/\{\{\s*date(?::([^}]+))?\s*\}\}/g, (_m, f) => formatMoment(date, (f || "YYYY-MM-DD").trim()))
    .replace(/\{\{\s*time(?::([^}]+))?\s*\}\}/g, (_m, f) => formatMoment(date, (f || "HH:mm").trim()));
}

module.exports = {
  formatMoment,
  isoWeek,
  ensureMd,
  dailyNotePath,
  resolveInVault,
  openUri,
  linkTarget,
  headingLevel,
  findSection,
  appendUnderHeading,
  replaceSection,
  captureLines,
  applyTemplate,
};
