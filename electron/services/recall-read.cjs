// What a screen said, as facts for a recap: the page in front, its headings and a little of its text.
// Works on the word boxes of the text reader and on window titles. No pictures and no model here.
const pages=require('./pages.cjs');
const DOMAIN=/\b((?:[a-z0-9-]+\.)+(?:com|org|net|io|ai|dev|edu|gov|app|co|in|me|tv|gg|so|xyz|info|wiki|live|cloud|tech|uk|de|eu)(?:\.[a-z]{2})?)(\/[^\s]*)?/i;
// A chat keeps the name of its first question for good, so its title says nothing about now.
const CHATS={'chatgpt.com':'ChatGPT','chat.openai.com':'ChatGPT','claude.ai':'Claude','gemini.google.com':'Gemini','perplexity.ai':'Perplexity','copilot.microsoft.com':'Copilot','chat.deepseek.com':'DeepSeek','grok.com':'Grok'};
const APPS={chatgpt:'ChatGPT',claude:'Claude',codex:'Codex',copilot:'Copilot',perplexity:'Perplexity'};
const EDITOR=/\s[-–—]\s(?:visual studio code|cursor|windsurf|obsidian(?: v?[\d.]+)?|word|excel|powerpoint|notepad|adobe acrobat.*)$/i;
const MUSIC=/^(spotify|applemusic|itunes|amazon music|tidal|deezer)$/;
const wordsIn=t=>String(t||'').toLowerCase().match(/[\p{L}\p{N}+#]{2,}/gu)||[];
const share=(a,b)=>{const have=new Set(wordsIn(b)),want=wordsIn(a);return want.length?want.filter(w=>have.has(w)).length/want.length:0;};
const first=t=>t.charAt(0).toUpperCase()+t.slice(1);

/** The readable part of an address: ".../lesson/a1b2c/residual-networks" is "residual networks". */
function slug(path){
  const parts=String(path||'').split(/[?#]/)[0].split('/').filter(Boolean).reverse();
  for(const part of parts){
    const words=part.replace(/\.(html?|php|aspx?|md|pdf)$/i,'').split(/[-_]+/).filter(w=>/^[a-z][a-z0-9+]*$/i.test(w)||/^\d{1,3}$/.test(w));
    if(words.length>=2&&words.filter(w=>/[a-z]{3,}/i.test(w)).length>=2&&!words.some(w=>w.length>22))return words.join(' ').toLowerCase().slice(0,90);
  }
  return '';
}
/** One look at the screen. `lines` are word boxes in reading order, `h` the height of the picture, `task` what the timer shows. */
function look({lines=[],h=1080,app='',title='',at,task=''}){
  // Feeds, chats and shops keep their name only. What they show is nobody's notes.
  if(MUSIC.test(pages.norm(app)))return {at,app:pages.norm(app),site:'',name:first(pages.norm(app)),heads:[],text:[],chars:0,feed:true};
  const feed=pages.isBrowser(app)?pages.site(title):null;
  if(feed&&feed.name!=='YouTube')return {at,app:pages.norm(app),site:'',name:feed.name,heads:[],text:[],chars:0,feed:true};
  const rows=lines.map(ws=>({t:ws.map(w=>w.t).join(' ').trim(),x:ws[0]?.x||0,y:Math.min(...ws.map(w=>w.y)),h:median(ws.map(w=>w.h))})).filter(r=>r.t);
  const browser=pages.isBrowser(app);
  // The address sits above the page. Tabs and the bar itself are not part of what was read.
  const bar=browser?rows.find(r=>r.y<h*.12&&DOMAIN.test(r.t.replace(/\s*\/\s*/g,'/'))):null;
  const found=bar&&bar.t.replace(/\s*\/\s*/g,'/').match(DOMAIN);
  const site=found?found[1].toLowerCase().replace(/^www\./,''):'';
  const top=bar?bar.y+bar.h*2.2:browser&&rows.some(r=>r.y<h*.03)?h*.08:0;
  const body=rows.filter(r=>r.y>top&&r.y<h*.955&&/[\p{L}]{3,}/u.test(r.t)&&r.t.length>3&&!(/\b\d{1,2}:\d{2}\b/.test(r.t)&&share(r.t.replace(/[\d:]+/g,' '),task)===1));
  const usual=median(body.map(r=>r.h))||0;
  const heads=body.filter(r=>r.h>=usual*1.3&&r.t.length<=90&&wordsIn(r.t).length>=2).sort((a,b)=>b.h-a.h).slice(0,4).sort((a,b)=>a.y-b.y).map(r=>r.t);
  const text=body.filter(r=>!heads.includes(r.t)&&wordsIn(r.t).length>=5).sort((a,b)=>b.t.length-a.t.length).slice(0,4).sort((a,b)=>a.y-b.y).map(r=>r.t.slice(0,160));
  return {at,app:pages.norm(app),site,name:nameOf({app,title,site,path:found?.[2],heads,body}),heads,text,chars:body.reduce((n,r)=>n+r.t.length,0),...(feed&&!pages.study(title)?{feed:true}:{})};
}
function median(list){if(!list.length)return 0;const s=[...list].sort((a,b)=>a-b);return s[s.length>>1];}
/** What to call the page: its own heading when the address confirms it, else the address, else the title. */
function nameOf({app,title,site,path,heads=[],body=[]}){
  if(CHATS[site])return CHATS[site];
  if(APPS[pages.norm(app)])return APPS[pages.norm(app)];
  const said=pages.isBrowser(app)?pages.strip(title):String(title||'').replace(EDITOR,'').trim()||first(pages.norm(app)),from=slug(path);
  if(!from||share(from,said)>=.5)return (/^\S{31,}$/.test(said)?said.replace(/\.[a-z]{2,5}$/i,'').split(/[-_]+/).slice(0,8).join(' '):said).slice(0,90);
  const same=[...heads,...body.map(r=>r.t)].filter(t=>t.length<=90&&share(from,t)>=.75&&share(t,from)>=.6).sort((a,b)=>a.length-b.length)[0];
  return (same||first(from)).slice(0,90);
}

/** Looks in order, joined into stretches on one page. */
function chapters(looks,most=14){
  const out=[];
  for(const l of looks){
    if(!l.name&&!l.heads.length)continue;
    const last=out.at(-1);
    if(last&&last.app===l.app&&last.name===l.name){
      last.to=l.at;
      for(const k of ['heads','text'])for(const t of l[k])if(!last[k].some(x=>share(t,x)>.8))last[k].push(t);
    }else out.push({at:l.at,to:l.at,app:l.app,site:l.site,name:l.name,heads:[...l.heads],text:[...l.text],...(l.feed?{feed:true}:{})});
  }
  while(out.length>most){
    // The shortest stop goes first, never the last one: that is where the work goes on.
    const spare=out.slice(0,-1).map((c,i)=>[Date.parse(c.to)-Date.parse(c.at)+c.heads.length*1000,i]).sort((a,b)=>a[0]-b[0])[0];
    out.splice(spare[1],1);
  }
  return out;
}
const clock=at=>{const d=new Date(at);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');};
/** The chapters as notes for a model, short enough for one request. */
function evidence(list,max=5200){
  const each=Math.max(160,Math.floor(max/Math.max(1,list.length)));
  return list.map(c=>[`${clock(c.at)} ${c.name}${c.site&&!CHATS[c.site]?' ('+c.site+')':''}`,...c.heads.slice(0,6),...c.text.slice(0,4)].join(' | ').slice(0,each)).join('\n');
}
/** Where to go on: the last page that was part of the work. */
function pickUp(list){
  const c=[...list].reverse().find(x=>x.name&&!x.feed&&!isChat(x));
  return c?{name:c.name,site:c.site,app:c.app}:null;
}

const isChat=c=>!!CHATS[c.site]||!!APPS[c.app];
/** What was read, in words, without a model. Longest first, chats and feeds left to the log. */
function outline(list){
  const long=c=>Date.parse(c.to)-Date.parse(c.at),names=new Map();
  for(const c of list)if(c.name&&!c.feed&&!isChat(c))names.set(c.name,(names.get(c.name)||0)+long(c)+60_000);
  const top=[...names].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([n])=>n);
  return top.length?'You were on '+(top.length>1?top.slice(0,-1).join(', ')+' and '+top.at(-1):top[0])+'.':'';
}
/** Enough was read for a model to say something true about it. */
const says=list=>list.reduce((n,c)=>n+c.heads.length+c.text.length,0)>=3;

// Words a recap may use without having seen them.
const PLAIN=/^(you|your|then|after|before|while|with|this|that|the|and|also|later|next|first|finally|briefly|week|lesson|course|video|lecture|page|chat|browser|screen|app|code|notes?|section|part|time|minutes?|in|on|at|a|an|it|its|i|ai|pc)$/i;
/** Drops sentences that name something the screen never showed, and any judging of the person. */
function grounded(summary,seen){
  const have=new Set(wordsIn(seen)),near=w=>have.has(w)||[...have].some(x=>x.length>4&&w.length>4&&(x.startsWith(w)||w.startsWith(x)));
  const all=String(summary||'').replace(/\*+|^#+\s*/gm,'').replace(/\n?\s*VERDICT:[\s\S]*$/i,'').replace(/\s+/g,' ').trim().match(/[^.!?]+(?:[.!?](?=\d|\w)[^.!?]*)*[.!?]*\s*/g)||[];
  return all.filter(s=>{
    if(/\b(drift|distract|off.?track|on.?track|stay(ed)? focused|remain(ed)? focused|focused work|align(s|ed)?\b|productiv|your goal|initial goal|great job|well done)/i.test(s))return false;
    // Names: capitals inside the sentence, and words with digits such as "ResNet50".
    const names=[...s.trim().matchAll(/(?<!^)(?<![.!?]\s)\b([A-Z][\p{L}\p{N}+#]{2,}|[A-Za-z]+\d+[A-Za-z0-9]*|\w+_\w+|\w+\.[a-z]{2,5})\b/gu)].flatMap(m=>wordsIn(m[1].replace(/[_.]/g,' '))).filter(w=>!PLAIN.test(w));
    return names.every(near);
  }).join('').trim();
}
module.exports={look,slug,chapters,evidence,pickUp,outline,says,grounded};
