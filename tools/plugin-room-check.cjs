// Proves the page plugins run in is closed: `npx electron tools/plugin-room-check.cjs`.
// Runs the example plugin in it, then one that tries every way out.
const path=require('node:path'),fs=require('node:fs'),Module=require('node:module');
const load=Module._load;
Module._load=function(name,...rest){return /db\.cjs$/.test(name)?{getSetting:()=>'1',setSetting(){}}:load.call(this,name,...rest);};
const {app}=require('electron');
const assert=require('node:assert/strict');
const {readFolder}=require('../electron/services/plugins.cjs'),{run}=require('../electron/services/plugin-run.cjs');
const EXAMPLE=path.join(__dirname,'..','plugins','example');
const plugin=(code,more={})=>({id:'room-check',name:'Room check',hosts:['portal.example.edu'],code,...more});
const told={today:'2027-01-10',options:{group:'b'}};
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
  const home=async(_p,url)=>({status:200,url,text:fs.readFileSync(path.join(EXAMPLE,'pages','home.html'),'utf8')});
  const good=await run(readFolder(EXAMPLE),told,{fetch:home});
  assert.deepEqual(good.classes.map(c=>c.name),['Calculus','Physics Lab']);assert.equal(good.tasks[0].due,'2027-02-01');
  const tried=await run(plugin(`module.exports={async read(adret){
    const t=async f=>{try{return String(await f()).slice(0,60)}catch(e){return 'refused'}};
    return {node:typeof require+typeof process,net:await t(()=>fetch('https://example.com').then(r=>r.status)),
      xhr:await t(()=>new Promise((ok,no)=>{const x=new XMLHttpRequest();x.onload=()=>ok(x.status);x.onerror=no;x.open('GET','https://example.com');x.send();})),
      image:await t(()=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok('loaded');i.onerror=no;i.src='https://example.com/a.png';})),
      open:await t(()=>window.open('https://example.com')||'refused'),store:await t(()=>localStorage.length),app:typeof window.api+typeof window.adret,
      other:await t(()=>adret.get('https://example.com/').then(r=>r.status)),file:await t(()=>adret.get('file:///C:/Windows/win.ini').then(r=>r.status))};
  }};`),told);
  assert.deepEqual(tried,{node:'undefinedundefined',net:'refused',xhr:'refused',image:'refused',open:'refused',store:'refused',app:'undefinedundefined',other:'refused',file:'refused'});
  await assert.rejects(run(plugin('module.exports={read(adret){adret.signedOut()}}'),told),e=>e.needsLogin===true);
  await assert.rejects(run(plugin('module.exports={read(){throw Error("The portal is closed.")}}'),told),/The portal is closed/);
  await assert.rejects(run(plugin('oops ('),told));
  console.log('ok: the example ran, and nothing got out');app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
