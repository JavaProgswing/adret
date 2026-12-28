// Four themes, each a whole set of colours made to be used together: two dark, two light.
// How they were chosen:
// - Text is off-white or near-black, never pure, so it does not glow on dark or glare on light.
// - Surfaces go up in small even steps: page, card, control, line, strong line.
// - Accents and status colours are quiet on dark pages and deep on light ones, so they read as
//   text on every surface (see tests/themes.test.mjs for the contrast each one has to reach).
// - There is one accent, blue, and nothing to choose. Green, amber and red already mean done, play
//   and warning here, and blue stays apart from them for people who mix up red and green.
// - Black is true black for OLED screens. Paper is a warm page for long reading; its tones follow
//   the Flexoki palette by Steph Ango (MIT).
// "system" follows the dark or light setting of Windows.
const theme = (id, label, mode, c) => ({
  id, label, mode, preview: { bg: c.bg, card: c.card, text: c.text, accent: c.accent },
  vars: { "--bg": c.bg, "--bg-elev": c.card, "--bg-elev-2": c.control, "--border": c.line, "--border-strong": c.strong, "--text": c.text, "--text-dim": c.dim, "--text-faint": c.faint,
    "--accent": c.accent, "--accent-strong": c.accent, "--productive": c.good, "--rest": c.rest, "--leisure": c.play, "--distraction": c.bad, "--neutral": c.dim, "--mobile": c.violet },
});
const ON_DARK = { accent: "#93b4ec", good: "#83c5a5", rest: "#8fbbe0", play: "#dcb880", bad: "#e59a96", violet: "#b7a9e6" };
export const THEME_PRESETS = [
  theme("black", "Black", "dark", { bg: "#000000", card: "#0d0d0f", control: "#19191c", line: "#232327", strong: "#3b3b41", text: "#e6e6e8", dim: "#a8a8af", faint: "#87878f", ...ON_DARK }),
  theme("dark", "Dark", "dark", { bg: "#16171a", card: "#1e1f23", control: "#292b30", line: "#303238", strong: "#4a4d55", text: "#e5e6e9", dim: "#b2b5bc", faint: "#9296a0", ...ON_DARK }),
  theme("light", "Light", "light", { bg: "#f6f6f7", card: "#ffffff", control: "#ededef", line: "#e0e1e4", strong: "#bfc1c7", text: "#1f2125", dim: "#53565e", faint: "#696c75",
    accent: "#2f5fae", good: "#226b4b", rest: "#2c6596", play: "#85560f", bad: "#a9373a", violet: "#5f4bb0" }),
  theme("paper-warm", "Paper", "light", { bg: "#f2efe4", card: "#fffcf0", control: "#e9e5d7", line: "#dedacb", strong: "#bfbaa8", text: "#282726", dim: "#575653", faint: "#6a6862",
    accent: "#205ea6", good: "#3f6212", rest: "#1c6c66", play: "#8a4b12", bad: "#a32c27", violet: "#5e409d" }),
  { id: "system", label: "Match Windows", mode: "auto", preview: { bg: "#16171a", card: "#1e1f23", text: "#e5e6e9", accent: "#93b4ec" } },
];
// Names from before there were four.
const OLD = { oled: "black", ink: "dark", pine: "dark", plum: "dark", graphite: "dark", midnight: "dark", nord: "dark", mocha: "dark", forest: "dark", rose: "dark",
  porcelain: "light", paper: "light", latte: "light", sky: "light", sage: "paper-warm", clay: "paper-warm", sand: "paper-warm" };
export function presetFor(id, legacyMode) {
  const name = OLD[id] || id;
  return THEME_PRESETS.find((p) => p.id === name) || THEME_PRESETS.find((p) => p.id === (legacyMode === "light" ? "light" : "dark"));
}

export function systemPrefersLight() {
  try { return window.matchMedia("(prefers-color-scheme: light)").matches; } catch { return false; }
}

// "#rrggbb" + alpha 0..1 → "#rrggbbaa". Leaves anything else alone.
export function withAlpha(hex, alpha) {
  if (!/^#[0-9a-f]{6}$/i.test(String(hex || ""))) return hex;
  return hex + Math.round(alpha * 255).toString(16).padStart(2, "0");
}

/** Hue in degrees, saturation and lightness from 0 to 1. */
function toHsl(hex) {
  const [r, g, b] = parts(hex).map((n) => n / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}
function fromHsl(h, s, l) {
  const light = Math.max(0, Math.min(1, l)), a = s * Math.min(light, 1 - light);
  const at = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); };
  return "#" + at(0) + at(8) + at(4);
}

function parts(hex) { return hex.slice(1, 7).match(/../g).map((p) => parseInt(p, 16)); }
export function luminance(hex) {
  const [r, g, b] = parts(hex).map((n) => { const c = n / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
// The same colour, moved towards black or white only as far as it needs to be
// read on every one of these backgrounds.
export function legible(hex, backgrounds, min = 4.2) {
  const plain = (v) => /^#[0-9a-f]{6}$/i.test(String(v || ""));
  const on = backgrounds.filter(plain);
  if (!plain(hex) || !on.length) return hex;
  // Only the lightness moves, so the colour keeps its hue instead of turning grey.
  const darker = luminance(on[0]) > 0.35, [h, s, l] = toHsl(hex);
  for (let step = 0; step <= 50; step++) {
    const now = step ? fromHsl(h, darker ? Math.min(s, 0.62) : s, darker ? l - step * 0.02 : l + step * 0.02) : hex;
    if (on.every((bg) => contrast(now, bg) >= min)) return now;
  }
  return darker ? "#000000" : "#ffffff";
}

// Pale accents read well as text on a dark page but look washed out as a button. This gives the
// same hue, deep enough for a white label. Yellows would turn brown, so they keep a dark label.
export function buttonFill(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(String(hex || "")) || contrast(hex, "#ffffff") >= 4.5) return hex;
  const [h, had, start] = toHsl(hex);
  if (h > 27 && h < 105) return hex;
  const s = had ? Math.min(0.6, Math.max(0.45, had)) : 0;
  for (let l = start; l > 0.1; l -= 0.01) {
    const now = fromHsl(h, s, l);
    if (contrast(now, "#ffffff") >= 4.6) return now;
  }
  return hex;
}
