// Tiny, dependency-free markdown → JSX renderer.
// Covers: headings (# ## ###), bold, italic, inline code, fenced code blocks,
// bullet + numbered lists, links [t](u), horizontal rules, hard line breaks
// (two trailing spaces) and backslash escapes. Raw HTML is never
// injected, so this is safe to use on model output.

import React, { Suspense, lazy, useMemo } from "react";
import api from "./api.js";
const CodeBlock = lazy(() => import("../components/ui/CodeBlock.jsx"));

export function MarkdownBlock({ text, className }) {
  const nodes = useMemo(() => renderMarkdown(text || ""), [text]);
  return <div className={className || ""}>{nodes}</div>;
}

export function renderMarkdown(src) {
  const lines = (src || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (/^```/.test(line)) {
      const closeIdx = lines.findIndex((l, j) => j > i && /^```/.test(l));
      const end = closeIdx === -1 ? lines.length : closeIdx;
      const code = lines.slice(i + 1, end).join("\n");
      const plain = <pre><code>{code}</code></pre>, lang = line.slice(3).trim().split(/\s/)[0];
      out.push(<React.Fragment key={key++}>{lang ? <Suspense fallback={plain}><CodeBlock code={code} lang={lang} /></Suspense> : plain}</React.Fragment>);
      i = end + 1;
      continue;
    }

    // Horizontal rule
    if (/^\s*---+\s*$/.test(line)) {
      out.push(<hr key={key++} />);
      i++;
      continue;
    }

    // Heading
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const level = Math.min(h[1].length, 3);
      const Tag = level === 1 ? "h1" : level === 2 ? "h2" : "h3";
      out.push(<Tag key={key++}>{renderInline(h[2], key++)}</Tag>);
      i++;
      continue;
    }

    // Bullet list (collect consecutive)
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const item = [lines[i++].replace(/^\s*[-*]\s+/, "")];
        i = continued(lines, i, item);
        items.push(joinLines(item));
      }
      out.push(
        <ul key={key++}>
          {items.map((t, idx) => <li key={idx}>{renderInline(t, idx)}</li>)}
        </ul>,
      );
      continue;
    }

    // Numbered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const item = [lines[i++].replace(/^\s*\d+\.\s+/, "")];
        i = continued(lines, i, item);
        items.push(joinLines(item));
      }
      out.push(
        <ol key={key++}>
          {items.map((t, idx) => <li key={idx}>{renderInline(t, idx)}</li>)}
        </ol>,
      );
      continue;
    }

    // Blank line: paragraph break
    if (line.trim() === "") { i++; continue; }

    // Paragraph
    const paraLines = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^```/.test(lines[i]) &&
      !/^#{1,6}\s/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^\s*---+\s*$/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    out.push(<p key={key++}>{renderInline(joinLines(paraLines), key++)}</p>);
  }
  return out;
}

/** Indented lines under a list item belong to it. */
function continued(lines, i, item) {
  while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*(?:[-*]|\d+\.)\s+/.test(lines[i])) item.push(lines[i++]);
  return i;
}
/** Two spaces at the end of a line keep the break; other line ends are just wrapping. */
const joinLines = (rows) => rows.map((row, n) =>
  row.trim() + (n === rows.length - 1 ? "" : / {2,}$/.test(row) ? "\n" : " ")).join("");

export function renderInline(text, baseKey = 0) {
  const parts = [];
  let rest = text;
  let k = 0;
  const pattern = /(\n|\\[\\*_[\]<>~`]|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_|\[[^\]]+\]\([^)]+\))/;
  while (rest.length) {
    const m = rest.match(pattern);
    if (!m) { parts.push(<span key={`${baseKey}-${k++}`}>{rest}</span>); break; }
    const idx = m.index;
    if (idx > 0) parts.push(<span key={`${baseKey}-${k++}`}>{rest.slice(0, idx)}</span>);
    const tok = m[0];
    if (tok === "\n") {
      parts.push(<br key={`${baseKey}-${k++}`} />);
    } else if (tok.startsWith("\\")) {
      parts.push(<span key={`${baseKey}-${k++}`}>{tok.slice(1)}</span>);
    } else if (tok.startsWith("`")) {
      parts.push(<code key={`${baseKey}-${k++}`}>{tok.slice(1, -1)}</code>);
    } else if (tok.startsWith("**")) {
      parts.push(<strong key={`${baseKey}-${k++}`}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("*") || tok.startsWith("_")) {
      parts.push(<em key={`${baseKey}-${k++}`}>{tok.slice(1, -1)}</em>);
    } else if (tok.startsWith("[")) {
      const mm = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (mm) {
        parts.push(
          <a
            key={`${baseKey}-${k++}`}
            href={mm[2]}
            onClick={(e) => { e.preventDefault(); if (api?.ext?.open) api.ext.open(mm[2]); }}
          >{mm[1]}</a>,
        );
      } else {
        parts.push(<span key={`${baseKey}-${k++}`}>{tok}</span>);
      }
    }
    rest = rest.slice(idx + tok.length);
  }
  return parts;
}

export default MarkdownBlock;
