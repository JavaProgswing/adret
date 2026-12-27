// Repeat rules as the editor shows them. The dates themselves come from electron/services/repeat.cjs.
export const WEEK = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
const names = Object.fromEntries(WEEK);
/** "weekly:mon|weekly:thu" → { mode: "days", days: ["mon","thu"] } */
export function readRule(rule) {
  const parts = String(rule || "").split("|").filter(Boolean), out = { mode: "", days: [], order: [], every: 2, date: new Date().getDate() };
  for (const p of parts) {
    const [k, v] = p.split(":");
    if (k === "daily" || k === "weekdays") out.mode = k;
    else if (k === "weekly" || k === "biweekly") { out.mode = k === "weekly" ? "days" : "alternate"; out.days.push(v); }
    else if (k === "every") { out.mode = "every"; out.every = Number(v) || 2; }
    else if (k === "monthly") { out.mode = "monthly"; out.date = Number(v) || 1; }
    else if (k === "day") { out.mode = "order"; out.order.push(Number(v)); }
  }
  return out;
}
export function writeRule({ mode, days, order, every, date }) {
  if (mode === "daily" || mode === "weekdays") return mode;
  if (mode === "days" || mode === "alternate") return WEEK.filter(([d]) => days.includes(d)).map(([d]) => (mode === "days" ? "weekly:" : "biweekly:") + d).join("|") || null;
  if (mode === "every") return "every:" + Math.max(1, Math.min(365, Math.round(+every) || 1));
  if (mode === "monthly") return "monthly:" + Math.max(1, Math.min(31, Math.round(+date) || 1));
  if (mode === "order") return [...order].sort().map((n) => "day:" + n).join("|") || null;
  return null;
}
export function ruleLabel(rule) {
  const r = readRule(rule), list = WEEK.filter(([d]) => r.days.includes(d)).map(([d]) => names[d]).join(", ");
  return { daily: "Every day", weekdays: "Weekdays", days: list, alternate: "Every other " + list, every: r.every === 1 ? "Every day" : r.every === 7 ? "Every week" : "Every " + r.every + " days", monthly: "Monthly, day " + r.date, order: "Day order " + r.order.join(", ") }[r.mode] || "";
}
