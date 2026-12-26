const fs = require("node:fs/promises");
const path = require("node:path");

const ALLOWED_KINDS = new Set(["task", "habit", "interest"]);
const ALLOWED_CATEGORIES = new Set([
  "Deep work",
  "DSA",
  "Academics",
  "Project",
  "Social",
  "Personal",
  "Health",
  "Leisure",
]);

function cleanText(value, max = 5000) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function clampNumber(value, min, max, fallback = null) {
  if (value == null || value === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function parseBoolean(value) {
  if (typeof value === "boolean") return value;
  return ["1", "true", "yes", "done", "completed", "x"].includes(
    cleanText(value, 20).toLowerCase(),
  );
}

function parseList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => cleanText(item, 500)).filter(Boolean).slice(0, 30);
  }
  const raw = cleanText(value, 5000);
  if (!raw) return [];
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parseList(parsed);
    } catch {}
  }
  return raw
    .split(/[;|]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 30);
}

function normalizeDeadline(value) {
  const raw = cleanText(value, 80);
  if (!raw) return null;
  const dateOnly = raw.match(/^\d{4}-\d{2}-\d{2}$/);
  if (dateOnly) return raw;
  const parsed = new Date(raw);
  return Number.isNaN(+parsed) ? null : parsed.toISOString();
}

