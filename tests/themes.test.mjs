import test from "node:test";
import assert from "node:assert/strict";
import { THEME_PRESETS, contrast, presetFor, withAlpha } from "../src/lib/themes.js";

test("every preset has an id, label, mode and a preview", () => {
  const ids = new Set();
  for (const p of THEME_PRESETS) {
    assert.ok(p.id && p.label, p.id);
    assert.ok(["dark", "light", "auto"].includes(p.mode), p.id);
    assert.ok(p.preview?.bg && p.preview?.accent, p.id);
    assert.ok(!ids.has(p.id), "duplicate " + p.id);
    ids.add(p.id);
  }
});

test("presets that recolour surfaces set the full surface + text ramp", () => {
  const need = ["--bg", "--bg-elev", "--bg-elev-2", "--border", "--text", "--text-dim", "--text-faint", "--accent"];
  for (const p of THEME_PRESETS) {
    const keys = Object.keys(p.vars || {});
    if (!keys.length) continue;
    for (const k of need) assert.ok(p.vars[k], `${p.id} is missing ${k}`);
    for (const [k, v] of Object.entries(p.vars)) assert.match(v, /^#[0-9a-f]{6}$/i, `${p.id} ${k}`);
  }
});

test("every theme reads well on its own surfaces, without pure black or white text", () => {
  for (const p of THEME_PRESETS.filter((x) => x.vars)) {
    const v = p.vars, on = [v["--bg"], v["--bg-elev"], v["--bg-elev-2"]];
    for (const bg of on) {
      const ratio = (hex) => contrast(hex, bg);
      assert.ok(ratio(v["--text"]) >= 10, `${p.id} text on ${bg}`);
      assert.ok(ratio(v["--text-dim"]) >= 5.5, `${p.id} dim on ${bg}: ${ratio(v["--text-dim"])}`);
      for (const k of ["--text-faint", "--accent", "--productive", "--rest", "--leisure", "--distraction"]) assert.ok(ratio(v[k]) >= 4.2, `${p.id} ${k} on ${bg}: ${ratio(v[k])}`);
    }
    assert.ok(!["#000000", "#ffffff"].includes(v["--text"]), p.id);
  }
});
test("names from before still lead somewhere", () => {
  for (const [was, now] of [["nord", "dark"], ["oled", "black"], ["paper", "light"], ["sand", "paper-warm"]]) assert.equal(presetFor(was).id, now);
  assert.equal(presetFor(null, "light").id, "light");
  assert.equal(presetFor("nope", "dark").id, "dark");
});

test("withAlpha appends a hex alpha", () => {
  assert.equal(withAlpha("#112233", 0.5), "#11223380");
  assert.equal(withAlpha("rgb(1,2,3)", 0.5), "rgb(1,2,3)");
});
