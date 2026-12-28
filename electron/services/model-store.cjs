// The models Ollama keeps on this PC: what is there, taking one away, and moving them all to
// another folder. A move copies first, checks the copy with Ollama itself, and only then
// removes the old files, so stopping halfway never loses a model.
const fs=require('node:fs'),path=require('node:path');
const fsp=fs.promises;
const {execFile}=require('node:child_process');
const ollama=require('./ollama.cjs');
const own=require('./ollama-own.cjs');

const PARTS=['blobs','manifests'];
const folder=names=>own.folder(names);
/** GB free on the drive of a folder that may not exist yet. */
function free(at=folder()){
  while(!fs.existsSync(at)&&path.dirname(at)!==at)at=path.dirname(at);
  try{const s=fs.statfsSync(at);return Math.floor(s.bavail*s.bsize/1e9);}catch{return null;}
}
const local=()=>/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::|\/|$)/i.test(ollama.address());
async function call(route,body,method='POST'){
  const res=await fetch(ollama.address()+route,{method,signal:AbortSignal.timeout(15000),...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
  if(!res.ok){let why='';try{why=(await res.json()).error;}catch{/* no reason given */}throw Error(why||'Ollama answered '+res.status+'.');}
  const text=await res.text();
  try{return JSON.parse(text);}catch{return {};}
}
/** Every model on this PC, largest first, with whether it is in memory now. Cloud ones take no room. */
async function list(){
  const [tags,ps]=await Promise.all([call('/api/tags',null,'GET'),call('/api/ps',null,'GET').catch(()=>({}))]);
  const awake=new Set((ps.models||[]).map(m=>m.name));
  return (tags.models||[]).map(m=>({name:m.name,gb:Math.round(m.size/1e8)/10,cloud:/cloud/i.test(m.name),awake:awake.has(m.name)})).sort((a,b)=>b.gb-a.gb);
}
const version=()=>call('/api/version',null,'GET').then(v=>v.version||'',()=>'');
async function remove(name){
  if(!(await list()).some(m=>m.name===name))throw Error('That model is not here any more.');
  await call('/api/delete',{model:name},'DELETE');
}
/** Frees the graphics card without closing Ollama. */
const rest=name=>call('/api/generate',{model:name,keep_alive:0});

const run=(file,args,timeout=20000)=>new Promise(done=>execFile(file,args,{windowsHide:true,timeout},(error,out)=>done({ok:!error,code:error?.code,out:String(out||'')})));
async function halt(){
  if(!local())throw Error('Ollama runs on another computer, so it is stopped there.');
  if(process.platform==='win32')for(const exe of ['ollama app.exe','ollama.exe'])await run('taskkill',['/F','/T','/IM',exe]);
  else await run('pkill',['-x','ollama']);
  for(let i=0;i<20&&await ollama.ping(400);i++)await new Promise(r=>setTimeout(r,250));
  if(await ollama.ping(400))throw Error('Ollama did not stop.');
}

/** Files of the store with their sizes, without downloads that never finished. */
async function files(root){
  const out=[];
  async function walk(rel){
    let rows;try{rows=await fsp.readdir(path.join(root,rel),{withFileTypes:true});}catch(e){if(e.code==='ENOENT')return;throw e;}
    for(const f of rows){
      const at=path.join(rel,f.name);
      if(f.isDirectory())await walk(at);
      else if(f.isFile()&&!/-partial/.test(f.name))out.push({at,size:(await fsp.stat(path.join(root,at))).size});
    }
  }
  for(const p of PARTS)await walk(p);
  return out;
}
/** Where a picked folder really puts the models: itself when empty or already a store, else a folder of its own inside. */
function target(picked){
  const at=path.resolve(picked);
  let names=[];try{names=fs.readdirSync(at);}catch{/* made below */}
  return !names.length||names.every(n=>PARTS.includes(n))?at:path.join(at,'OllamaModels');
}
const inside=(a,b)=>{const r=path.relative(a,b);return !r||!r.startsWith('..')&&!path.isAbsolute(r);};
/** Copies the store. Returns what was copied, so it can be checked or taken back. */
async function copy(from,to,{signal,seen=()=>{}}={}){
  if(inside(from,to)||inside(to,from))throw Error('Pick a folder outside the current one.');
  const rows=await files(from),total=rows.reduce((n,f)=>n+f.size,0),made=[];
  const there=async f=>{try{return (await fsp.stat(path.join(to,f.at))).size===f.size;}catch{return false;}};
  const room=free(to);
  if(room!=null&&room<total/1e9+1)throw Error(`The models need ${Math.ceil(total/1e9+1)} GB and that drive has ${room} GB free.`);
  let done=0;
  try{
    for(const f of rows){
      signal?.throwIfAborted();
      if(!await there(f)){
        const out=path.join(to,f.at);
        await fsp.mkdir(path.dirname(out),{recursive:true});made.push(out);
        const base=done,input=fs.createReadStream(path.join(from,f.at),{highWaterMark:4<<20});
        let part=0;input.on('data',c=>{part+=c.length;seen({done:base+part,total});});
        await require('node:stream/promises').pipeline(input,fs.createWriteStream(out),{signal});
        if(!await there(f))throw Error('A file was not copied whole: '+path.basename(f.at));
      }
      done+=f.size;seen({done,total});
    }
  }catch(e){await drop(made,to);throw e;}
  return {rows,made};
}
/** Removes exactly these files, then the folders they leave empty. */
async function drop(paths,root){
  for(const p of paths)await fsp.rm(p,{force:true}).catch(()=>{});
  for(const p of PARTS)await prune(path.join(root,p));
}
async function prune(dir){
  let rows;try{rows=await fsp.readdir(dir,{withFileTypes:true});}catch{return;}
  for(const f of rows)if(f.isDirectory())await prune(path.join(dir,f.name));
  await fsp.rmdir(dir).catch(()=>{/* still holds something of someone else's */});
}
/** Tells Windows, Ollama's own window and the Ollama that Adret starts, where the models are. Ollama must be closed. */
async function remember(at){
  own.save(at);
  if(process.platform==='win32'){const r=await run('setx',['OLLAMA_MODELS',at]);if(!r.ok)throw Error('Windows did not save the new folder.');}
  process.env.OLLAMA_MODELS=at;
}
/** Which settings name another folder than the one in use: that is where Ollama looks after a restart. */
async function astray(at){
  let env=process.env.OLLAMA_MODELS;
  // A program keeps the value from when it was opened; Windows has the one of now.
  if(process.platform==='win32')env=/OLLAMA_MODELS\s+REG_(?:EXPAND_)?SZ\s+(.+)/.exec((await run('reg.exe',['query','HKCU\\Environment','/v','OLLAMA_MODELS'],5000)).out)?.[1].trim();
  return own.distinct([own.saved(),env]).filter(p=>!own.same(p,at));
}
/** Makes both settings name the folder that is in use. */
async function settle(steps=parts){
  const names=await steps.names(),at=steps.folder(names.split(',').filter(Boolean));
  await steps.halt();await steps.remember(at);
  const up=await steps.start();
  if(!up.ok)throw Error(up.error||'Ollama did not start.');
  return at;
}
/** Other folders with models in them that this Ollama does not read. */
async function spare(at,among=own.distinct([...own.places(),...own.earlier()])){
  const out=[],have=own.held(at);
  for(const p of among){
    if(own.same(p,at)||inside(at,p)||inside(p,at))continue;
    let bytes=0;try{bytes=(await files(p)).reduce((n,f)=>n+f.size,0);}catch{continue;}
    if(bytes>1e6)out.push({at:p,gb:Math.round(bytes/1e8)/10,only:own.held(p).filter(n=>!have.includes(n))});
  }
  return out;
}
/** Deletes the models of a spare folder and nothing else in it. */
async function clear(picked,at,among){
  const row=(await spare(at,among)).find(p=>p.at===picked);
  if(!row)throw Error('Ollama uses that folder now, or it is empty already.');
  await drop((await files(picked)).map(f=>path.join(picked,f.at)),picked);
}
// `folder` is one of the steps, so a test has to name the folder it moves and can never reach the real one.
const parts={folder,halt,remember,start:()=>ollama.ensureRunning({timeoutMs:40000,now:true}),names:async()=>(await list()).map(m=>m.name).sort().join()};
/** Moves every model to `picked`. `steps` is only replaced by tests. */
async function move(picked,{signal,seen,step=()=>{}}={},steps=parts){
  if(!local())throw Error('Ollama runs on another computer, so its models are moved there.');
  const before=await steps.names(),had=process.env.OLLAMA_MODELS;
  const from=steps.folder(before.split(',').filter(Boolean)),to=target(picked);
  step('move');
  const {rows,made}=await copy(from,to,{signal,seen});
  step('switch');
  try{
    await steps.halt();await steps.remember(to);
    const up=await steps.start();
    if(!up.ok)throw Error(up.error||'Ollama did not start.');
    if(await steps.names()!==before)throw Error('Ollama did not find every model in the new folder.');
  }catch(e){
    // Back to how it was: the old files were never touched.
    await steps.halt().catch(()=>{});
    await steps.remember(from).catch(()=>{});
    if(!had)process.env.OLLAMA_MODELS=from;
    await steps.start().catch(()=>{});
    await drop(made,to);
    throw Error(e.message+' Your models are still in the old folder.');
  }
  await drop(rows.map(f=>path.join(from,f.at)),from);
  return to;
}
/** Windows' own installer updates or removes the program. Models are left alone. */
async function program(what){
  if(what==='remove')await halt().catch(()=>{});
  const r=await run('winget',[what==='remove'?'uninstall':'upgrade','--id','Ollama.Ollama','--exact','--silent','--accept-source-agreements','--disable-interactivity',...(what==='remove'?[]:['--accept-package-agreements'])],600000);
  const same=(r.code>>>0)===0x8A15002B;
  if(!r.ok&&!same)throw Error(what==='remove'?'Windows could not remove Ollama. Remove it in Settings > Apps.':'Windows could not update Ollama. Get the new version from ollama.com.');
  return same?'You have the newest version.':what==='remove'?'Ollama is removed. The models are still in their folder.':'Ollama is up to date.';
}
module.exports={astray,settle,spare,clear,list,version,remove,rest,halt,move,copy,target,folder,free,program,local};
