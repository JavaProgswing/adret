// An order in words the fixed patterns miss ("shift my train thing a week"). The model only
// names the action, the task and the time. The same parsers then build the card, and
// nothing changes until the user agrees.
const VERB=/^(?:(?:hey |ok |okay |so |and |also |adret |please |pls |plz |(?:can|could|will|would) (?:you|u|ya) |will you |i need to |i have to |i want to |don'?t let me forget to |don'?t forget to )*)(?:add|put|note|jot|push|move|shift|postpone|delay|resched\w*|remind|mark|tick|finish|complete|delete|remove|drop|cancel|rename|start|begin|schedule|set|create|make|pin|change|update|bump|snooze|repeat|forget|get rid of|take off|throw out)\b/i;
const NOT=/\?\s*$|\b(?:explain|essay|email|mail|letter|message|poem|code|function|program|script|summary|summarise|summarize|plan|list of|table|example|quiz|question)\b/i;
const sounds=text=>text.length<200&&VERB.test(text.trim())&&!NOT.test(text);
const SYSTEM='You turn one sentence into JSON for a planner. "action" is one of: add (a new task), move (another date for a saved task), done, delete, rename, remind (an alarm at a time), timer, none. "title" is the task in the user’s words without the date. "when" is the date or time words exactly as written, or "". "to" is the new name for rename, or "". "minutes" is a number for timer, or 0. Use none when the sentence asks for information or for text to be written.\nExamples:\nshift my train thing a week -> {"action":"move","title":"train","when":"by a week","to":"","minutes":0}\nput down that i owe sam 200 by sunday -> {"action":"add","title":"Pay Sam 200","when":"sunday","to":"","minutes":0}\nstart half an hour on graphs -> {"action":"timer","title":"graphs","when":"","to":"","minutes":30}';
async function read(message,ask){
  const r=await ask({system:SYSTEM,json:true,turns:[{role:'user',content:message}]});
  if(!r.ok)return null;
  let p;try{p=JSON.parse(r.content);}catch{return null;}
  const text=v=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,160):'',title=text(p.title),when=text(p.when).replace(/^(?:to|on|by|at)\s+/i,'');
  if(!title&&p.action!=='timer')return null;
  // A title made of words the user never wrote is a guess.
  const said=message.toLowerCase(),own=(title.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]);
  if(own.length&&own.filter(w=>said.includes(w.slice(0,4))).length<own.length/2)return null;
  const {propose}=require('./assistant-actions.cjs'),edits=require('./task-edit.cjs');
  const edit=line=>edits.propose(line).find(d=>d.kind==='edit')||null;
  if(p.action==='add')return propose('add task '+title+(when?' by '+when:''));
  if(p.action==='remind')return propose('remind me to '+title+(when?' '+(/^\d/.test(when)?'at ':'')+when:''));
  if(p.action==='timer')return propose('start a '+Math.min(180,Math.max(1,+p.minutes||25))+' minute timer for '+(title||'Focus'));
  if(p.action==='move'&&when)return edit('move '+title+(/^(?:a|an|\d+|one|two|three) (?:day|week)/i.test(when)?' by ':' to ')+when);
  if(p.action==='done')return edit('mark '+title+' done');
  if(p.action==='delete')return edit('delete '+title);
  if(p.action==='rename'&&text(p.to))return edit('rename '+title+' to '+text(p.to));
  return null;
}
const DID=/^(?:(?:done|sure|okay|ok|great)[!.,]*\s+)?(?:i(?:['’]ve| have)? (?:just |now |successfully )?)?(?:added|moved|pushed|updated|marked|set|scheduled|rescheduled|deleted|removed|created|renamed|started|postponed|completed)\b/i;
const HAS=/\bI(?:['’]ve| have) (?:just |now |successfully )?(?:added|moved|pushed|updated|marked|set (?:a|the|your)|scheduled|rescheduled|deleted|removed|created|renamed|started|postponed)\b/i;
/** True when a reply says it changed something, which only a card can do. */
const claims=(reply,message)=>sounds(message)&&(DID.test(reply.trim())||HAS.test(reply));
const NOTHING='Nothing was changed. I could not tell which task or date you mean. Try it like **move train booking to Monday** or **add task Buy graph paper by Friday**, and a card comes up to confirm.';
module.exports={sounds,read,claims,NOTHING};
