import test from "node:test";
import assert from "node:assert/strict";
import { THEME_PRESETS, presetFor, withAlpha } from "../src/lib/themes.js";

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

test("presetFor falls back to the legacy dark/light mode", () => {
  assert.equal(presetFor("nord").id, "nord");
  assert.equal(presetFor(null, "light").id, "paper");
  assert.equal(presetFor("nope", "dark").id, "graphite");
});

test("withAlpha appends a hex alpha", () => {
  assert.equal(withAlpha("#112233", 0.5), "#11223380");
  assert.equal(withAlpha("rgb(1,2,3)", 0.5), "rgb(1,2,3)");
});
