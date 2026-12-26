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
    if (!confirm("Delete this class?")) return;
    await api.schedule.delete(id);
    reload();
  }

  const byDay = new Map(orders.map((d) => [d, rows.filter((r) => r.day_order === d)]));

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="row between">
        <div className="card-title">Class schedule</div>
        <div className="row" style={{ gap: 6 }}>
          <button onClick={() => setShowImageImport(true)}>Import from image</button>
          <button className="primary" onClick={() => setDraft(EMPTY)}>+ Add class</button>
        </div>
      </div>
      {message&&<p role="status">{message}</p>}
      {!rows.length&&<p>No classes yet.</p>}

      {orders.filter(d=>byDay.get(d)?.length).map((d) => (
        <div key={d} style={{ marginTop: 14 }}>
          <strong>{days[d]}</strong>
          <div>
            {(byDay.get(d) || []).length === 0 && <div className="muted sub" style={{ marginTop: 6 }}>Nothing yet.</div>}
            {(byDay.get(d) || []).map((r) => (
              <div key={r.id} className="row" style={{ alignItems: "center", margin: "6px 0", gap: 8 }}>
                <span className="pill mono">{r.start_time}–{r.end_time}</span>
                <div style={{ flex: 1 }}>
                  <div className="title">{r.subject}</div>
                  <div className="sub muted">
                    {r.code || "-"}{r.slot ? ` · slot ${r.slot}` : ""}{r.room ? ` · ${r.room}` : ""}{r.faculty ? ` · ${r.faculty}` : ""}
                  </div>
                </div>
                <span className="pill">{r.kind}</span>
                <button className="ghost" onClick={() => setDraft(r)}>Edit</button>
                <button className="ghost" onClick={() => del(r.id)} title="Delete">✕</button>
              </div>
            ))}
          </div>
        </div>
      ))}

      {draft && <ClassModal initial={draft} onClose={() => setDraft(null)} onSave={saveRow} />}
      {showImageImport && (
        <ImageImportModal
          onClose={() => setShowImageImport(false)}
          onImported={msg => { notice(msg); setShowImageImport(false); reload(); }}
        />
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
export function ImageImportModal({onClose,onImported}){
  const dialog=React.useRef(null);
  const [image,setImage]=useState(''),[mode,setMode]=useState('rotation'),[rows,setRows]=useState([]);
  const [busy,setBusy]=useState(''),[error,fail]=useState('');
  useEffect(()=>{const box=dialog.current;box.showModal();return()=>box.close();},[]);
  async function pick(e){
    const file=e.target.files[0];e.target.value='';
    if(!file)return;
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
    setBusy('Reading locally with Ollama…');fail('');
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
  return <dialog className="apex-sheet import-sheet" ref={dialog} onCancel={onClose} aria-label="Import class schedule">
    <div className="desk-row"><h2 className="fill">Import class schedule</h2><button className="ghost small" onClick={onClose} disabled={busy==='Saving…'}>Close</button></div>
    {!rows.length&&<div className="desk-row">
      <label className="fill">Schedule type<select aria-label="Schedule type" value={mode} onChange={e=>setMode(e.target.value)} disabled={!!busy}>
        <option value="rotation">Day orders 1–5</option><option value="week">Monday–Sunday</option></select></label>
      <label className="fill">Timetable image<input type="file" accept="image/png,image/jpeg,image/webp,image/bmp" disabled={!!busy} onChange={pick}/></label>
    </div>}
    {image&&<img src={image} alt="Timetable to compare against the extracted rows" className="import-preview"/>}
    {!rows.length?<div className="desk-row"><span className="fill subtle">Uses a local vision model. Your image stays on this computer.</span><button className="primary" disabled={!image||!!busy} onClick={read}>Read schedule</button></div>:<>
      <div className="desk-row"><strong className="fill">Review classes · {rows.length}</strong>
        <button className="ghost small" onClick={()=>setRows([])}>Start over</button>
        <button className="ghost small" onClick={()=>setRows(r=>[...r,{...EMPTY,day_order:mode==='week'?6:1}])}>Add row</button></div>
      {rows.map((r,i)=><div key={i} className="import-row">
        <select aria-label={'Day '+(i+1)} value={r.day_order} onChange={e=>update(i,'day_order',+e.target.value)}><option value={0}>Day…</option>{orders.filter(k=>mode==='week'?k>5:k<=5).map(k=><option value={k} key={k}>{days[k]}</option>)}</select>
        {['subject','start_time','end_time','room','code'].map(k=><input key={k} aria-label={k+' '+(i+1)} placeholder={k[0].toUpperCase()+k.slice(1)} value={r[k]||''} type={k.includes('time')?'time':'text'} onChange={e=>update(i,k,e.target.value)}/>)}
        <button aria-label={'Remove row '+(i+1)} className="ghost small" onClick={()=>setRows(old=>old.filter((_,j)=>j!==i))}>×</button>
      </div>)}
      <div className="desk-row"><small className="fill subtle">{valid?'Keeps existing classes and skips duplicates.':'Check the day, subject and times on each row.'}</small><button className="primary" disabled={!!busy||!valid} onClick={save}>Add to schedule</button></div>
    </>}
    {busy&&<p role="status">{busy}</p>}{error&&<p role="alert">{error}</p>}
  </dialog>;
}

function ClassModal({ initial, onClose, onSave }) {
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
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => onSave(row)} disabled={!row.subject?.trim() || !row.start_time || !row.end_time}>Save</button>
        </div>
      </div>
    </div>
  );
}
