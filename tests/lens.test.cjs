const test = require("node:test");
const assert = require("node:assert/strict");
const c = require("../electron/services/lens/core.cjs");
const size = { w: 1000, h: 800 };
const L = (text, y, x = 50) => ({
  x,
  y,
  w: text.length * 8,
  h: 18,
  text,
  n: c.norm(text),
});
const page = [
  L("1. Which layer does TCP belong to?", 100),
  L("A) Network", 130),
  L("B) Transport", 160),
  L("C) Session", 190),
  L("2. Select all prime numbers", 260),
  L("A) 2", 290),
  L("B) 4", 320),
  L("C) 7", 350),
  L("3. What does DNS stand for?", 420),
];
const reply = [
  {
    line: 0,
    question: "1. Which layer does TCP belong to?",
    type: "single",
    answers: ["Transport"],
    confidence: 0.9,
  },
  {
    line: 4,
    question: "2. Select all prime numbers",
    type: "multi",
    answers: ["2", "C) 7"],
    confidence: 0.9,
  },
  {
    line: 8,
    question: "3. What does DNS stand for?",
    type: "text",
    answers: ["Domain Name System"],
    confidence: 0.4,
  },
];
const at = (marks) =>
  marks.map((m) => [m.kind, m.y]).sort((a, b) => a[1] - b[1]);

