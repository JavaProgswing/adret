// Checks a plugin without Adret: `npm run plugin:check -- <folder>`.
// Reads plugin.json, then runs plugin.js against the pages saved in its `pages` folder:
// https://portal.example.edu/some/home?x=1 is answered with pages/home.html.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const load=Module._load;
Module._load=function(name,...rest){return /db\.cjs$/.test(name)?{getSetting:()=>'1',setSetting(){}}:load.call(this,name,...rest);};
const {readFolder}=require('../electron/services/plugins.cjs'),rules=require('../electron/services/plugin-rules.cjs'),{run}=require('../electron/services/plugin-page.cjs');
async function check(folder,today=new Date().toLocaleDateString('en-CA'),options={}){
  const p=readFolder(folder),pages=path.join(folder,'pages');
  if(!fs.existsSync(pages))return {plugin:p,result:null};
  const get=async address=>{
    if(!rules.mayReach(p.hosts,address))throw Error(`"hosts" does not cover ${address}`);
    const file=path.join(pages,(new URL(address).pathname.split('/').filter(Boolean).pop()||'index').replace(/[^\w.-]/g,'_')+'.html');
    return fs.existsSync(file)?{status:200,url:address,text:fs.readFileSync(file,'utf8')}:{status:404,url:address,text:''};
  };
  return {plugin:p,result:rules.result(await run(p,{today,options},get),p)};
}
module.exports=check;
if(require.main===module)check(path.resolve(process.argv[2]||'.')).then(({plugin,result})=>{
  console.log(`${plugin.name} ${plugin.version}: plugin.json is fine.`);
  if(!result)return console.log('No "pages" folder, so plugin.js was not run.');
  console.log(`Read ${result.classes.length} classes, ${result.days.length} days, ${result.tasks.length} tasks.`);
  for(const c of result.classes.slice(0,8))console.log(`  ${c.day_order>5?['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][c.day_order-6]:'Day order '+c.day_order}  ${c.start_time}-${c.end_time}  ${c.subject}${c.room?'  '+c.room:''}`);
  for(const t of result.tasks.slice(0,5))console.log(`  Task: ${t.title}${t.due?'  due '+t.due:''}`);
}).catch(e=>{console.error('✖ '+e.message);process.exitCode=1;});
