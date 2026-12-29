// Code checks that need no extra packages: `npm run lint`. Finds names that do not exist, imports and
// variables nothing uses, window calls nobody answers or offers, database calls that lead nowhere, tests left out of `npm test`, and stale phone scenes.
const fs=require('node:fs'),path=require('node:path');
const {parse}=require('@babel/parser'),traverse=require('@babel/traverse').default;
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const files=dir=>fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(f=>f.isDirectory()?files(dir+'/'+f.name):/\.(?:jsx?|mjs|cjs)$/.test(f.name)?[dir+'/'+f.name]:[]);
const names=text=>new Set(text.trim().split(/\s+/));
const EVERY=names('AbortController AbortSignal Blob Buffer Event EventTarget FormData Headers Intl Request Response TextDecoder TextEncoder URL URLSearchParams WebAssembly WebSocket atob btoa clearInterval clearTimeout console crypto fetch performance queueMicrotask setInterval setTimeout structuredClone undefined NaN Infinity globalThis Promise Symbol Map Set WeakMap WeakSet Proxy Reflect Math JSON Date Array Object String Number Boolean BigInt RegExp Error TypeError RangeError SyntaxError Function ArrayBuffer SharedArrayBuffer DataView Uint8Array Uint8ClampedArray Int8Array Uint16Array Int16Array Uint32Array Int32Array Float32Array Float64Array parseInt parseFloat isNaN isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI escape unescape');
const NATIVE=names('alert confirm prompt');
const NODE=names('require module exports __dirname __filename process global setImmediate clearImmediate');
const PAGE=names('window document navigator location localStorage sessionStorage history screen getComputedStyle requestAnimationFrame cancelAnimationFrame requestIdleCallback cancelIdleCallback ResizeObserver IntersectionObserver MutationObserver CustomEvent KeyboardEvent MouseEvent PointerEvent Image Audio AudioContext MediaRecorder MediaStream FileReader File DOMParser XMLSerializer Node Element HTMLElement HTMLInputElement HTMLSelectElement HTMLOptGroupElement SVGElement Path2D OffscreenCanvas ImageData createImageBitmap CSS matchMedia innerWidth innerHeight devicePixelRatio speechSynthesis SpeechSynthesisUtterance Notification addEventListener removeEventListener dispatchEvent open close');

