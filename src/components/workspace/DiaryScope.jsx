import React from 'react';
export default function DiaryScope({value,change,disabled,date,allowed}){
  return <div className="diary-range">
    <select aria-label="Journal entries" disabled={disabled||!allowed} value={value.scope} onChange={e=>change({...value,scope:e.target.value})}>
      <option value="none">No entries</option><option value="entry">Selected entry</option>
      <option value="recent">Last 7 entries</option><option value="all">All that fit</option>
    </select>
    {value.scope!=='none'&&<small>{value.scope==='entry'?date:'Through '+date+' · newest first, including private entries'}</small>}
    <label><input type="checkbox" disabled={disabled} checked={value.personal} onChange={e=>change({...value,personal:e.target.checked})}/> Personal context</label>
  </div>;
}
export const emptyScope={scope:'none',personal:false};
