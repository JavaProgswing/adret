import React,{useMemo,useState} from 'react';
import {Options} from '../ui/Options.jsx';
import {parseSheet} from '../../lib/sheets.mjs';

export default function PracticeSet({mode,level,target,load,sheet,save,count,revisit}){
  const [text,paste]=useState(''),[error,fail]=useState(''),[editing,edit]=useState(false);
  const preview=useMemo(()=>{try{return {rows:parseSheet(text)};}catch(e){return {error:e.message,rows:[]};}},[text]);
  const names={smart:'LeetCode',codeforces:'Codeforces',sheet:'My sheet',revisit:'Revisit solved'};
  const notes={smart:level[0].toUpperCase()+level.slice(1),codeforces:Math.max(800,target-100)+' to '+Math.min(3500,target+100),sheet:count+' of '+sheet.length,revisit:revisit+' solved'};
  const shown=Object.keys(names).filter(k=>k!=='sheet'||sheet.length).filter(k=>k!=='revisit'||revisit);
  return <Options align="start" label={names[mode]} title="Problem set" width={editing?360:240} className="practice-set">{close=><>
    {!editing&&<div className="menu-list">
      {shown.map(key=><button type="button" key={key} aria-pressed={mode===key} onClick={()=>{close();load(key);}}>{names[key]}<small>{notes[key]}</small></button>)}
      <hr/><button type="button" onClick={()=>{if(sheet.length)paste(sheet.map(q=>q.url).join('\n'));edit(true);}}>{sheet.length?'Edit my sheet':'Add a sheet'}</button>
    </div>}
    {editing&&<div className="sheet-form"><header><button type="button" className="ghost small" onClick={()=>edit(false)}>← Back</button><small>{preview.rows.length?preview.rows.length+(preview.rows.length===1?' problem':' problems'):''}</small></header>
      <textarea aria-label="Problem links" rows={6} maxLength={1000000} value={text} placeholder="LeetCode or Codeforces links, one per line" onChange={e=>{paste(e.target.value);fail('');}}/>
      {(error||text&&preview.error)&&<p role="alert">{error||preview.error}</p>}
      <footer><label className="file-button">Open a file<input type="file" accept=".csv,.tsv,.txt,.md" onChange={async e=>{
        const file=e.target.files?.[0];if(!file)return;
        try{if(file.size>1000000)throw Error('Use a file under 1 MB.');paste(await file.text());fail('');}catch(e){fail(e.message);}
      }}/></label>
        <button type="button" className="primary small" disabled={!preview.rows.length} onClick={()=>{try{save(preview.rows);paste('');edit(false);close();}catch(e){fail(e.message);}}}>Use this sheet</button></footer>
    </div>}
  </>}</Options>;
}
