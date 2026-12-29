const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
const {read,cells}=require('../electron/services/health-import.cjs'),{entries}=require('../electron/services/zip-file.cjs');
const box=fs.mkdtempSync(path.join(os.tmpdir(),'adret-import-'));test.after(()=>fs.rmSync(box,{recursive:true,force:true}));
const sec=(d,h,m=0)=>Math.floor(+new Date(2026,2,d,h,m)/1000),utc=d=>Date.UTC(2026,2,d)/1000;
const quote=v=>'"'+JSON.stringify(v).replaceAll('"','""')+'"';
const line=(sid,key,time,value)=>`1,${sid},${key},${time},${quote(value)},${time}`;
const start=sec(4,23,30),item=(state,from,to)=>({state,start_time:start+from*60,end_time:start+to*60});
const readings=['Uid,Sid,Key,Time,Value,UpdateTime',
  line('watch','steps',sec(5,9),{steps:700,distance:500,calories:20}),line('watch','steps',sec(5,9,1),{steps:300,distance:200}),line('phone','steps',sec(5,9),{steps:650,distance:450}),
  line('watch','heart_rate',sec(5,9),{time:sec(5,9),bpm:70}),line('watch','heart_rate',sec(5,9,10),{bpm:90}),line('watch','heart_rate',sec(5,10),{bpm:0}),line('watch','resting_heart_rate',sec(5,8),{bpm:58}),
  line('watch','stress',sec(5,9),{stress:30}),line('watch','single_stress',sec(5,9,20),{stress:50}),line('watch','spo2',sec(5,3),{spo2:97}),
  line('watch','sleep',sec(5,7),{bedtime:start,wake_up_time:start+400*60,duration:390,sleep_deep_duration:90,sleep_light_duration:200,sleep_rem_duration:100,sleep_awake_duration:10,items:[item(3,0,90),item(2,90,290),item(5,290,300),item(4,300,400)]}),
  'broken line','1,watch,steps,abc,"{}",1',''].join('\r\n');
const reports=['Uid,Sid,Tag,Key,Time,Value,UpdateTime',
  `1,watch,daily_report,steps,${utc(5)},${quote({steps:1234,distance:900,calories:55})},1`,`1,watch,daily_report,steps,${utc(6)},${quote({steps:8000,distance:6000,calories:210})},1`,
  `1,watch,daily_report,heart_rate,${utc(5)},${quote({avg_hr:75,avg_rhr:57,max_hr:{bpm:150},min_hr:{bpm:48}})},1`,`1,watch,weekly_report,steps,${utc(7)},${quote({steps:99999})},1`].join('\n');