test("marks land on the right option, on every correct one, and beside open questions", () => {
  const solved = c.toSolved(reply, page, size);
  assert.deepEqual(at(c.placeMarks(solved, page, size)), [
    ["single", 160],
    ["multi", 290],
    ["multi", 350],
    ["text", 420],
  ]);
});
test("marks follow scrolling, even with the question itself scrolled away", () => {
  const solved = c.toSolved(reply, page, size);
  const up = page.map((l) => ({ ...l, y: l.y - 120 })).filter((l) => l.y > 0);
  assert.deepEqual(at(c.placeMarks(solved, up, size)), [
    ["single", 40],
    ["multi", 170],
    ["multi", 230],
    ["text", 300],
  ]);
  assert.deepEqual(
    c.placeMarks(solved, [L("Something else entirely", 100)], size),
    [],
  );
});
test("same options under a different question are not marked", () => {
  const solved = c.toSolved(reply.slice(0, 1), page, size);
  const other = [
    L("9. Where do cookies live in the OSI model?", 100),
    ...page.slice(1, 4),
  ];
  assert.deepEqual(c.placeMarks(solved, other, size), []);
});
test("numbers are never fuzzy-matched", () => {
  assert.equal(c.similarity("latency is 12 ms", "latency is 15 ms"), 0);
  assert.ok(c.similarity("transport layer", "transpart layer") > 0.85);
});
test("cut-off questions and nonsense ids are skipped", () => {
  assert.deepEqual(
    c.toSolved(
      [
        { ...reply[0], complete: false },
        { line: 99, question: "Never on this page at all", answers: ["x"] },
      ],
      page,
      size,
    ),
    [],
  );
});
test("picture options use the model's box", () => {
  const [q] = c.toSolved(
    [
      {
        ...reply[0],
        answers: ["the blue triangle"],
        box: [500, 100, 700, 300],
      },
    ],
    page,
    size,
  );
  assert.deepEqual(
    [q.marks[0].x, q.marks[0].y, q.marks[0].picture],
    [100, 400, true],
  );
});
test("two-column options are split into separate lines", () => {
  const w = (t, x) => ({ x, y: 10, w: t.length * 8, h: 16, t });
  assert.deepEqual(
    c
      .toLines([[w("A)", 10), w("Red", 32), w("B)", 300), w("Blue", 322)]])
      .map((l) => l.text),
    ["A) Red", "B) Blue"],
  );
});
test("replies parse with or without fences; ordinary pages are not sent", () => {
  assert.equal(c.parseReply('```json\n{"questions":[]}\n```').length, 0);
  assert.equal(c.parseReply("sorry"), null);
  assert.equal(
    c.looksLikeQuestions([L("Inbox", 1), L("Meeting notes from Tuesday", 2)]),
    false,
  );
  assert.equal(c.looksLikeQuestions(page), true);
});
test("a miscounted line id is corrected by the question text", () => {
  const [q] = c.toSolved([{ ...reply[2], line: 1 }], page, size);
  assert.equal(q.marks[0].y, 420);
});
test("an answer found only under the next question is written out, not ticked there", () => {
  const [q] = c.toSolved(
    [{ ...reply[0], answers: ["7"] }, reply[1]],
    page,
    size,
  );
  assert.deepEqual(
    [q.marks.length, q.marks[0].kind, q.marks[0].y],
    [1, "text", 100],
  );
});
test("wrapped questions and options are matched as a whole", () => {
  const wrapped = [
    L("4. Which statement about hash", 100),
    L("tables is correct?", 122),
    L("A) They keep keys in", 150),
    L("sorted order at all times", 172),
    L("B) Lookups are constant", 200),
    L("time on average", 222),
  ];
  const [q] = c.toSolved(
    [
      {
        line: 0,
        question: "4. Which statement about hash tables is correct?",
        type: "single",
        answers: ["Lookups are constant time on average"],
      },
    ],
    wrapped,
    size,
  );
  assert.deepEqual(
    [q.marks[0].kind, q.marks[0].y, q.marks[0].h],
    ["single", 200, 40],
  );
});
test("a mislabelled MCQ is still ticked, and stray box text never reaches the note", () => {
  const [q] = c.toSolved([{ ...reply[0], type: "text" }], page, size);
  assert.deepEqual([q.marks[0].kind, q.marks[0].y], ["single", 160]);
  const [p] = c.toSolved(
    [{ ...reply[2], answers: ["blue triangle", "box:[1,2,3,4]"] }],
    page,
    size,
  );
  assert.equal(p.marks[0].text, "blue triangle");
});
test("a second OCR pass only fills gaps", () => {
  const k = 1.25,
    up = (l) => ({ ...l, x: l.x * k, y: l.y * k, w: l.w * k, h: l.h * k });
  const merged = c.mergeLines(
    [L("Stack", 100), L("O", 130, 30), L("Tree", 160)],
    [L("Stock", 100), L("Queue", 130)].map(up),
    k,
  );
  assert.deepEqual(
    merged.map((l) => l.text),
    ["Stack", "O", "Queue", "Tree"],
  );
});
test("a skipped question is noticed, asked about alone, and answered on the retry", () => {
  const solved = c.toSolved(reply.slice(0, 2), page, size);
  const missed = c.missedQuestions(page, solved);
  assert.deepEqual(
    missed.map((l) => l.y),
    [420],
  );
  assert.match(c.buildPrompt(page, size, missed), /skipped earlier: 8\./);
  assert.doesNotMatch(c.buildPrompt(page, size), /skipped earlier/);
  const cut = [{ ...reply[2], complete: false }];
  assert.equal(c.toSolved(cut, page, size).length, 0);
  const again = c.toSolved(cut, page, size, { retry: true });
  assert.equal(again[0].marks[0].text, "Domain Name System");
  assert.equal(c.missedQuestions(page, [...solved, ...again]).length, 0);
});
test("numbered options are not mistaken for skipped questions", () => {
  const lines = [
    L("Pick the true statement:", 100),
    L("1) Water boils at 100 C", 130),
    L("2) Ice is hotter than steam", 160),
  ];
  const solved = c.toSolved(
    [
      {
        line: 0,
        question: "Pick the true statement:",
        type: "single",
        answers: ["Water boils at 100 C"],
      },
    ],
    lines,
    size,
  );
  assert.deepEqual(c.missedQuestions(lines, solved), []);
});
const quiz = [
  L("1. Which layer does TCP", 100),
  L("belong to?", 122),
  L("O", 150, 30),
  L("Network", 150),
  L("Transport", 180),
  L("Session", 210),
  L("2. Select all prime numbers.", 280),
  L("A) Eleven", 310),
  L("B) Fifteen", 340),
  L("C) Seventeen", 370),
  L("3. What does DNS stand for?", 440),
  L("4. What is 17 x 6?", 510),
  L("92", 540),
  L("102", 570),
];
test("text questions are split up without the model", () => {
  const { questions, cut } = c.segment(quiz, size);
  assert.deepEqual(
    questions.map((q) => [q.bare, q.multi, q.calculates]),
    [
      [["Network", "Transport", "Session"], false, false],
      [["Eleven", "Fifteen", "Seventeen"], true, false],
      [[], false, false],
      [["92", "102"], false, true],
    ],
  );
  assert.equal(cut.length, 0);
  assert.match(
    c.fastPrompt(questions),
    /^1\. Which layer does TCP belong to\? \(one answer\)\nA\) Network/,
  );
});
test("short replies become ticks, and bad ones are dropped", () => {
  const { questions } = c.segment(quiz, size);
  const marks = (text, o) =>
    at(c.fastSolved(text, questions, o).flatMap((q) => q.marks));
  assert.deepEqual(
    marks("1 B\n2 AC\n3 Domain Name System\n4 17 x 6 = 102 => B"),
    [
      ["single", 180],
      ["multi", 310],
      ["multi", 370],
      ["text", 440],
      ["single", 570],
    ],
  );
  assert.deepEqual(marks("1 AB\n2 AF\n9 A\nhello"), []);
  assert.deepEqual(marks("1 B\n2 A", { partial: true }), [["single", 180]]);
});
test("figures and cut-off questions are left out of the fast path", () => {
  assert.equal(
    c.segment(
      [
        L("1. What does the circuit shown compute?", 100),
        L("A) AND", 130),
        L("B) OR", 160),
      ],
      size,
    ).questions.length,
    0,
  );
  const edge = c.segment(
    [
      L("1. Which gas do plants absorb?", 700),
      L("Oxygen", 730),
      L("Nitrogen", 760),
    ],
    size,
  );
  assert.deepEqual([edge.questions.length, edge.cut.length], [0, 1]);
});
test("misread buttons and dropped words do not reach the model", () => {
  const { questions, skipped } = c.segment(
    [
      L("1. What is", 100, 126),
      L("of 240?", 100, 325),
      L("0 32", 130, 131),
      L("36", 160),
      L("2. What is 17 x 6?", 230, 126),
      L("0 92", 260, 131),
      L("102", 290, 160),
      L("0112", 320, 131),
    ],
    size,
  );
  assert.deepEqual(
    questions.map((q) => q.bare),
    [["92", "102", "112"]],
  );
  assert.deepEqual(
    skipped.map((l) => l.text),
    ["1. What is"],
  );
});

const { jpegReader, openFeed } = require("../electron/services/lens/phone.cjs");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");

test("mobile cards can omit numbering without becoming image requests", () => {
  const card = [L("Which layer does TCP belong to?", 100), ...page.slice(1, 4)];
  const { questions } = c.segment(card, size);
  assert.equal(questions.length, 1);
  assert.match(c.fastPrompt(questions), /^1\. Which layer/);
  const solved = c.fastSolved("1 B", questions);
  assert.equal(c.placeMarks(solved, card, size)[0].y, 160);
  assert.equal(
    c.placeMarks(
      solved,
      [card[0], card[1], L("B) Physical", 160), card[3]],
      size,
    ).length,
    0,
  );
  assert.equal(
    c.segment([card[0], card[2], card[3]], size).questions.length,
    0,
  );
});

