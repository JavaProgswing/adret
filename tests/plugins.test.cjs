const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const {DatabaseSync}=require('node:sqlite');
const d=new DatabaseSync(':memory:'),settings={};
d.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
d.transaction=fn=>(...a)=>{d.exec('BEGIN');try{const r=fn(...a);d.exec('COMMIT');return r;}catch(e){d.exec('ROLLBACK');throw e;}};
const task=id=>d.prepare('SELECT * FROM tasks WHERE id=?').get(id);
const db={_db:()=>d,getSetting:k=>settings[k]||'',setSetting:(k,v)=>{settings[k]=v;},
  createTask:t=>task(Number(d.prepare('INSERT INTO tasks(title,deadline) VALUES(?,?)').run(t.title,t.deadline).lastInsertRowid)),
  updateTask:(id,p)=>d.prepare('UPDATE tasks SET deadline=? WHERE id=?').run(p.deadline,id)};
const load=Module._load;
Module._load=function(name,...rest){return /db\.cjs$/.test(name)?db:load.call(this,name,...rest);};
const rules=require('../electron/services/plugin-rules.cjs'),plugins=require('../electron/services/plugins.cjs'),check=require('../tools/check-plugin.cjs');
const base={api:1,id:'my-college',name:'My College',gives:['classes','tasks'],hosts:['portal.example.edu']};
const EXAMPLE=path.join(__dirname,'../plugins/example');

test('a plugin reaches only the sites it names, and only over https',()=>{
  const ok=a=>rules.mayReach(['portal.example.edu','*.zoho.com'],a);
  assert.ok(ok('https://portal.example.edu/x'));assert.ok(ok('https://a.b.zoho.com/'));
  for(const a of ['http://portal.example.edu/','https://example.edu/','https://portal.example.edu.evil.com/','https://evilzoho.com/','https://zoho.com/','https://user:pw@portal.example.edu/','https://portal.example.edu:8443/','file:///C:/x','javascript:1','nonsense'])assert.ok(!ok(a),a);
});
test('plugin.json says what is wrong with it',()=>{
  assert.equal(rules.manifest(base).id,'my-college');
  const bad=(patch,re)=>assert.throws(()=>rules.manifest({...base,...patch}),re);
  bad({api:2},/api/);bad({id:'../up'},/id/);bad({name:''},/name/);bad({gives:['passwords']},/gives/);
  for(const h of [[],['*'],['*.com '],['localhost'],['127.0.0.1'],['https://x.edu']])bad({hosts:h},/hosts/);
  bad({signIn:{url:'https://elsewhere.com/login'}},/signIn/);bad({options:[{key:'a',choices:[['x','X']]}]},/more than one/);
});
test('rows that make no sense are refused by number, and extra kinds are ignored',()=>{
  const p=rules.manifest(base),one={weekday:1,start:'09:00',end:'10:00',name:'Calculus'};
  const bad=(patch,re)=>assert.throws(()=>rules.result({classes:[one,{...one,...patch}]},p),re);
  bad({weekday:9},/classes row 2/);bad({start:'9am'},/24 hour/);bad({end:'08:00'},/24 hour/);bad({name:''},/no name/);
  assert.throws(()=>rules.result({tasks:[{title:'x'}]},p),/key/);assert.throws(()=>rules.result({tasks:[{key:'1',title:'x',due:'2027-02-30'}]},p),/due/);
  assert.throws(()=>rules.result({classes:Array(201).fill(one)},p),/limited to 200/);assert.throws(()=>rules.result(null,p),/nothing/);
  const r=rules.result({classes:[one],days:[{date:'2027-01-01',dayOrder:1}],tasks:[{key:1,title:'T',link:'javascript:alert(1)'}]},p);
  assert.equal(r.classes[0].day_order,6);assert.deepEqual(r.days,[],'it never said it gives days');assert.equal(r.tasks[0].link,null);
});
test('the example plugin works as the guide says',async()=>{
  const {plugin,result}=await check(EXAMPLE,'2027-01-10',{group:'a'});
  assert.equal(plugin.name,'Example College');
  assert.deepEqual(result.classes.map(c=>[c.day_order,c.subject]),[[6,'Calculus'],[7,'Physics Lab']]);
  assert.deepEqual(result.tasks,[{key:'42',title:'Problem set 3',due:'2027-02-01',course:null,link:'https://portal.example.edu/a/42'}]);
});
test('adding, using and removing a plugin, with assignments as tasks',async()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'adret-plugins-'));plugins.setHome(home);
  try{
    assert.throws(()=>plugins.add(path.join(__dirname)),/plugin.json is missing/);
    assert.throws(()=>plugins.add(path.join(__dirname,'../plugins/srm-academia')),/built in/);
    assert.equal(plugins.add(EXAMPLE).on,true);
    assert.deepEqual(fs.readdirSync(path.join(home,'example-college')).sort(),['plugin.js','plugin.json'],'saved pages are not copied');
    let due='2027-02-01';const run=async()=>({classes:[{weekday:1,start:'09:00',end:'10:00',name:'Calculus'}],tasks:[{key:'42',title:'Problem set 3',due}]});
    const first=await plugins.sync('example-college',run);assert.deepEqual([first.ok,first.added,first.courses],[true,1,1]);
    const row=()=>d.prepare("SELECT * FROM tasks WHERE title='Problem set 3'").all();
    assert.equal((await plugins.sync('example-college',run)).added,0);assert.equal(row().length,1);
    due='2027-02-05';await plugins.sync('example-college',run);assert.equal(row()[0].deadline,'2027-02-05','the college moved it');
    d.prepare("UPDATE tasks SET deadline='2027-02-03'").run();due='2027-02-08';await plugins.sync('example-college',run);assert.equal(row()[0].deadline,'2027-02-03','your own date stays');
    d.prepare('DELETE FROM tasks').run();await plugins.sync('example-college',run);assert.equal(row().length,0,'a deleted assignment does not come back');
    assert.match((await plugins.sync('example-college',async()=>({classes:[{weekday:0}]}))).error,/classes row 1/);
    assert.equal(d.prepare("SELECT COUNT(*) n FROM classes WHERE source='example-college'").get().n,1,'a bad read changes nothing');
    assert.throws(()=>plugins.remove('srm-academia'),/built in/);
    plugins.remove('example-college');assert.ok(!fs.existsSync(path.join(home,'example-college')));assert.throws(()=>plugins.find('example-college'),/not here/);
  }finally{fs.rmSync(home,{recursive:true,force:true});}
});
