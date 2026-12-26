// Theme presets. Each one is a base mode (dark/light - the CSS in index.css
// keys a lot of details off [data-theme]) plus a set of colour tokens laid on
// top as inline CSS variables. "graphite" and "paper" are the stock dark and
// light tokens, so they set nothing. "system" follows Windows' light/dark.
//
// Custom accent and per-token custom colours (Settings → General) still win
// over whatever the preset sets.

export const THEME_PRESETS = [
  {"id": "ink", "label": "Ink", "mode": "dark", "featured": true, "preview": {"bg": "#101318", "card": "#181d24", "text": "#f0f4fc", "accent": "#82adff"}, "vars": {"--bg": "#101318", "--bg-elev": "#181d24", "--bg-elev-2": "#222935", "--border": "#2c3541", "--border-strong": "#405063", "--text": "#f0f4fc", "--text-dim": "#afbecf", "--text-faint": "#889bad", "--accent": "#82adff", "--accent-strong": "#9bbaff", "--productive": "#62d5ae", "--rest": "#82c3fb", "--leisure": "#f6bb68", "--distraction": "#f28a93"}},
  {"id": "pine", "label": "Pine", "mode": "dark", "featured": true, "preview": {"bg": "#0c1715", "card": "#14231f", "text": "#edf7f1", "accent": "#67dab1"}, "vars": {"--bg": "#0c1715", "--bg-elev": "#14231f", "--bg-elev-2": "#1e302b", "--border": "#293e37", "--border-strong": "#3d5b50", "--text": "#edf7f1", "--text-dim": "#abc7bb", "--text-faint": "#86a699", "--accent": "#67dab1", "--accent-strong": "#87eac4", "--productive": "#67dab1", "--rest": "#8cccf2", "--leisure": "#eac077", "--distraction": "#f29292"}},
  {"id": "plum", "label": "Plum", "mode": "dark", "featured": true, "preview": {"bg": "#17141b", "card": "#211e29", "text": "#f5f1fa", "accent": "#c9a5ff"}, "vars": {"--bg": "#17141b", "--bg-elev": "#211e29", "--bg-elev-2": "#2d2936", "--border": "#393342", "--border-strong": "#574e65", "--text": "#f5f1fa", "--text-dim": "#c9bed4", "--text-faint": "#a597b2", "--accent": "#c9a5ff", "--accent-strong": "#d5bcff", "--productive": "#75d9b1", "--rest": "#88c7fe", "--leisure": "#f0b968", "--distraction": "#f092a9"}},
  {"id": "porcelain", "label": "Porcelain", "mode": "light", "featured": true, "preview": {"bg": "#f4f6fa", "card": "#ffffff", "text": "#192338", "accent": "#2657bc"}, "vars": {"--bg": "#f4f6fa", "--bg-elev": "#ffffff", "--bg-elev-2": "#e9edf5", "--border": "#d9dfeb", "--border-strong": "#b8c4d7", "--text": "#192338", "--text-dim": "#485b74", "--text-faint": "#61718b", "--accent": "#2657bc", "--accent-strong": "#1f4598", "--productive": "#177458", "--rest": "#22669e", "--leisure": "#915918", "--distraction": "#b43444"}},
  {"id": "sage", "label": "Sage", "mode": "light", "featured": true, "preview": {"bg": "#eff5f0", "card": "#fbfffc", "text": "#152d25", "accent": "#136747"}, "vars": {"--bg": "#eff5f0", "--bg-elev": "#fbfffc", "--bg-elev-2": "#e2eee6", "--border": "#d0dfd4", "--border-strong": "#a9c8b5", "--text": "#152d25", "--text-dim": "#435f51", "--text-faint": "#5d7769", "--accent": "#136747", "--accent-strong": "#0f533a", "--productive": "#126243", "--rest": "#225987", "--leisure": "#96551b", "--distraction": "#a72c44"}},
  {"id": "clay", "label": "Clay", "mode": "light", "featured": true, "preview": {"bg": "#faf5ef", "card": "#fffdf9", "text": "#36271e", "accent": "#a34429"}, "vars": {"--bg": "#faf5ef", "--bg-elev": "#fffdf9", "--bg-elev-2": "#f2e9df", "--border": "#e4d8ca", "--border-strong": "#cdb9a6", "--text": "#36271e", "--text-dim": "#695340", "--text-faint": "#806d5a", "--accent": "#a34429", "--accent-strong": "#853921", "--productive": "#27684c", "--rest": "#285b90", "--leisure": "#925a0d", "--distraction": "#aa3042"}},
  {
    id: "system", label: "Match Windows", mode: "auto",
    preview: { bg: "#14171b", card: "#1c2026", text: "#edf1f5", accent: "#8fb8ef" },
  },
  {
    id: "graphite", label: "Graphite", mode: "dark",
    preview: { bg: "#14171b", card: "#1c2026", text: "#edf1f5", accent: "#8fb8ef" },
    vars: {},
  },
  {
    id: "midnight", label: "Midnight", mode: "dark",
    preview: { bg: "#0a0f1e", card: "#111a2e", text: "#e8eefc", accent: "#5b8cff" },
    vars: {
      "--bg": "#0a0f1e", "--bg-elev": "#111a2e", "--bg-elev-2": "#17223a",
      "--border": "#22304e", "--border-strong": "#2f3f63",
      "--text": "#e8eefc", "--text-dim": "#a9b5d1", "--text-faint": "#7684a6",
      "--accent": "#5b8cff", "--accent-strong": "#7ea4ff",
      "--rest": "#7cc4ff",
    },
  },
  {
    id: "nord", label: "Nord", mode: "dark",
    preview: { bg: "#2e3440", card: "#3b4252", text: "#eceff4", accent: "#88c0d0" },
    vars: {
      "--bg": "#2b303b", "--bg-elev": "#323845", "--bg-elev-2": "#3b4252",
      "--border": "#434c5e", "--border-strong": "#4c566a",
      "--text": "#eceff4", "--text-dim": "#cdd3de", "--text-faint": "#939cad",
      "--accent": "#88c0d0", "--accent-strong": "#8fbcbb",
      "--productive": "#a3be8c", "--distraction": "#bf616a", "--leisure": "#ebcb8b",
      "--rest": "#81a1c1", "--neutral": "#a3adbf", "--mobile": "#b48ead",
    },
  },
  {
    id: "mocha", label: "Mocha", mode: "dark",
    preview: { bg: "#181825", card: "#1e1e2e", text: "#cdd6f4", accent: "#cba6f7" },
    vars: {
      "--bg": "#181825", "--bg-elev": "#1e1e2e", "--bg-elev-2": "#262637",
      "--border": "#313244", "--border-strong": "#45475a",
      "--text": "#cdd6f4", "--text-dim": "#a6adc8", "--text-faint": "#7f849c",
      "--accent": "#cba6f7", "--accent-strong": "#d7baff",
      "--productive": "#a6e3a1", "--distraction": "#f38ba8", "--leisure": "#f9e2af",
      "--rest": "#89b4fa", "--neutral": "#9399b2", "--mobile": "#f5c2e7",
    },
  },
  {
    id: "forest", label: "Forest", mode: "dark",
    preview: { bg: "#0d1310", card: "#141c17", text: "#e6efe9", accent: "#5fd3a0" },
    vars: {
      "--bg": "#0d1310", "--bg-elev": "#141c17", "--bg-elev-2": "#1b251f",
      "--border": "#25322a", "--border-strong": "#324238",
      "--text": "#e6efe9", "--text-dim": "#a7b9ad", "--text-faint": "#74877b",
      "--accent": "#5fd3a0", "--accent-strong": "#7fe0b5",
      "--productive": "#a3e36e", "--leisure": "#e9c46a", "--rest": "#7cc7d9",
    },
  },
  {
    id: "rose", label: "Rosé", mode: "dark",
    preview: { bg: "#141012", card: "#1c1619", text: "#f5ecf0", accent: "#ff7aa8" },
    vars: {
      "--bg": "#141012", "--bg-elev": "#1c1619", "--bg-elev-2": "#251d21",
      "--border": "#33282e", "--border-strong": "#45363e",
      "--text": "#f5ecf0", "--text-dim": "#c4b2bb", "--text-faint": "#8f7c86",
      "--accent": "#ff7aa8", "--accent-strong": "#ff98bc",
      "--distraction": "#ff8a5c",
    },
  },
  {
    id: "oled", label: "OLED black", mode: "dark",
    preview: { bg: "#000000", card: "#0b0b0d", text: "#f5f5f7", accent: "#8b6cff" },
    vars: {
      "--bg": "#000000", "--bg-elev": "#0a0a0c", "--bg-elev-2": "#131316",
      "--border": "#1f1f25", "--border-strong": "#2c2c34",
      "--text": "#f5f5f7", "--text-dim": "#b3b3bd", "--text-faint": "#7c7c88",
      "--accent": "#8b6cff", "--accent-strong": "#a48bff",
    },
  },
  {
    id: "paper", label: "Paper", mode: "light",
    preview: { bg: "#f5f6f8", card: "#ffffff", text: "#192331", accent: "#245d98" },
    vars: {},
  },
  {
    id: "latte", label: "Latte", mode: "light",
    preview: { bg: "#eff1f5", card: "#ffffff", text: "#4c4f69", accent: "#8839ef" },
    vars: {
      "--bg": "#e9ecf2", "--bg-elev": "#f7f8fb", "--bg-elev-2": "#e6e9ef",
      "--border": "#d6dae3", "--border-strong": "#bcc0cc",
      "--text": "#3d405a", "--text-dim": "#5c5f77", "--text-faint": "#7f8296",
      "--accent": "#8839ef", "--accent-strong": "#7027d6",
      "--productive": "#40a02b", "--distraction": "#d20f39", "--leisure": "#df8e1d",
      "--rest": "#1e66f5", "--neutral": "#7c7f93", "--mobile": "#ea76cb",
    },
  },
  {
    id: "sand", label: "Sand", mode: "light",
    preview: { bg: "#f5efe4", card: "#fdfaf3", text: "#2b2a26", accent: "#c2410c" },
    vars: {
      "--bg": "#f3ede1", "--bg-elev": "#fdfaf3", "--bg-elev-2": "#ece4d4",
      "--border": "#e0d5c1", "--border-strong": "#cdbfa6",
      "--text": "#2b2a26", "--text-dim": "#5b564b", "--text-faint": "#857e6e",
      "--accent": "#c2410c", "--accent-strong": "#9a3412",
      "--productive": "#4d7c0f", "--rest": "#0f766e",
    },
  },
  {
    id: "sky", label: "Sky", mode: "light",
    preview: { bg: "#eef3fb", card: "#ffffff", text: "#0f1b2d", accent: "#2563eb" },
    vars: {
      "--bg": "#eef3fb", "--bg-elev": "#ffffff", "--bg-elev-2": "#e4ebf6",
      "--border": "#d5dfee", "--border-strong": "#bccbe2",
      "--text": "#0f1b2d", "--text-dim": "#43536b", "--text-faint": "#74839b",
      "--accent": "#2563eb", "--accent-strong": "#1d4ed8",
    },
  },
];