const jpeg = (n) => Buffer.from([255, 216, n, 255, 217]);
test("mobile decoder handles split markers and drops superseded frames", () => {
  const frames = [];
  const read = jpegReader((image) => frames.push(image));
  for (const byte of jpeg(1)) read(Buffer.from([byte]));
  read(Buffer.concat([jpeg(2), jpeg(3), jpeg(4).subarray(0, 3)]));
  read(jpeg(4).subarray(3));
  assert.deepEqual(frames, [jpeg(1), jpeg(3), jpeg(4)]);
  assert.throws(() => read(Buffer.alloc(8 * 1024 * 1024 + 1)), /Oversized/);
});

function fakeFeed(more) {
  const children = [],
    ended = [],
    frames = [];
  const feed = openFeed({
    adb: "adb",
    serial: "user-device",
    ffmpeg: "decoder",
    launch(command, args, options) {
      const child = Object.assign(new EventEmitter(), {
        command,
        args,
        options,
        exitCode: null,
        kills: 0,
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        kill() {
          this.kills++;
        },
      });
      children.push(child);
      return child;
    },
    onFrame: (image) => frames.push(image),
    onEnd: (e) => ended.push(e),
    ...more,
  });
  return { feed, children, ended, frames };
}
test("USB recording is scoped to one device and cleaned up on disconnect", () => {
  const { feed, children, ended, frames } = fakeFeed();
  const [decoder, adb] = children;
  assert.deepEqual(adb.args.slice(0, 5), [
    "-s",
    "user-device",
    "exec-out",
    "screenrecord",
    "--output-format=h264",
  ]);
  assert.equal(adb.args.at(-1), "-");
  adb.stdout.write(Buffer.from("abc"));
  assert.equal(decoder.stdin.read().toString(), "abc");
  decoder.stdout.write(jpeg(8));
  assert.deepEqual(frames, [jpeg(8)]);
  adb.emit("close");
  decoder.emit("error", Error("EPIPE"));
  feed.stop();
  assert.equal(ended.length, 1);
  assert.equal(ended[0].frames, 1);
  assert.deepEqual(
    children.map((c) => c.kills),
    [1, 1],
  );
});
test("a picture that stalls halfway starts the recording over, a whole one does not", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const step = () => new Promise((r) => setImmediate(r)), pause = async () => { await step(); t.mock.timers.tick(10); await step(); };
  const picture = [0, 0, 0, 1, 0x65, 9, 9];
  const { children, ended } = fakeFeed({ quiet: 10 });
  const [decoder, phone] = children;
  phone.stdout.write(Buffer.from(picture));
  await pause();
  assert.equal(decoder.stdin.read().at(-2), 9, "the still picture is closed, so that it is shown");
  phone.stdout.write(Buffer.from(picture));
  phone.stdout.write(Buffer.from([7, 7]));
  assert.equal(ended.length, 0, "a picture may come in parts");
  await pause();
  phone.stdout.write(Buffer.from([7, 7]));
  assert.equal(ended[0].reason, "Phone stream stalled");
});
test("a busy moment in the app is not taken for a stalled picture", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { children, ended } = fakeFeed({ quiet: 10 }), [decoder, phone] = children;
  const step = () => new Promise((r) => setImmediate(r));
  phone.stdout.write(Buffer.from([0, 0, 0, 1, 0x41, 9]));
  t.mock.timers.tick(10);
  phone.stdout.write(Buffer.from([7, 7]));
  await step();
  assert.deepEqual([...decoder.stdin.read()], [0, 0, 0, 1, 0x41, 9, 7, 7], "nothing is put between the two parts");
  phone.stdout.write(Buffer.from([8, 8]));
  assert.equal(ended.length, 0);
  t.mock.timers.tick(10);
  await step();
  assert.deepEqual([...decoder.stdin.read()].slice(0, 6), [8, 8, 0, 0, 0, 1], "a picture that really ended is closed");
});
test("a page nobody touches is no lost phone while the phone answers", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let there = true, asked = 0;
  const { children, ended } = fakeFeed({ alive: async () => (asked++, there) });
  children[0].stdout.write(jpeg(8));
  const quiet = async () => { t.mock.timers.tick(12000); for (let i = 0; i < 5; i++) await null; };
  await quiet();
  await quiet();
  assert.equal(asked, 2);
  assert.equal(ended.length, 0);
  there = false;
  await quiet();
  assert.equal(ended[0].reason, "Phone stream timed out");
});
test("stopping Lens never requests a reconnect", () => {
  const { feed, children, ended } = fakeFeed();
  feed.stop();
  feed.stop();
  children[1].emit("close");
  assert.equal(ended.length, 0);
  assert.deepEqual(
    children.map((c) => c.kills),
    [1, 1],
  );
});

test("an idle USB feed flushes the last picture exactly once", async () => {
  const {
    feed,
    children: [decoder, adb],
  } = fakeFeed();
  const bytes = Buffer.from([0, 0, 0, 1, 0x65, 42]);
  adb.stdout.write(bytes);
  await new Promise((resolve) => setTimeout(resolve, 200));
  feed.stop();
  assert.deepEqual(
    decoder.stdin.read(),
    Buffer.concat([bytes, Buffer.from([0, 0, 0, 1, 9, 0xf0])]),
  );
});
test("a sleeping display pauses the video instead of returning a bogus frame", () => {
  const {
    children: [, adb],
    ended,
    frames,
  } = fakeFeed();
  adb.stdout.write(Buffer.from("ERROR: UNASSIGNED_"));
  adb.stdout.write(
    Buffer.from("LAYER_STACK, please check your display state."),
  );
  assert.equal(ended[0].reason, "Unlock phone");
  assert.equal(frames.length, 0);
});

