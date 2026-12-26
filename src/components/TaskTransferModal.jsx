import React, { useEffect, useMemo, useState } from "react";
import api from "../lib/api.js";

const CATEGORIES = [
  "Deep work",
  "DSA",
  "Academics",
  "Project",
  "Social",
  "Personal",
  "Health",
  "Leisure",
];

function matchKey(task) {
  const title = String(task?.title || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const deadline = task?.deadline ? String(task.deadline).slice(0, 10) : "";
  return title + "|" + deadline;
}

function deadlineForCreate(value) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(value + "T17:00:00").toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(+parsed) ? null : parsed.toISOString();
}

export default function TaskTransferModal({
  open,
  onClose,
  currentKind = "task",
  onDone,
}) {
  const [mode, setMode] = useState("import");
  const [phase, setPhase] = useState("choose");
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState("");
  const [format, setFormat] = useState("json");
  const [scope, setScope] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) {
      setMode("import");
      setPhase("choose");
      setRows([]);
      setFileName("");
      setFormat("json");
      setScope("all");
      setBusy(false);
      setError("");
    }
  }, [open]);

  const kept = useMemo(() => rows.filter((row) => row._keep), [rows]);
  const duplicateCount = useMemo(
    () => rows.filter((row) => row._duplicate).length,
    [rows],
  );

  if (!open) return null;

  function patchRow(id, patch) {
    setRows((current) =>
      current.map((row) => (row._id === id ? { ...row, ...patch } : row)),
    );
  }

  async function chooseFile() {
    setBusy(true);
    setError("");
    try {
      const [result, existing] = await Promise.all([
        api.tasks.importPreview(),
        api.tasks.list({ kind: "all" }),
      ]);
      if (result?.canceled) return;
      if (!result?.ok) {
        setError(result?.error || "Could not read that file.");
        return;
      }
      const existingKeys = new Set((existing || []).map(matchKey));
      const decorated = (result.tasks || []).map((task, index) => {
        const duplicate = existingKeys.has(matchKey(task));
        return {
          ...task,
          _id: index,
          _duplicate: duplicate,
          _keep: !duplicate,
        };
      });
      setRows(decorated);
      setFileName(result.fileName || "task file");
      setPhase("review");
      if (result.truncated) {
        setError("This file was limited to the first 1,000 tasks.");
      } else if (decorated.length === 0) {
        setError("No tasks were found. Try an Apex JSON export, CSV, or a checklist.");
      }
    } catch (err) {
      setError(err?.message || "Could not open that task file.");
    } finally {
      setBusy(false);
    }
  }

  async function applyImport() {
    if (!kept.length) return;
    setBusy(true);
    setError("");
    let added = 0;
    let failed = 0;
    for (const row of kept) {
      try {
        const created = await api.tasks.create({
          title: String(row.title || "").trim(),
          description: row.description || "",
          priority: Math.max(1, Math.min(5, Number(row.priority) || 3)),
          deadline: deadlineForCreate(row.deadline),
          category: row.category || "Personal",
          course_code: row.course_code || null,
          estimated_minutes: row.estimated_minutes || null,
          kind: row.kind || "task",
          status: row.status || null,
          progress: row.progress || 0,
          tags: Array.isArray(row.tags) ? row.tags : [],
          links: Array.isArray(row.links) ? row.links : [],
          recurrence_rule: row.recurrence_rule || null,
          source: "task-file-import",
        });
        if (row.completed && created?.id) await api.tasks.toggle(created.id);
        added += 1;
      } catch {
        failed += 1;
      }
    }
    setBusy(false);
    if (failed) {
      setError(
        String(added) + " imported; " + String(failed) + " could not be added.",
      );
      return;
    }
    onDone?.({
      added,
      summary:
        duplicateCount > 0
          ? String(duplicateCount) + " matching task(s) were skipped by default."
          : "Reviewed before adding. Nothing was changed automatically.",
    });
  }

  async function runExport() {
    setBusy(true);
    setError("");
    try {
      const result = await api.tasks.export({
        format,
        kind: scope === "current" ? currentKind : "all",
      });
      if (result?.canceled) return;
      if (!result?.ok) {
        setError(result?.error || "Could not export tasks.");
        return;
      }
      onDone?.({
        added: result.count || 0,
        export: true,
        summary:
          "Saved " +
          String(result.count || 0) +
          " item(s) to " +
          String(result.fileName || "your chosen file") +
          ".",
      });
    } catch (err) {
      setError(err?.message || "Could not export tasks.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-scrim"
      onClick={(event) => event.target === event.currentTarget && onClose?.()}
    >
      <div
        className="modal task-transfer-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-transfer-title"
      >
        <div className="task-transfer-head">
          <div>
            <small className="product-eyebrow">PORTABLE BY DEFAULT</small>
            <h3 id="task-transfer-title">Import or export tasks</h3>
            <p className="muted">
              Move a list in or out without needing to understand the database.
            </p>
          </div>
          <button
            type="button"
            className="ghost task-transfer-close"
            onClick={onClose}
            aria-label="Close import and export"
          >
            Close
          </button>
        </div>

        <div className="product-tabs task-transfer-tabs" role="tablist">
          <button
            type="button"
            className={mode === "import" ? "active" : ""}
            aria-selected={mode === "import"}
            onClick={() => {
              setMode("import");
              setError("");
            }}
          >
            Import
          </button>
          <button
            type="button"
            className={mode === "export" ? "active" : ""}
            aria-selected={mode === "export"}
            onClick={() => {
              setMode("export");
              setError("");
            }}
          >
            Export
          </button>
        </div>

        {mode === "import" && phase === "choose" && (
          <section className="task-transfer-choose">
            <div className="task-transfer-mark" aria-hidden>⇣</div>
            <div>
              <h4>Bring in a task list</h4>
              <p className="muted">
                Choose Apex JSON, spreadsheet CSV, Markdown checklist, or a
                plain text list. You will review every item before it is added.
              </p>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={chooseFile}
              >
                {busy ? "Reading file..." : "Choose task file"}
              </button>
            </div>
          </section>
        )}

        {mode === "import" && phase === "review" && (
          <>
            <div className="task-transfer-summary">
              <div>
                <strong>{fileName}</strong>
                <small className="muted">
                  {kept.length} of {rows.length} selected
                  {duplicateCount
                    ? " · " + duplicateCount + " possible duplicate(s)"
                    : ""}
                </small>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="ghost xsmall"
                  onClick={() =>
                    setRows((current) =>
                      current.map((row) => ({ ...row, _keep: !row._duplicate })),
                    )
                  }
                >
                  Skip matches
                </button>
                <button
                  type="button"
                  className="ghost xsmall"
                  onClick={() =>
                    setRows((current) =>
                      current.map((row) => ({ ...row, _keep: true })),
                    )
                  }
                >
                  Select all
                </button>
              </div>
            </div>

            <div className="task-transfer-list">
              {rows.map((row) => (
                <div
                  key={row._id}
                  className={
                    "task-transfer-row" +
                    (row._keep ? "" : " skipped") +
                    (row._duplicate ? " duplicate" : "")
                  }
                >
                  <input
                    type="checkbox"
                    checked={!!row._keep}
                    onChange={(event) =>
                      patchRow(row._id, { _keep: event.target.checked })
                    }
                    aria-label={"Import " + row.title}
                  />
                  <div className="task-transfer-row-body">
                    <div className="task-transfer-title-line">
                      <input
                        value={row.title}
                        disabled={!row._keep}
                        onChange={(event) =>
                          patchRow(row._id, { title: event.target.value })
                        }
                      />
                      {row._duplicate && <span>Possible match</span>}
                    </div>
                    <div className="task-transfer-fields">
                      <select
                        value={row.kind || "task"}
                        disabled={!row._keep}
                        onChange={(event) =>
                          patchRow(row._id, { kind: event.target.value })
                        }
                      >
                        <option value="task">Task</option>
                        <option value="habit">Habit</option>
                        <option value="interest">Project idea</option>
                      </select>
                      <select
                        value={row.category || "Personal"}
                        disabled={!row._keep}
                        onChange={(event) =>
                          patchRow(row._id, { category: event.target.value })
                        }
                      >
                        {CATEGORIES.map((category) => (
                          <option key={category} value={category}>
                            {category}
                          </option>
                        ))}
                      </select>
                      <select
                        value={row.priority || 3}
                        disabled={!row._keep}
                        aria-label="Priority"
                        onChange={(event) =>
                          patchRow(row._id, {
                            priority: Number(event.target.value),
                          })
                        }
                      >
                        {[1, 2, 3, 4, 5].map((priority) => (
                          <option key={priority} value={priority}>
                            P{priority}
                          </option>
                        ))}
                      </select>
                      <input
                        type="date"
                        value={row.deadline ? String(row.deadline).slice(0, 10) : ""}
                        disabled={!row._keep}
                        aria-label="Deadline"
                        onChange={(event) =>
                          patchRow(row._id, {
                            deadline: event.target.value || null,
                          })
                        }
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="task-transfer-actions">
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  setPhase("choose");
                  setRows([]);
                  setError("");
                }}
              >
                Choose another
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy || !kept.length}
                onClick={applyImport}
              >
                {busy
                  ? "Adding..."
                  : "Add " + String(kept.length) + " selected"}
              </button>
            </div>
          </>
        )}

        {mode === "export" && (
          <section className="task-transfer-export">
            <div>
              <label htmlFor="task-export-format">File type</label>
              <select
                id="task-export-format"
                value={format}
                onChange={(event) => setFormat(event.target.value)}
              >
                <option value="json">Apex JSON · best for backup</option>
                <option value="csv">CSV · opens in spreadsheets</option>
                <option value="md">Markdown · readable checklist</option>
              </select>
            </div>
            <div>
              <label htmlFor="task-export-scope">What to include</label>
              <select
                id="task-export-scope"
                value={scope}
                onChange={(event) => setScope(event.target.value)}
              >
                <option value="all">All tasks, habits, and project ideas</option>
                <option value="current">Only this section</option>
              </select>
            </div>
            <div className="task-transfer-format-note">
              <strong>
                {format === "json"
                  ? "Fully restorable"
                  : format === "csv"
                    ? "Easy to edit"
                    : "Easy to share"}
              </strong>
              <span className="muted">
                {format === "json"
                  ? "Keeps descriptions, links, tags, progress, and recurrence."
                  : format === "csv"
                    ? "Includes one row per item with all common fields."
                    : "Creates a clean checkbox list with useful metadata."}
              </span>
            </div>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={runExport}
            >
              {busy ? "Preparing..." : "Choose where to save"}
            </button>
          </section>
        )}

        {error && <div className="task-transfer-error">{error}</div>}
      </div>
    </div>
  );
}
