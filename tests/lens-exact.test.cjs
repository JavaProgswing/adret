const test = require("node:test"), assert = require("node:assert/strict");
const { solve } = require("../electron/services/lens/exact.cjs");
const open = {
  "What is 47 mod 6?": "5", "Calculate 1234 mod 17": "10", "Find 7^100 mod 13.": "9", "7A100 mod 13 = ?": "9", "-7 mod 3 = ?": "2", "47 % 6 = ?": "5",
  "What is the remainder when 2^50 is divided by 7?": "4", "Find the remainder when 100! is divided by 101": "100", "17 mod 5 =": "2",
  "Find the prime factorization of 360.": "2^3 × 3^2 × 5", "Express 756 as a product of prime factors.": "2^2 × 3^3 × 7", "Prime factorise 97": "97", "Write 84 as a product of its prime factors": "2^2 × 3 × 7",
  "What are the prime factors of 84?": "2, 3, 7", "What is the largest prime factor of 13195?": "29", "How many distinct prime factors does 360 have?": "3",
  "Find the sum of squares of the first 10 natural numbers.": "385", "What is the sum of the squares of 5, 7 and 9?": "155", "Sum of squares of 3 and 4": "25", "What is 3² + 4² + 5²?": "50",
  "Find the sum of the first 25 odd numbers.": "625", "Sum of cubes of first 5 natural numbers": "225", "What is the sum of the first ten natural numbers?": "55", "Sum of the first 5 prime numbers": "28", "sum of the squares of the digits of 123": "14",
  "Express 50 as a sum of two squares": "1^2 + 7^2 or 5^2 + 5^2", "Express 7 as a sum of two squares.": "Not possible",
  "What is the LCM of 12, 18 and 30?": "180", "What is the HCF of 84 and 126?": "42", "GCD(1071, 462)": "21", "Find the greatest common divisor (GCD) of 48 and 180": "12",
  "How many factors does 360 have?": "24", "Find the number of divisors of 100": "9", "Sum of the divisors of 28": "56", "List all the factors of 12": "1, 2, 3, 4, 6, 12",
  "What is 15% of 640?": "96", "25 is what percent of 200?": "12.5%", "Increase 80 by 15%": "92", "What is 3/4 of 200?": "150",
  "What is √1764?": "42", "What is the cube root of 2744?": "14", "What is the 4th root of 81?": "3", "What is the square of 25?": "625",
  "What is the units digit of 3^47?": "7", "Last two digits of 7^2026": "49", "What is 8C3?": "56", "What is 10P3?": "720", "Evaluate 8!/6!": "56", "How many digits are in 2^100?": "31",
  "How many trailing zeros are in 100!?": "24", "Find φ(36)": "12", "Find the modular inverse of 3 mod 11": "4", "What is the 10th prime number?": "29",
  "Solve for x: 3x + 7 = 31": "8", "If 5y - 3 = 2y + 9, find y": "4", "Solve x^2 - 5x + 6 = 0": "x = 2 or x = 3", "x/4 = 2.5, find x": "10", "3x + 2y = 7, find x": null, "E = mc^2": null, "Find x if 2(x + 3) = 20": "7",
  "What is the binary form of 45?": "101101", "Convert 101101 from binary to decimal": "45", "Convert 255 to hexadecimal": "FF", "Convert the binary number 1011 to decimal": "11",
  "What is 7 ÷ 2?": "3.5", "1/3 + 1/4 = ?": "7/12 ≈ 0.5833", "What is 2 + 3 × 4?": "14", "What is 1,234 × 2?": "2468", "0.1 + 0.2 = ?": "0.3", "What is 5 squared plus 12 squared?": "169",
  "Find the average of 12, 18, 24": "18", "What is the median of 3, 9, 4, 1?": "3.5", "Complete the series: 2, 6, 12, 20, 30, ?": "42", "Which number comes next? 3, 9, 27, 81, ?": "243", "1, 1, 2, 3, 5, 8, ?": "13", "2, 3, 5, 7, 11, ?": "13",
  "Is 91 a prime number?": "No",
  // Not certain, or not maths: left for the model.
  "What is 200 + 10%?": null, "3/4": null, "12-05-2026": null, "What is the capital of France?": null, "2, 4, 8, ?": null, "What is √50?": null,
  "What is the sum of angles in a triangle?": null, "What is the average speed of a train": null, "How many zeros are in 1000!?": null, "Section 4.2": null, "What is 5 / 0?": null, "What is 9^9^9?": null, "sum of prime factors of 12": null, "Convert 101 to decimal": null, "What is 3\ufffd2?": null,
  "What is the time complexity of quick sort?": null, "What is the square of the hypotenuse?": null, "Price: 20%": null, "What is iOS 18.2?": null, "How many factors affect growth?": null,
};
test("number questions are worked out exactly, everything else is left alone", () => {
  const wrong = Object.entries(open).map(([q, want]) => [q, solve(q)?.text ?? null, want]).filter(([, got, want]) => got !== want);
  assert.deepEqual(wrong, []);
  assert.equal(solve("47 mod 6", [], { loose: true }).text, "5");
  assert.equal(solve("12 × 7", [], { loose: true }).text, "84");
});
test("the option holding the exact answer is picked, or none", () => {
  const pick = (q, ...o) => solve(q, o)?.picks.join() ?? null;
  assert.equal(pick("What is the remainder when 2^50 is divided by 7?", "1", "2", "4", "6"), "2");
  assert.equal(pick("Which of the following is a prime number?", "91", "87", "97", "51"), "2");
  assert.equal(pick("Which of these numbers is not divisible by 3?", "91", "87", "96", "51"), "0");
  assert.equal(pick("Which is the prime factorization of 84?", "2 × 3 × 14", "2² × 3 × 7", "4 × 21", "2 × 42"), "1");
  assert.equal(pick("Which is the prime factorization of 84?", "2 × 3 × 14", "4 × 21", "2 × 42"), null);
  assert.equal(pick("Which of the following is the prime factorization of 84?", "2 × 3 × 14", "2² × 3 × 7", "4 × 21"), "1");
  assert.equal(solve("Which of the following are prime numbers? Select all that apply.", ["2", "9", "11", "15"], { multi: true }).picks.join(), "0,2");
  assert.equal(pick("What is the prime factorization of 84?", "2 × 3 × 14", "2² × 3 × 7", "2 × 6 × 7", "4 × 21"), "1");
  assert.equal(pick("91 is a prime number.", "True", "False"), "1");
  assert.equal(pick("What is 14 ÷ 3?", "4.5", "4.67", "5", "4.33"), "1");
  assert.equal(pick("What is 12 × 12?", "142 cm", "144 cm", "146 cm", "148 cm"), "1");
  assert.equal(pick("What is 12 × 12?", "142", "146", "148"), null);
  assert.equal(pick("Solve x^2 - 5x + 6 = 0", "1, 6", "2, 3", "-2, -3"), "1");
  assert.equal(pick("What is the binary form of 45?", "101101", "110101", "101011", "101111"), "0");
  assert.equal(solve("Which of the following are prime numbers?", ["2", "9", "11", "15"], { multi: true }).picks.join(), "0,2");
  assert.equal(solve("Which of the following are prime numbers?", ["2", "9", "11", "15"]), null);
});
test("answers agree with a plain check over many numbers", () => {
  for (let n = 2; n < 400; n++) {
    const f = solve(`What is the prime factorization of ${n}?`).text;
    assert.equal(eval(f.replace(/\^/g, "**").replace(/×/g, "*")), n);
    let count = 0;
    for (let d = 1; d <= n; d++) if (n % d === 0) count++;
    assert.equal(solve(`How many factors does ${n} have?`).text, String(count));
    assert.equal(solve(`What is ${n * 37 + 5} mod ${n}?`).text, String((n * 37 + 5) % n));
  }
});