const { indexStudy } = require("../electron/services/lens/retrieve.cjs");
const { rows, bridge } = require("../electron/services/lens/markers.cjs");
test("exact study answers follow the option text, never the old letter", () => {
  const index = indexStudy("Q: Which layer does TCP belong to?\nA: Transport");
  const q = c.segment(page, size).questions[0];
  assert.equal(index.exact(q), 1);
  assert.equal(
    index.exact({ ...q, bare: ["Transport", "Network", "Session"] }),
    0,
  );
  assert.equal(index.exact({ ...q, bare: ["Transport", "Transport"] }), -1);
  assert.equal(index.exact({ ...q, multi: true }), -1);
  assert.equal(
    index.exact({ ...q, text: "Which layer does TCP NOT belong to?" }),
    -1,
  );
  assert.equal(
    indexStudy(
      "Q: Which layer does TCP belong to?\nA: Transport\n\nQ: Which layer does TCP belong to?\nA: Network",
    ).exact(q),
    -1,
  );
});
test("retrieval is bounded, rejects binaries and does not guess from unrelated material", () => {
  const idx = indexStudy(
    "Transport protocols are important.\n\nTCP is a transport protocol.\n\nA planet orbits a star.",
  );
  assert.match(idx.search("What is the transport layer of TCP?")[0], /TCP/);
  assert.deepEqual(idx.search("What is an apple?"), []);
  assert.throws(() => indexStudy("\0ABC"));
  assert.throws(() => indexStudy("x".repeat(1048577)));
});
test("phone payloads only carry confident option positions, without any captured text", () => {
  const good = { kind: "single", y: 230, h: 40, confidence: 0.9 };
  assert.equal(
    rows(
      [
        good,
        good,
        { ...good, confidence: 0.4, y: 470 },
        { ...good, kind: "text", text: "private", y: 410 },
      ],
      { w: 200, h: 1000 },
    ),
    "p_250",
  );
  assert.equal(rows([], { w: 1920, h: 872 }), "l");
});
test("only the most recent phone update is queued while ADB is busy", () => {
  const calls = [],
    changes = [];
  const link = bridge(
    "adb",
    "serial",
    (state) => changes.push(state),
    (_cmd, args, _opts, done) => calls.push({ args, done }),
  );
  const mark = { kind: "single", h: 20, confidence: 0.9 };
  link.update([{ ...mark, y: 120 }], size);
  link.update([{ ...mark, y: 390 }], size);
  assert.equal(calls.length, 1);
  calls[0].done(null, "Broadcast completed: result=43");
  assert.equal(calls[1].args.at(-1), "l_500");
  link.stop();
  calls[1].done(null, "Broadcast completed: result=43");
  assert.equal(calls[2].args.at(-1), "stop");
  calls[2].done(null, "");
  assert.deepEqual(changes, [true]);
});

test("widely spaced mobile choices stay together, including a stray OCR radio glyph", () => {
  const card = [
    L("1. Which layer does TCP belong to?", 100),
    L("u A) Network", 210),
    L("B) Transport", 302),
    L("C) Session", 394),
  ];
  const { questions } = c.segment(card, size);
  assert.deepEqual(questions[0].bare, ["Network", "Transport", "Session"]);
});
test("session recall reanchors a changed option order and rejects lookalike questions", () => {
  const mem = c.answerMemory(3);
  const q = c.segment(page, size).questions[0];
  mem.remember([q], c.fastSolved("1 B", [q]));
  const moved = c.segment(
    [
      L("9. Which layer does TCP belong to?", 175),
      L("A) Session", 220),
      L("B) Network", 260),
      L("C) Transport", 300),
    ],
    size,
  ).questions[0];
  assert.equal(mem.recall(moved).marks[0].y, 300);
  assert.equal(
    mem.recall({ ...moved, text: "Which layer does TCP NOT belong to?" }),
    null,
  );
  assert.equal(
    mem.recall({ ...moved, bare: ["Other", "Network", "Transport"] }),
    null,
  );
  mem.clear();
  assert.equal(mem.recall(moved), null);
});
test("a number changing in a long question must not inherit the previous check", () => {
  const card = [
    L("1. Which pool stores zone 12 data in Aurora?", 100),
    ...page.slice(1, 4),
  ];
  const q = c.segment(card, size).questions[0],
    previous = c.fastSolved("1 B", [q]);
  assert.equal(
    c.placeMarks(
      previous,
      [
        L("1. Which pool stores zone 13 data in Aurora?", 100),
        ...card.slice(1),
      ],
      size,
    ).length,
    0,
  );
});
test("USB bridge starts Android once, then respects a manual stop", async () => {
  const calls = [];
  const link = bridge(
    "adb",
    "serial",
    () => {},
    (_cmd, args, _opts, done) => {
      calls.push(args);
      done(
        null,
        args.includes("broadcast")
          ? "Broadcast completed: result=0"
          : "Started",
      );
    },
  );
  await new Promise((resolve) => setTimeout(resolve, 310));
  link.update([{ kind: "single", confidence: 0.9, y: 50, h: 20 }], size);
  link.stop();
  assert.equal(
    calls.filter((args) => args.includes("start-foreground-service")).length,
    1,
  );
  assert.equal(calls.at(-1).at(-1), "stop");
});

