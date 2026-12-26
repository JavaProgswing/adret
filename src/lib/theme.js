// Apply the user's appearance settings to this window's <html>.
//
// Shared by the main app (App.jsx) and the small extra windows (quick-capture
// popup, focus overlay) so they all follow Settings → Appearance: a theme
// preset (`ui.themePreset`, see themes.js; `ui.theme` keeps the dark/light
// mode for older code), custom accent (`ui.customAccent`), high contrast
// (`ui.contrast`) and per-token colour overrides (`ui.customColors`).
import api from "./api.js";
import { presetFor, systemPrefersLight, withAlpha } from "./themes.js";

const CATEGORY_TOKENS = ["--productive", "--distraction", "--leisure", "--rest", "--neutral"];

// Properties we set inline, so a re-apply can clear ones the user removed.
let appliedProps = [];
let watchingSystem = false;

function watchSystemScheme() {
  if (watchingSystem) return;
  watchingSystem = true;
  try {
    window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => { applyTheme(); });
  } catch { /* old engine */ }
}

export async function applyTheme({ persistMigration = false } = {}) {
  const root = document.documentElement;
  try {
    const get = (k) => Promise.resolve(api?.settings?.get?.(k)).catch(() => null);
    const [presetId, legacyMode, accent, contrast, customColorsJson] = await Promise.all([
      get("ui.themePreset"), get("ui.theme"), get("ui.customAccent"), get("ui.contrast"), get("ui.customColors"),
    ]);

    let preset = presetFor(presetId, legacyMode);
    if (preset.id === "system") {
      watchSystemScheme();
      preset = presetFor(systemPrefersLight() ? "paper" : "graphite");
    }
    if (persistMigration && !presetId) {
      try { api?.settings?.set?.("ui.themePreset", preset.id); } catch { /* keep going */ }
    }
    root.dataset.theme = preset.mode;
    root.dataset.preset = presetId || preset.id;

    for (const p of appliedProps) root.style.removeProperty(p);
    appliedProps = [];
    const setProp = (k, v) => { root.style.setProperty(k, v); appliedProps.push(k); };

    const vars = preset.vars || {};
    for (const [k, v] of Object.entries(vars)) setProp(k, v);
    const light = preset.mode === "light";
    if (vars["--accent"]) setProp("--accent-soft", withAlpha(vars["--accent"], light ? 0.12 : 0.16));
    for (const k of CATEGORY_TOKENS) if (vars[k]) setProp(k + "-soft", withAlpha(vars[k], light ? 0.12 : 0.15));

    if (accent) {
      setProp("--accent", accent);
      setProp("--accent-soft", withAlpha(accent, light ? 0.12 : 0.18));
      setProp("--accent-strong", accent);
    }

    if (contrast === "high") root.dataset.contrast = "high";
    else delete root.dataset.contrast;

    if (customColorsJson) {
      try {
        const obj = JSON.parse(customColorsJson) || {};
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === "string" && v.trim()) setProp(k, v);
        }
        // Re-derive accent siblings if accent was overridden.
        if (obj["--accent"]) {
          setProp("--accent-soft", withAlpha(obj["--accent"], 0.2));
          setProp("--accent-strong", obj["--accent"]);
        }
      } catch { /* invalid json - ignore */ }
    }
    const hex = getComputedStyle(root).getPropertyValue('--accent').trim();
    if (/^#[0-9a-f]{6}$/i.test(hex)) {
      const [r,g,b]=hex.slice(1).match(/../g).map(pair=>{
        const c=parseInt(pair,16)/255;
        return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
      });
      setProp('--primary-label',0.2126*r+0.7152*g+0.0722*b>0.179?'#080b10':'#fff');
    }
    return preset.mode;
  } catch {
    root.dataset.theme = "dark";
    return "dark";
  }
}

/** Re-apply whenever the main process says an appearance setting changed. Returns an unsubscribe. */
export function followThemeChanges() {
  return api?.ui?.onThemeChanged?.(() => { applyTheme(); }) || (() => {});
}