const core = require("../electron/services/lens/core.cjs");
const markers = require("../electron/services/lens/markers.cjs");
const layout = require("../electron/services/lens/layout.cjs");
const size = { w: 800, h: 1600 };
const page = (...rows) => rows.map(([text, y, x = 40]) => ({ text, n: core.norm(text), x, y, w: text.length * 14, h: 30 }));

test("questions without numbers or letters are found, with their options", () => {
  const [b] = core.blocks(page(["Practice quiz", 20], ["The capital of Australia is Sydney.", 200], ["True", 300, 70], ["False", 410, 70]), size, null);
  assert.equal(b.words, "The capital of Australia is Sydney.");
  assert.deepEqual(b.options, ["True", "False"]);
  const [task] = core.blocks(page(["Write a Python function add(a, b) that returns the sum of its two inputs.", 200], ["Example: add(1, 2) returns 3 and add(5, 5) returns 10.", 300]), size, null);
  assert.equal(task.writes, true);
  assert.deepEqual(Object.keys(task.letters), []);
});

test("each question ends where the next one starts", () => {
  const all = core.blocks(page(["What is the binary form of 45?", 200], ["101101", 300, 70], ["110101", 400, 70], ["What is the average speed here?", 560], ["72 km/h", 660, 70], ["80 km/h", 760, 70]), size, null);
  assert.deepEqual(all.map((b) => b.options), [["101101", "110101"], ["72 km/h", "80 km/h"]]);
});

