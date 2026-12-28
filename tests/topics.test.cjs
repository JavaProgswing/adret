const test = require("node:test");
const assert = require("node:assert/strict");
const { aggregate, repoTopics, matchIdeas, mergeTopicBody, topicMarkdown, norm } = require("../electron/services/topics/aggregate.cjs");

const NOW = Date.parse("2026-10-19T12:00:00Z");
const days = (n) => new Date(NOW - n * 86_400_000).toISOString();
const repo = (id, person, extra) => ({
  id, full_name: `${person}/r${id}`, name: `r${id}`, url: `https://github.com/${person}/r${id}`,
  person_id: person === "ana" ? 1 : person === "bo" ? 2 : 3, person_name: person, person_handle: person,
  stars: 1, pushed_at: days(100), topics: "[]", language: null, description: "", ...extra,
});

test("aliases fold spellings together", () => {
  assert.equal(norm("NextJS"), "next.js");
  assert.equal(norm("machine-learning"), "machine learning");
  assert.equal(norm("Hacktoberfest"), null);
});

test("repo topics: GitHub topics + language + keywords in the description", () => {
  const t = repoTopics({ name: "rag-chatbot", description: "A RAG chatbot using LangChain and FastAPI", topics: '["nextjs"]', language: "Python" });
  for (const k of ["next.js", "python", "rag", "chatbot", "llm", "fastapi"]) assert.ok(t.includes(k), k);
});

test("ordinary prose does not create topics", () => {
  const t = repoTopics({ name: "notes", description: "what to do next, go to the node in the graph", topics: "[]" });
  assert.ok(!t.includes("next.js") && !t.includes("node.js") && !t.includes("go"), t.join(","));
});

test("aggregate: people, recent activity, followed first, noise dropped", () => {
  const repos = [
    repo(1, "ana", { topics: '["rag"]', pushed_at: days(3), stars: 40 }),
    repo(2, "bo", { description: "rag over lecture notes", pushed_at: days(10) }),
    repo(3, "ana", { topics: '["rust"]' }),
    repo(4, "cy", { topics: '["solidity"]' }),
  ];
  const out = aggregate(repos, { now: NOW, followed: ["blockchain"] });
  const keys = out.map((t) => t.key);
  assert.equal(keys[0], "blockchain");           // followed, even with one repo
  const rag = out.find((t) => t.key === "rag");
  assert.equal(rag.count, 2);
  assert.equal(rag.peopleCount, 2);
  assert.equal(rag.recent, 2);
  assert.equal(rag.repos[0].full_name, "ana/r1"); // newest push first
  assert.ok(keys.indexOf("rust") > keys.indexOf("rag")); // small network: singles kept, ranked last
});

test("new since last visit", () => {
  const repos = [repo(1, "ana", { topics: '["rag"]', pushed_at: days(1) }), repo(2, "bo", { topics: '["rag"]', pushed_at: days(20) })];
  const rag = aggregate(repos, { now: NOW, seenAt: days(5) }).find((t) => t.key === "rag");
  assert.equal(rag.newCount, 1);
});

test("ideas match peer repos by topic and words", () => {
  const repos = [
    repo(1, "ana", { name: "resume-rag", description: "RAG over PDFs with embeddings", stars: 5 }),
    repo(2, "bo", { name: "todo", description: "simple todo app" }),
  ];
  const [m] = matchIdeas([{ id: 9, title: "Build a RAG assistant for my PDFs" }], repos);
  assert.equal(m.matches.length, 1);
  assert.equal(m.matches[0].full_name, "ana/r1");
});

test("topic note: generated block is replaced, user text kept", () => {
  const topic = aggregate([repo(1, "ana", { topics: '["rag"]' }), repo(2, "bo", { topics: '["rag"]' })], { now: NOW }).find((t) => t.key === "rag");
  const first = mergeTopicBody("", topicMarkdown(topic));
  assert.match(first, /## My notes/);
  assert.match(first, /\[ana\/r1\]\(https:\/\/github.com\/ana\/r1\)/);
  const edited = first.replace("## My notes\n", "## My notes\nTry their chunking idea.\n");
  const again = mergeTopicBody(edited, "NEW BLOCK");
  assert.match(again, /Try their chunking idea\./);
  assert.match(again, /NEW BLOCK/);
  assert.equal(again.split("<!-- adret:topic -->").length - 1, 1);
});
