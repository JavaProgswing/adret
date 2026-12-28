// Text out of a syllabus or course plan: PDF, Word, PowerPoint, Excel or plain
// text. Everything runs on this PC. A scanned PDF goes through Windows' own
// page renderer and text reader.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFile } = require('node:child_process');

const TYPES = ['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'md'];
const MAX_FILE = 60 * 1024 * 1024, MAX_ENTRY = 40 * 1024 * 1024, MAX_PAGES = 120, MAX_SCAN = 30, MAX_TEXT = 500_000;

// Pieces of text with a position, back to lines. A wide gap becomes two spaces
// so table columns stay apart.
function layout(pieces) {
  const rows = [];
  for (const p of pieces.filter((p) => p.text.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - p.y) <= Math.max(2, p.h * 0.45)) row.items.push(p); else rows.push({ y: p.y, items: [p] });
  }
  return rows.map(({ items }) => {
    let line = '', end = null;
    for (const p of items.sort((a, b) => a.x - b.x)) {
      const gap = end === null ? 0 : p.x - end;
      line += (gap > p.h * 0.9 ? '   ' : gap > p.h * 0.12 && !line.endsWith(' ') ? ' ' : '') + p.text;
      end = p.x + p.w;
    }
    return line.trimEnd();
  }).join('\n');
}

async function pdfText(buffer) {
  const { getDocumentProxy } = await import('unpdf');
  const doc = await getDocumentProxy(new Uint8Array(buffer), { verbosity: 0 });
  try {
    const pages = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      const turned = (page.rotate || 0) % 180 !== 0;
      pages.push(layout(items.filter((i) => i.str).map((i) => {
        const [, , , , x, y] = i.transform, h = Math.hypot(i.transform[2], i.transform[3]) || i.height || 10;
        return turned ? { text: i.str, x: y, y: x, w: i.width, h } : { text: i.str, x, y: -y, w: i.width, h };
      })));
    }
    return { text: pages.join('\n\n'), pages: doc.numPages };
  } finally { await doc.destroy?.(); }
}

