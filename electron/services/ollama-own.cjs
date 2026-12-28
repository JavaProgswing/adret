// Ollama's desktop app keeps its own "Model location" and hands it to the server it starts,
// whatever OLLAMA_MODELS says. A server started by anything else follows OLLAMA_MODELS.
// So there can be two answers to where the models are; this finds the one that holds them.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');

const home=()=>process.platform==='win32'?path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local'),'Ollama')
  :process.platform==='darwin'?path.join(os.homedir(),'Library','Application Support','Ollama'):null;
const book=()=>home()&&path.join(home(),'db.sqlite');
const usual=()=>path.join(os.homedir(),'.ollama','models');

function open(file,readonly){
  if(!file||!fs.existsSync(file))return null;
  try{return new (require('better-sqlite3'))(file,{readonly,fileMustExist:true,timeout:1500});}catch{return null;}
}
/** The folder set in Ollama's own window, or '' when it has none or can't be read. */
function saved(file=book()){
  const db=open(file,true);
  if(!db)return '';
  try{return String(db.prepare('SELECT models FROM settings LIMIT 1').get()?.models||'');}catch{return '';}finally{db.close();}
}
/** Only that one setting, and only while Ollama is closed. False when this Ollama has no such setting. */
function save(at,file=book()){
  const db=open(file,false);
  if(!db)return false;
  try{return db.prepare('UPDATE settings SET models=?').run(at).changes>0;}catch{return false;}finally{db.close();}
}

/** Names of the models a folder holds, as Ollama writes them. */
function held(root){
  const out=[];
  const walk=(at,parts)=>{
    let rows;try{rows=fs.readdirSync(at,{withFileTypes:true});}catch{return;}
    for(const f of rows){
      if(f.isDirectory())walk(path.join(at,f.name),[...parts,f.name]);
      else if(f.isFile()&&parts.length>=3){
        const [host,...rest]=parts;
        const name=host!=='registry.ollama.ai'?parts.join('/'):rest[0]==='library'?rest.slice(1).join('/'):rest.join('/');
        out.push(name+':'+f.name);
      }
    }
  };
  walk(path.join(root,'manifests'),[]);
  return out;
}
const same=(a,b)=>{const n=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);return n(a)===n(b);};
const distinct=list=>list.filter(Boolean).filter((p,i,all)=>all.findIndex(q=>same(p,q))===i);
/** Where models could be, the likeliest first. */
const places=()=>distinct([saved(),process.env.OLLAMA_MODELS,usual()]);
/** The first place that holds every named model; without names, the first that holds any. */
function folder(names=[],among=places(),before=earlier){
  const full=among.map(at=>({at,has:held(at)})),all=p=>names.every(n=>p.has.includes(n));
  const hit=names.length?full.find(all)||before().map(at=>({at,has:held(at)})).find(all):null;
  return (hit||full.find(p=>p.has.length))?.at||among[0];
}
/** Folders Ollama used before: its last logs name them. */
function earlier(at=home()){
  const out=[];
  let names=[];try{names=fs.readdirSync(at).filter(n=>/^server.*\.log$/.test(n));}catch{/* no logs */}
  for(const n of names){
    try{
      const fd=fs.openSync(path.join(at,n),'r'),b=Buffer.alloc(65536),got=fs.readSync(fd,b,0,b.length,0);fs.closeSync(fd);
      for(const [,p] of b.toString('utf8',0,got).matchAll(/OLLAMA_MODELS:(.+?) OLLAMA_/g))out.push(p.replace(/\\\\/g,'\\'));
    }catch{/* in use */}
  }
  return distinct(out);
}
module.exports={saved,save,held,places,folder,earlier,same,distinct,usual};
