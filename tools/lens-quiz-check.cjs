// electron tools/lens-quiz-check.cjs [--held] [--only=maths,image] [--hard] [--wide] [--plain] [--dark] [--screen]
// Shows practice questions as phone pictures to the whole Lens service (real
// text reading and the real local model) and compares what it marks.
// --sheet puts two short questions on each page,
// --wide draws a desktop page, --plain leaves out question numbers and letters.
const path = require("node:path"), fs = require("node:fs"), os = require("node:os");
const { execFileSync } = require("node:child_process");
const { app, BrowserWindow, ipcMain } = require("electron");
const flag = (name) => process.argv.find((a) => a.startsWith("--" + name))?.replace(/^[^=]*=?/, "");
const wide = flag("wide") !== undefined, plain = flag("plain") !== undefined;
const only = flag("only")?.split(",");
const sets = require("./lens-quiz-cases.cjs");
const cases = (sets[["held", "hard", "box"].find((n) => flag(n) !== undefined)] || sets.main).filter((c, i) => !only || only.includes(c.k) || only.includes(String(i)));
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "adret-lens-quiz-")));
app.disableHardwareAcceleration();
const W = wide ? 1600 : 872, H = wide ? 1000 : 1920;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stub = (name, exports) => {
  const filename = require.resolve("../electron/services/" + name + ".cjs");
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
};
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const dark = flag("dark") !== undefined;
const css = `<meta charset="utf-8"><style>body{margin:0;background:#fff;color:#16181d;font:19px/1.4 "Segoe UI",Arial;zoom:${wide ? 1.15 : 2}}
  main{padding:${wide ? "40px 60px" : "90px 20px 0"};max-width:760px}h1{font-size:15px;color:#667;margin:0 0 16px}p{margin:0 0 14px;font-weight:600}
  pre{background:#f3f4f7;padding:12px;border-radius:8px;font:15px/1.45 Consolas,monospace;margin:0 0 16px;white-space:pre-wrap}
  .o{border:1px solid #cfd3dc;border-radius:10px;padding:9px 14px;margin:0 0 10px}section{margin:0 0 26px}table{border-collapse:collapse}td,th{border:1px solid #99a;padding:6px 14px}${dark ? "body{background:#15181d;color:#e8eaee}pre{background:#0c0e12;color:#d7dbe2}.o{border-color:#3a404b}svg{background:#fff}" : ""}</style>`;
function section(c, n) {
  const ok = [c.ok].flat();
  return `<section>${c.q.split("\n").map((t, i) => `<p>${i || plain ? "" : n + ". "}${esc(t)}</p>`).join("")}
  ${c.code ? `<pre>${esc(c.code)}</pre>` : ""}${c.pic ? `<div style="margin:0 0 16px">${c.pic}</div>` : ""}
  ${(c.o || []).map((t, i) => `<div class="o"${ok.includes(i) ? " data-ok" : ""}>${plain ? "" : "ABCDEFGH"[i] + ") "}${esc(t)}</div>`).join("")}</section>`;
}
// The way a mental maths app shows one: big, in the middle, over an answer box.
const boxed = (c) => css + `<main style="text-align:center;padding-top:150px"><section><div style="font-size:44px;line-height:1.4">${c.q.split("\n").map((l) => `<div>${l}</div>`).join("")}</div>
  <div style="margin:60px 0 14px;font-size:17px;letter-spacing:1px">TYPE OUT YOUR ANSWER</div><div style="height:64px;border:2px solid #aab;border-radius:12px"></div></section></main>`;
