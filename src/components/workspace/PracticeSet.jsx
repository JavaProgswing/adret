import React,{useMemo,useState} from 'react';
import {Options} from '../ui/Options.jsx';
import {parseSheet} from '../../lib/sheets.mjs';

export default function PracticeSet({mode,level,target,load,busy,sheet,save,count,refreshing,tracks,revisit}){
  const [text,paste]=useState(''),[error,fail]=useState('');
  const preview=useMemo(()=>{try{return {rows:parseSheet(text)};}catch(e){return {error:e.message,rows:[]};}},[text]);
  const names={smart:'Smart set',leetcode:'LeetCode',codeforces:'Codeforces',sheet:'My sheet',revisit:'Revisit solved'};
  return <Options align="start" label={names[mode]} width={350} className="practice-set">{close=><>
    <div className="set-picker">
      {Object.entries(names).map(([key,name])=>
        <button key={key} className="ghost" aria-pressed={mode===key} disabled={busy||(key==='sheet'&&!sheet.length)||(key==='revisit'&&!revisit)} onClick={async()=>{close();await load(key);}}>
          <strong>{name}</strong><small>{({revisit:revisit+' known',smart:'Local · '+level,leetcode:'Fetch · '+level,codeforces:'Fetch · '+Math.max(800,target-100)+'-'+Math.min(3500,target+100),sheet:sheet.length?count+' / '+sheet.length:'Import below'})[key]}</small>
        </button>)}
    </div>
    <details className="sheet-import"><summary>{sheet.length?'Edit sheet':'Import sheet'}</summary>
      <p>Paste LeetCode or Codeforces links in order, or choose a CSV, TSV or text file.</p>
      <input type="file" accept=".csv,.tsv,.txt,.md" aria-label="Problem sheet file" onChange={async e=>{
        const file=e.target.files?.[0];if(!file)return;
        try{if(file.size>1000000)throw Error('Use a file under 1 MB.');paste(await file.text());fail('');}catch(e){fail(e.message);}
      }}/>
      <textarea aria-label="Problem sheet links" rows={4} maxLength={1000000} value={text} placeholder="Paste problem links…" onChange={e=>{paste(e.target.value);fail('');}}/>
      <span>{preview.rows.length} unique links</span>
      {(error||preview.error)&&<span role="alert">{error||preview.error}</span>}
      <div className="desk-row">
        <button className="primary small" disabled={!preview.rows.length} onClick={()=>{try{save(preview.rows);paste('');close();}catch(e){fail(e.message);}}}>{sheet.length?'Replace sheet':'Use sheet'}</button>
        {sheet.length>0&&<button className="ghost small" onClick={()=>paste(sheet.map(q=>q.url).join('\n'))}>Edit links</button>}
      </div>
    </details>
    <small>Includes logged solves and saved acceptances. Public history may be incomplete.</small>
    {refreshing&&<small>Refreshing profile ratings…</small>}
    {tracks.length>0&&<small>Sheet order ignores topic filters.</small>}
  </>}</Options>;
}
