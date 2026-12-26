// Exact answers for number questions, without a model. A question is only
// answered when all of its wording is understood; anything else returns null.
// solve(text, options) -> { text, picks } where picks are option indexes.

// ── exact numbers: n/d with BigInt ──
const MAX_BITS = 6000;
const abs = (a) => (a < 0n ? -a : a);
function gcd(a, b) {
  for (a = abs(a), b = abs(b); b; ) [a, b] = [b, a % b];
  return a;
}
class Unknown extends Error {}
const stop = () => {
  throw new Unknown();
};
function ratio(n, d = 1n) {
  if (!d) stop();
  const g = gcd(n, d) || 1n, s = d < 0n ? -1n : 1n;
  return { n: (s * n) / g, d: (s * d) / g };
}
const whole = (a) => (a.d === 1n ? a.n : stop());
const natural = (a, max = 10n ** 15n) => (whole(a) > 0n && a.n <= max ? a.n : stop());
const small = (a, max) => (whole(a) >= 0n && a.n <= BigInt(max) ? Number(a.n) : stop());
const add = (a, b) => ratio(a.n * b.d + b.n * a.d, a.d * b.d);
const neg = (a) => ({ n: -a.n, d: a.d });
const mul = (a, b) => ratio(a.n * b.n, a.d * b.d);
const div = (a, b) => ratio(a.n * b.d, a.d * b.n);
const same = (a, b) => a.n === b.n && a.d === b.d;
const less = (a, b) => a.n * b.d < b.n * a.d;
const toNumber = (a) => Number(a.n) / Number(a.d);
function power(a, b) {
  const e = whole(b);
  if (e < 0n) return div(ratio(1n), power(a, neg(b)));
  if (BigInt(a.n.toString(2).length + a.d.toString(2).length) * e > MAX_BITS) stop();
  return { n: a.n ** e, d: a.d ** e };
}
function rootOf(n, k) {
  if (n < 0n) return k % 2n ? -rootOf(-n, k) : stop();
  if (n < 2n) return n;
  let x = 1n << (BigInt(n.toString(2).length) / k + 1n);
  for (;;) {
    const y = ((k - 1n) * x + n / x ** (k - 1n)) / k;
    if (y >= x) break;
    x = y;
  }
  return x;
}
function root(a, k = 2n) {
  if (k < 2n || k > 60n) stop();
  const n = rootOf(a.n, k), d = rootOf(a.d, k);
  return n ** k === a.n && d ** k === a.d ? ratio(n, d) : stop();
}
function factorial(n) {
  let r = 1n;
  for (let i = 2n; i <= BigInt(n); i++) r *= i;
  return r;
}
function choose(n, r) {
  if (r > n) return 0n;
  let v = 1n;
  for (let i = 0n; i < BigInt(r); i++) v = (v * (BigInt(n) - i)) / (i + 1n);
  return v;
}
// Trial division: enough for anything a person is asked to do by hand.
function factors(n) {
  const out = new Map();
  for (let p = 2n; p * p <= n; p += p === 2n ? 1n : 2n) {
    if (p > 3000000n) stop();
    while (n % p === 0n) {
      out.set(p, (out.get(p) || 0) + 1);
      n /= p;
    }
  }
  if (n > 1n) out.set(n, 1);
  return out;
}
const isPrime = (n) => n > 1n && [...factors(n)][0][0] === n;
const divisors = (n) =>
  [...factors(n)]
    .reduce((all, [p, e]) => all.flatMap((d) => Array.from({ length: e + 1 }, (_, i) => d * p ** BigInt(i))), [1n])
    .sort((a, b) => (a < b ? -1 : 1));