const page = (list, n) => flag("box") !== undefined ? boxed(list[0]) : css + `<main><h1>Practice quiz</h1>${list.map((c, i) => section(c, n + i)).join("")}</main>`;
let feed, lens, last = null;
const seen = [];
// --screen: the overlay's own pages. The capture is replaced by the test page
// and the overlay stays invisible.
const onScreen = flag("screen") !== undefined;
let shot = null;
async function main() {
  if (onScreen) {
    const show = BrowserWindow.prototype.showInactive;
    BrowserWindow.prototype.showInactive = function () { this.setOpacity(0); show.call(this); };
    require("electron").desktopCapturer.getSources = async () => [{ display_id: "", thumbnail: shot }];
  }
  stub("db", { getSetting: (k) => ({ "lens.enabled": "1",  "lens.source": onScreen ? "screen" : "phone" })[k], setSetting() {} });
  stub("adb", { phones: async () => [{ id: "fixture", serial: "fixture", wifi: false }], command: () => "fixture" });
  stub("lens/markers", { ...require("../electron/services/lens/markers.cjs"), bridge: () => ({ update() {}, stop() {} }) });
  stub("lens/phone", { openFeed: (opts) => { feed = opts; return { stop() { feed = null; } }; } });
  const calls = {}, handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (name, fn) => { calls[name] = fn; handle(name, fn); };
  lens = require("../electron/services/lens.cjs");
  lens.register();
  const art = new BrowserWindow({ show: false, width: W, height: H, enableLargerThanScreen: true, frame: false, webPreferences: { offscreen: true, sandbox: true } });
  art.setContentSize(W, H);
  await art.loadURL("about:blank");
  calls["lens:toggle"]();
  const win = BrowserWindow.getAllWindows().find((w) => w !== art), send = win.webContents.send.bind(win.webContents);
  win.webContents.send = (name, d) => {
    if (name === "lens:draw") {
      last = d;
      seen.push({ at: Date.now(), marks: d.marks });
    }
    if (name === "lens:grab") return void ipcMain.emit("lens:frame", { sender: win.webContents }, d.id, null);
    send(name, d);
  };
  while (!feed && !onScreen) await sleep(50);
  const table = {}, wrong = [];
  const small = (c) => !c.pic && !c.code && !c.run && (c.o || []).length < 5;
  const groups = flag("sheet") === undefined ? cases.map((c) => [c]) : cases.filter(small).reduce((all, c) => (all.at(-1)?.length < (wide ? 1 : 2) + (flag("sheet") | 0) ? all.at(-1).push(c) : all.push([c]), all), []);
  for (const list of groups) {
    const c = list[0], i = cases.indexOf(c);
    const file = path.join(app.getPath("userData"), "q.html");
    fs.writeFileSync(file, page(list, i + 1));
    await art.loadFile(file);
    await sleep(120);
    let img = await art.webContents.capturePage();
    if (img.getSize().width !== W) img = img.resize({ width: W, height: H });
    const parts = await art.webContents.executeJavaScript('[...document.querySelectorAll("section")].map(s=>{const box=e=>{const r=e.getBoundingClientRect();return{y:r.y,h:r.height,ok:"ok" in e.dataset}};return{...box(s),boxes:[...s.querySelectorAll(".o")].map(box)}})');
    if (flag("save") !== undefined) fs.writeFileSync(path.join(flag("save"), i + ".jpg"), img.toJPEG(92));
    const start = Date.now();
    seen.length = 0;
    if (onScreen) shot = img;
    else feed.onFrame(img.toJPEG(92), 0);
    let quiet = 0;
    const limit = c.k === "writing" ? 90000 : 45000;
    while (Date.now() - start < limit) {
      await sleep(50);
      quiet = last?.marks.length >= list.length && last.state === "watching" ? quiet + 50 : 0;
      if (quiet > 700) break;
    }
    for (const [n, c] of list.entries()) {
    const { y, h, boxes } = parts[n], i = cases.indexOf(c);
    const own = (all) => (list.length > 1 ? all.filter((m) => m.y > y - 10 && m.y < y + h) : all);
    const marks = own(last?.marks || []);
    const text = marks.filter((m) => m.kind === "text").map((m) => m.code || m.text).join(" | ");
    const picks = boxes.map((b) => marks.some((m) => m.kind !== "text" && m.y + m.h / 2 > b.y && m.y + m.h / 2 < b.y + b.h));
    let good;
    if (c.o) good = marks.length > 0 && picks.join() === boxes.map((b) => b.ok).join();
    else if (c.run) {
      const m = /```(?:python)?\s*\n([\s\S]*?)```/.exec(text), code = m ? m[1] : text;
      try {
        good = /True/.test(execFileSync("python", ["-I", "-c", "from typing import *\n" + code + "\n" + c.run], { encoding: "utf8", timeout: 8000, stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n").pop());
      } catch { good = false; }
    } else good = typeof c.a === "string" ? text.trim().replace(/^x = /, "") === c.a : c.a.test(text.trim());
    const first = seen.find((s) => own(s.marks).length)?.at - start || null;
    const same = (a) => JSON.stringify(a.map((m) => [m.code || m.text, m.y]));
    const final = seen.find((s) => own(s.marks).length && same(own(s.marks)) === same(marks))?.at - start || null;
    const t = (table[c.k] ||= { right: 0, all: 0, ms: [] });
    t.all++;
    if (good) t.right++;
    t.ms.push(final ?? limit);
    const got = c.o ? picks.map((p, j) => (p ? "ABCDEFGH"[j] : "")).join("") + (text ? " text: " + text : "") : text;
    if (!good) wrong.push(i);
    console.log(good ? "ok  " : "FAIL", String(i).padStart(2), c.k.padEnd(7), first, final, "ms", lens.status().mode, "|", c.q.slice(0, 60).replace(/\n/g, " "), "|", got.slice(0, good ? 60 : 300).replace(/\n/g, "\\n"), lens.status().error || "");
    }
  }
  for (const [k, t] of Object.entries(table)) console.log(k.padEnd(8), t.right + "/" + t.all, "median", t.ms.sort((a, b) => a - b)[t.ms.length >> 1], "ms");
  console.log("wrong:", wrong.join(","));
  lens.shutdown();
}
app.whenReady().then(main).then(() => app.exit(0)).catch((e) => { console.error(e); lens?.shutdown(); app.exit(1); });