test("similar questions with different meanings do not share ticks", () => {
  const card = [
    L("1. Which structure uses FIFO order?", 100),
    L("A) Stack", 135),
    L("B) Queue", 170),
    L("C) Tree", 205),
  ];
  const previous = c.fastSolved("1 B", c.segment(card, size).questions);
  assert.equal(c.placeMarks(previous, card, size).length, 1);
  assert.deepEqual(
    c.placeMarks(
      previous,
      [L("2. Which structure uses LIFO order?", 100), ...card.slice(1)],
      size,
    ),
    [],
  );
});
test("USB transport loss permits reattaching the companion", () => {
  const calls = [];
  const link = bridge(
    "adb",
    "serial",
    () => {},
    (_cmd, args, _opts, done) => calls.push({ args, done }),
  );
  calls[0].done(null, "result=43");
  link.update([{ kind: "single", confidence: 0.9, y: 200, h: 20 }], size);
  calls[1].done(Error("device offline"));
  link.update([], size);
  calls[2].done(null, "result=0");
  assert.ok(calls[3].args.includes("start-foreground-service"));
  link.stop();
  calls[3].done(null, "");
  calls[4].done(null, "");
});

test("printed question numbers cannot create unrelated study hits", () => {
  const index = indexStudy("Orion uses the data center in zone 12.");
  assert.deepEqual(index.search("12. Which structure uses LIFO order?"), []);
  assert.equal(index.search("12. Where is Orion in zone 12?").length, 1);
});

test("a multi-digit identifier alone does not trigger calculation verification", () => {
  const parse = (stem) =>
    c.segment([L(stem, 100), ...page.slice(1, 4)], size).questions[0]
      .calculates;
  assert.equal(parse("1. Which service owns rack 123?"), false);
  assert.equal(parse("2. What is 12 + 3?"), true);
  assert.equal(parse("3. Calculate the square of 12."), true);
});

test("a marker session reuses one pipe, waits for the full reply and closes on stop", () => {
  const { markerSender } = require("../electron/services/lens/markers.cjs");
  let count = 0,
    closed = 0,
    writes = "",
    received = [];
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill() {
      closed++;
    },
  });
  child.stdin.on("data", (data) => (writes += data));
  const send = markerSender(
    () => {
      count++;
      return child;
    },
    () => assert.fail("Unexpected fallback"),
  );
  const submit = (payload) =>
    send(
      "adb",
      ["-s", "test", "shell", "am", "broadcast", payload],
      {},
      (err, out) => received.push(err || out),
    );
  submit("p_230");
  child.stdout.write("Broadcast completed: result=4");
  assert.deepEqual(received, []);
  child.stdout.write("3\r\n");
  assert.match(received[0], /result=43/);
  submit("p_500\nother");
  assert.ok(received[1] instanceof Error);
  assert.ok(!writes.includes("other"));
  submit("stop");
  child.stdout.write("Broadcast completed: result=0\n");
  assert.equal(count, 1);
  assert.equal(closed, 1);
});
test("a broken marker pipe falls back to an individual ADB broadcast", () => {
  const { markerSender } = require("../electron/services/lens/markers.cjs");
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill() {},
  });
  const calls = [];
  const send = markerSender(
    () => child,
    (_cmd, args, _opts, done) => {
      calls.push(args.at(-1));
      done(null, "result=43");
    },
  );
  send(
    "adb",
    ["-s", "test", "shell", "am", "broadcast", "p_600"],
    {},
    () => {},
  );
  child.emit("close");
  assert.deepEqual(calls, ["p_600"]);
});

// A tall page seen through an 800 px window, as the reader would return it.
const tall = [
  L("1. A train leaves the station at 9 am and", 100),
  L("travels at 60 km per hour. A second train", 130),
  L("follows it. After how many hours will the", 160),
  L("first train have covered 240 km?", 190),
  ...["A) 2", "B) 3", "C) 4", "D) 5"].map((t, i) => L(t, 700 + i * 60)),
  L("2. Which layer does TCP belong to?", 1100),
  L("A) Network", 1160),
  L("B) Transport", 1220),
  L("C) Session", 1280),
  L("End of the quiz. Thank you for playing", 1700),
];
// Space the long question so its options sit a normal distance below it.
const tallQuiz = tall.map((l) => (l.y >= 700 ? { ...l, y: l.y - 450 } : l));
const seen = (page, from, h) =>
  page
    .filter((l) => l.y >= from && l.y + l.h <= from + h)
    .map((l) => ({ ...l, y: l.y - from }));
const view = { w: 1000, h: 260 };

