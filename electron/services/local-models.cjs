// Which local model does what. One list for the whole app, so moving between pages
// does not make Ollama unload one model to load another.
// Order comes from runs on a 6 GB card: models that spill out of it are 2-3 times slower,
// so they come later unless they are clearly better at the job (code).
const RANK={
  chat:['qwen3:4b-instruct','qwen3.5:4b','qwen3:4b','qwen3.5','qwen3','llama3.2:','llama3.1','gemma3','llama3.3','llama3','qwen2.5:','qwen2:','mistral','phi3','gemma2'],
  code:['qwen2.5-coder:7b','qwen3-coder','qwen2.5-coder:3b'],
  picture:['qwen3.5:4b','qwen3.5','qwen2.5vl:3b','qwen3-vl','qwen2.5vl','qwen2.5-vl','qwen2-vl','gemma3:4b','gemma3','minicpm-v','llama3.2-vision','llava','bakllava','moondream'],
};
const text=n=>!/cloud|embed|rerank|vl\b|vision|llava|moondream|minicpm-v/i.test(n);
const sees=n=>/vision|llava|minicpm-v|cogvlm|moondream|qwen3\.5|gemma3:(?!1b|270m)|qwen[\d.]*-?vl/i.test(String(n||''))&&!/cloud/i.test(n);

// What to run at each size, biggest first. Sizes are the downloads in GB, read from Ollama's
// library in December 2026. The 6 GB choices were measured; the rest follow from the same
// families and from what fits.
const LADDER={
  chat:[['qwen3:30b',18.6],['qwen3:14b',9.3],['qwen3:8b',5.2],['qwen3:4b-instruct',2.5],['qwen3:1.7b',1.4]],
  code:[['qwen3-coder:30b',18.6],['qwen2.5-coder:14b',9],['qwen2.5-coder:7b',4.7],['qwen2.5-coder:3b',1.9],['qwen2.5-coder:1.5b',1]],
  picture:[['qwen3.5:27b',17.5],['qwen3.5:9b',6.6],['qwen3.5:4b',3.4],['qwen3.5:2b',2.7],['qwen3.5:0.8b',1.3]],
};
// A model needs its own size plus room for the conversation. Code was better from the larger
// model even when a little of it spilled out of the card, so it may go slightly over.
const needs=gb=>gb*1.15+.4;
const fits=(gb,room,task)=>needs(gb)<=room*(task==='code'?1.1:1);
/** GB a model may take: most of the graphics card, or a careful share of memory without one. */
function roomFor({vram=0,ram=0}={}){
  if(vram>=3.5)return vram*.93;
  return ram?Math.min(ram*.35,3.6):null;
}
/** The models worth having on a PC with this much room, one for each job. */
function plan(room){
  return Object.entries(LADDER).map(([task,list])=>{
    const hit=list.find(([,gb])=>fits(gb,room??5.6,task));
    const [name,gb]=hit||list.at(-1);
    return {task,name,gb,tight:!hit};
  });
}
let room=null;
const sizes=new Map();
/** This PC's room, and the real sizes of what is installed. */
function learn({room:r,models}={}){
  if(r!==undefined)room=r;
  for(const m of models||[])if(m?.name&&m.size>0)sizes.set(m.name,m.size/1e9);
}
function first(names,task){
  if(room){
    for(const [name,gb] of LADDER[task])if(fits(gb,room,task)){const hit=names.find(n=>n.toLowerCase().startsWith(name));if(hit)return hit;}
    const small=names.filter(n=>!sizes.has(n)||fits(sizes.get(n),room,task));
    if(small.length&&small.length<names.length){const hit=ranked(small,task);if(hit)return hit;}
  }
  return ranked(names,task);
}
function ranked(names,task){for(const r of RANK[task]){const hit=names.find(n=>n.toLowerCase().startsWith(r));if(hit)return hit;}return null;}
function pick(installed,task='chat'){
  const names=(installed||[]).filter(n=>typeof n==='string');
  if(task==='picture')return first(names.filter(sees),task)||names.find(sees)||null;
  const usable=names.filter(text),chat=first(usable,'chat')||usable.find(n=>!/coder|r2ai|0\.6b/i.test(n))||usable[0]||null;
  return task==='code'?first(usable,'code')||chat:chat;
}
// Writing or fixing a program, not a question about a course or a plan that mentions one.
function aboutCode(message){
  const s=String(message||'');
  return /```|^\s*(?:def |class \w+.*[:{]|#include|import \w|public static|function \w*\()/m.test(s)||
    /\b(?:write|implement|code|fix|debug|rewrite|refactor|convert|port|optimi[sz]e)\b[^.?!\n]{0,60}\b(?:function|program|script|class|method|query|regex|algorithm|code|in (?:python|java|c\+\+|c|rust|go|js|javascript|typescript|sql|kotlin))\b/i.test(s)||
    /\b(?:solution|code) (?:for|to|in)\b[^.?!\n]{0,50}\b(?:leetcode|codeforces|python|java|c\+\+|javascript|rust|kotlin)\b/i.test(s);
}
module.exports={pick,sees,aboutCode,plan,roomFor,learn,fits,RANK,LADDER};