const sport=['Uid,Sid,Key,Time,Category,Value,UpdateTime',`1,watch,outdoor_running,${sec(5,18)},running,${quote({start_time:sec(5,18),duration:1800,distance:5000,calories:320})},1`].join('\n');
const folder=path.join(box,'in');fs.mkdirSync(folder);
for(const [name,text] of [['hlth_center_fitness_data',readings],['hlth_center_aggregated_fitness_data',reports],['hlth_center_sport_record',sport]])fs.writeFileSync(path.join(folder,`20260401_1_MiFitness_${name}.csv`),text);
fs.writeFileSync(path.join(folder,'readme.txt'),'');
function check(days){
  const d=days['2026-03-05'];
  assert.equal(d.steps,1000,'the watch and the phone counted the same walk');assert.equal(d.hours[9],1000);assert.equal(d.meters,700);assert.equal(d.kcal,55,'the daily report fills the gap');
  assert.deepEqual(d.pulse,[[540,80]]);assert.equal(d.hr.rest,58);assert.equal(d.hr.max,90);assert.deepEqual(d.strain,[[540,40]]);assert.equal(d.stress,40);assert.equal(d.spo2,97);
  assert.equal(d.sleep.minutes,390);assert.deepEqual(d.sleep.stages.map(s=>s[0]),['deep','light','awake','rem']);assert.deepEqual(d.workouts[0],{at:sec(5,18)*1000,name:'Running',minutes:30,meters:5000,kcal:320});
  assert.equal(days['2026-03-06'].steps,8000);assert.equal(days['2026-03-07'],undefined);
}
test('one unpacked file is enough, and any other is refused',async()=>{
  const days=await read(path.join(folder,'20260401_1_MiFitness_hlth_center_fitness_data.csv'));assert.equal(days['2026-03-05'].steps,1000);
  await assert.rejects(read(path.join(folder,'readme.txt')),/Choose the zip/);
  assert.deepEqual(cells('a,"b ""c"", d",,e'),['a','b "c", d','','e']);assert.deepEqual(cells('"open'),['open']);
});
// The Mac version of the packer comes without the right to run.
let packer='';try{packer=require('7zip-bin').path7za;if(!fs.existsSync(packer))packer='';else if(process.platform!=='win32')fs.chmodSync(packer,0o755);}catch{/* not installed */}
for(const [name,args,secret] of [['open',[]],['old lock',['-pab12CD','-mem=ZipCrypto'],'ab12CD'],['AES',['-pab12CD','-mem=AES256'],'ab12CD'],['stored',['-mx=0']]])test('a whole export, '+name,{skip:!packer&&'no packer here'},async()=>{
  const file=path.join(box,name.replace(' ','-')+'.zip');execFileSync(packer,['a','-tzip',...args,file,folder],{stdio:'ignore'});
  assert.equal(entries(file).filter(e=>/csv$/.test(e.name)).length,3);let share=0;
  if(secret){
    await assert.rejects(read(file),e=>e.password&&/needs the password/.test(e.message));
    for(const wrong of ['nope','ab12cd','x','12345678'])await assert.rejects(read(file,{password:wrong}),e=>e.password&&/not the password/.test(e.message),wrong);
  }
  check(await read(file,{password:secret,onShare:s=>share=s}));assert.ok(share>.5);
});
test('a file that is no zip says so',async()=>{const f=path.join(box,'x.zip');fs.writeFileSync(f,'hello');await assert.rejects(read(f),/not a zip/);});
test('a big export is read piece by piece',{skip:!packer&&'no packer here'},async()=>{
  const big=path.join(box,'big');fs.mkdirSync(big);const out=fs.createWriteStream(path.join(big,'1_MiFitness_hlth_center_fitness_data.csv'));out.write('Uid,Sid,Key,Time,Value,UpdateTime\n');
  for(let d=0;d<120;d++){let part='';for(let m=0;m<1440;m++)part+=line('w',m%2?'steps':'heart_rate',Math.floor(+new Date(2025,8,1+d,0,m)/1000),m%2?{steps:10,distance:7}:{bpm:60+m%40})+'\n';out.write(part);}
  await new Promise(r=>{out.on('close',r);out.end();});const file=path.join(box,'big.zip');execFileSync(packer,['a','-tzip','-psecret','-mem=AES256',file,big],{stdio:'ignore'});
  const days=await read(file,{password:'secret'});assert.equal(Object.keys(days).length,120);assert.equal(days['2025-10-10'].steps,7200);assert.equal(days['2025-10-10'].pulse.length,48);
});
const table=(name,text)=>{const f=path.join(box,name);fs.writeFileSync(f,text);return read(f);};
test('a table with a row for each day',async()=>{
  const days=await table('own.csv','\uFEFFDate,Steps,Distance (km),Calories,Asleep,Awake at,Sleep,Deep sleep,Resting pulse,Mood\r\n2026-03-05,"8,214",5.9,310,23:40,07:05,7h 12m,1:30,58,good\r\n2026-03-06,,,,00:15,07:30,,,,\r\nnot a day,1\r\n');
  const d=days['2026-03-05'];assert.deepEqual([d.steps,d.meters,d.kcal,d.hr.rest],[8214,5900,310,58]);
  assert.equal(d.sleep.start,+new Date(2026,2,4,23,40),'asleep the evening before');assert.equal(d.sleep.end,+new Date(2026,2,5,7,5));assert.deepEqual([d.sleep.minutes,d.sleep.deep],[432,90]);
  assert.equal(days['2026-03-06'].sleep.start,+new Date(2026,2,6,0,15),'asleep after midnight');assert.equal(days['2026-03-06'].steps,undefined);assert.equal(Object.keys(days).length,2);
  assert.equal((await table('semi.csv','day;distance (miles);pulse\n2026-03-05;2,5;71'))['2026-03-05'].meters,2.5*1609.34);
});
test('a table that cannot be read says why',async()=>{
  await assert.rejects(table('none.csv','steps,km\n1,2'),/needs a first row/);await assert.rejects(table('dates.csv','date,steps\n05/03/2026,1'),/like 2026-03-05/);
  const {minutes,clock}=require('../electron/services/health-table.cjs');
  assert.deepEqual(['7h','45m','7h 5m','90','',undefined,'soon'].map(minutes),[420,45,425,90,undefined,undefined,undefined]);
  assert.deepEqual(['11:40 PM','12:05 am','7.30','25:00'].map(clock),[1420,5,450,undefined]);
});