test("a reply about a picture marks the option or writes the answer", () => {
  const [b] = core.blocks(page(["What is the angle marked y?", 200], ["70°", 800, 70], ["80°", 910, 70]), size, null);
  assert.equal(core.lookSolved("180 - 60 - 40 = 80\nAnswer: B", b).marks[0].y, 910);
  const [open] = core.blocks(page(["What is the output of this code?", 200]), size, null);
  assert.equal(core.lookSolved("Step 1\nAnswer: 42", open).marks[0].text, "42");
  assert.equal(core.lookSolved("no idea", open), null);
});

test("answer boxes: exact topics are worked out, unread text is not guessed", () => {
  const near = (...t) => page(...t.map((x, i) => [x, 300 + i * 80]));
  assert.equal(core.boxedAnswer(near("47 mod 6")), "5");
  assert.equal(core.boxedAnswer(near("Sum of squares", "3, 4, 5")), "50");
  assert.equal(core.boxedAnswer(near("Prime factorization", "360")), "2^3 × 3^2 × 5");
  assert.equal(core.boxedAnswer(near("Prime", "factorization", "360")), "2^3 × 3^2 × 5");
  assert.equal(core.boxedAnswer(near("Sum of squares", "3 4 5")), "50");
  // A browser's address is not part of the question.
  assert.equal(core.boxedAnswer(core.boxed([...page(["127.0.0.1:8791", 120]), ...page(["47 mod 6", 330])], { y: 700, h: 30 }, size)), "5");
  assert.equal(core.boxedAnswer(near(core.LOST + " of 80")), null);
});

test("one unread option does not hide an exact match, and is never picked itself", () => {
  const at = (options) => core.exactSolved(page(["1. What is the binary form of 45?", 200], ...options.map((o, i) => ["ABCD"[i] + ") " + o, 300 + i * 100, 70])), size);
  assert.equal(at(["101101", "110101", "101011", core.LOST])[0].marks[0].y, 300);
  assert.deepEqual(at(["110101", "101011", "101111", core.LOST]), []);
});

