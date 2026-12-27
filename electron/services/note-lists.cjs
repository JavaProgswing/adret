// Checklists found inside notes: which ones Notes shows, and small edits to them.
// Every edit changes one line of the file. The rest of the note stays as it was.
const db=require('./db.cjs');
const notes=require('./notes.cjs');
const KEY='notes.lists',FRESH=60*864e5;
const BOX=/^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\]\s+)(.*)$/;

const choices=()=>{try{return JSON.parse(db.getSetting(KEY)||'{}')||{};}catch{return {};}};
// Work on the text without its line ending, and put the ending back unchanged.
const split=body=>body.split('\n').map(l=>l.endsWith('\r')?{text:l.slice(0,-1),end:'\r'}:{text:l,end:''});
const join=lines=>lines.map(l=>l.text+l.end).join('\n');
function items(body){
  let code=false;
  return split(body).flatMap(({text},line)=>{
    if(/^\s*(```|~~~)/.test(text)){code=!code;return [];}
    const m=code?null:BOX.exec(text);
    return m&&m[4].trim()?[{line,raw:text,text:m[4].trim(),done:m[2]!==' ',depth:Math.min(3,Math.floor(/^\s*/.exec(text)[0].replace(/\t/g,'  ').length/2))}]:[];
  });
}
/** Lists in use come first by date. One untouched for two months waits in `others` until it is asked for. */
function overview(now=Date.now()){
  const chosen=choices(),lists=[],others=[];
  for(const n of notes.list({limit:2000})||[]){
    const all=items(n.body||'');
    if(!all.length)continue;
    const open=all.some(i=>!i.done),fresh=now-Date.parse(n.updated_at)<FRESH;
    const row={id:n.id,title:n.title,folder:n.folder||null,total:all.length,done:all.filter(i=>i.done).length};
    if(chosen[n.id]??(open&&fresh&&all.length>1))lists.push({...row,items:all});else others.push(row);
  }
  return {lists,others,undo:!!last};
}
function show({id,on}={}){
  if(!notes.get(id))throw Error('This note was moved or deleted.');
  const chosen=choices();
  chosen[id]=!!on;
  db.setSetting(KEY,JSON.stringify(chosen));
  return overview();
}
function clean(text){
  const t=String(text??'').replace(/\s+/g,' ').trim();
  if(!t)throw Error('Write something first.');
  if(t.length>400)throw Error('Keep it under 400 characters.');
  return t;
}
let last=null;
/** action: tick | rename | remove | add. `raw` is the line as it was shown, so an edit made in Obsidian meanwhile is never overwritten. */
function edit({id,action,line,raw,text}={}){
  const note=notes.get(id);
  if(!note)throw Error('This note was moved or deleted.');
  let lines=split(note.body||'');
  if(lines.length===1&&!lines[0].text)lines=[];
  if(action==='add'){
    const all=items(note.body||''),after=all.filter(i=>!i.depth).at(-1)||all.at(-1);
    const at=all.length?all.at(-1).line+1:lines.length,end=lines[Math.max(0,at-1)]?.end||lines[0]?.end||'';
    const lead=after?/^(\s*(?:[-*+]))/.exec(after.raw)?.[1]||'-':'-';
    // The last line of a file may have no ending of its own.
    if(at===lines.length&&at>0&&at>1)lines[at-1].end=lines[0].end;
    lines.splice(at,0,{text:lead+' [ ] '+clean(text),end:at===lines.length?'':end});
  }else{
    const m=lines[line]&&lines[line].text===raw&&BOX.exec(raw);
    if(!m)return {...overview(),changed:true};
    if(action==='tick')lines[line].text=m[1]+(m[2]===' '?'x':' ')+m[3]+m[4];
    else if(action==='rename')lines[line].text=m[1]+m[2]+m[3]+clean(text);
    else if(action==='remove')lines.splice(line,1);
    else throw Error('Unknown change');
  }
  const body=join(lines);
  if(!notes.update(id,{body}))throw Error('Could not save the note.');
  last={id,before:note.body,after:body};
  // A list someone is working on stays, even once it is finished.
  const chosen=choices();
  if(chosen[id]==null)db.setSetting(KEY,JSON.stringify({...chosen,[id]:true}));
  return overview();
}
function undo(){
  const was=last;last=null;
  if(!was||notes.get(was.id)?.body!==was.after)return {...overview(),changed:true};
  notes.update(was.id,{body:was.before});
  return overview();
}
function create(title){
  const made=notes.create({title:clean(title).slice(0,80),body:'',folder:null});
  if(!made?.id)throw Error('Could not create the list.');
  db.setSetting(KEY,JSON.stringify({...choices(),[made.id]:true}));
  return {id:made.id,title:made.title};
}
module.exports={overview,show,edit,undo,create,items};
