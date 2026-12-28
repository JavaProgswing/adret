import React,{useEffect,useRef} from 'react';
import {MarkdownBlock} from '../../lib/markdown.jsx';
import {isEmpty,split} from '../../lib/journal-blocks.mjs';

const VOICE=/^🎙\s*(.+?)\s·\s[\d:]+/u;
const at=v=>{const d=new Date(String(v||'').replace(' ','T')+(/[zZ]|[+-]\d\d:?\d\d$/.test(v||'')?'':'Z'));return Number.isNaN(+d)?'':`${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;};

/** The recording a voice moment stands for: by name, else by the minute it began. */
export function matchAudio(blocks,attachments){
  const free=attachments.filter(a=>a.kind==='audio'),found=new Map();
  const take=(b,i,test)=>{const n=free.findIndex(test);if(n>=0)found.set(i,free.splice(n,1)[0]);};
  const stem=s=>String(s).replace(/\.\w{2,4}$/,'');
  blocks.forEach((b,i)=>{const m=VOICE.exec((b.text||'').trim());if(m)take(b,i,a=>stem(a.name)===stem(m[1]));});
  blocks.forEach((b,i)=>{if(!found.has(i)&&VOICE.test((b.text||'').trim()))take(b,i,a=>at(a.created_at)===b.time);});
  return {found,rest:attachments.filter(a=>![...found.values()].includes(a))};
}

// A line break in a diary is meant; quote marks on a transcript are not.
const shown=text=>text.replace(/^>\s?/gm,'').replace(/([^\n])\n(?=[^\n])/g,'$1  \n');

/** Text that grows with what is written. */
export function Writer({value,onChange,onDone,label,inputRef,placeholder}){
  const own=useRef(null),ref=inputRef||own;
  useEffect(()=>{if(inputRef)return;const el=ref.current;el.focus();el.setSelectionRange(el.value.length,el.value.length);},[]);
  return <textarea ref={ref} className="journal-writer" rows={1} aria-label={label} placeholder={placeholder} value={value} onChange={e=>onChange(e.target.value)} onBlur={onDone}
    onKeyDown={e=>{if(e.key==='Escape'||(e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}}}/>;
}

function Moment({block,audio,onEdit}){
  const text=(block.text||'').trim(),said=audio?text.replace(VOICE,'').trim():text;
  // A click that selects words is not a request to edit.
  const edit=e=>{if(e.target.closest('a,button,input,audio')||String(window.getSelection()))return;onEdit();};
  return <li className="journal-moment-row"><time>{block.time}</time><div>
    {audio&&audio.node}
    {(said||!audio)&&<div className="journal-words" role="button" tabIndex={0} aria-label={'Edit '+(block.time||'this text')} onClick={edit} onKeyDown={e=>{if(e.key==='Enter'&&e.target===e.currentTarget){e.preventDefault();onEdit();}}}>
      {block.label&&block.label!=='Voice note'&&<small>{block.label}</small>}<MarkdownBlock text={shown(said)||'…'}/></div>}
  </div></li>;
}

/** The day as timed moments. The one being edited turns into a text field in place. */
export function Moments({body,edit,attachments,audioCard,onEdit,onType,onDone}){
  const editing=edit&&edit.index>=0,blocks=split(edit&&edit.index<0&&edit.value.trim()?edit.bare+edit.after:body),{found}=matchAudio(blocks,attachments);
  return <ol className="journal-moments">{blocks.map((b,i)=>{
    if(editing&&i===edit.index)return <li key={i} className="journal-moment-row" data-editing><time>{edit.time}</time><div><Writer label={'Moment at '+(edit.time||'the start')} value={edit.value} onChange={onType} onDone={onDone}/></div></li>;
    if(isEmpty(b))return null;
    const item=found.get(i);
    return <Moment key={i} block={b} audio={item&&{node:audioCard(item)}} onEdit={()=>onEdit(i)}/>;
  })}</ol>;
}
