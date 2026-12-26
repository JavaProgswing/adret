// Flash sums: numbers shown one at a time, added up in the head.
export const LIMITS = { digits: [1, 5], seconds: [5, 30], ms: [100, 2000] };
export const ROUNDS = 3;
const within = (n, [low, high], fallback) => Number.isFinite(n) ? Math.min(high, Math.max(low, Math.round(n))) : fallback;
export const DEFAULTS = { digits: 1, seconds: 15, ms: 200, subtract: false, adapt: false };
export function cleanSettings(raw = {}) {
  const s = raw && typeof raw === "object" ? raw : {};
  return {
    digits: within(s.digits, LIMITS.digits, DEFAULTS.digits),
    seconds: within(s.seconds, LIMITS.seconds, DEFAULTS.seconds),
    ms: within(s.ms, LIMITS.ms, DEFAULTS.ms),
    subtract: s.subtract === true,
    adapt: s.adapt === true,
  };
}
// A round has a fixed length, so a shorter interval means more numbers.
export const countFor = ({ seconds, ms }) => Math.max(2, Math.floor((seconds * 1000) / ms));
export const pointsFor = (settings) => 10 * countFor(settings) * settings.digits;
export const MISS_POINTS = -10;
// One press of - or +: fine steps when fast, larger ones when slow.
export function stepMs(ms, direction) {
  const size = (direction > 0 ? ms >= 1000 : ms > 1000) ? 250 : (direction > 0 ? ms >= 400 : ms > 400) ? 100 : 20;
  return within(ms + direction * size, LIMITS.ms, ms);
}
export const total = (numbers) => numbers.reduce((sum, n) => sum + n, 0);

export function makeRound(settings, random = Math.random) {
  const { digits, subtract } = settings, count = countFor(settings);
  const low = digits === 1 ? 1 : 10 ** (digits - 1), high = 10 ** digits - 1;
  const numbers = [];
  let sum = 0;
  while (numbers.length < count) {
    const n = low + Math.floor(random() * (high - low + 1));
    // The running total never drops below zero.
    const signed = subtract && n <= sum && random() < 0.4 ? -n : n;
    if (signed === -numbers.at(-1)) continue; // would only undo the last one
    numbers.push(signed);
    sum += signed;
  }
  return numbers;
}

// Each number gets `ms` in all. The last part is blank, so 7 then 7 reads as two.
export const blankFor = (ms) => Math.min(120, Math.max(34, Math.round(ms * 0.2)));
export function frameAt(elapsed, ms, count) {
  const index = Math.floor(elapsed / ms);
  if (index >= count) return { done: true, index: count, on: false };
  return { done: false, index, on: elapsed - index * ms < ms - blankFor(ms) };
}
// Did every number appear, on time? `onsets` are the times each was painted.
export function onTime(onsets, ms, count) {
  return onsets.length === count && Array.from(onsets).every((t, i) => t !== undefined && Math.abs(t - onsets[0] - i * ms) <= Math.max(25, ms * 0.15));
}

// The most likely single mistake behind a wrong total.
export function explainMiss(numbers, answer) {
  const right = total(numbers), off = answer - right;
  if (!off) return null;
  const at = (i) => `number ${i + 1} (${Math.abs(numbers[i])})`;
  // With many small numbers several would fit, so name the value, not the place.
  const fits = numbers.filter((n) => Math.abs(n) === Math.abs(off)).length;
  if (fits > 1) return `Your total is off by ${Math.abs(off)}. Missing one ${Math.abs(off)}, or counting it twice, would explain that.`;
  const missed = numbers.findIndex((n) => off === -n);
  if (missed >= 0) return `You were short by exactly ${at(missed)}, so it was probably missed.`.replace("short by", numbers[missed] < 0 ? "over by" : "short by");
  const twice = numbers.findIndex((n) => off === n);
  if (twice >= 0) return `Your total fits counting ${at(twice)} twice.`;
  const flipped = numbers.findIndex((n) => off === -2 * n);
  if (flipped >= 0) return numbers[flipped] < 0 ? `Your total fits adding ${at(flipped)} instead of subtracting it.` : `Your total fits subtracting ${at(flipped)} instead of adding it.`;
  const size = String(Math.abs(off));
  if (/^[1-9]0*$/.test(size) && (size.length > 1 || numbers.some((n) => Math.abs(n) > 9))) {
    const place = ["ones", "tens", "hundreds", "thousands", "ten-thousands", "hundred-thousands", "millions"][size.length - 1];
    return `Only the ${place} are off, by ${size[0]}. That is usually a slipped carry.`;
  }
  const sorted = (n) => [...String(n)].sort().join("");
  if (sorted(answer) === sorted(right)) return "Right digits, wrong order. Two of them were swapped.";
  return `Your total is off by ${Math.abs(off)}.`;
}

// Three right in a row speeds up, two misses in a row slows down.
export function nextSpeed(ms, results) {
  const run = (value, n) => results.length >= n && results.slice(-n).every((r) => r === value);
  if (run(true, 3)) return { ms: within(ms * 0.9, LIMITS.ms, ms), changed: ms > LIMITS.ms[0] };
  if (run(false, 2)) return { ms: within(ms * 1.25, LIMITS.ms, ms), changed: ms < LIMITS.ms[1] };
  return { ms, changed: false };
}
