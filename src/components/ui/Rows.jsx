import React,{useEffect,useState} from 'react';

// One settings row: what it is on the left, the control on the right.
export function Row({label,sub,children,alert=false,disabled=false}){
  return <div className="set-row" data-disabled={disabled||undefined}>
    <span className="set-text"><span className="set-name">{label}</span>{sub&&<small role={alert?'alert':undefined}>{sub}</small>}</span>
    {children&&<span className="set-control">{children}</span>}
  </div>;
}
export function Switch({checked,onChange,disabled,label}){
  return <label className={'settings-switch'+(checked?' on':'')} title={label} style={{cursor:disabled?'default':'pointer'}}>
    <input type="checkbox" checked={!!checked} disabled={disabled} aria-label={label} onChange={e=>onChange?.(e.target.checked)}/>
    <span className="settings-switch-track" aria-hidden><span className="settings-switch-thumb"/></span>
  </label>;
}
// The whole row flips the switch.
export function ToggleRow({label,sub,checked,onChange,disabled}){
  return <label className="settings-toggle-row set-row" data-disabled={disabled||undefined}>
    <span className="set-text"><span className="set-name">{label}</span>{sub&&<small>{sub}</small>}</span>
    <span className={'settings-switch'+(checked?' on':'')}>
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={e=>onChange?.(e.target.checked)}/>
      <span className="settings-switch-track" aria-hidden><span className="settings-switch-thumb"/></span>
    </span>
  </label>;
}
// Saves when you leave the field or press Enter, and never outside its range.
export function NumberRow({label,sub,value,unit,min=0,max=999,step=1,disabled,onSave}){
  const [text,setText]=useState(String(value));
  useEffect(()=>{setText(String(value));},[value]);
  function save(){
    const n=Math.round(Number(text));
    const next=text.trim()===''||!Number.isFinite(n)?Number(value):Math.max(min,Math.min(max,n));
    setText(String(next));
    if(next!==Number(value))onSave(next);
  }
  return <Row label={label} sub={sub} disabled={disabled}>
    <input className="set-number" type="number" aria-label={label} min={min} max={max} step={step} value={text} disabled={disabled}
      onChange={e=>setText(e.target.value)} onBlur={save} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>
    {unit&&<span className="set-unit">{unit}</span>}
  </Row>;
}
export function TextRow({label,sub,value,type='text',placeholder,onChange,onSave}){
  return <Row label={label} sub={sub}>
    <input className="set-textbox" type={type} aria-label={label} placeholder={placeholder} value={value}
      onChange={e=>onChange(e.target.value)} onBlur={e=>onSave(e.target.value.trim())} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>
  </Row>;
}
