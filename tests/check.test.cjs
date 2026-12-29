const test=require('node:test'),assert=require('node:assert/strict');
const {lint,unanswered,unknownCalls,deadCalls,bridge}=require('../tools/check.cjs');
const said=(file,code)=>lint(file,code).map(x=>x.replace(/^\S+ /,''));
test('names that do not exist are found, known ones are not',()=>{
  assert.deepEqual(said('src/a.jsx','export const A=()=><b onClick={()=>api.go(window.name)}/>;'),['"api" does not exist']);
  assert.deepEqual(said('electron/a.cjs','module.exports=require("x");'),[]);
  assert.deepEqual(said('electron/a.cjs','window.close();'),['"window" does not exist']);
});
test('unused imports and variables are found, set-aside ones are not',()=>{
  assert.deepEqual(said('src/a.js','import a,{b} from "x";export default b;'),['import "a" is not used']);
  assert.deepEqual(said('src/a.js','const old=1;export const f=row=>{const {secret,...safe}=row;return safe;};'),['"old" is not used']);
  assert.match(said('src/a.js','const x=;')[0],/Unexpected token/);
});
test('Windows question boxes are refused',()=>{
  assert.match(said('src/a.js','export const f=()=>confirm("x");')[0],/ask\.js/);
});
test('calls without a handler are found',()=>{
  assert.deepEqual(unanswered('invoke("c");ipcMain.handle("c",f)'),[]);
  assert.deepEqual(unanswered('invoke("d")'),['d']);
  assert.deepEqual(unanswered('invoke("x:a");invoke("x:c");for(const name of ["a","b"])ipcMain.handle(`x:${name}`,f)'),['x:c']);
  assert.deepEqual(unanswered('ipcRenderer.invoke("a");ipcRenderer.invoke("b",1);ipcMain.handle("a",f)'),['b']);
});
test('a database call that leads nowhere is found',()=>{
  const offers='function a(){}\nmodule.exports={a,b:c};',head="const db=require('./db.cjs');";
  assert.deepEqual(unknownCalls(head+'db.a();db.prepare("x");other.db.z();try{db.old(1);}catch{}',offers),['old']);
  assert.deepEqual(unknownCalls('const db=new Database();db.old();',offers),[]);
});
test('a page call the window does not offer is found, however it is written',()=>{
  const api={timer:{start(){},notes:{add(){}}}};
  assert.deepEqual(deadCalls('import api from "../lib/api.js";api.timer.start();api.timer?.notes.add?.();api.timer.start().then(f)',api),[]);
  assert.deepEqual(deadCalls('api.timer.stop();api.timer.onUpdate?.(f);api.zen?.start?.()',api),['api.timer.stop','api.timer.onUpdate','api.zen.start']);
});
test('check-ins reach the page, and closing one is an answer',()=>{
  const {accountability}=bridge();
  for(const name of ['answer','onPrompt','onChanged'])assert.equal(typeof accountability[name],'function',name);
});