test("a question scrolled through in pieces is put back together", () => {
  let page = null;
  for (const from of [60, 130, 220])
    page = c.stitch(page, seen(tallQuiz, from, view.h), view);
  assert.equal(page.fresh, false);
  const q = c.segment(page.lines, { ...view, h: page.bottom }).questions[0];
  assert.match(q.text, /9 am.*240 km\?$/);
  assert.deepEqual(q.bare, ["2", "3", "4", "5"]);
  // The tick lands on the visible option although the question has gone.
  const now = seen(tallQuiz, 220, view.h);
  const marks = c.placeMarks(c.fastSolved("1 C", [q]), page.lines, view);
  assert.equal(marks.length, 1);
  assert.equal(marks[0].y, now.find((l) => l.text === "C) 4").y);
});
test("a toolbar that stays put is not mistaken for the page", () => {
  const bar = L("Practice quiz time left", 5);
  let page = null;
  // The page rests at 130 and 220, so those frames arrive twice.
  for (const from of [60, 130, 130, 220, 220])
    page = c.stitch(
      page,
      [bar, ...seen(tallQuiz, from, view.h).filter((l) => l.y > 30)],
      view,
    );
  assert.equal(page.fresh, false);
  const at = page.lines.findIndex((l) => l.text.startsWith("1."));
  assert.ok(page.lines.slice(at).every((l) => l.n !== bar.n));
});
test("options on the next screen join the question that was cut off", () => {
  const a = [
    L("7. Which gas do plants absorb", 180),
    L("during photosynthesis?", 210),
    L("Next", 240, 400),
  ];
  const b = [
    L("A) Oxygen", 40),
    L("B) Carbon dioxide", 80),
    L("C) Nitrogen", 120),
  ];
  const bar = L("Practice quiz", 5);
  let page = null;
  for (const lines of [a, b, b]) page = c.stitch(page, [bar, ...lines], view);
  assert.equal(page.fresh, false);
  assert.deepEqual(
    c.segment(page.lines, { ...view, h: page.bottom }).questions[0].bare,
    ["Oxygen", "Carbon dioxide", "Nitrogen"],
  );
});
test("a different question with the same options starts a new page", () => {
  const card = (q) => [L(q, 40), L("A) True", 100), L("B) False", 140)];
  const page = c.stitch(
    c.stitch(null, card("1. Is the Sun a star that shines?"), view),
    card("2. Can a whale breathe under water?"),
    view,
  );
  assert.ok(!page.lines.some((l) => /Sun/.test(l.text)));
});
test("earlier text is only added for questions that need it", () => {
  const passage = c.stitch(
    null,
    [L("Maya sold 14 pots on Monday and 9 on Tuesday.", 100)],
    size,
  );
  const ask = (t) =>
    c.segment([L(t, 100), L("A) 5", 130), L("B) 23", 160)], size).questions;
  const history = [passage.lines[0].text];
  const back = ask("1. According to the passage, how many pots were sold?");
  assert.match(
    c.contextFor(back, { lines: back[0].stem }, history),
    /Maya sold 14/,
  );
  const alone = ask("1. What is the smallest odd prime?");
  assert.equal(c.contextFor(alone, { lines: alone[0].stem }, history), "");
  assert.equal(
    c.answered(c.fastSolved("1 B", back))[0],
    "According to the passage, how many pots were sold? => 23",
  );
});

test("misread question numbers and garbled options are repaired", () => {
  const word = (t, y) =>
    t.split(" ").map((w, i) => ({ x: 50 + i * 60, y, w: 50, h: 18, t: w }));
  const read = c.toLines([
    word("IO. Which layer does TCP belong", 100),
    word("II. Kings of Rome", 200),
    word("I am 10. Why?", 300),
  ]);
  assert.deepEqual(
    read.map((l) => l.text),
    ["10. Which layer does TCP belong", "II. Kings of Rome", "I am 10. Why?"],
  );
  const merged = c.mergeLines(
    [L("A) Stack", 100), L("B) QI-.lel-.le", 140)],
    [L("A) Stack", 125, 62), L("B) Queue", 175, 62)],
    1.25,
  );
  assert.deepEqual(
    merged.map((l) => l.text),
    ["A) Stack", "B) Queue"],
  );
  assert.ok(!c.garbled("A well-known e.g. 3.5 x-ray, i.e. this"));
});

test("a fast scroll joins on one long shared line and drops a cut-off one", () => {
  const a = [
    L("1. Asha buys 3 notebooks at 40 rupees", 60),
    L("each and pays with a 200 rupee note.", 110),
    L("She keeps the bill in her bag.", 160),
  ];
  const b = [
    L("I I", 27),
    L("lu ICap.", 27, 120),
    L("She keeps the bill in her bag.", 70),
    L("How much change does she get?", 120),
    L("A) 60", 170),
    L("B) 80", 220),
  ];
  const page = c.stitch(c.stitch(null, a, view), b, view);
  assert.equal(page.fresh, false);
  assert.deepEqual(
    page.lines.map((l) => l.text),
    [...a, ...b.slice(3)].map((l) => l.text),
  );
});

