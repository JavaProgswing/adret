import test from 'node:test';
import assert from 'node:assert/strict';
import {tokenLines,languageOf} from '../src/lib/tokens.mjs';
const kind=(lines,word)=>lines.flat().find(([,text])=>text.includes(word))?.[0];
test('no letter is lost or added, whatever the file holds',()=>{
  const nasty='const q = /[\'"]/g, a = `x ${b + "<i>"} & y`;\n\n// <script>alert(1)</script>\nreturn <p className="a">don\'t {n}</p>;\n"never closed';
  for(const name of ['a.jsx','a.py','a.kt','a.css','a.html','a.unknown','README.md','a.sql'])
    assert.equal(tokenLines(nasty,name).map(l=>l.map(([,t])=>t).join('')).join('\n'),nasty,name);
});
test('words get the colour of what they are',()=>{
  const js=tokenLines("const go = (x) => run(x, 'text', 12); // note",'a.cjs');
  assert.deepEqual(['const','run',"'text'",'12','// note'].map(w=>kind(js,w)),['k','f','s','n','c']);
  assert.equal(kind(tokenLines('fun go(x: Int) = 1','a.kt'),'Int'),'t');
  assert.equal(kind(tokenLines('const a = `x ${b} y`','a.js'),'b'),'','a value inside a text is code again');
  assert.equal(kind(tokenLines("const q = /['\"]/; const z = 1",'a.js'),'const z'.slice(0,5)),'k','a quote in a pattern does not swallow the rest');
});
test('a file is known by its ending, a fence by its word',()=>{
  assert.deepEqual(['x/a.tsx','python','a.cuh','noidea','.env'].map(n=>!!languageOf(n)),[true,true,true,false,true]);
});