test("missing Python imports are added, and only those", () => {
  const fix = (code, lang = "python") => core.withImports({ code, lang }).code;
  assert.equal(fix("def f(n):\n    return reduce(gcd, n)"), "from functools import reduce\n\ndef f(n):\n    return reduce(gcd, n)");
  for (const same of ["from functools import reduce\nx = reduce(f, n)", "import math\nmath.sqrt(4)", "def product(a):\n    return a\nproduct([1])", "# uses Counter\nx = 'deque'", "count = 1\nx = count.product"]) assert.equal(fix(same), same);
  assert.equal(fix("x = math.sqrt(4);", "js"), "x = math.sqrt(4);");
});

test("Lens looks past its own popup, but not at another page", () => {
  const { _changed, _behindPopup } = require("../electron/services/lens.cjs");
  const [r] = markers.popup("p_t_500_" + Buffer.from("2, 3, 7").toString("hex"));
  assert.ok(r.x > 0.4 && r.x < 0.75 && r.y > 0.45 && r.y + r.h < 0.55);
  const a = Buffer.alloc(192 * 288 * 4, 255), b = Buffer.from(a);
  for (let y = 140; y < 148; y++) b.fill(0, (y * 192 + 170) * 4, (y * 192 + 185) * 4);
  assert.ok(_changed(a, b, 9, 192) > 0);
  assert.equal(_changed(a, b, 9, 192, [r]), 0);
  const before = page(["First line of the page", 100], ["Second line under it", 200], ["The covered line at the side", 300]);
  const rect = [{ x: 300, y: 290, w: 500, h: 50 }], s = { readLines: before };
  assert.deepEqual(_behindPopup(s, [before[0], before[1], { ...before[2], text: "The cov", n: "the cov" }], rect), before);
  const other = page(["Another page", 100], ["with other text", 200]);
  assert.deepEqual(_behindPopup(s, other, rect), other);
});

test("options of the last question do not stay under the next one", () => {
  const top = [["127.0.0.1:8791", 60], ["Practice", 60, 400]];
  const one = core.stitch(null, page(...top, ["23. Which traversal gives 1 2 3?", 200], ["A) Inorder", 700, 60], ["B) Preorder", 800, 60]), size);
  const two = core.stitch(one, page(...top, ["24. What shape is this?", 200]), size);
  assert.equal(two.lines.some((l) => /order/.test(l.text)), false);
});

test("a very short question keeps its answer only while all of it is there", () => {
  const lines = page(["√196", 300]), first = lines[0];
  const q = { key: "k", first, anchors: [{ ...first, stem: true }], marks: [{ kind: "text", text: "14", x: 40, y: 300, w: 60, h: 30, confidence: 0.9 }] };
  assert.equal(core.placeMarks([q], lines, size).length, 1);
  assert.equal(core.placeMarks([q], page(["√169", 300]), size).length, 0);
});

test("unread text is named by its shape", () => {
  const draw = (bars) => ({ w: 200, h: 60, at: (x, y) => (y > 15 && y < 45 && bars.some((b) => x >= b && x < b + 8) ? 0 : 255) });
  const all = { x: 0, y: 0, w: 200, h: 60 };
  assert.equal(layout.shapeName(draw([20, 60, 90]), all), layout.shapeName(draw([25, 65, 95]), all));
  assert.notEqual(layout.shapeName(draw([20, 60, 90]), all), layout.shapeName(draw([20, 45, 90]), all));
});

test("written answers reach the phone as hex only", () => {
  const mark = (text) => [{ kind: "text", text, x: 40, y: 300, w: 300, h: 30, confidence: 0.9 }];
  const sent = markers.rows(mark("2^3 × 3^2 × 5; rm -rf $(x)"), size);
  assert.match(sent, /^p_t_\d{1,3}_[0-9a-f]+$/);
  assert.equal(Buffer.from(sent.split("_")[3], "hex").toString(), "2^3 × 3^2 × 5; rm -rf $(x)");
  assert.doesNotMatch(markers.rows([{ ...mark("def f():")[0], code: "def f():" }], size), /_t_/);
});