/** What is wrong in one file. */
function lint(file,code=read(file)){
  const out=[],page=file.startsWith('src/')||/preload|electron\/(?:lens|limits)\/|\.jsx$/.test(file),node=!file.startsWith('src/');
  let tree;
  try{tree=parse(code,{sourceType:'unambiguous',allowReturnOutsideFunction:true,errorRecovery:false,plugins:['jsx']});}
  catch(e){return [`${file}:${e.loc?.line||1} ${e.message}`];}
  const say=(at,text)=>out.push(`${file}:${at?.start.line||1} ${text}`);
  traverse(tree,{
    Program(p){
      for(const [name,at] of Object.entries(p.scope.globals))
        if(!EVERY.has(name)&&!(node&&NODE.has(name))&&!(page&&PAGE.has(name)))say(at.loc,NATIVE.has(name)?`use src/lib/ask.js, not ${name}(): it breaks typing in Electron`:`"${name}" does not exist`);
    },
    Scope(p){
      for(const [name,b] of Object.entries(p.scope.bindings)){
        if(b.referenced||name.startsWith('_')||name==='React')continue;
        // A name can be set aside while the rest is kept: const {secret,...safe}=row.
        const aside=b.path.isVariableDeclarator()&&b.path.node.id.type==='ObjectPattern'&&b.path.node.id.properties.some(x=>x.type==='RestElement');
        if(b.kind==='module')say(b.identifier.loc,`import "${name}" is not used`);
        else if(['const','let','hoisted'].includes(b.kind)&&!aside&&!b.path.parentPath?.isExportNamedDeclaration()&&!b.constantViolations.length&&b.path.node.id?.type!=='ArrayPattern')say(b.identifier.loc,`"${name}" is not used`);
      }
    },
  });
  return out;
}
/** Channels the windows call that no one in the app answers. */
function unanswered(code){
  const all=re=>new Set([...code.matchAll(re)].map(m=>m[2]));
  const answered=all(/\bhandle(?:Once)?\(\s*(['"`])([^'"`]+)\1/g);
  // One handler for a list of names: for(const name of ['a','b'])ipcMain.handle(`tidy:${name}`,…).
  for(const [,list,before] of code.matchAll(/\bof \[([^\]]+)\]\)\s*\{?\s*(?:\/\/[^\n]*\s*)?\w*\.?\w*[hH]andle\(\s*`([^`$]+)\$\{/g))
    for(const [,name] of list.matchAll(/['"]([^'"]+)['"]/g))answered.add(before+name);
  return [...all(/\binvoke\(\s*(['"`])([^'"`$]+)\1/g)].filter(c=>!c.endsWith(':')&&!answered.has(c));
}
/** Calls to the database module that it does not offer. Inside a try, such a mistake would never be heard of. */
function unknownCalls(code,offers=read('electron/services/db.cjs')){
  if(!/\bdb\s*=\s*require\(['"][^'"]*\bdb(?:\.cjs)?['"]\)/.test(code))return [];
  const known=new Set(offers.slice(offers.lastIndexOf('module.exports')).match(/[A-Za-z_]\w*/g)),own=['prepare','exec','transaction','pragma'];
  return [...new Set([...code.matchAll(/(?<![\w.])db\.([A-Za-z_]\w*)\(/g)].map(m=>m[1]))].filter(name=>!known.has(name)&&!own.includes(name));
}
/** What the app window offers its pages, without starting Electron. */
function bridge(file='electron/preload.cjs'){
  const Module=require('node:module'),real=Module._load,quiet=()=>{};
  let offered={};
  Module._load=(name,...rest)=>name==='electron'?{contextBridge:{exposeInMainWorld:(_name,api)=>{offered=api;}},ipcRenderer:{on:quiet,invoke:quiet,send:quiet,removeListener:quiet},webUtils:{}}:real(name,...rest);
  try{require(path.join(root,file));}finally{Module._load=real;}
  return offered;
}
/** Calls a page makes that the bridge does not have. With `?.` such a call is silent: the page never hears of anything. */
function deadCalls(code,api){
  const dead=new Set();
  for(const [call] of code.matchAll(/(?<![\w./])api(?:\??\.[A-Za-z_$][\w$]*)+/g)){
    let at=api;const steps=call.replaceAll('?','').split('.').slice(1);
    for(const step of steps){if(typeof at==='function')break;at=at?.[step];}
    if(at===undefined)dead.add('api.'+steps.join('.'));
  }
  return [...dead];
}
function untested(){
  const script=require('../package.json').scripts.test;
  return files('tests').filter(f=>/\.test\.[cm]js$/.test(f)&&!script.includes(f));
}
function check(){
  const code=['electron','src','tools','plugins'].flatMap(files),api=bridge();
  return [
    ...code.flatMap(f=>lint(f)),
    ...unanswered(files('electron').map(f=>read(f)).join('\n')).map(c=>`electron/preload.cjs: nothing answers "${c}"`),
    ...files('electron').filter(f=>!f.endsWith('/db.cjs')).flatMap(f=>unknownCalls(read(f)).map(name=>`${f}: db.cjs has no "${name}"`)),
    ...files('src').flatMap(f=>deadCalls(read(f),api).map(name=>`${f}: electron/preload.cjs has no "${name}"`)),
    ...untested().map(f=>`${f}: add it to "test" in package.json`),
  ];
}
module.exports={lint,unanswered,unknownCalls,deadCalls,bridge};
if(require.main===module){
  const wrong=check();
  wrong.forEach(w=>console.log('✖ '+w));
  console.log(wrong.length?`${wrong.length} to fix.`:'No problems found.');
  process.exitCode=wrong.length?1:0;
}
