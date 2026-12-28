// Sets up the local AI: looks at this PC, says which models suit it, and on the user's click
// installs Ollama and downloads them. Nothing is installed or downloaded by itself.
const os=require('node:os');
const {execFile,spawn}=require('node:child_process');
const ollama=require('./ollama.cjs');
const models=require('./local-models.cjs');
const store=require('./model-store.cjs');
const DOWNLOAD='https://ollama.com/download';

const run=(file,args,timeout=8000)=>new Promise(resolve=>execFile(file,args,{windowsHide:true,timeout,maxBuffer:4e6},(e,out)=>resolve(e?'':String(out))));

/** "NVIDIA GeForce RTX 3050 6GB Laptop GPU, 6144" → name and GB. The largest card wins. */
function readNvidia(text){
  return String(text||'').split(/\r?\n/).map(l=>/^(.+?),\s*(\d+)/.exec(l.trim())).filter(Boolean)
    .map(([,name,mib])=>({name:name.trim(),vram:Math.round(+mib/1024*10)/10})).sort((a,b)=>b.vram-a.vram)[0]||null;
}
/** Windows keeps every display adapter's name and memory here, AMD and Intel cards included. */
function readRegistry(text){
  const cards=[];
  for(const block of String(text||'').split(/\r?\n(?=HKEY_)/)){
    const size=/HardwareInformation\.qwMemorySize\s+REG_QWORD\s+0x([0-9a-f]+)/i.exec(block),name=/DriverDesc\s+REG_SZ\s+(.+)/i.exec(block);
    if(size)cards.push({name:name?.[1].trim()||'Graphics card',vram:Math.round(parseInt(size[1],16)/2**30*10)/10});
  }
  return cards.sort((a,b)=>b.vram-a.vram)[0]||null;
}
let known=null;
function hardware(){
  known??=(async()=>{
    let gpu=readNvidia(await run('nvidia-smi',['--query-gpu=name,memory.total','--format=csv,noheader,nounits']));
    if(!gpu&&process.platform==='win32')
      gpu=readRegistry(await run('reg.exe',['query','HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}','/s']));
    const ram=Math.round(os.totalmem()/2**30);
    const hw={gpu:gpu?.name||null,vram:gpu?.vram||0,ram,room:models.roomFor({vram:gpu?.vram,ram})};
    models.learn({room:hw.room});
    return hw;
  })();
  return known;
}
const has=(installed,name)=>installed.some(n=>n.toLowerCase()===name||n.toLowerCase().startsWith(name+'-')||n.toLowerCase().startsWith(name+':'));
/** What suits the PC beside what is there already. */
function review(hw,installed){
  const rows=models.plan(hw.room).map(row=>{
    const now=models.pick(installed,row.task);
    // An installed model of the right kind is good enough; only the better one is offered.
    return {...row,have:has(installed,row.name),using:now||null};
  });
  return [...rows,{task:'search',name:'nomic-embed-text',gb:.3,have:has(installed,'nomic-embed-text'),using:null}];
}
/** Every installed model with the jobs Adret gives it. */
function used(rows){
  const names=rows.map(m=>m.name),jobs=Object.keys(models.LADDER).map(task=>[task,models.pick(names,task)]);
  jobs.push(['search',names.find(n=>/^nomic-embed-text/.test(n))]);
  return rows.map(m=>({...m,jobs:jobs.filter(([,n])=>n===m.name).map(([task])=>task)}));
}

let spares=null;
let job=null,failed='',said='';
const listeners=new Set();
const tell=()=>{for(const f of listeners)state().then(f).catch(()=>{});};
const onChange=f=>{listeners.add(f);return()=>listeners.delete(f);};
async function state({again=false}={}){
  if(again)known=null;
  const hw=await hardware(),running=await ollama.ping(),{models:installed}=running?await ollama.listModels():{models:[]};
  const [rows,version]=running?await Promise.all([store.list().catch(()=>[]),store.version()]):[[],''];
  const at=store.folder(rows.filter(m=>!m.cloud).map(m=>m.name)),near=store.local();
  // Walking the folders is slow on a slow drive, so what was found holds until something changes here.
  if(near&&running&&(again||spares?.at!==at||Date.now()-spares.when>300000))spares={at,when:Date.now(),rows:await store.spare(at).catch(()=>[])};
  return {...hw,running,found:running||ollama.installed(),plan:review(hw,installed),installed:used(rows),version,
    folder:at,free:store.free(at),local:near,astray:near&&running?await store.astray(at):[],spare:near&&running?spares.rows:[],
    job:job&&{step:job.step,name:job.name,done:job.done,total:job.total},error:failed,said};
}

