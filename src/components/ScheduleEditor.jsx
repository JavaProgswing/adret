import {Spot} from './ui/Art.jsx';
import {SegmentedTabs} from './ui/ProductUI.jsx';
import {sure} from '../lib/ask.js';
import React, { useEffect, useState } from "react";
import api from "../lib/api.js";

const days=['','Order 1','Order 2','Order 3','Order 4','Order 5','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const orders=days.map((_,i)=>i).slice(1);
const EMPTY = {
  day_order: 1, period: 1, slot: "", subject: "", code: "",
  room: "", faculty: "", start_time: "08:00", end_time: "08:50",
  kind: "lecture", note: "",
};

export default function ScheduleEditor() {
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState(null);
  const [message,notice]=useState("");
  const [showImageImport, setShowImageImport] = useState(false);

  useEffect(() => { reload(); }, []);
  async function reload() { setRows(await api.schedule.list()); }

  async function saveRow(row) {
    await api.schedule.upsert(row);
    setDraft(null);
    reload();
  }
  async function del(id) {
    if (!await sure("Delete this class?")) return;
    await api.schedule.delete(id);
    setDraft(null);
    reload();
  }

  const byDay = new Map(orders.map((d) => [d, rows.filter((r) => r.day_order === d)]));

  return (
    <section className="set-card">
      <header><h3>Class schedule</h3>
        <button type="button" className="ghost small" onClick={() => setShowImageImport(true)}>From a picture</button>
        <button type="button" className="ghost small" onClick={() => setDraft(EMPTY)}>Add class</button></header>
      {message&&<p role="status">{message}</p>}
      {!rows.length&&<Spot name="calendar" title="No classes yet">Use a plugin for your college, a picture of your timetable, or add them one at a time.</Spot>}
      {rows.length>0&&<div className="class-days">{orders.filter(d=>byDay.get(d)?.length).map((d) => (
        <section key={d} className="class-day"><h4>{days[d]}</h4>
          {byDay.get(d).map((r) => <button type="button" key={r.id} className="class-line" title={[r.code, r.slot && "Slot " + r.slot, r.faculty].filter(Boolean).join(" · ")} onClick={() => setDraft(r)}>
            <time>{r.start_time}</time><span>{r.subject}</span>{r.kind !== "lecture" && r.kind && <small>{r.kind}</small>}{r.room && <small>{r.room}</small>}</button>)}
        </section>))}</div>}

      {draft && <ClassModal initial={draft} onClose={() => setDraft(null)} onSave={saveRow} onDelete={draft.id ? () => del(draft.id) : null} />}
      {showImageImport && (
        <ImageImportModal
          onClose={() => setShowImageImport(false)}
          onImported={msg => { notice(msg); setShowImageImport(false); reload(); }}
        />
      )}
    </section>
  );
}

// ────────────────────────────────────────────────────────────────────────────
export function ImageImportModal({onClose,onImported}){
  const dialog=React.useRef(null),file=React.useRef(null);
  const [image,setImage]=useState(''),[mode,setMode]=useState('rotation'),[rows,setRows]=useState([]);
  const [busy,setBusy]=useState(''),[error,fail]=useState(''),[over,setOver]=useState(false);
  useEffect(()=>{const box=dialog.current;box.showModal();return()=>box.close();},[]);
  async function take(file){
    if(!file||busy)return;
    if(!file.type.startsWith('image/'))return fail('Choose a picture.');
    setBusy('Preparing image…');fail('');setImage('');setRows([]);
    try{
      if(file.size>20*1024*1024)throw Error('Select an image smaller than 20 MB.');
      const bitmap=await createImageBitmap(file);
      const scale=Math.min(1,1900/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
      setImage(canvas.toDataURL('image/jpeg',0.93));
    }catch(e){fail(e.message);}finally{setBusy('');}
  }
  async function read(){
    setBusy('Reading…');fail('');
    try{
      const r=await api.schedule.parseImages({mode,image:image.split(',')[1]});
      if(!r?.rows?.length)throw Error(r?.error||'No classes detected.');
      setRows(r.rows);
    }catch(e){fail(e.message);}finally{setBusy('');}
  }
  async function save(){
    setBusy('Saving…');fail('');
    try{
      const r=await api.schedule.importImageRows(rows);
      if(!r?.ok)throw Error(r?.error||'Could not save classes.');
      onImported(r.count+' '+(r.count===1?'class':'classes')+' added'+(r.skipped?' · '+r.skipped+' already saved':''));
    }catch(e){fail(e.message);}finally{setBusy('');}
  }
  const update=(i,k,v)=>setRows(old=>old.map((r,j)=>i===j?{...r,[k]:v}:r));
  const valid=rows.every(r=>r.day_order&&r.subject.trim()&&r.start_time&&r.start_time<r.end_time);
  const stage=rows.length?'check':image?'read':'pick';
  return <dialog className="adret-sheet import-sheet" data-stage={stage} ref={dialog} onCancel={e=>busy==='Saving…'?e.preventDefault():onClose()} aria-label="Import classes"
    onPaste={e=>{const pasted=e.clipboardData.files[0];if(stage!=='check'&&pasted){e.preventDefault();take(pasted);}}}>
    <header><h2>{stage==='check'?rows.length+(rows.length===1?' class':' classes')+' found':'Import classes'}</h2>
      {stage==='check'&&<button className="ghost small" onClick={()=>setRows(r=>[...r,{...EMPTY,day_order:mode==='week'?6:1}])}>Add row</button>}
      <button className="ghost small icon-only" onClick={onClose} disabled={busy==='Saving…'} aria-label="Close">×</button></header>
    {stage==='pick'&&<div className="course-drop" data-over={over||undefined} onDragOver={e=>{e.preventDefault();setOver(true);}} onDragLeave={()=>setOver(false)}
      onDrop={e=>{e.preventDefault();setOver(false);take(e.dataTransfer.files[0]);}}>
      <Spot name="calendar" title="Drop a picture of your timetable">or paste it here</Spot>
      <button type="button" className="primary" onClick={()=>file.current.click()}>Choose a picture</button>
      <input type="file" hidden ref={file} accept="image/png,image/jpeg,image/webp,image/bmp" disabled={!!busy} onChange={e=>{const picked=e.target.files[0];e.target.value='';take(picked);}}/></div>}
    {image&&<img src={image} alt="Your timetable" className="import-preview"/>}
    {stage==='read'&&<footer>
      <SegmentedTabs label="Days in the timetable" value={mode} onChange={setMode} items={[{key:'rotation',label:'Day orders 1–5'},{key:'week',label:'Monday to Sunday'}]}/>
      <button className="ghost" disabled={!!busy} onClick={()=>setImage('')}>Another picture</button>
      <button className="primary" disabled={!!busy} onClick={read}>{busy||'Read it'}</button></footer>}
    {stage==='check'&&<><div className="import-rows">
      {rows.map((r,i)=><div key={i} className="import-row">
        <select aria-label={'Day '+(i+1)} value={r.day_order} onChange={e=>update(i,'day_order',+e.target.value)}><option value={0}>Day…</option>{orders.filter(k=>mode==='week'?k>5:k<=5).map(k=><option value={k} key={k}>{days[k]}</option>)}</select>
        {[['subject','Subject'],['start_time','Start'],['end_time','End'],['room','Room'],['code','Code']].map(([k,name])=><input key={k} aria-label={name+' '+(i+1)} placeholder={name} value={r[k]||''} type={k.includes('time')?'time':'text'} onChange={e=>update(i,k,e.target.value)}/>)}
        <button aria-label={'Remove row '+(i+1)} className="ghost small icon-only" onClick={()=>setRows(old=>old.filter((_,j)=>j!==i))}>×</button>
      </div>)}</div>
      <footer><button className="ghost" disabled={!!busy} onClick={()=>setRows([])}>Read again</button>{!valid&&<small role="alert">Every row needs a day, a subject and times.</small>}<button className="primary" disabled={!!busy||!valid} onClick={save}>{busy||'Add to schedule'}</button></footer>
    </>}
    {error&&<p role="alert">{error}</p>}
  </dialog>;
}

function ClassModal({ initial, onClose, onSave, onDelete }) {
  const [row, setRow] = useState(initial);
  function set(k, v) { setRow((r) => ({ ...r, [k]: v })); }
  return (
    <div className="modal-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={row.id ? "Edit class" : "New class"}>
        <h3>{row.id ? "Edit class" : "New class"}</h3>
        <div className="grid-2">
          <div className="form-row">
            <label>Repeats on</label>
            <select value={row.day_order} onChange={(e) => set("day_order", +e.target.value)}>
              {orders.map((i) => <option key={i} value={i}>{days[i]}</option>)}
            </select>
          </div>
          <div className="form-row">
            <label>Kind</label>
            <select value={row.kind || "lecture"} onChange={(e) => set("kind", e.target.value)}>
              <option value="lecture">lecture</option>
              <option value="lab">lab</option>
              <option value="tutorial">tutorial</option>
            </select>
          </div>
        </div>
        <div className="form-row">
          <label>Subject (short)</label>
          <input value={row.subject} onChange={(e) => set("subject", e.target.value)} />
        </div>
        <div className="grid-2">
          <div className="form-row">
            <label>Course code</label>
            <input value={row.code || ""} onChange={(e) => set("code", e.target.value)} />
          </div>
          <div className="form-row">
            <label>Slot</label>
            <input value={row.slot || ""} onChange={(e) => set("slot", e.target.value)} />
          </div>
        </div>
        <div className="grid-2">
          <div className="form-row">
            <label>Start</label>
            <input type="time" value={row.start_time} onChange={(e) => set("start_time", e.target.value)} />
          </div>
          <div className="form-row">
            <label>End</label>
            <input type="time" value={row.end_time} onChange={(e) => set("end_time", e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <label>Room</label>
          <input value={row.room || ""} onChange={(e) => set("room", e.target.value)} />
        </div>
        <div className="form-row">
          <label>Faculty</label>
          <input value={row.faculty || ""} onChange={(e) => set("faculty", e.target.value)} />
        </div>
        <div className="form-row">
          <label>Note</label>
          <input value={row.note || ""} onChange={(e) => set("note", e.target.value)} />
        </div>
        <div className="row" style={{ marginTop: 16, justifyContent: "flex-end" }}>
          {onDelete && <button type="button" className="ghost danger" style={{ marginRight: "auto" }} onClick={onDelete}>Delete</button>}
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => onSave(row)} disabled={!row.subject?.trim() || !row.start_time || !row.end_time}>Save</button>
        </div>
      </div>
    </div>
  );
}
