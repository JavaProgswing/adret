// What a title is about, so rows can carry a matching icon and colour.
const RULES = [
  ["codeforces", /codeforces|\bcf\b/i],
  ["leetcode", /leetcode/i],
  ["codechef", /codechef/i],
  ["scan", /brats|tumou?r|medical|x-?ray|\bmri\b/i],
  ["research", /research|paper|thesis|speaker|conference|asli\b/i],
  ["send", /gsoc|submit|apply|application|internship|resume|\bcv\b/i],
  ["dsa", /\bdsa\b|contest|algorithm|data structure|problem|practice rule/i],
  ["server", /backend|spring|\bjava\b|system design|\bapi\b|server|\bsql\b|database|\brag\b|vector/i],
  ["net", /\bml\b|\bdl\b|\bai\b|deep learning|machine learning|neural|transformer|embedding|data science/i],
  ["book", /semester|course|exam|class|compiler|\bgpu\b|\bct\b|assignment|college|lecture|maths?\b/i],
  ["pad", /\bbot\b|game|snake/i],
  ["window", /web|front-?end|react|\bcss\b|\bui\b|site|android|app\b/i],
  ["pen", /write|journal|blog|note/i],
  ["heart", /gym|run\b|walk|water|sleep|health|exercise/i],
];
/** First match wins; earlier texts count before later ones. */
export function kindOf(...texts) {
  for (const text of texts) {
    if (!text) continue;
    const rule = RULES.find(([, words]) => words.test(text));
    if (rule) return rule[0];
  }
  return "";
}
// Colours for kinds of time, the same on every chart.
const GROUP_HUES = {
  productive: 155, work: 155, focus: 155, "study material": 214, planning: 195,
  distraction: 6, "possible detour": 6, "other browsing & apps": 24,
  leisure: 40, "media & leisure": 40, rest: 262, break: 262, "file management": 322,
};
/** Hue for a category, activity type or timer mode. Unknown ones are slate blue. */
export const groupHue = (name) => GROUP_HUES[String(name || "").toLowerCase()] ?? 218;
/** A steady colour for a name, for people without a picture. */
export const hueOf = (name) => [...String(name || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
/** Which sky to draw, and how far the sun or moon has travelled (0 to 1). */
export function skyAt(date) {
  const h = date.getHours() + date.getMinutes() / 60;
  const phase = h < 5 || h >= 20 ? "night" : h < 8 ? "dawn" : h < 17 ? "day" : "dusk";
  const way = h >= 5 && h < 20 ? (h - 5) / 15 : ((h - 20 + 24) % 24) / 9;
  return { phase, way };
}
