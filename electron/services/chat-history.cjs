const db=require('./db.cjs');
// Stored once per successful exchange. Never save raw context or diary messages.
function database(){
  const d=db._db();
  d.exec('CREATE TABLE IF NOT EXISTS assistant_history(id TEXT PRIMARY KEY,updated INTEGER NOT NULL, payload BLOB NOT NULL)');
  d.exec('CREATE TABLE IF NOT EXISTS assistant_guidance(id INTEGER PRIMARY KEY CHECK(id=1), payload BLOB NOT NULL)');
  return d;
}
function encode(value){
  const text=JSON.stringify(value);
  // Unit tests use an in-memory SQLite database outside Electron.
  if(!process.versions.electron)return Buffer.from(text);
  const {safeStorage}=require('electron');
  if(!safeStorage.isEncryptionAvailable())throw Error('This system has no safe place for keys right now');
  return safeStorage.encryptString(text);
}
function decrypt(row){
  const data=Buffer.from(row.payload);
  return JSON.parse(process.versions.electron?require('electron').safeStorage.decryptString(data):data.toString());
}
// Guidance is deliberate, single-user context. Never learn it by mining chats.
function guidance(value){
  const d=database();
  if(value!==undefined){
    if(typeof value!=='string'||value.length>600)throw Error('Use at most 600 characters');
    if(!value.trim())d.prepare('DELETE FROM assistant_guidance').run();
    else d.prepare('INSERT OR REPLACE INTO assistant_guidance(id,payload) VALUES(1,?)').run(encode(value.trim()));
  }
  const row=d.prepare('SELECT payload FROM assistant_guidance WHERE id=1').get();
  return row?decrypt(row):'';
}
function decode(row){
  const item=decrypt(row);
  if(item.options.mode!=='work'||item.options.noteIds.length||item.options.diaryConsent||row.id!==item.id)throw Error('Invalid saved conversation');
  return {...item,updated:row.updated};
}
function read(id){
  const row=database().prepare('SELECT * FROM assistant_history WHERE id=?').get(id);
  if(!row)throw Error('Chat was removed');
  return decode(row);
}
function history(){
  const chats=database().prepare('SELECT * FROM assistant_history ORDER BY updated DESC,rowid DESC').all().map(row=>{
    try{
      const item=decode(row);
      return {id:item.id,title:item.messages[0].content.slice(0,86),recap:item.messages.some(m=>m.scheduled||m.role==='user'&&/^(?:Summarize my (?:day|week|month) using the Wrapped totals|Recap (?:today|my day)|Give me a grounded recap)/i.test(m.content)),updated:row.updated,provider:item.options.provider};
    }catch{return {id:row.id,title:'Unavailable on this computer',unavailable:true,updated:row.updated};}
  });
  return {chats,enabled:db.getSetting('assistant.history')!=='0'};
}
function write(thread){
  const {id,options,messages,saved}=thread;
  if(options.mode!=='work'||options.noteIds.length||db.getSetting('assistant.history')==='0')return false;
  database().prepare('INSERT OR REPLACE INTO assistant_history(id,updated,payload) VALUES(?,?,?)')
    .run(id,Date.now(),encode({id,options,messages,saved:[...saved]}));
  return true;
}
function remove(id){
  if(typeof id!=='string'||!id)throw Error('Choose a saved chat');
  database().prepare('DELETE FROM assistant_history WHERE id=?').run(id);
}
function purge(){database().prepare('DELETE FROM assistant_history').run();}
module.exports={guidance,read,history,write,remove,purge};