// Older installs only stored ui.theme = dark/light.
export function presetFor(id, legacyMode) {
  const found = THEME_PRESETS.find((p) => p.id === id);
  if (found) return found;
  return THEME_PRESETS.find((p) => p.id === (legacyMode === "light" ? "paper" : "graphite"));
}

export function systemPrefersLight() {
  try { return window.matchMedia("(prefers-color-scheme: light)").matches; } catch { return false; }
}

// "#rrggbb" + alpha 0..1 → "#rrggbbaa". Leaves anything else alone.
export function withAlpha(hex, alpha) {
  if (!/^#[0-9a-f]{6}$/i.test(String(hex || ""))) return hex;
  return hex + Math.round(alpha * 255).toString(16).padStart(2, "0");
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
  const end = luminance(on[0]) > 0.35 ? 0 : 255, from = parts(hex);
  for (let step = 0; step <= 20; step++) {
    const now = "#" + from.map((n) => Math.round(n + (end - n) * step * 0.05).toString(16).padStart(2, "0")).join("");
    if (on.every((bg) => contrast(now, bg) >= min)) return now;
  }
  return end ? "#ffffff" : "#000000";
}

// Pale accents read well as text on a dark page but look washed out as a button. This gives the
// same hue, deep enough for a white label. Yellows would turn brown, so they keep a dark label.
export function buttonFill(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(String(hex || "")) || contrast(hex, "#ffffff") >= 4.5) return hex;
  const [r, g, b] = parts(hex).map((n) => n / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const hue = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  if (hue > 0.45 && hue < 1.75) return hex;
  let l = (max + min) / 2;
  const s = !d ? 0 : Math.min(0.6, Math.max(0.45, d / (1 - Math.abs(2 * l - 1))));
  for (; l > 0.1; l -= 0.01) {
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(hue % 2 - 1)), m = l - c / 2;
    const rgb = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(hue)];
    const out = "#" + rgb.map((n) => Math.round((n + m) * 255).toString(16).padStart(2, "0")).join("");
    if (contrast(out, "#ffffff") >= 4.7) return out;
  }
  return hex;
}