function normalizeTask(input = {}) {
  const title = cleanText(
    input.title ?? input.task ?? input.name ?? input.content,
    240,
  );
  if (!title) return null;
  const kindRaw = cleanText(input.kind ?? input.type, 30).toLowerCase();
  const categoryRaw = cleanText(input.category, 60);
  return {
    title,
    description: cleanText(input.description ?? input.notes ?? input.note, 5000),
    priority: clampNumber(input.priority, 1, 5, 3),
    deadline: normalizeDeadline(
      input.deadline ?? input.due ?? input.due_date ?? input.date,
    ),
    category: ALLOWED_CATEGORIES.has(categoryRaw) ? categoryRaw : "Personal",
    course_code: cleanText(input.course_code ?? input.course, 50) || null,
    estimated_minutes: clampNumber(
      input.estimated_minutes ?? input.estimate ?? input.minutes,
      1,
      24 * 60,
      null,
    ),
    kind: ALLOWED_KINDS.has(kindRaw) ? kindRaw : "task",
    status: cleanText(input.status, 50) || null,
    progress: clampNumber(input.progress, 0, 100, 0),
    completed: parseBoolean(input.completed ?? input.done),
    tags: parseList(input.tags),
    links: parseList(input.links ?? input.urls),
    recurrence_rule:
      cleanText(input.recurrence_rule ?? input.recurrence, 120) || null,
  };
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const source = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (char === '"') {
      if (quoted && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function parseCsv(text) {
  const rows = parseCsvRows(text);
  if (rows.length < 2) return [];
  const headers = rows[0].map((header) =>
    cleanText(header, 80).toLowerCase().replace(/[ -]+/g, "_"),
  );
  return rows.slice(1).map((cells) => {
    const value = {};
    headers.forEach((header, index) => {
      value[header] = cells[index] ?? "";
    });
    return normalizeTask(value);
  }).filter(Boolean);
}

function parseMarkdown(text) {
  const tasks = [];
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const match = rawLine.match(/^\s*(?:[-*+]\s*)?(?:\[([ xX])\]\s*)?(.+?)\s*$/);
    if (!match) continue;
    let body = match[2].trim();
    if (!body || body.startsWith("#") || body.startsWith("<!--")) continue;
    const pieces = body.split(/\s+\|\s+/);
    const title = pieces.shift();
    const value = { title, completed: String(match[1] || "").toLowerCase() === "x" };
    for (const piece of pieces) {
      const separator = piece.indexOf(":");
      if (separator < 0) continue;
      const key = piece.slice(0, separator).trim().toLowerCase();
      const field = piece.slice(separator + 1).trim();
      if (["due", "deadline", "date"].includes(key)) value.deadline = field;
      else if (key === "priority") value.priority = field.replace(/^p/i, "");
      else if (key === "category") value.category = field;
      else if (key === "kind" || key === "type") value.kind = field;
      else if (key === "estimate" || key === "minutes") {
        value.estimated_minutes = field.replace(/\s*(m|min|minutes)$/i, "");
      } else if (key === "tags") value.tags = field;
    }
    const normalized = normalizeTask(value);
    if (normalized) tasks.push(normalized);
  }
  return tasks;
}

function parseJson(text) {
  const parsed = JSON.parse(String(text || "").replace(/^\uFEFF/, ""));
  const rows = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.tasks)
      ? parsed.tasks
      : [];
  return rows.map(normalizeTask).filter(Boolean);
}

function parseContent(text, extension) {
  const ext = cleanText(extension, 20).toLowerCase().replace(/^\./, "");
  if (ext === "json") return parseJson(text);
  if (ext === "csv") return parseCsv(text);
  return parseMarkdown(text);
}

async function previewFile(filePath) {
  const stat = await fs.stat(filePath);
  if (!stat.isFile()) throw new Error("Choose a task file.");
  if (stat.size > 5 * 1024 * 1024) {
    throw new Error("Task imports are limited to 5 MB.");
  }
  const extension = path.extname(filePath).slice(1).toLowerCase();
  if (!["json", "csv", "md", "txt"].includes(extension)) {
    throw new Error("Supported task files: JSON, CSV, Markdown, and TXT.");
  }
  const text = await fs.readFile(filePath, "utf8");
  const tasks = parseContent(text, extension);
  return {
    ok: true,
    fileName: path.basename(filePath),
    format: extension,
    tasks: tasks.slice(0, 1000),
    truncated: tasks.length > 1000,
  };
}

function csvCell(value) {
  const text = String(value == null ? "" : value);
  return '"' + text.replace(/"/g, '""') + '"';
}

function exportShape(task) {
  return {
    title: task.title,
    description: task.description || "",
    priority: task.priority ?? 3,
    deadline: task.deadline || null,
    category: task.category || "Personal",
    course_code: task.course_code || null,
    estimated_minutes: task.estimated_minutes ?? null,
    kind: task.kind || "task",
    status: task.status || null,
    progress: task.progress ?? 0,
    completed: !!task.completed,
    tags: Array.isArray(task.tags) ? task.tags : [],
    links: Array.isArray(task.links) ? task.links : [],
    recurrence_rule: task.recurrence_rule || null,
  };
}

function serialize(tasks, format) {
  const rows = (tasks || []).map(exportShape);
  if (format === "json") {
    return JSON.stringify(
      { version: 1, exported_at: new Date().toISOString(), tasks: rows },
      null,
      2,
    ) + "\n";
  }
  if (format === "csv") {
    const headers = [
      "title", "description", "priority", "deadline", "category",
      "course_code", "estimated_minutes", "kind", "status", "progress",
      "completed", "tags", "links", "recurrence_rule",
    ];
    return [
      headers.map(csvCell).join(","),
      ...rows.map((row) =>
        headers.map((key) => csvCell(
          Array.isArray(row[key]) ? row[key].join(";") : row[key] ?? "",
        )).join(","),
      ),
    ].join("\n") + "\n";
  }
  const lines = [
    "# Apex tasks",
    "",
    "Readable checklist export. JSON preserves every field most precisely.",
    "",
  ];
  for (const row of rows) {
    const fields = [
      row.deadline ? "due: " + String(row.deadline).slice(0, 10) : null,
      "priority: P" + row.priority,
      "category: " + row.category,
      row.kind !== "task" ? "kind: " + row.kind : null,
      row.estimated_minutes ? "estimate: " + row.estimated_minutes + "m" : null,
      row.tags.length ? "tags: " + row.tags.join(";") : null,
    ].filter(Boolean);
    lines.push("- [" + (row.completed ? "x" : " ") + "] " + row.title + " | " + fields.join(" | "));
    if (row.description) lines.push("  <!-- " + row.description.replace(/-->/g, "") + " -->");
  }
  return lines.join("\n") + "\n";
}

module.exports = {
  normalizeTask,
  parseContent,
  previewFile,
  serialize,
};
