// What a title is about, so rows can carry a matching icon and colour.
const RULES = [
  ["codeforces", /codeforces|\bcf\b/i],
  ["leetcode", /leetcode/i],
  ["codechef", /codechef/i],
  ["scan", /tumou?r|medical|x-?ray|\bmri\b/i],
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
/** A moment on the clock of a place, whose offset is given in seconds. Without one, on this computer's. */
export const timeAt = (at, offset) => offset == null ? new Date(at).toTimeString().slice(0, 5) : new Date(+new Date(at) + offset * 1000).toISOString().slice(11, 16);
/** Which sky to draw, and how far the sun or moon has travelled (0 to 1). `sun` holds today's real sunrise and sunset, and the offset of that place's clock in seconds. */
export function skyAt(date, sun) {
  // A chosen city can be far away. It is dark in the picture when it is dark there.
  const hour = (d) => sun?.offset == null ? d.getHours() + d.getMinutes() / 60 : (((d.getTime() / 1000 + sun.offset) / 3600) % 24 + 24) % 24, h = hour(date);
  let [first, bright, low, last] = [5, 8, 17, 20];
  if (sun?.rise) {
    const rise = hour(new Date(sun.rise)), set = hour(new Date(sun.set));
    // Near the poles the sun may hardly move. The usual hours are kept there.
    if (set - rise > 4 && rise > 1.5 && set < 23) [first, bright, low, last] = [rise - .75, rise + 1.25, set - 1.25, set + .75];
  }
  const phase = h < first || h >= last ? "night" : h < bright ? "dawn" : h < low ? "day" : "dusk";
  const way = phase === "night" ? ((h - last + 24) % 24) / (24 - last + first) : (h - first) / (last - first);
  return { phase, way };
}
