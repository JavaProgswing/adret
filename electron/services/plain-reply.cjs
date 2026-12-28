// Small local models sometimes answer with a copy of the data they were given.
// This turns such a reply back into sentences, and answers greetings without a model.
const SKIP=/(?:^|_)(?:id|status|date|key|ref|type|role)$/i;
const SAID=['answer','reply','response','message','content','text','summary','suggestion'];
const words=k=>{const s=String(k).replace(/[_-]+/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').trim().toLowerCase();return s.charAt(0).toUpperCase()+s.slice(1);};
const full=s=>/[.!?:]$/.test(s)?s:s+'.';

function sentence(row){
  if(row===null||row===undefined||typeof row==='boolean')return '';
  if(typeof row!=='object')return String(row).trim();
  if(Array.isArray(row))return row.map(sentence).filter(Boolean).map(s=>'- '+s.replace(/\n+/g,' ')).join('\n');
  const said=SAID.find(k=>typeof row[k]==='string'&&row[k].trim());
  if(said)return row[said].trim();
  const name=row.area||row.title||row.task||row.project||row.name;
  const next=row.next_step||row.next||row.step;
  if(name&&next)return full('**'+name+'**: '+next);
  if(next)return full('Next: '+next);
  if(name)return full(String(name)+(row.deadline||row.due?', due '+(row.deadline||row.due):''));
  return Object.entries(row).filter(([k])=>!SKIP.test(k)).map(([k,v])=>{
    const inner=sentence(v);
    return !inner||inner==='0'?'':typeof v==='object'?'**'+words(k)+'**\n'+inner:'- '+words(k)+': '+inner;
  }).filter(Boolean).join('\n');
}
/** Reads a reply that was cut off half way through its data. */
function pieces(text){
  const row={};
  for(const m of text.matchAll(/"([A-Za-z_][\w ]*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)){
    if(row[m[1]]!==undefined)continue;
    try{row[m[1]]=JSON.parse('"'+m[2]+'"');}catch{/* a half written escape */}
  }
  if(!Object.keys(row).length){
    const open=text.match(/"(?:answer|reply|response|message|content|text)"\s*:\s*"((?:[^"\\]|\\.)*)/);
    if(open)row.text=open[1].replace(/\\n/g,'\n').replace(/\\"/g,'"');
  }
  return row;
}
const bare=text=>String(text||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'').trim();
/** True while a reply is data and not words. */
const isData=text=>/^(?:\{\s*(?:"|\}|$)|\[\s*(?:\{|"|\]|$))/.test(bare(text));
/** Small models close a full answer with "Nothing saved mentions that." It only means something on its own. */
function trim(text){
  const rest=text.replace(/\s*(?:nothing|no) saved(?: \w+)?(?: here)? mentions? (?:it|that|this|any of (?:it|that|this))\.?\s*$/i,'').trim();
  return rest.length>=20?rest:text;
}
/** The reply in words. `question` is checked because some people do ask for JSON. */
function plain(text,question=''){
  const raw=String(text||'').trim();
  if(!isData(raw)||/\bjson\b/i.test(question))return trim(raw);
  const body=bare(raw);
  let row;
  try{row=JSON.parse(body);}catch{row=pieces(body);}
  return sentence(row)||'I could not work that out. Try asking it another way.';
}

const HELLO=/^(?:hi+|hey+|hello+|yo+|hola|sup|namaste|good (?:morning|afternoon|evening))(?: (?:there|adret|again))?[\s!.,?]*$/i;
const THANKS=/^(?:thanks?|thank you|thx|ty|tysm|cheers)(?: (?:so much|a lot|adret))?[\s!.]*$/i;
const BYE=/^(?:bye+|goodbye|good night|gn|see (?:you|ya)|cya)(?: adret)?[\s!.]*$/i;
const FINE=/^(?:ok(?:ay)?|k|cool|nice|great|got it|perfect|alright)[\s!.]*$/i;
/** Greetings need no model. `next` adds what to do now, when tasks may be read. */
function smallTalk(message,next=()=>''){
  const text=String(message||'').trim();
  if(HELLO.test(text)){
    const first=String(next()||'').split('\n\n')[0];
    return first?'Hi. Next up:\n\n'+first:'Hi. Ask about a task, a note or a topic.';
  }
  if(THANKS.test(text))return 'Any time.';
  if(BYE.test(text))return 'See you.';
  if(FINE.test(text))return 'Good.';
  return null;
}
module.exports={plain,isData,smallTalk};
