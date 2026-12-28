// A journal day is one text with "#### HH:MM" headings. These cut it into
// moments and put an edited one back without touching a character of the rest.
export const STAMP=/^#{4}\s+(\d{1,2}):(\d{2})\b(.*)$/;

export function split(body){
  const out=[];
  let cur={head:null,time:'',label:'',lines:[]};
  for(const line of String(body??'').split('\n')){
    const m=STAMP.exec(line.replace(/\r$/,''));
    if(m&&+m[1]<24&&+m[2]<60){
      if(cur.head!==null||cur.lines.length)out.push(cur);
      cur={head:line,time:m[1].padStart(2,'0')+':'+m[2],label:m[3].replace(/^\s*·\s*/,'').trim(),lines:[]};
    }else cur.lines.push(line);
  }
  if(cur.head!==null||cur.lines.length)out.push(cur);
  return out.map(({lines,...b})=>({...b,text:lines.length?lines.join('\n'):null}));
}
export const join=blocks=>blocks.map(b=>b.head===null?b.text??'':b.text===null?b.head:b.head+'\n'+b.text).join('\n');
export const isEmpty=b=>b.head===null&&!String(b.text||'').trim();

/** Open one moment for editing: everything before it, its words, everything after. */
export function open(body,index){
  const blocks=split(body),b=blocks[index];if(!b)return null;
  const text=b.text??'',lead=/^(?:[ \t]*\r?\n)*/.exec(text)[0],rest=text.slice(lead.length),tail=/\s*$/.exec(rest)[0];
  const pre=blocks.slice(0,index),post=blocks.slice(index+1),bare=pre.length?join(pre):'';
  return {index,time:b.time,label:b.label,bare,before:(pre.length?bare+'\n':'')+(b.head===null?'':b.head+'\n')+lead,value:rest.slice(0,rest.length-tail.length),after:tail+(post.length?'\n'+join(post):'')};
}
/** A new moment at the end. Nothing is added until there are words in it. */
export function openNew(body,time,value=''){
  const bare=String(body??''),head=bare.replace(/\s+$/,'');
  return {index:-1,time,label:'',bare,before:(head?head+'\n\n':'')+'#### '+time+'\n',value,after:''};
}
export const write=(edit,value=edit.value)=>value.trim()?edit.before+value+edit.after:edit.bare+edit.after;
/** Text added elsewhere while a moment is open lands after it; null when the moment itself changed. */
export function follow(edit,body){
  if(write(edit)===body)return edit;
  const mine=edit.value.trim()?edit.before+edit.value:edit.bare;
  return body.startsWith(mine)?{...edit,after:body.slice(mine.length)}:null;
}
