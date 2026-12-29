// Code as lines of coloured pieces. highlight.js finds the pieces, and its result is taken apart into plain text, so no
// HTML from a stranger's file ever reaches the page.
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import dart from 'highlight.js/lib/languages/dart';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import php from 'highlight.js/lib/languages/php';
import powershell from 'highlight.js/lib/languages/powershell';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import scala from 'highlight.js/lib/languages/scala';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

const ALL = { bash, c, cpp, csharp, css, dart, go, ini, java, javascript, json, kotlin, php, powershell, python, ruby, rust, scala, sql, swift, typescript, xml, yaml };
for (const [name, rules] of Object.entries(ALL)) hljs.registerLanguage(name, rules);
// Endings that are not a name highlight.js knows itself. It knows js, jsx, ts, tsx, py, kt, rs, cs, rb, sh, yml, html and more.
const ENDINGS = { cu: 'cpp', cuh: 'cpp', cxx: 'cpp', h: 'cpp', ipynb: 'python', vue: 'xml', svelte: 'xml', scss: 'css', less: 'css', gradle: 'kotlin', cfg: 'ini', conf: 'ini', env: 'ini', properties: 'ini' };
/** The language of a file by its name, or '' when it is unknown. Also takes a bare language, as written behind a code fence. */
export function languageOf(name) {
  const end = String(name || '').split(/[\\/]/).pop().split('.').pop().toLowerCase(), lang = ENDINGS[end] || end;
  return hljs.getLanguage(lang) ? lang : '';
}
// What a piece is, from what highlight.js calls it: comment, keyword, string, number, function, type and name.
const KINDS = { comment: 'c', quote: 'c', doctag: 'c', keyword: 'k', literal: 'k', 'selector-tag': 'k', name: 'k', meta: 'k', operator: '', string: 's', regexp: 's', char: 's', symbol: 's', link: 's', number: 'n', title: 'f', section: 'f', type: 't', built_in: 't', class: 't', attr: 'a', attribute: 'a', property: 'a', variable: 'a', params: '', 'template-variable': 'a', 'selector-class': 'a', 'selector-id': 'a', 'selector-attr': 'a', 'selector-pseudo': 'a', subst: '', tag: '', punctuation: '' };
const ENTITY = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
/** Lines of [kind, text]; the kind is '' for plain text. */
export function tokenLines(text, name) {
  const lang = languageOf(name), lines = [[]];
  const put = (kind, s) => s.split('\n').forEach((piece, i) => {
    if (i) lines.push([]);
    if (!piece) return;
    const line = lines.at(-1), last = line.at(-1);
    if (last && last[0] === kind) last[1] += piece; else line.push([kind, piece]);
  });
  if (/\.(md|markdown|rst|txt)$/i.test(name || '')) return text.split('\n').map((l) => [[/^\s*(#{1,6}\s|=+$|-{3,}$)/.test(l) ? 'k' : '', l]]);
  if (!lang) { put('', text); return lines; }
  const open = [''];
  for (const [, begin, end, words] of hljs.highlight(text, { language: lang, ignoreIllegals: true }).value.matchAll(/<span class="([^"]*)">|(<\/span>)|([^<]+)/g)) {
    if (end) open.pop();
    // A piece without a colour of its own keeps the one around it, except inside ${…}, which is code again.
    else if (begin !== undefined) { const kind = begin.replace(/^hljs-/, '').split(' ')[0]; open.push(KINDS[kind] ?? open.at(-1)); }
    else put(open.at(-1), words.replace(/&(?:amp|lt|gt|quot|#x27);/g, (e) => ENTITY[e]));
  }
  return lines;
}
