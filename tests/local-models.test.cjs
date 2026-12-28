const test=require('node:test'),assert=require('node:assert/strict');
const {pick,sees,aboutCode}=require('../electron/services/local-models.cjs');
const all=['nomic-embed-text:latest','llama3.1:8b','qwen2.5-coder:7b','qwen2.5vl:3b','qwen3.5:4b','qwen3:0.6b','qwen3:4b','qwen3:4b-instruct-2507-q4_K_M','gpt-oss:120b-cloud'];
test('each job gets the model that did best at it',()=>{
  assert.equal(pick(all),'qwen3:4b-instruct-2507-q4_K_M');
  assert.equal(pick(all,'code'),'qwen2.5-coder:7b');
  assert.equal(pick(all,'picture'),'qwen3.5:4b');
});
test('a missing model falls back, and cloud, search and picture models never answer a chat',()=>{
  assert.equal(pick(['llama3.1:8b','qwen3:4b'],'code'),'qwen3:4b');
  assert.equal(pick(['nomic-embed-text:latest','gpt-oss:120b-cloud','qwen2.5vl:3b']),null);
  assert.equal(pick(['qwen3:4b'],'picture'),null);
  assert.equal(pick([]),null);
  assert.ok(sees('qwen3.5:4b'));assert.ok(sees('llava:7b'));assert.ok(!sees('qwen3:4b'));assert.ok(!sees('gemma3:1b'));
});
test('code requests are told from talk about courses and plans',()=>{
  for(const s of ['write a function to reverse a list','implement dijkstra algorithm in c++','fix this code\n```js\nlet a=\n```','debug my python script','solution for two sum in java'])assert.ok(aboutCode(s),s);
  for(const s of ['what is due today','when is my compiler design test','plan leetcode practice for the week','explain recursion','write an email to my professor','how do i solve this recurrence'])assert.ok(!aboutCode(s),s);
});
