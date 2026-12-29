const test=require('node:test'),assert=require('node:assert/strict');
const {safe,open,keepHome}=require('../electron/services/links.cjs');

test('web, mail and Windows settings links may leave the app, programs and files may not',()=>{
  for(const ok of ['https://example.org/a?b=1','http://localhost:3000','mailto:a@example.org','ms-settings:bluetooth'])assert.equal(safe(ok),ok);
  for(const no of ['file:///C:/Windows/System32/calc.exe','javascript:alert(1)','ms-msdt:/id x','search-ms:query=a','C:\\a.exe','//host/share','',null,'data:text/html,a'])assert.equal(safe(no),'');
});
test('a refused link says so and never reaches Windows',async()=>{
  const went=[];const shell={openExternal:async u=>went.push(u)};
  await open('https://example.org',shell);
  await assert.rejects(open('file:///C:/a.exe',shell),/can't be opened/);
  assert.deepEqual(went,['https://example.org']);
});
test('a window stays on its own page and sends web links to the browser',()=>{
  const heard={},went=[];let popup;
  keepHome({getURL:()=>'file:///app/dist/index.html#today',on:(n,f)=>{heard[n]=f;},setWindowOpenHandler:f=>{popup=f;}},u=>went.push(u));
  const move=url=>{let stopped=false;heard['will-navigate']({url,preventDefault:()=>{stopped=true;}},url);return stopped;};
  assert.equal(move('file:///app/dist/index.html'),false,'a reload is fine');
  assert.equal(move('https://example.org/'),true);
  assert.equal(move('file:///C:/dropped.html'),true);
  assert.deepEqual(popup({url:'https://example.org/b'}),{action:'deny'});
  assert.deepEqual(popup({url:'about:blank'}),{action:'deny'});
  assert.deepEqual(went,['https://example.org/','https://example.org/b']);
});