// ── expressions ──
const SUPER = "⁰¹²³⁴⁵⁶⁷⁸⁹", ORDINAL = "(\\d+)(?:st|nd|rd|th)";
function normal(text) {
  return String(text)
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (t) => "^(" + [...t].map((c) => (c === "⁻" ? "-" : SUPER.indexOf(c))).join("") + ")")
    .replace(/[−–—‒]/g, "-")
    .replace(/[×·∙⋅✕✖]/g, "*")
    .replace(/÷/g, "/")
    .replace(/\*\*|(?<=\d)\s?\/\\\s?(?=\d)/g, "^")
    .replace(/[“”"‘’`]/g, "'")
    .toLowerCase()
    // A caret between digits is often read as the letter A.
    .replace(/(\d)a(?=\d)/g, "$1^")
    .replace(/(\d|\)|!)\s*x\s*(?=[\d(√])/g, "$1*")
    .replace(/\s+/g, " ")
    .trim();
}
function tokens(text) {
  const out = [];
  for (let s = text.trim(); s; ) {
    const m =
      /^(\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\d,])|\d+(?:\.\d+)?|\.\d+|mod(?:ulo|ulus)?\b|of\b|percent\b|sqrt\b|(?:square )?root of\b|cube root of\b|squared\b|cubed\b|plus\b|minus\b|times\b|multiplied by\b|divided by\b|to the power(?: of)?\b|(\d+)?c(?=\d)|[-+*/^!%()√∛])\s*/.exec(s);
    if (!m) stop();
    out.push(m[1]);
    s = s.slice(m[0].length);
  }
  return out;
}
const WORDS = { plus: "+", minus: "-", times: "*", "multiplied by": "*", "divided by": "/", percent: "%", modulo: "mod", modulus: "mod", sqrt: "√", "square root of": "√", "root of": "√", "cube root of": "∛", "to the power": "^", "to the power of": "^" };
function decimal(t) {
  const [a, b = ""] = t.replace(/,/g, "").split(".");
  return ratio(BigInt((a || "0") + b), 10n ** BigInt(b.length));
}
// Text -> tree: [op, left, right], a number, or the unknown "x".
function parse(text, unknown) {
  const list = unknown
    ? text
        .split(new RegExp("(" + unknown + ")"))
        .flatMap((part) => (part === unknown ? ["?x"] : part.trim() ? tokens(part) : []))
    : tokens(text);
  const ts = list.map((t) => WORDS[t] || t);
  let i = 0;
  const starts = (t) => t !== undefined && (/^[\d.(√∛]/.test(t) || t === "?x");
  function sum() {
    let a = product();
    while (ts[i] === "+" || ts[i] === "-") {
      const op = ts[i++], b = product();
      // "200 + 10%" means different things to different people.
      if (b[0] === "%") stop();
      a = [op, a, b];
    }
    return a;
  }
  function product() {
    let a = unary();
    for (;;) {
      const t = ts[i];
      if (t === "*" || t === "/" || t === "mod" || (t === "of" && (a[0] === "%" || a[0] === "/"))) {
        i++;
        a = [t === "of" ? "*" : t, a, unary()];
      } else if (t === "?x" || (t === "(" && i) || (unknown && starts(t) && ts[i - 1] === ")")) a = ["*", a, raised()];
      else return a;
    }
  }
  function unary() {
    if (ts[i] === "-" || ts[i] === "+") return ts[i++] === "-" ? ["neg", unary()] : unary();
    return raised();
  }
  function raised() {
    let a = atom();
    for (;;) {
      if (ts[i] === "!") i++, (a = ["!", a]);
      else if (ts[i] === "squared") i++, (a = ["^", a, ratio(2n)]);
      else if (ts[i] === "cubed") i++, (a = ["^", a, ratio(3n)]);
      else if (ts[i] === "%" && starts(ts[i + 1])) i++, (a = ["mod", a, raised()]);
      else if (ts[i] === "%") i++, (a = ["%", a]);
      else if (ts[i] === "^") {
        i++;
        const minus = ts[i] === "-" && ++i, b = raised();
        return ["^", a, minus ? ["neg", b] : b];
      } else return a;
    }
  }
  function atom() {
    const t = ts[i++];
    if (t === undefined) stop();
    if (t === "?x") return "x";
    if (t === "√" || t === "∛") return [t, raised()];
    if (t === "(") {
      const a = sum();
      if (ts[i++] !== ")") stop();
      return a;
    }
    return /^[\d.]/.test(t) && /\d$/.test(t) ? decimal(t) : stop();
  }
  const tree = sum();
  if (i !== ts.length) stop();
  return tree;
}
function value(t) {
  if (t === "x") stop();
  if (!Array.isArray(t)) return t;
  const [op, a, b] = t;
  if (op === "mod") return ratio(remainder(a, natural(value(b))));
  const x = value(a);
  if (op === "neg") return neg(x);
  if (op === "%") return div(x, ratio(100n));
  if (op === "!") return ratio(factorial(small(x, 400)));
  if (op === "√") return root(x);
  if (op === "∛") return root(x, 3n);
  const y = value(b);
  return op === "+" ? add(x, y) : op === "-" ? add(x, neg(y)) : op === "*" ? mul(x, y) : op === "/" ? div(x, y) : power(x, y);
}
// Remainder of a tree, never working out huge powers. Always 0 ... m-1.
function remainder(t, m) {
  const fit = (n) => ((n % m) + m) % m;
  if (!Array.isArray(t)) return fit(whole(t));
  const [op, a, b] = t;
  if (op === "neg") return fit(-remainder(a, m));
  if (op === "+") return fit(remainder(a, m) + remainder(b, m));
  if (op === "-") return fit(remainder(a, m) - remainder(b, m));
  if (op === "*") return fit(remainder(a, m) * remainder(b, m));
  if (op === "!") {
    let r = 1n;
    for (let i = 1n, n = BigInt(small(value(a), 1e6)); i <= n && r; i++) r = fit(r * i);
    return fit(r);
  }
  if (op !== "^") return fit(whole(value(t)));
  let e = whole(value(b)), base = remainder(a, m), r = fit(1n);
  if (e < 0n) stop();
  for (; e; e >>= 1n) {
    if (e & 1n) r = fit(r * base);
    base = fit(base * base);
  }
  return r;
}
const num = (text) => value(parse(text));
function numbers(text) {
  const spaced = /,\s/.test(text);
  const parts = text.split(spaced ? /\s*(?:,\s+and\s+|,\s|;|\band\b|&)\s*/ : /\s*(?:,\s*and\s+|,|;|\band\b|&)\s*/);
  if (parts.length < 2) stop();
  return parts.map((p) => num(p));
}

// ── showing results ──
const RAISED = (n) => (n > 1 ? "^" + n : "");
const product = (map) => [...map].map(([p, e]) => p + RAISED(e)).join(" × ") || "1";
function show(a) {
  if (a.d === 1n) return String(a.n);
  let d = a.d;
  for (const p of [2n, 5n]) while (d % p === 0n) d /= p;
  const places = a.d.toString().length + 4;
  if (d === 1n) {
    const text = decimalText(a, places);
    if (text.split(".")[1].length <= 4) return text;
  }
  return a.d < 10000n ? `${a.n}/${a.d} ≈ ${decimalText(a, 4)}` : "≈ " + decimalText(a, 4);
}
function decimalText(a, places) {
  const k = 10n ** BigInt(places), n = (abs(a.n) * k * 2n + a.d) / (a.d * 2n);
  const s = n.toString().padStart(places + 1, "0");
  return (a.n < 0n ? "-" : "") + (s.slice(0, -places) + "." + s.slice(-places)).replace(/\.?0+$/, "");
}

// ── questions ──
const N = "(.+?)";
const many = "(?:numbers|integers|values)";
const mean = (l) => div(l.reduce(add), ratio(BigInt(l.length)));
const sorted = (l) => [...l].sort((a, b) => (less(a, b) ? -1 : 1));
function list(text) {
  return numbers(text.replace(new RegExp("^(?:the |these |following |given )*(?:" + many + "|data|set)?\\s*:?\\s*"), ""));
}
function sums(kind, n) {
  const b = BigInt(n);
  if (/^prime/.test(kind)) {
    if (n > 2000) stop();
    const out = [];
    for (let p = 2n; out.length < n; p++) if (isPrime(p)) out.push(p);
    return out.reduce((x, y) => x + y, 0n);
  }
  if (/^odd/.test(kind)) return b * b;
  if (/^even/.test(kind)) return b * (b + 1n);
  return (b * (b + 1n)) / 2n;
}
const squares = (b) => (b * (b + 1n) * (2n * b + 1n)) / 6n;
const cubes = (b) => ((b * (b + 1n)) / 2n) ** 2n;
const BASES = { binary: 2, "base 2": 2, "base-2": 2, octal: 8, "base 8": 8, hexadecimal: 16, hex: 16, "base 16": 16, decimal: 10, denary: 10, "base 10": 10 };
const BASE = "(binary|octal|hexadecimal|hex|decimal|denary|base[ -](?:2|8|10|16))";
const baseOf = (name) => BASES[name.replace("-", " ")];
function digitsIn(text, base) {
  const t = text.replace(/^0[box]/, "").replace(/\s/g, "");
  if (![...t].every((c) => parseInt(c, base) >= 0) || !t || t.length > 40) stop();
  return [...t].reduce((n, c) => n * BigInt(base) + BigInt(parseInt(c, base)), 0n);
}
// Result kinds: a ratio, {text}, {text, is} where is(option) decides, or {bool}.
const change = (text, from, to) => {
  const n = digitsIn(text, from), out = n.toString(to).toUpperCase();
  return { text: out, is: (o) => o.replace(/^0[box]|\s|\(?(?:base )?\d+\)?$/gi, (m) => (/^0[box]$|^\s$/i.test(m) ? "" : m)).replace(/^0+(?=.)/, "").toUpperCase() === out };
};
const factorText = (n) => ({
  text: product(factors(n)),
  // Must multiply out to n with nothing but primes in it.
  is(o) {
    const parts = normal(o).replace(/\band\b|,/g, "*").split("*").map((p) => /^\s*(\d+)\s*(?:\^\s*\(?(\d+)\)?)?\s*$/.exec(p));
    if (!parts.every(Boolean)) return false;
    return parts.every((p) => isPrime(BigInt(p[1]))) && parts.reduce((v, p) => v * BigInt(p[1]) ** BigInt(p[2] || 1), 1n) === n;
  },
});
const listText = (l) => {
  const want = l.map(String).join();
  return { text: l.join(", "), is: (o) => (o.match(/\d+/g) || []).map(BigInt).sort((a, b) => (a < b ? -1 : 1)).join() === want };
};
function twoSquares(n) {
  const out = [];
  for (let a = 0n; 2n * a * a <= n; a++) {
    const b = rootOf(n - a * a, 2n);
    if (b * b === n - a * a) out.push([a, b]);
  }
  const positive = out.filter(([a]) => a);
  const use = positive.length ? positive : out;
  if (!use.length) return { text: "Not possible" };
  return {
    text: use.map(([a, b]) => `${a}^2 + ${b}^2`).join(" or "),
    is: (o) => /^[\d\s+^()]+$/.test(normal(o)) && (normal(o).match(/\^\s*\(?2/g) || []).length === 2 && same(num(normal(o)), ratio(n)),
  };
}
const TESTS = {
  prime: isPrime,
  composite: (n) => n > 3n && !isPrime(n),
  even: (n) => n % 2n === 0n,
  odd: (n) => n % 2n !== 0n,
  "perfect square": (n) => n >= 0n && rootOf(n, 2n) ** 2n === n,
  "square number": (n) => n >= 0n && rootOf(n, 2n) ** 2n === n,
  "perfect cube": (n) => rootOf(n, 3n) ** 3n === n,
};
const TEST = "(prime|composite|even|odd|perfect square|square number|perfect cube)";
const of = "(?:of|for|in)";
const PF = "prime factori[sz]ation|prime factor (?:form|decomposition)|product of (?:its |the )?(?:powers of )?prime(?:s| factors| numbers)?|canonical (?:form|decomposition)";
const RULES = [
  [`(?:remainder|rest) (?:when|if|on|after|obtained when|left when|of) (?:dividing )?${N} (?:is |are )?(?:divided )?by ${N}`, (a, m) => ratio(remainder(parse(a), natural(num(m))))],
  [`${N} \\(?mod(?:ulo|ulus)? ${N}\\)?`, (a, m) => ratio(remainder(parse(a), natural(num(m))))],
  [`(?:modular|multiplicative) inverse of ${N} \\(?(?:mod(?:ulo)?|modulus) ${N}\\)?`, (a, m) => inverse(whole(num(a)), natural(num(m)))],
  [`(?:last|units?|ones|unit's|one's) (?:digit|place)(?: digit)? (?:of|in) ${N}`, (a) => ratio(remainder(parse(a), 10n))],
  [`last (?:2|two) digits of ${N}`, (a) => ({ text: String(remainder(parse(a), 100n)).padStart(2, "0") })],
  [`(?:${PF}) (?:of|for) ${N}`, (a) => factorText(natural(num(a)))],
  [`${N} (?:as|in|into|in terms of) (?:a |the |its )?(?:${PF})`, (a) => factorText(natural(num(a.replace(/^(?:number|integer) /, ""))))],
  [`prime factori[sz]e ${N}|factori[sz]e ${N} (?:completely )?into primes?(?: factors)?`, (a, b) => factorText(natural(num(a || b)))],
  [`(?:distinct |different |all )*prime (?:factors|divisors) of ${N}`, (a) => listText([...factors(natural(num(a))).keys()])],
  [`(?:number of|how many) (?:distinct|different|unique) prime (?:factors|divisors) (?:of|does|are there of) ${N}(?: have| has)?`, (a) => ratio(BigInt(factors(natural(num(a))).size))],
  [`(largest|greatest|biggest|highest|smallest|least) prime (?:factor|divisor) of ${N}`, (w, a) => {
    const p = [...factors(natural(num(a))).keys()];
    return p.length ? ratio(/^(?:sm|le)/.test(w) ? p[0] : p.at(-1)) : stop();
  }],
  [`sum of (?:the )?(?:distinct |different |unique )prime factors of ${N}`, (a) => ratio([...factors(natural(num(a))).keys()].reduce((x, y) => x + y, 0n))],
  [`(?:hcf|gcd|gcf|h\\.c\\.f\\.?|g\\.c\\.d\\.?|(?:highest|greatest|largest) common (?:factor|divisor))(?: ?\\(hcf\\)| ?\\(gcd\\)| ?\\(gcf\\))? ?(?:${of}|\\() ?${N}\\)?`, (l) => ratio(list(l).map((a) => natural(a)).reduce(gcd))],
  [`(?:lcm|l\\.c\\.m\\.?|(?:lowest|least|smallest) common (?:multiple|denominator))(?: ?\\(lcm\\))? ?(?:${of}|\\() ?${N}\\)?`, (l) => ratio(list(l).map((a) => natural(a)).reduce((a, b) => (a / gcd(a, b)) * b))],
  [`(?:number of|how many|total number of) (?:positive |total )?(?:factors|divisors) (?:of|does|are there (?:of|for)|in) (?:the number )?${N}(?: have| has)?`, (a) => ratio([...factors(natural(num(a))).values()].reduce((n, e) => n * BigInt(e + 1), 1n))],
  [`sum of (?:all )?(?:the )?(?:positive )?(?:factors|divisors) of ${N}`, (a) => ratio(divisors(natural(num(a))).reduce((x, y) => x + y))],
  [`(?:list )?(?:all )?(?:the )?(?:positive )?(?:factors|divisors) of ${N}`, (a) => listText(divisors(natural(num(a), 10n ** 6n)))],
  [`(?:euler'?s )?(?:totient|phi)(?: function)?(?: value)? ?(?:of|\\() ?${N}\\)?|[φϕ] ?\\(${N}\\)`, (a, b) => {
    const n = natural(num(a || b));
    return ratio([...factors(n).keys()].reduce((v, p) => (v / p) * (p - 1n), n));
  }],
  [`(?:is )?${N} (?:is )?(?:an? )?${TEST}(?: number)?`, (a, t) => ({ bool: TESTS[t](whole(num(a.replace(/^the number /, "")))) })],
  [`(?:is )?${N} (?:is )?(?:exactly )?divisible by ${N}`, (a, m) => ({ bool: remainder(parse(a), natural(num(m))) === 0n })],
  [`which (?:one )?(?:of )?(?:the |these )?(?:following |options |given )?(?:numbers? )?(?:is|are)( not)?(?: an?)? ${TEST}(?: numbers?)?`, (no, t) => ({ each: (n) => TESTS[t](n) !== !!no })],
  [`which (?:one )?(?:of )?(?:the |these )?(?:following |given )?(?:numbers? )?(?:is|are)( not)? (?:exactly )?divisible by ${N}`, (no, m) => ({ each: (n) => (n % natural(num(m)) === 0n) !== !!no })],
  [`(?:sum of )?(?:the )?squares of (?:the )?first ${N} (?:natural|whole|positive|counting)? ?${many}`, (n) => ratio(squares(natural(num(n))))],
  [`sum of (?:the )?(?:first ${N} (?:perfect )?squares|squares (?:of (?:${many} )?|of (?:natural |all )*${many} )?from 1\\^?2? ?(?:to|through) ${N}(?:\\^2)?)`, (n, m) => ratio(squares(natural(num(n || m))))],
  [`sum of (?:the )?squares of (?:the )?first ${N} (odd|even) (?:natural )?${many}`, (n, k) => {
    const b = natural(num(n));
    return ratio(k === "odd" ? (b * (4n * b * b - 1n)) / 3n : 4n * squares(b));
  }],
  [`sum of (?:the )?cubes of (?:the )?first ${N} (?:natural|whole|positive|counting)? ?${many}`, (n) => ratio(cubes(natural(num(n))))],
  [`sum of (?:the )?first ${N} (?:perfect )?cubes`, (n) => ratio(cubes(natural(num(n))))],
  [`sum of (?:the )?first ${N} (natural|positive|counting|prime|odd|even)(?: natural| positive)? ?${many}`, (n, k) => ratio(sums(k, natural(num(n))))],
  [`sum of (?:the )?first ${N} (primes|positive integers|integers)`, (n, k) => ratio(sums(k, natural(num(n))))],
  [`sum of (?:all )?(?:the )?(?:natural |whole |positive )?${many} (?:from|between) ${N} (?:to|through|and) ${N}(?: inclusive)?`, (a, b) => {
    const x = whole(num(a)), y = whole(num(b));
    return y >= x ? ratio(((x + y) * (y - x + 1n)) / 2n) : stop();
  }, (t) => !/between/.test(t) || /inclusive/.test(t)],
  [`${N} as (?:a |the )?sum of (?:2|two) (?:perfect )?squares`, (a) => twoSquares(natural(num(a), 10n ** 10n))],
  [`sum of (?:the )?squares of (?:the )?(?:digits|figures) (?:of|in) ${N}`, (a) => ratio([...String(natural(num(a), 10n ** 40n))].reduce((s, c) => s + BigInt(c) ** 2n, 0n))],
  [`(?:sum of (?:the )?digits|digit(?:al)? sum) (?:of|in) ${N}`, (a) => ratio([...String(natural(num(a), 10n ** 1500n))].reduce((s, c) => s + BigInt(c), 0n))],
  [`digital root of ${N}`, (a) => ratio(1n + ((natural(num(a), 10n ** 1500n) - 1n) % 9n))],
  [`(?:number of|how many) digits (?:are (?:there )?)?(?:in|of|does) ${N}(?: have| has)?`, (a) => ratio(BigInt(String(natural(num(a), 10n ** 1700n)).length))],
  [`(?:number of|how many) (?:trailing )?zero(?:e?s)? (?:are (?:there )?)?(?:at the end of|in|of) ${N}(!| factorial)`, (a) => {
    let n = natural(num(a)), z = 0n;
    while (n) z += n /= 5n;
    return ratio(z);
  }, (t) => /trailing|at the end/.test(t)],
  [`(?:the )?sum of (?:the )?squares of ${N}`, (l) => ratio(list(l).reduce((s, a) => add(s, mul(a, a)), ratio(0n)).n)],
  [`(?:the )?sum of (?:the )?cubes of ${N}`, (l) => list(l).reduce((s, a) => add(s, mul(a, mul(a, a))), ratio(0n))],
  [`difference (?:of|between) (?:the )?squares of ${N}`, (l) => {
    const v = list(l);
    if (v.length !== 2) stop();
    const d = add(mul(v[0], v[0]), neg(mul(v[1], v[1])));
    return d.n < 0n ? neg(d) : d;
  }],
  [`sum of ${N}`, (l) => list(l).reduce(add)],
  [`product of ${N}`, (l) => list(l).reduce(mul)],
  [`(?:average|mean|arithmetic mean) of (?:the )?first ${N} (natural|positive|odd|even|prime)(?: natural)? ?${many}`, (n, k) => div(ratio(sums(k, natural(num(n)))), num(n))],
  [`(?:average|mean|arithmetic mean)(?: value)? of ${N}`, (l) => mean(list(l))],
  [`median of ${N}`, (l) => {
    const v = sorted(list(l)), m = v.length >> 1;
    return v.length % 2 ? v[m] : div(add(v[m - 1], v[m]), ratio(2n));
  }],
  [`mode of ${N}`, (l) => {
    const v = list(l), counts = v.map((a) => v.filter((b) => same(a, b)).length), top = Math.max(...counts);
    const best = v.filter((a, i) => counts[i] === top && v.findIndex((b) => same(a, b)) === i);
    return top > 1 && best.length === 1 ? best[0] : stop();
  }],
  [`range of ${N}`, (l) => {
    const v = sorted(list(l));
    return add(v.at(-1), neg(v[0]));
  }],
  [`(?:square|2nd power) of ${N}`, (a) => power(num(a), ratio(2n))],
  [`cube of ${N}`, (a) => power(num(a), ratio(3n))],
  [`(square|cube|${ORDINAL}) root of ${N}`, (w, k, a) => root(num(a), w === "square" ? 2n : w === "cube" ? 3n : BigInt(k))],
  [`(?:factorial of ${N}|${N} factorial)`, (a, b) => ratio(factorial(small(num(a || b), 60)))],
  [`(\\d+) ?c ?(\\d+)|c ?\\((\\d+) ?, ?(\\d+)\\)|(\\d+) choose (\\d+)`, (a, b, c, d, e, f) => ratio(choose(Number(a || c || e), Number(b || d || f)))],
  [`(\\d+) ?p ?(\\d+)|p ?\\((\\d+) ?, ?(\\d+)\\)`, (a, b, c, d) => {
    const n = Number(a || c), r = Number(b || d);
    return r <= n && n <= 400 ? ratio(factorial(n) / factorial(n - r)) : stop();
  }],
  [`${N} is (?:what|which|how much) (?:percent(?:age)?|%) of ${N}|(?:what|which) (?:percent(?:age)?|%) of ${N} is ${N}`, (a, b, c, d) => {
    const v = mul(div(num(a || d), num(b || c)), ratio(100n));
    return { text: show(v) + "%", value: v };
  }],
  [`(increase|decrease|reduce) ${N} by ${N}(?:%| percent)`, (w, a, p) => mul(num(a), add(ratio(1n), mul(ratio(w === "increase" ? 1n : -1n), div(num(p), ratio(100n)))))],
  [`${N} (increased|decreased|reduced) by ${N}(?:%| percent)`, (a, w, p) => mul(num(a), add(ratio(1n), mul(ratio(w === "increased" ? 1n : -1n), div(num(p), ratio(100n)))))],
  [`${ORDINAL} prime(?: number)?`, (n) => {
    if (+n > 2000 || !+n) stop();
    let p = 1n;
    for (let i = 0; i < +n; ) if (isPrime(++p)) i++;
    return ratio(p);
  }],
  [`(next|previous|smallest|largest) prime(?: number)? (after|before|greater than|larger than|less than|smaller than) ${N}`, (_w, d, a) => {
    const step = /after|great|larg/.test(d) ? 1n : -1n;
    let n = whole(num(a)) + step;
    while (n > 1n && !isPrime(n)) n += step;
    return n > 1n ? ratio(n) : stop();
  }, (t) => /^(?:next|previous) |^smallest .* (?:greater|larger|after)|^largest .* (?:less|smaller|before)/.test(t)],
  [`${ORDINAL} fibonacci(?: number)?`, (n) => {
    let [a, b] = [0n, 1n];
    if (+n > 1000) stop();
    for (let i = 0; i < +n; i++) [a, b] = [b, a + b];
    return ratio(a);
  }],
  [`${ORDINAL} triangular number`, (n) => ratio((BigInt(n) * (BigInt(n) + 1n)) / 2n)],
  [`(?:convert )?(?:the )?(?:${BASE} )?(?:number |value )?\\(?((?:0[xb])?[0-9a-f]+)\\)?(?: ?\\(?(?:in |from )?${BASE}\\)?)? (?:to|into|in|as)(?: an?| its| the)? ${BASE}(?: number| form| system| notation| equivalent)?`, (a, n, b, c) => {
    const from = a || b ? baseOf(a || b) : /^0x/.test(n) ? 16 : /^0b/.test(n) ? 2 : baseOf(c) === 10 ? stop() : 10;
    return change(n, from, baseOf(c));
  }],
  [`${BASE} (?:form|equivalent|representation|value|notation|number)?(?: of| for| equivalent of)? (?:the )?(?:${BASE} )?(?:number )?\\(?((?:0[xb])?[0-9a-f]+)\\)?(?: ?\\(?(?:in )?${BASE}\\)?)?`, (c, a, n, b) => {
    const from = a || b ? baseOf(a || b) : /^0x/.test(n) ? 16 : /^0b/.test(n) ? 2 : baseOf(c) === 10 ? stop() : 10;
    return change(n, from, baseOf(c));
  }],
].map(([source, run, allow]) => [new RegExp("^(?:" + source + ")$"), run, allow]);
function inverse(a, m) {
  let [r, s, x, y] = [((a % m) + m) % m, m, 1n, 0n];
  while (s) {
    const q = r / s;
    [r, s, x, y] = [s, r - q * s, y, x - q * y];
  }
  return r === 1n ? ratio(((x % m) + m) % m) : { text: "None" };
}

// a·x² + b·x + c from a tree, for equations in one unknown.
function polynomial(t) {
  const zero = ratio(0n);
  if (t === "x") return [zero, ratio(1n), zero];
  if (!Array.isArray(t)) return [t, zero, zero];
  const [op, a, b] = t, p = polynomial(a);
  const flat = (q) => (q[1].n || q[2].n ? stop() : q[0]);
  if (op === "neg") return p.map(neg);
  if (["%", "!", "√", "∛", "mod"].includes(op)) return [value([op, flat(p), b]), zero, zero];
  const q = polynomial(b);
  if (op === "+") return p.map((v, i) => add(v, q[i]));
  if (op === "-") return p.map((v, i) => add(v, neg(q[i])));
  if (op === "/") return p.map((v) => div(v, flat(q)));
  const times = (u, v) => {
    if (mul(u[1], v[2]).n || mul(u[2], v[1]).n || mul(u[2], v[2]).n) stop();
    return [mul(u[0], v[0]), add(mul(u[0], v[1]), mul(u[1], v[0])), add(add(mul(u[0], v[2]), mul(u[2], v[0])), mul(u[1], v[1]))];
  };
  if (op === "*") return times(p, q);
  const e = small(flat(q), 12);
  let r = [ratio(1n), zero, zero];
  for (let i = 0; i < e; i++) r = times(r, p);
  return r;
}
function equation(text, letter) {
  const sides = text.split("=");
  if (sides.length !== 2) stop();
  const [l, r] = sides.map((s) => polynomial(parse(s.trim(), letter)));
  const [c, b, a] = l.map((v, i) => add(v, neg(r[i])));
  let roots;
  if (a.n) {
    const d = root(add(mul(b, b), neg(mul(ratio(4n), mul(a, c)))));
    roots = sorted([add(neg(b), neg(d)), add(neg(b), d)].map((v) => div(v, mul(ratio(2n), a))));
    if (!d.n) roots.pop();
  } else roots = b.n ? [div(neg(c), b)] : stop();
  if (roots.length === 1) return { text: show(roots[0]), value: roots[0] };
  return {
    text: roots.map((v) => letter + " = " + show(v)).join(" or "),
    is(o) {
      const v = normal(o).replace(new RegExp(letter + "\\s*=", "g"), "").split(/,|\bor\b|\band\b|;/).map((p) => num(p.replace(/[{}]/g, "")));
      return v.length === 2 && sorted(v).every((x, i) => same(x, roots[i]));
    },
  };
}
// The next number, only when the rule is confirmed by at least two terms.
function sequence(text) {
  const v = text.split(/\s*,\s*/).map((p) => num(p));
  if (v.length < 4) stop();
  const n = v.length, steps = v.slice(1).map((x, i) => add(x, neg(v[i])));
  const level = (l) => l.every((x) => same(x, l[0]));
  if (level(steps)) return add(v[n - 1], steps[0]);
  if (v.every((x) => x.n)) {
    const q = v.slice(1).map((x, i) => div(x, v[i]));
    if (level(q)) return mul(v[n - 1], q[0]);
  }
  const second = steps.slice(1).map((x, i) => add(x, neg(steps[i])));
  if (second.length >= 3 && level(second)) return add(v[n - 1], add(steps.at(-1), second[0]));
  if (n >= 5 && v.slice(2).every((x, i) => same(x, add(v[i], v[i + 1])))) return add(v[n - 1], v[n - 2]);
  if (n >= 5 && v.every((x) => x.d === 1n)) {
    let p = v[0].n;
    if (isPrime(p) && v.every((x, i) => {
      if (i) do p++; while (!isPrime(p));
      return x.n === p;
    })) {
      do p++; while (!isPrime(p));
      return ratio(p);
    }
  }
  return stop();
}

const LEAD = /^(?:please |then |now |so )?(?:what(?:'s| is| are| will be| would be)|find(?: out)?|calculate|compute|evaluate|determine|simplify|solve|work out|give|write(?: down)?|state|express|represent|convert|the|exact|value of|values of|result of|answer (?:to|of)|numerical value of|following)(?::|\b)\s*/;
function bare(text) {
  let t = text.replace(/\s*(?:=\s*)?(?:\?|_{2,})\s*$/, "").replace(/[\s.:?=]+$/, "").replace(/ (?:equals?(?: to)?|is(?: equal to)?)$/, "").trim(), before;
  do {
    before = t;
    t = t.replace(LEAD, "");
  } while (t !== before);
  return t.replace(/\bfirst (\w+)/, (m, w) => {
    const i = "one two three four five six seven eight nine ten eleven twelve".split(" ").indexOf(w);
    return i < 0 ? m : "first " + (i + 1);
  }).trim();
}
function result(text, loose) {
  const attempt = (run) => {
    try {
      return run() || null;
    } catch (e) {
      // Out of range or not understood. A real bug must still be seen.
      if (e instanceof Unknown || e instanceof RangeError || e instanceof SyntaxError) return null;
      throw e;
    }
  };
  const t = bare(text), asked = LEAD.test(text) || /(?:=\s*(?:\?|_+)?|\?)\s*$/.test(text);
  const series =
    /^(?:(?:complete|continue|find|what (?:is|comes)|which(?: number)?(?: comes| is)?).{0,60}?(?:series|sequence|pattern|next|missing).{0,30}?[:?.]\s*)?((?:-?[\d./]+\s*,\s*){4,}|(?:-?[\d./]+\s*,\s*){3,}-?[\d./]+\s*,?\s*)(?:\?|_+|\.{2,}|…)[\s?.]*$/.exec(text);
  if (series) return attempt(() => sequence(series[1].replace(/[\s,]+$/, "")));
  for (const [re, run, allow] of RULES) {
    const m = re.exec(t);
    if (!m || (allow && !allow(t))) continue;
    const r = attempt(() => run(...m.slice(1)));
    if (r) return r;
  }
  // "for x: 3x + 7 = 31", "x if 3x + 7 = 31", "if 3x + 7 = 31, what is x"
  const wants = "(?:then )?(?:what is|find|solve for|calculate|determine)(?: the value of)? ([a-z])";
  const eq =
    new RegExp("^(?:if |given(?: that)? |solve )?(.+?=.+?)[,.;]? " + wants + "$").exec(t) ||
    /^(?:(?:for )?([a-z])(?: in| if| when| given| such that|,|:)+ )?(?:the )?(?:equation:? )?(.+=.+)$/.exec(t)?.map((v, i, all) => [v, all[2], all[1]][i]);
  if (eq) {
    const letters = [...new Set(eq[1].replace(/(\d)(?=[a-z])/g, "$1 ").match(/[a-z]+/g))];
    if (letters.length === 1 && letters[0].length === 1 && (!eq[2] || eq[2] === letters[0])) return attempt(() => equation(eq[1], letters[0]));
    return null;
  }
  // A bare calculation has to be asked for: "3/4" alone may be a date or score.
  if ((asked || loose) && /[-+*/^!%√∛]|\bmod|\bof\b|squared|cubed|root|times|plus|minus|divided/.test(t)) return attempt(() => value(parse(t)));
  return null;
}
// An option's number, with a unit or "x =" in front ignored.
function optionValue(text) {
  const t = normal(text).replace(/^[a-z] ?= ?/, "").replace(/[.\s]+$/, "");
  const m = /^(-?[\d,.]+(?: ?\/ ?\d+)?)\s*(?:%|[a-zµ°²³/$€£₹]{0,12})$/.exec(t);
  try {
    return num(m ? m[1] : t);
  } catch {
    return null;
  }
}
/**
 * `loose`: the text is known to be a question (an answer box is below it), so
 * a calculation without "what is" or "=" counts too.
 */
function solve(text, options = [], { loose = false, multi = false } = {}) {
  if (!text || text.length > 300 || text.includes("\ufffd")) return null;
  const asked = normal(text).replace(/[\s(]*(?:(?:select|choose|tick|check|mark|pick) (?:all|the|one|every)\b.{0,40}|one answer)\)?\.?$/, (m) => (/\?|\d/.test(m) ? m : ""));
  // "Which is the prime factorization of 84?" asks for the same thing.
  const r = result(asked, loose) || result(asked.replace(/^which (?:one |option |of (?:these|the following) )*(?:is|gives|shows) /, "what is "), loose);
  // The commas of "3, 4, 5" are small and often go unread.
  if (!r && loose && /\d\s+\d/.test(text)) return solve(text.replace(/(\d)\s+(?=\d)/g, "$1, "), options, { loose, multi });
  if (!r) return null;
  const out = (picks) => (picks.length === 1 || (multi && picks.length) ? { text: r.text ?? options[picks[0]], picks } : null);
  if (r.each) {
    const values = options.map(optionValue);
    if (options.length < 2 || !values.every((v) => v?.d === 1n)) return null;
    return out(values.flatMap((v, i) => (r.each(v.n) ? [i] : [])));
  }
  if ("bool" in r) {
    if (!options.length) return { text: r.bool ? "Yes" : "No", picks: [] };
    return out(options.flatMap((o, i) => ((r.bool ? /^(?:true|yes)\b/i : /^(?:false|no)\b/i).test(o.trim()) ? [i] : [])));
  }
  const exact = r.text === undefined ? r : r.value, shown = r.text ?? show(r);
  if (!options.length) return { text: shown, picks: [] };
  const hits = (test) => options.flatMap((o, i) => {
    try {
      return test(o) ? [i] : [];
    } catch {
      return [];
    }
  });
  if (!exact) return ((picks) => (picks.length === 1 ? { text: shown, picks } : null))(hits((o) => (r.is ? r.is(o) : normal(o) === normal(shown))));
  const values = options.map(optionValue);
  let picks = values.flatMap((v, i) => (v && same(v, exact) ? [i] : []));
  // "4.67" stands for 14/3 when no option is exact.
  if (!picks.length && exact.d !== 1n && values.every(Boolean))
    picks = options.flatMap((o, i) => {
      const places = /\.(\d+)/.exec(o)?.[1].length;
      return places && Math.abs(toNumber(values[i]) - toNumber(exact)) <= 0.5001 * 10 ** -places ? [i] : [];
    });
  return picks.length === 1 ? { text: shown, picks } : null;
}
module.exports = { solve, normal };