// Windows draws each page to a picture; the pictures are read, then removed.
const RENDER = `
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime]
[void][Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$m=[System.WindowsRuntimeSystemExtensions].GetMethods()
$op=$m|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'}|Select-Object -First 1
$act=$m|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'}|Select-Object -First 1
function Wait-Op($o,$t){$k=$op.MakeGenericMethod($t).Invoke($null,@($o));[void]$k.Wait(30000);$k.Result}
$file=Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:ADRET_PDF)) ([Windows.Storage.StorageFile])
$pdf=Wait-Op ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
$n=[Math]::Min($pdf.PageCount,[int]$env:ADRET_PDF_MAX)
for($i=0;$i -lt $n;$i++){
  $page=$pdf.GetPage($i);$s=New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  $o=New-Object Windows.Data.Pdf.PdfPageRenderOptions;$o.DestinationWidth=1800
  [void]$act.Invoke($null,@($page.RenderToStreamAsync($s,$o))).Wait(30000)
  $out=[IO.File]::Create((Join-Path $env:ADRET_PDF_OUT ('{0:d3}.png' -f $i)))
  $s.Seek(0);[System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($s).CopyTo($out);$out.Dispose();$s.Dispose();$page.Dispose()
}`;
async function scannedText(file) {
  if (process.platform !== 'win32') throw Error('This PDF is a scan. Reading scans needs Windows.');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'adret-scan-'));
  const ocr = require('./lens/ocr.cjs');
  try {
    await new Promise((ok, no) => execFile('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(RENDER, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 180_000, env: { ...process.env, ADRET_PDF: path.resolve(file), ADRET_PDF_OUT: dir, ADRET_PDF_MAX: String(MAX_SCAN) } }, (e) => (e ? no(Error('Couldn’t open this scan')) : ok())));
    const pages = [];
    for (const name of fs.readdirSync(dir).sort()) {
      const words = (await ocr.read(fs.readFileSync(path.join(dir, name)))).flat();
      pages.push(layout(words.map((w) => ({ text: w.t, x: w.x, y: w.y + w.h, w: w.w, h: w.h }))));
    }
    return pages.join('\n\n');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/* Office files are zips of XML. */
function unzip(buffer, want) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw Error('This file is damaged or not an Office file');
  const out = {};
  let at = buffer.readUInt32LE(end + 16);
  for (let i = buffer.readUInt16LE(end + 10); i > 0 && buffer.readUInt32LE(at) === 0x02014b50; i--) {
    const method = buffer.readUInt16LE(at + 10), size = buffer.readUInt32LE(at + 20), nameLen = buffer.readUInt16LE(at + 28);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLen), local = buffer.readUInt32LE(at + 42);
    if (want.test(name)) {
      const from = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28), raw = buffer.subarray(from, from + size);
      out[name] = (method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: MAX_ENTRY }) : raw).toString('utf8');
    }
    at += 46 + nameLen + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return out;
}
const plain = (xml) => xml.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const inOrder = (files) => Object.keys(files).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
function docxText(buffer) {
  const xml = unzip(buffer, /^word\/document\.xml$/)['word/document.xml'];
  if (!xml) throw Error('No text found in this Word file');
  // A table row is one line, its cells apart.
  const cells = xml.replace(/<w:tr[ >][\s\S]*?<\/w:tr>/g, (row) => row.replace(/<\/w:p>(?=[\s\S]*?<\/w:tc>)/g, ' ').replace(/<\/w:tc>/g, '   ') + '</w:p>');
  return plain(cells.replace(/<w:tab\/>/g, '   ').replace(/<w:br[^>]*>/g, '\n').replace(/<\/w:p>/g, '\n'));
}
function pptxText(buffer) {
  const files = unzip(buffer, /^ppt\/slides\/slide\d+\.xml$/);
  return inOrder(files).map((n) => plain(files[n].replace(/<\/a:p>/g, '\n'))).join('\n\n');
}
function xlsxText(buffer) {
  const files = unzip(buffer, /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/);
  const shared = [...(files['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => plain(m[1]));
  delete files['xl/sharedStrings.xml'];
  return inOrder(files).map((n) => [...files[n].matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
    [...row[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)].map(([, a, v]) => {
      const value = plain(/<(?:v|t)[^>]*>([\s\S]*?)<\/(?:v|t)>/.exec(v)?.[1] || '');
      return /t="s"/.test(a) ? shared[+value] || '' : value;
    }).filter(Boolean).join('   ')).join('\n')).join('\n\n');
}

// `scans: false` leaves scanned pages alone, which take a minute each file.
async function read(file, { scans = true } = {}) {
  const type = path.extname(String(file)).slice(1).toLowerCase();
  if (type === 'doc') throw Error('Save this as .docx or PDF first');
  if (!TYPES.includes(type)) throw Error('Use a PDF, Word, PowerPoint, Excel or text file');
  if (fs.statSync(file).size > MAX_FILE) throw Error('This file is over 60 MB');
  const buffer = fs.readFileSync(file);
  let text, scanned = false;
  if (type === 'pdf') {
    const pdf = await pdfText(buffer);
    text = pdf.text;
    if (text.replace(/\s/g, '').length < pdf.pages * 60) { if (!scans) throw Error('This is a scan. Add it on its own to read it'); text = await scannedText(file); scanned = true; }
  } else text = type === 'docx' ? docxText(buffer) : type === 'pptx' ? pptxText(buffer) : type === 'xlsx' ? xlsxText(buffer) : buffer.toString('utf8');
  text = text.replace(/\r/g, '').replace(/[\u0000-\u0008\u000b-\u001f\ufffd]/g, ' ').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT);
  if (text.replace(/\s/g, '').length < 40) throw Error('No text found in this file');
  return { text, scanned, name: path.basename(file) };
}
module.exports = { read, layout, docxText, pptxText, xlsxText, TYPES };
