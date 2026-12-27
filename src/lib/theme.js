// Apply the user's appearance settings to this window's <html>.
//
// Shared by the main app (App.jsx) and the small extra windows (quick-capture
// popup, focus overlay) so they all follow Settings → Appearance: a theme
// preset (`ui.themePreset`, see themes.js; `ui.theme` keeps the dark/light
// mode for older code), custom accent (`ui.customAccent`), high contrast
// (`ui.contrast`) and per-token colour overrides (`ui.customColors`).
import api from "./api.js";
import { buttonFill, legible, luminance, presetFor, systemPrefersLight, withAlpha } from "./themes.js";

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
    const [presetId, legacyMode, accent, contrast, customColorsJson, darkId, lightId] = await Promise.all([
      get("ui.themePreset"), get("ui.theme"), get("ui.customAccent"), get("ui.contrast"), get("ui.customColors"),
      get("ui.themeDark"), get("ui.themeLight"),
    ]);

    let preset = presetFor(presetId, legacyMode);
    if (preset.id === "system") {
      watchSystemScheme();
      preset = systemPrefersLight() ? presetFor(lightId, "light") : presetFor(darkId, "dark");
    }
    if (persistMigration && !presetId) {
      try { api?.settings?.set?.("ui.themePreset", preset.id); } catch { /* keep going */ }
    }
    root.dataset.theme = preset.mode;
    root.dataset.preset = presetId || preset.id;

    for (const p of appliedProps) root.style.removeProperty(p);
    appliedProps = [];
    const setProp = (k, v) => { root.style.setProperty(k, v); appliedProps.push(k); };

    const vars = { ...preset.vars };
    const stock = preset.preview, surfaces = [vars["--bg"] || stock.bg, vars["--bg-elev"] || stock.card, vars["--bg-elev-2"]];
    for (const k of ["--text-faint", "--accent", ...CATEGORY_TOKENS]) if (vars[k]) vars[k] = legible(vars[k], surfaces);
    for (const [k, v] of Object.entries(vars)) setProp(k, v);
    const light = preset.mode === "light";
    if (vars["--accent"]) setProp("--accent-soft", withAlpha(vars["--accent"], light ? 0.12 : 0.16));
    for (const k of CATEGORY_TOKENS) if (vars[k]) setProp(k + "-soft", withAlpha(vars[k], light ? 0.12 : 0.15));

    if (accent) {
      const own = legible(accent, surfaces);
      setProp("--accent", own);
      setProp("--accent-soft", withAlpha(accent, light ? 0.12 : 0.18));
      setProp("--accent-strong", own);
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
      const fill=buttonFill(hex);
      setProp('--primary-label',luminance(hex)>0.179?'#080b10':'#fff');
      setProp('--button',fill);setProp('--button-label',luminance(fill)>0.2?'#080b10':'#fff');
    }
    keepCardColors(root, light);
    return preset.mode;
  } catch {
    root.dataset.theme = "dark";
    return "dark";
  }
}

// Alerts that appear over other apps are drawn by the main process; they read their colours from here.
let kept = "";
function keepCardColors(root, light) {
  const css = getComputedStyle(root), pick = (k) => css.getPropertyValue(k).trim();
  const card = { light, bg: pick("--bg-elev"), text: pick("--text"), dim: pick("--text-dim"), line: pick("--border-strong"), fill: pick("--bg-elev-2"), main: pick("--button"), label: pick("--button-label") };
  const text = JSON.stringify(card);
  if (text === kept) return;
  kept = text;
  try { api?.settings?.set?.("ui.cardColors", text); } catch { /* the plain colours still work */ }
}

/** Re-apply whenever the main process says an appearance setting changed. Returns an unsubscribe. */
export function followThemeChanges() {
  return api?.ui?.onThemeChanged?.(() => { applyTheme(); }) || (() => {});
}

/** Pick one theme. It also becomes the dark or light one that "Match Windows" uses. */
export async function chooseTheme(id) {
  const preset = presetFor(id), light = preset.mode === "auto" ? systemPrefersLight() : preset.mode === "light";
  const changes = { "ui.theme": light ? "light" : "dark", "ui.themePreset": preset.id };
  if (preset.mode === "dark") changes["ui.themeDark"] = preset.id;
  if (preset.mode === "light") changes["ui.themeLight"] = preset.id;
  for (const [key, value] of Object.entries(changes)) await api.settings.set(key, value);
  await applyTheme();
  return changes;
}
/** "dark", "light" or "auto": back to the theme last used in that mode. */
export async function chooseMode(mode) {
  if (mode === "auto") return chooseTheme("system");
  const last = await api.settings.get(mode === "light" ? "ui.themeLight" : "ui.themeDark");
  return chooseTheme(presetFor(last, mode).id);
}