/** Adds up Ollama's progress lines. Each part of a model reports its own total. */
function progress(){
  const parts=new Map();
  return line=>{
    if(line.digest&&line.total)parts.set(line.digest,[line.completed||0,line.total]);
    let done=0,total=0;for(const [d,t] of parts.values()){done+=d;total+=t;}
    return {done,total};
  };
}
async function pull(name,signal,seen){
  const res=await fetch(ollama.address()+'/api/pull',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:name,stream:true}),signal});
  if(!res.ok)throw Error('Ollama could not start the download of '+name+'.');
  const add=progress(),decode=new TextDecoder();let rest='',ok=false;
  for await(const chunk of res.body){
    rest+=decode.decode(chunk,{stream:true});
    const lines=rest.split('\n');rest=lines.pop();
    for(const l of lines.filter(Boolean)){
      const row=JSON.parse(l);
      if(row.error)throw Error(row.error);
      if(row.status==='success')ok=true;
      seen(add(row));
    }
  }
  if(!ok)throw Error('The download of '+name+' stopped early. Start it again and it goes on from there.');
}
/** Windows' own installer fetches Ollama from its publisher. */
function install(signal){
  return new Promise((resolve,reject)=>{
    const child=spawn('winget',['install','--id','Ollama.Ollama','--exact','--silent','--accept-source-agreements','--accept-package-agreements','--disable-interactivity'],{windowsHide:true,signal,stdio:'ignore'});
    child.once('error',e=>reject(e.name==='AbortError'?e:Object.assign(Error('Ollama could not be installed from here. Get it from its own page.'),{page:DOWNLOAD})));
    child.once('exit',code=>code===0||ollama.installed()?resolve():reject(Object.assign(Error('Windows could not install Ollama. Get it from its own page.'),{page:DOWNLOAD})));
  });
}
/** Installs Ollama if it is missing, starts it, then downloads the named models one by one. */
async function get(names){
  if(job)return state();
  const wanted=(Array.isArray(names)?names:[]).filter(real);
  const stop=new AbortController();job={step:'start',name:'',done:0,total:0,stop};failed=said='';
  const step=v=>{Object.assign(job,v);tell();};
  try{
    if(!await ollama.ping()){
      if(!ollama.installed()){step({step:'install'});await install(stop.signal);}
      step({step:'start'});
      const up=await ollama.ensureRunning({timeoutMs:40000});
      if(!up.ok)throw Error(up.error||'Ollama did not start.');
    }
    const {models:there}=await ollama.listModels(),plan=review(await hardware(),there);
    for(const name of wanted){
      if(has(there,name))continue;
      const gb=plan.find(p=>p.name===name)?.gb||0,room=store.free();
      if(room!=null&&room<gb+2)throw Error(`${name} needs ${Math.ceil(gb+2)} GB free and this drive has ${room} GB.`);
      step({step:'download',name,done:0,total:gb*1e9});
      let last=0;
      await pull(name,stop.signal,p=>{
        if(p.total>gb*1e9+5e8&&room!=null&&room<p.total/1e9+1)throw Error(`${name} needs ${Math.ceil(p.total/1e9+1)} GB free and this drive has ${room} GB.`);
        if(p.total)Object.assign(job,p);if(Date.now()-last>500){last=Date.now();tell();}});
    }
  }catch(e){failed=stop.signal.aborted?'':e.message;}
  finally{job=null;tell();}
  return state();
}
/** A name as ollama.com writes them: "qwen3:8b" or "someone/model:tag". */
const real=n=>typeof n==='string'&&n.length<=90&&/^(?:[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?::[\w.-]+)?$/i.test(n);
/** One thing at a time, with its step shown. The answer is the new state. */
async function work(step,fn){
  if(job)return state();
  const stop=new AbortController();job={step,name:'',done:0,total:0,stop};failed=said='';tell();
  try{said=await fn(stop.signal)||'';}
  catch(e){failed=stop.signal.aborted?'':e.message;}
  finally{job=null;spares=null;tell();}
  return state();
}
const start=()=>get([]);
const halt=()=>work('halt',()=>store.halt());
const update=()=>work('update',async()=>{const r=await store.program('update');await ollama.ensureRunning({timeoutMs:40000});return r;});
const uninstall=()=>work('uninstall',()=>store.program('remove'));
const remove=name=>work('remove',()=>store.remove(String(name)));
const rest=name=>work('rest',()=>store.rest(String(name)).then(()=>''));
const settle=()=>work('switch',async()=>'Ollama looks in '+await store.settle()+' from now on.');
const clear=at=>work('clear',async()=>{await store.clear(String(at),store.folder((await store.list()).filter(m=>!m.cloud).map(m=>m.name)));return 'The spare models are deleted.';});
let last=0;
const move=to=>work('move',async signal=>'The models are now in '+await store.move(to,{signal,step:s=>{job.step=s;tell();},seen:p=>{Object.assign(job,p);if(Date.now()-last>500){last=Date.now();tell();}}}));
const stop=()=>{job?.stop.abort();return state();};
module.exports={state,hardware,get,stop,start,halt,update,uninstall,remove,rest,move,settle,clear,used,real,onChange,review,readNvidia,readRegistry,progress,DOWNLOAD};