// ── flash sums ──
const { grayReader } = require("../electron/services/lens/phone.cjs");
const { look, repeats, countdownLength, tidy, flashReader } = require("../electron/services/lens/flash.cjs");
const { isOne, digitReader } = require("../electron/services/lens/digits.cjs");
// Seven-segment digits, 48 by 80, one after another around the middle.
const SEGMENTS = { 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg" };
const BARS = { a: [0, 0, 48, 12], d: [0, 68, 48, 12], g: [0, 34, 48, 12], f: [0, 0, 12, 46], b: [36, 0, 12, 46], e: [0, 34, 12, 46], c: [36, 34, 12, 46] };
function grayScreen(text = "", { keypad = false, background = 23 } = {}) {
  const w = 540, h = 1188, data = Buffer.alloc(w * h, background);
  const box = (x, y, bw, bh, v) => { for (let j = y; j < y + bh; j++) data.fill(v, j * w + x, j * w + x + bw); };
  const ink = background < 128 ? 240 : 15;
  let x = Math.round((w - text.length * 60 + 12) / 2);
  for (const c of text) {
    if (c === "-") box(x + 8, 636, 32, 8, ink);
    else for (const s of SEGMENTS[c]) { const [a, b, bw, bh] = BARS[s]; box(x + a, 600 + b, bw, bh, ink); }
    x += 60;
  }
  if (keypad) for (let i = 0; i < 12; i++) box(20 + (i % 3) * 175, 820 + Math.floor(i / 3) * 80, 150, 60, ink);
  return { data, w, h };
}
// Each number is read when it appears and once more at the end.
const answers = (values) => ({ read: async () => String(values.shift()) });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test("a gray frame is a number, an empty screen, or some other page", () => {
  for (const background of [23, 245]) {
    assert.equal(look(grayScreen("", { background })).kind, "blank");
    assert.equal(look(grayScreen("8", { background })).kind, "number");
    assert.equal(look(grayScreen("8", { background, keypad: true })).kind, "other");
  }
  const minus = look(grayScreen("-46"));
  assert.deepEqual([minus.kind, minus.sign, minus.glyphs.length], ["number", -1, 2]);
});
test("a number as wide as the screen is still read", () => {
  const minus = look(grayScreen("-98844204"));
  assert.deepEqual([minus.kind, minus.sign, minus.glyphs?.length], ["number", -1, 8]);
});
test("flashed numbers are added up once the answer screen appears", async () => {
  const totals = [];
  const flash = flashReader({ digits: answers([8, 25, 25, 4, 8, 25, 25, 4]), onTotal: (r) => totals.push(r) });
  flash.push(grayScreen("", { keypad: true }), 0);
  [["8", 100], ["8", 130], ["", 260], ["25", 300], ["", 460], ["25", 500], ["", 660], ["-4", 700], ["", 860]].forEach(([t, ms]) => flash.push(grayScreen(t), ms));
  assert.equal(totals.length, 0);
  flash.push(grayScreen("", { keypad: true }), 900);
  await settle();
  assert.equal(totals.length, 1);
  assert.equal(totals[0].value, 54);
  assert.equal(totals[0].count, 4);
  flash.push(grayScreen("", { keypad: true }), 950);
  await settle();
  assert.equal(totals.length, 1);
});
test("a sum joined half-way or with an unread number gives no total", async () => {
  const totals = [];
  const late = flashReader({ digits: answers([1, 2]), onTotal: (r) => totals.push(r) });
  late.push(grayScreen("5"), 0);
  late.push(grayScreen("6"), 200);
  late.push(grayScreen("", { keypad: true }), 400);
  await settle();
  assert.equal(totals.length, 0);
  const unread = flashReader({ digits: { read: async () => null }, onTotal: (r) => totals.push(r) });
  unread.push(grayScreen("", { keypad: true }), 0);
  unread.push(grayScreen("5"), 100);
  unread.push(grayScreen("6"), 300);
  unread.push(grayScreen("", { keypad: true }), 500);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(totals.length, 1);
  assert.equal(totals[0].value, null);
});
test("a number shown twice as long counts twice, and a start countdown is dropped", () => {
  assert.deepEqual(repeats([200, 395, 205, 190]), [1, 2, 1, 1]);
  assert.deepEqual(repeats([200, 260, 205, 190]), [1, 1, 1, 1]);
  const sized = (...h) => h.map((height) => ({ height }));
  assert.equal(countdownLength(sized(80, 80, 80, 140, 140), [3, 2, 1, 7, 4]), 3);
  assert.equal(countdownLength(sized(80, 80, 80, 80, 80), [3, 2, 1, 7, 4]), 0);
  assert.equal(countdownLength(sized(80, 80, 80, 140), [3, 5, 1, 7]), 0);
});
test("a lone 1 is known by its stem, which a narrow 0 is not", () => {
  const ink = (rects) => (x, y) => rects.some(([a, b, w, h]) => x >= a && x < a + w && y >= b && y < b + h);
  const box = { x: 0, y: 0, w: 40, h: 80 };
  assert.equal(isOne(ink([[24, 0, 16, 80], [0, 8, 24, 12]]), box), true);
  assert.equal(isOne(ink([[0, 0, 12, 80], [28, 0, 12, 80], [0, 0, 40, 10], [0, 70, 40, 10]]), box), false);
  assert.equal(isOne(ink([[24, 0, 12, 80], [0, 45, 40, 10]]), box), false);
});
test("a digit shape is sent to OCR once, and disagreeing reads are refused", async () => {
  let calls = 0;
  const words = (a, b) => [[{ t: a, y: 14 }], [{ t: b, y: 88 }]];
  const reader = digitReader(async () => { calls++; return words("88888888", "88888888"); });
  const card = look(grayScreen("8"));
  assert.equal(reader.known(card), null);
  assert.equal(await reader.read(card), "8");
  assert.equal(await reader.read(look(grayScreen("8"))), "8");
  assert.equal(reader.known(card), "8");
  assert.equal(calls, 1);
  assert.equal(reader.known(look(grayScreen("6"))), null);
  assert.equal(await digitReader(async () => words("33333333", "88888888")).read(card), null);
  assert.equal(await digitReader(async () => words("oooooooo", "00000000")).read(look(grayScreen("0"))), "0");
});
test("no gray frame is skipped, however the pipe splits them", () => {
  const seen = [];
  const read = grayReader((f) => seen.push([f.w, f.h, ...f.data]));
  const one = Buffer.concat([Buffer.from("P5\n2 1\n255\n"), Buffer.from([10, 80])]);
  for (const byte of one) read(Buffer.from([byte]));
  read(Buffer.concat([one, one]));
  assert.deepEqual(seen, Array(3).fill([2, 1, 10, 80]));
  assert.throws(() => grayReader(() => {})(Buffer.alloc(64, 65)), /Invalid gray/);
});

const shownRound = (values, step = 600, blank = true) => values.map((value, i) => ({ at: i * step, shown: blank ? step - 60 : step, value, blank: i === 0 || blank, height: 80 }));
const sumOf = ({ list, times }) => list.reduce((n, x, i) => n + x.value * times[i], 0);
test("video blur between frames never adds a number", () => {
  const round = shownRound([41250, 77318, 90461, 12345, 66102], 600, false);
  // The third number is seen twice, first blurred and then sharp.
  round.splice(2, 1, { ...round[2], shown: 100 }, { ...round[2], at: round[2].at + 100, shown: 500 });
  assert.equal(sumOf(tidy(round)), 41250 + 77318 + 90461 + 12345 + 66102);
  // One changing into the next reads as something else for a frame.
  const mixed = shownRound([41250, 77318, 90461, 12345, 66102], 600, false);
  mixed[1].shown = 570;
  mixed.splice(2, 0, { at: 1170, shown: 30, value: 98468, blank: false, height: 80 });
  assert.equal(sumOf(tidy(mixed)), 41250 + 77318 + 90461 + 12345 + 66102);
  assert.equal(tidy(mixed).late, -1);
});
test("a long number that stays on is a stutter, and a gap in the rhythm is reported", () => {
  const round = shownRound([41250, 77318, 90461, 12345, 66102], 600, false);
  round[0].shown = 1300;
  assert.deepEqual(tidy(round).times, [1, 1, 1, 1, 1]);
  const missed = shownRound([41250, 77318, 90461, 12345, 66102]).map((x, i) => (i > 2 ? { ...x, at: x.at + 600 } : x));
  assert.equal(tidy(missed).late, 3);
});
test("a popup does not split a round, and every round starts from zero", async () => {
  const totals = [];
  const flash = flashReader({ digits: { read: async (c) => (c.glyphs.length === 1 ? "8" : "25") }, onTotal: (r) => totals.push(r) });
  const page = () => grayScreen("", { keypad: true });
  let ms = 0;
  const play = (texts, cover = -1) => texts.forEach((t, i) => {
    flash.push(grayScreen(t), (ms += 100));
    if (i === cover) { flash.push(page(), (ms += 100)); flash.push(grayScreen(), (ms += 100)); }
    else flash.push(grayScreen(), (ms += 400));
  });
  flash.push(page(), 0);
  play(["8", "25", "8", "25", "8", "25"], 3);
  flash.push(page(), (ms += 100));
  await settle();
  assert.equal(totals.at(-1).value, 99);
  for (const texts of [["8", "8", "25"], ["25", "25"]]) {
    ms += 4000;
    play(texts);
    flash.push(page(), (ms += 100));
    await settle();
  }
  assert.deepEqual(totals.slice(-2).map((r) => r.value), [41, 50]);
});

test("a digit reaching over the next one, and a wide 4, stay whole digits", () => {
  const { data, w, h } = grayScreen(), box = (x, y, bw, bh) => { for (let j = y; j < y + bh; j++) data.fill(240, j * w + x, j * w + x + bw); };
  // 7 with a long arm over an L-shaped neighbour: no empty column between them.
  box(210, 600, 70, 12); box(226, 600, 14, 80);
  box(262, 620, 12, 40); box(262, 652, 72, 12); box(310, 620, 12, 60); box(300, 600, 22, 32); box(262, 620, 60, 8);
  const seen = look({ data, w, h });
  assert.equal(seen.kind, "number");
  assert.equal(seen.glyphs.length, 2);
  // Nine tenths as wide as tall, like the 4 of the maths app.
  const wide = grayScreen();
  for (let j = 600; j < 680; j++) wide.data.fill(240, j * w + 280, j * w + 294);
  for (let j = 650; j < 662; j++) wide.data.fill(240, j * w + 234, j * w + 308);
  assert.equal(look(wide).glyphs.length, 1);
});

const arithmetic = require("../electron/services/lens/arithmetic.cjs");
test("sums use the usual order, and only whole or short decimal results are shown", () => {
  const rows = (...ops) => ops.map((op) => ({ op, glyphs: [0, 0] }));
  assert.equal(arithmetic.total(rows("+", "+", "*"), "100203"), 16);
  assert.equal(arithmetic.total(rows("+", "/"), "0702"), 3.5);
  assert.equal(arithmetic.total(rows("-", "+"), "1004"), -6);
  assert.equal(arithmetic.total(rows("+", "/"), "0700"), null);
  const mark = (text) => ({ numeric: true, kind: "text", confidence: 1, text, y: 500, h: 20 });
  assert.equal(require("../electron/services/lens/markers.cjs").rows([mark("3.5")], { w: 100, h: 1000 }), "p_n_510_3.5");
  assert.equal(require("../electron/services/lens/markers.cjs").rows([{ ...mark("73"), confidence: 0.5 }], { w: 100, h: 1000 }), "p");
});
test("one-line questions are read with every sign", () => {
  const label = { x: 190, y: 700, w: 160, h: 14 };
  const ask = (sign) => {
    const f = grayScreen("8 6".replace(" ", "")), { data, w, h } = grayScreen();
    // Two digits with room for a sign between them.
    for (let y = 600; y < 680; y++) {
      f.data.copy(data, y * w + 150, y * w + 216, y * w + 266);
      f.data.copy(data, y * w + 330, y * w + 276, y * w + 326);
    }
    const dot = (x, y, bw, bh) => { for (let j = y; j < y + bh; j++) data.fill(240, j * w + x, j * w + x + bw); };
    if (sign === "-") dot(248, 636, 34, 8);
    if (sign === "+") { dot(246, 636, 38, 8); dot(261, 621, 8, 38); }
    if (sign === "/") { dot(246, 636, 38, 8); dot(260, 618, 10, 10); dot(260, 652, 10, 10); }
    if (sign === "*") for (let i = 0; i < 34; i++) { dot(246 + i, 623 + i, 7, 3); dot(279 - i, 623 + i, 7, 3); }
    return arithmetic.extract((x, y) => data[y * w + x], { w, h }, label);
  };
  for (const sign of "+-*/") {
    const card = ask(sign);
    assert.deepEqual(card?.rows.map((r) => [r.op, r.glyphs.length]), [["+", 1], [sign, 1]], sign);
  }
  assert.equal(ask("")?.rows, undefined);
});
