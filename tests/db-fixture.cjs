// The real db.cjs on Node's own SQLite, in a fresh temporary folder.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const {DatabaseSync}=require('node:sqlite');
class Database{
  constructor(file){this.c=new DatabaseSync(file);}
  exec(sql){this.c.exec(sql);return this;}
  pragma(sql){try{return this.c.prepare('PRAGMA '+sql).all();}catch{this.c.exec('PRAGMA '+sql);return [];}}
  prepare(sql){const s=this.c.prepare(sql);s.setAllowUnknownNamedParameters?.(true);return {run:(...a)=>s.run(...a),get:(...a)=>s.get(...a),all:(...a)=>s.all(...a).map(r=>({...r})),pluck(){return this;}};}
  transaction(fn){let depth=0;return (...a)=>{if(depth++)return fn(...a);this.c.exec('BEGIN');try{const r=fn(...a);this.c.exec('COMMIT');return r;}catch(e){this.c.exec('ROLLBACK');throw e;}finally{depth--;}};}
  close(){this.c.close();}
}
module.exports=async function open(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'adret-db-'));
  process.env.ADRET_DB_DIR=dir;
  const load=Module._load;
  Module._load=function(id,...rest){
    if(id==='better-sqlite3')return Database;
    if(id==='electron')return {app:{getPath:()=>dir},safeStorage:{isEncryptionAvailable:()=>false}};
    return load.call(this,id,...rest);
  };
  const root=path.join(__dirname,'../electron/services');
  for(const key of Object.keys(require.cache))if(key.startsWith(root))delete require.cache[key];
  const db=require('../electron/services/db.cjs');
  await db.init();
  return {db,dir,service:name=>require('../electron/services/'+name+'.cjs'),
    close(){Module._load=load;try{db._db().close();}catch{}fs.rmSync(dir,{recursive:true,force:true});}};
};
