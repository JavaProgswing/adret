const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
let minutesOfWork=[];
const memory=new DatabaseSync(':memory:'),settings={},sessions=[],at=require.resolve('../electron/services/db.cjs');
memory.exec('CREATE TABLE classes(id INTEGER PRIMARY KEY,day_order INT,period INT,subject TEXT,start_time TEXT,end_time TEXT)');
require.cache[at]={id:at,filename:at,loaded:true,exports:{_db:()=>memory,getSetting:k=>settings[k]??null,setSetting:(k,v)=>{settings[k]=String(v);},deleteSetting:k=>{delete settings[k];},activityMinutes:()=>minutesOfWork,activitySessionsRange:()=>sessions}};
const files=require('../electron/services/watch-files.cjs'),x=require('../electron/services/watch-xiaomi.cjs'),bt=require('../electron/services/bluetooth-serial.cjs');
const fitness=require('../electron/services/fitness.cjs');
const KEY='00112233445566778899aabbccddeeff',MAC='02:00:00:00:00:01';
fitness._test.vault.lock=t=>Buffer.from(t).toString('base64');fitness._test.vault.unlock=t=>Buffer.from(t,'base64').toString();

// ── Made-up files, laid out the way the watch does it ─────────
const finish=b=>{const end=Buffer.alloc(4);end.writeUInt32LE(files.crc32(b));return Buffer.concat([b,end]);};
function id(at,version,what,detail,zone=22){const b=Buffer.alloc(7);b.writeInt32LE(at/1000);b.writeInt8(zone,4);b[5]=version;b[6]=what<<2|detail;return b;}
const num=(size,v)=>{const b=Buffer.alloc(size);b.writeUIntLE(v,0,size);return b;};
// 2027-01-10 00:00 at +5:30
const midnight=Date.UTC(2027,0,9,18,30);
function summary(){
  const body=[[4,9120],[2,410],[1,0],[1,58],[1,142],[4,0],[1,49],[4,0],[1,71],[1,33],[1,80],[1,5],[3,0],[2,2100],[2,0],[1,0],[1,99],[4,0],[1,93],[4,0],[1,97]].map(([s,v])=>num(s,v));
  return finish(Buffer.concat([id(midnight,3,0,1),Buffer.from([0,255,255,255]),...body]));
}
function minutes(){
  // Steps 16 bits, energy 8, unused 8, distance 16, pulse 8, and nothing else.
  const head=Buffer.from([0xba,0x0c,0xc0,0x00]),rows=[];
  for(let i=0;i<120;i++)rows.push(num(2,i<60?100:0),num(1,4),num(2,70),num(1,60+(i%2)));
  return finish(Buffer.concat([id(midnight+9*3600e3,2,0,0),Buffer.from([0]),head,...rows]));
}
function night(){
  const start=midnight-3600e3,end=midnight+6.5*3600e3,head=(type,size,ts)=>{const b=Buffer.alloc(17);b.set([0xfb,0xfa,0xfc,0xff,17]);b.writeBigInt64LE(BigInt(ts),5);b[14]=type;b.writeUInt16BE(size,15);return b;};
  const sum=Buffer.alloc(14);[420,30,240,90,90].forEach((v,i)=>sum.writeUInt16BE(v,1+i*2));
  const st=Buffer.alloc(6);[[1,120],[2,90],[3,60]].forEach(([k,m],i)=>st.writeUInt16BE(k<<12|m,i*2));
  return finish(Buffer.concat([id(start,1,8,0),Buffer.from([0,0b11100000]),Buffer.from([0]),num(4,start/1000),num(4,end/1000),head(16,14,start/1000),sum,head(17,6,start/1000),st]));
}

test('day totals, minutes and sleep are read from the files of the watch',()=>{
  const d=files.days([summary(),minutes(),night()]);
  assert.equal(Object.keys(d).join(),'2027-01-10');
  const day=d['2027-01-10'];
  assert.equal(day.steps,9120);assert.equal(day.kcal,480);assert.equal(day.spo2,97);
  assert.equal(day.hr.rest,58);assert.equal(day.hr.min,49);assert.equal(day.hr.max,142);
  assert.equal(day.hours[9],6000);assert.equal(day.hours[10],0);assert.equal(day.meters,8400);
  assert.equal(day.pulse.map(p=>p[0]).join(),'540,570,600,630');assert.ok(day.pulse.every(p=>p[1]===60||p[1]===61));
  assert.equal(day.sleep.minutes,420);assert.equal(day.sleep.deep,90);assert.equal(day.sleep.stages.map(s=>s[0]).join(),'light,deep,rem');
});
test('a damaged file is left out and the rest still counts',()=>{
  const bad=minutes();bad[30]^=1;
  const d=files.days([summary(),bad,Buffer.alloc(3)]);
  assert.equal(d['2027-01-10'].steps,9120);assert.equal(d['2027-01-10'].hours,undefined);
});
test('a summary the watch left empty gives no values',()=>{
  const b=summary().subarray(0,-4);b.set([0,0,0],8);
  assert.equal(JSON.stringify(files.days([finish(Buffer.from(b))])['2027-01-10']),'{}');
});

test('frames are found in broken-up and noisy bytes',()=>{
  const a=x.newFrame(3,7,Buffer.from([1,1,9])),b=x.oldFrame({channel:2,op:2,serial:1,type:1,body:Buffer.from('hi')});
  let r=x.nextFrame(Buffer.concat([Buffer.from([1,0xa5,3]),a,b]));
  assert.equal(r.frame.serial,7);r=x.nextFrame(r.rest);assert.equal(r.frame.body.toString(),'hi');assert.equal(r.rest.length,0);
  r=x.nextFrame(a.subarray(0,6));assert.equal(r.frame,undefined);assert.equal(r.rest.length,6);
  const bad=Buffer.from(a);bad[9]^=1;assert.equal(x.nextFrame(bad).frame,undefined);
  assert.equal(x.crc16(Buffer.from('123456789')),0xbb3d);
});
test('messages survive a round trip',()=>{
  const m=x.unpack(x.pack([[1,300],[3,'text'],[100,0],[2,{float:1.5}]]));
  assert.equal(m[1],300);assert.equal(m[3].toString(),'text');assert.equal(m[100],0);assert.equal(m[2].readFloatLE(),1.5);
  assert.throws(()=>x.unpack(Buffer.from([10,9,1])));
});

/** Plays the watch: signs in, lists its files and sends them in pieces. */
// How an invented watch is set, by the number that asks for it.
const SET=()=>({
  8:x.pack([[7,x.pack([[1,1],[2,0],[4,x.pack([[1,0],[2,90]])]])]]),
  10:x.pack([[8,x.pack([[1,0],[2,10],[3,0],[4,120],[5,x.pack([[1,0]])],[7,1],[8,x.pack([[1,0],[2,40]])],[9,2]])]]),
  12:x.pack([[9,x.pack([[1,0],[2,x.pack([[1,9],[2,0]])]])]]),14:x.pack([[10,x.pack([[1,0],[2,x.pack([[1,0],[2,80]])]])]]),21:x.pack([[13,x.pack([[1,1],[2,0]])]]),
});
function fakeWatch({key=KEY,modern=true,store=[],past=[],lose=false,set=SET(),stubborn=false}={}){
  const secret=Buffer.from(key,'hex'),log={acked:0,commands:[],resent:0,links:0,set};
  return {log,address:bt.address,shown:bt.shown,list:async()=>[],connect:async(_mac,on)=>{
    log.links++;let given=false;
    let rest=Buffer.alloc(0),serial=0,k,mine,expect=0,dropped=!lose;
    const theirs=crypto.randomBytes(16),later=b=>setImmediate(()=>{for(let i=0;i<b.length;i+=50)on.data(b.subarray(i,i+50));});
    const reply=(type,sub,fields,plain)=>{
      const body=x.pack([[1,type],[2,sub],...fields]);
      if(modern)later(x.newFrame(3,serial++,Buffer.concat([Buffer.from([1,plain?1:2]),plain?body:x.stream(k.read,body)])));
      else later(x.oldFrame({channel:1,op:2,serial:serial++,type:plain?2:1,body:plain?body:x.seal(k.read,x.longNonce(k.readNonce,0),body)}));
    };
    const piece=(b,no,total)=>{const h=Buffer.alloc(4);h.writeUInt16LE(total);h.writeUInt16LE(no,2);const body=Buffer.concat([h,b]);
      later(modern?x.newFrame(3,serial++,Buffer.concat([Buffer.from([5,2]),x.stream(k.read,body)])):x.oldFrame({channel:3,op:2,serial:serial++,type:0,body}));};
    const command=m=>{
      const type=m[1],sub=m[2];log.commands.push(type+'.'+sub);
      if(type===1&&sub===26){mine=x.unpack(x.unpack(m[3])[30])[1];k=x.keys(secret,mine,theirs);reply(1,26,[[3,x.pack([[31,x.pack([[1,theirs],[2,x.hmac(k.read,theirs,mine)]])]])]],true);}
      else if(type===1&&sub===27){
        const c=x.unpack(x.unpack(m[3])[32]);assert.ok(c[1].equals(x.hmac(k.write,mine,theirs)));
        assert.equal(x.unpack(x.open(k.write,x.longNonce(k.writeNonce,0),c[2]))[3].toString(),'PC');reply(1,27,[[3,x.pack([[8,1]])]],true);
      }
      else if(type===2&&sub===1)reply(2,1,[[4,x.pack([[2,x.pack([[1,x.pack([[1,76]])]])]])]]);
      else if(type===8&&sub===1)reply(8,1,[[10,x.pack([[2,Buffer.concat(store.map(f=>f.subarray(0,7)))]])]]);
      else if(type===8&&sub===2)reply(8,2,[[10,x.pack([[2,Buffer.concat(past.map(f=>f.subarray(0,7)))]])]]);
      // Like the real one: a single answer for the lists it gave, then silence.
      else if(type===8&&sub===3){if(given)return;given=true;const all=x.unpack(m[10])[2];for(let k=0;k<all.length;k+=7){const f=[...store,...past].find(f=>f.subarray(0,7).equals(all.subarray(k,k+7))),n=Math.ceil(f.length/200);for(let i=0;i<n;i++)piece(f.subarray(i*200,i*200+200),i+1,n);}}
      else if(type===8&&set[sub])reply(8,sub,[[10,set[sub]]]);
      else if(type===8&&set[sub-1]&&!stubborn)set[sub-1]=Buffer.from(m[10]);
      else if(type===8&&sub===45)reply(8,47,[[10,x.pack([[39,x.pack([[1,4321],[2,180],[4,77]])]])]]);
    };
    return {close(){},write(b){
      rest=Buffer.concat([rest,b]);
      for(;;){
        const r=x.nextFrame(rest);rest=Buffer.from(r.rest);const f=r.frame;if(!f)return;
        if(f.old&&f.channel===0){later(x.oldFrame({channel:0,op:0,serial:0,type:0,body:Buffer.from([modern?2:1,0])}));continue;}
        if(f.old){command(x.unpack(f.type===2?f.body:x.open(k.write,x.longNonce(k.writeNonce,f.body.readUInt16LE()),f.body.subarray(2))));continue;}
        if(f.type===2){assert.ok(f.body.equals(x.HELLO));later(x.newFrame(2,0,Buffer.from([2])));continue;}
        if(f.type===1){log.acked++;continue;}
        if(!dropped&&f.serial===2){dropped=true;log.resent++;setTimeout(()=>on.data(x.newFrame(1,1)),5);continue;}
        if(f.serial!==expect)continue;expect++;later(x.newFrame(1,f.serial));command(x.unpack(f.body[1]===2?x.stream(k.write,f.body.subarray(2)):f.body.subarray(2)));
      }
    }};
  }};
}
for(const modern of [true,false])test(`the ${modern?'newer':'older'} kind of watch signs in, sends its files and keeps them`,async()=>{
  fitness.forget();const w=fakeWatch({modern,store:[summary(),minutes()],past:[night()]});fitness._test.use(w);
  fitness.setWatch({address:MAC,name:'Test watch',key:'0x'+KEY.toUpperCase()});
  const r=await fitness.sync({now:Date.UTC(2027,0,10,12),wait:2000});
  assert.equal(r.files,3);assert.equal(r.saved,1);
  const o=fitness.overview({now:new Date(2027,0,10,20)});
  assert.equal(o.days[0].steps,9120);assert.equal(o.days[0].sleep.minutes,420);assert.equal(o.watch.battery,76);assert.equal(o.watch.error,'');
  assert.ok(!JSON.stringify(o).includes(KEY)&&o.watch.key===undefined,'the key never reaches a page');
  assert.ok(!w.log.commands.includes('8.5'),'nothing is marked as taken');
  if(modern)assert.ok(w.log.acked>5);
  const again=fakeWatch({modern,store:[],past:[night()]});fitness._test.use(again);
  assert.equal((await fitness.sync({now:Date.UTC(2027,0,10,13),wait:2000})).files,0);assert.ok(!again.log.commands.includes('8.3'),'an old file is read once');
});
test('the watch says how it is set, and a change leaves the rest of its message alone',async()=>{
  fitness.forget();const w=fakeWatch({store:[summary()]}),was=SET();fitness._test.use(w);fitness.setWatch({address:MAC,key:KEY});
  await fitness.sync({now:Date.UTC(2027,0,10,12),wait:2000});
  assert.deepEqual(fitness.overview().watch.set,{pulse:'10',sleep:false,breathing:false,oxygen:false,stress:false,highPulse:0,lowOxygen:0,stand:false,reached:true});
  w.log.links=0;
  const [a,b]=await Promise.all([fitness.setOnWatch({stress:true,highPulse:130}),fitness.setOnWatch({pulse:'30',breathing:true})]);
  assert.equal(w.log.links,1,'both go over one link');
  assert.deepEqual([a,b].map(o=>[o.watch.set.stress,o.watch.set.highPulse,o.watch.set.pulse,o.watch.set.breathing,o.watch.set.oxygen]),Array(2).fill([true,130,'30',true,false]));
  const pulse=x.unpack(x.unpack(w.log.set[10])[8]);
  assert.deepEqual([pulse[1],pulse[2],pulse[3],pulse[4],pulse[7],pulse[9]],[0,30,1,130,1,1]);assert.equal(x.unpack(pulse[8])[2],40);
  assert.ok(w.log.set[8].equals(was[8])&&w.log.set[12].equals(was[12]),'the other messages are not written');
  assert.equal((await fitness.setOnWatch({pulse:'off'})).watch.set.pulse,'off');
  await assert.rejects(fitness.setOnWatch({pulse:'7'}),/no such setting/);await assert.rejects(fitness.setOnWatch({nothing:true}),/no such setting/);
});
test('a watch that does not take a change is not said to have done so',async()=>{
  fitness.forget();fitness._test.use(fakeWatch({stubborn:true}));fitness.setWatch({address:MAC,key:KEY});
  await assert.rejects(fitness.setOnWatch({stress:true}),/did not take/);assert.equal(fitness.overview().watch.set.stress,false);
  fitness._test.use(fakeWatch({set:{}}));
  await assert.rejects(fitness.setOnWatch({stress:true}),/does not let/);
});
test('a request that got lost is sent again',async()=>{
  fitness.forget();const w=fakeWatch({lose:true,store:[summary()]});fitness._test.use(w);fitness.setWatch({address:MAC,key:KEY});
  assert.equal((await fitness.sync({now:Date.UTC(2027,0,10,12),wait:900})).files,1);assert.equal(w.log.resent,1);
});
test('a wrong key is told apart from a silent watch',async()=>{
  fitness.forget();fitness._test.use(fakeWatch({key:'ff'.repeat(16)}));fitness.setWatch({address:MAC,name:'Band 2024 '+MAC.replaceAll(':','').slice(-4),key:KEY});
  assert.equal(fitness.overview().watch.name,'Band 2024','the end of the address is not part of the name');
  await assert.rejects(fitness.sync({wait:500}),/key belongs to another watch/);
  assert.match(fitness.overview().watch.error,/another watch/);
  assert.throws(()=>fitness.setWatch({address:MAC,key:'short'}),/32 letters/);assert.throws(()=>fitness.setWatch({address:'nope'}),/address/);
});
test('live pulse comes in and is kept as half-hour averages',async()=>{
  fitness.forget();fitness._test.use(fakeWatch());fitness.setWatch({address:MAC,key:KEY});
  const heard=[];fitness.start({emit:(_c,m)=>heard.push(m)});
  await fitness.startLive();await new Promise(r=>setTimeout(r,60));
  assert.equal(heard.find(m=>m?.live)?.live.bpm,77);
  const today=fitness.overview().days[0];assert.equal(today.pulse.at(-1)[1],77);assert.equal(today.hr.last,77);fitness.stopLive();await new Promise(r=>setTimeout(r,320));
});

test('leaving the page while the watch is still answering starts nothing',async()=>{
  const heard=[];fitness.start({emit:(_c,m)=>heard.push(m)});
  const asked=fitness.startLive();fitness.stopLive();await asked;await new Promise(r=>setTimeout(r,60));
  assert.equal(heard.filter(m=>m?.live).length,0);
  await fitness.startLive();await new Promise(r=>setTimeout(r,60));
  assert.ok(heard.some(m=>m?.live),'and it can be started again');fitness.stopLive();await new Promise(r=>setTimeout(r,320));
});
test('a key locked by another Windows account asks for it again',async()=>{
  const unlock=fitness._test.vault.unlock;fitness._test.vault.unlock=()=>{throw Error('Error while decrypting the ciphertext');};
  try{await assert.rejects(fitness.sync(),/Paste the watch key again/);assert.match(fitness.overview().watch.error,/Paste the watch key/);}
  finally{fitness._test.vault.unlock=unlock;}
});

test('the same steps from two sources are not added up',()=>{
  const m=fitness.merge([{steps:5000,hr:{rest:60,max:120}},{steps:5200,meters:3900,hr:{max:130},sleep:{minutes:400}}]);
  assert.equal(m.steps,5200);assert.equal(m.meters,3900);assert.equal(m.hr.rest,60);assert.equal(m.hr.max,130);assert.equal(m.sleep.minutes,400);
});
test('a table fills gaps and leaves finer days alone',()=>{
  const date='2020-05-05',now=+new Date('2026-05-05T12:00:00');
  fitness.save('file',{[date]:{steps:4000,hr:{rest:60},pulse:[[600,70]]}},now);fitness.save('file',{[date]:{steps:3900,meters:2500,hr:{rest:90}}},now,{fill:true});
  const d=fitness.one(date);assert.deepEqual([d.steps,d.meters,d.hr.rest,d.pulse],[4000,2500,60,[[600,70]]]);memory.exec("DELETE FROM fitness_days WHERE date='"+date+"'");
});
test('the pause on the phone can be changed without connecting again',()=>{
  const had=settings['fitness.watch'];settings['fitness.watch']=JSON.stringify({address:MAC,name:'Watch',key:'x'});
  assert.equal(fitness.share({pause:false}).watch.pause,false);assert.equal(fitness.share({pause:true}).watch.pause,true);
  assert.equal(fitness.share({auto:'off'}).watch.auto,'off');assert.equal(fitness.share({auto:'sometimes'}).watch.auto,'off','an unknown choice changes nothing');assert.equal(fitness.overview().watch.ready,true);
  if(had===undefined)delete settings['fitness.watch'];else settings['fitness.watch']=had;
});
test('only believable values are stored and steps never go down',()=>{
  const now=Date.now(),d=fitness.overview().today;
  assert.equal(fitness.save('phone',{'2999-01-01':{steps:5},bad:{steps:5},[d]:{steps:-4,spo2:300,hr:{rest:900}}},now),0);
  fitness.save('phone',{[d]:{steps:4000,hours:Array.from({length:24},(_,i)=>i===9?4000:0),note:'<b>'}},now);
  fitness.save('phone',{[d]:{steps:3000,hours:Array.from({length:24},(_,i)=>i===10?3000:0)}},now);
  const mine=fitness.list(d,d,{except:'sensor'})[0];
  assert.equal(mine.steps,4000);assert.equal(mine.hours[9],4000);assert.equal(mine.hours[10],3000);assert.equal(mine.note,undefined);
  assert.throws(()=>fitness.save('other',{}));
});
test('the phone gets what other sources know, never its own days back',()=>{
  const d=fitness.overview().today,r=fitness.fromPhone({days:{[d]:{steps:6000}},goal:9000});
  assert.equal(r.goal,9000);assert.ok(r.days.every(x=>!x.from.includes('phone')));assert.equal(fitness.overview().days[0].steps,6000);
});
test('the phone gets a number a day for its squares, oldest first, and only for what was measured',()=>{
  const body=require('../electron/services/health-day.cjs'),to=fitness.overview().today,q=body.squares(new Date(),2);
  assert.equal(q.steps.length,14);assert.equal(q.steps.at(-1),fitness.one(to).steps);assert.equal(q.stress,undefined);
  const at=new Date(to+'T12:00:00');at.setDate(at.getDate()-13);assert.equal(new Date(q.from+'T12:00:00').getTime(),at.getTime());
});
test('what Windows lists becomes devices with a readable address',()=>{
  const l=bt.readList('0200000000AB 10 Some Watch\r\nnoise\r\n0200000000AC 00 \r\n');
  assert.equal(l.length,1);assert.equal(l[0].address,'02:00:00:00:00:AB');assert.equal(l[0].paired,true);
  assert.equal(bt.address('02-00-00-00-00-ab'),'0200000000AB');assert.equal(bt.address('$(x)'),'');
});

// ── Finding the key ──
const finder=require('../electron/services/watch-key.cjs'),OTHER='ab'.repeat(8)+'cd'.repeat(8);
test('keys in a log come newest first, and doubtful ones last',()=>{
  const log=['app',`encryptKey":"${OTHER}`,`token=${'12'.repeat(16)}`,`authKey: ${KEY.toUpperCase()}`,`token=${'9'.repeat(40)}`,`encryptKey=${'0'.repeat(32)}`,'authKey: short',`encryptKey":"${OTHER}`].join('\r\n');
  assert.deepEqual(finder.keysIn(log),[OTHER,KEY,'12'.repeat(16)]);
  assert.deepEqual(finder.keysIn(''),[]);
});
test('the phone is asked only when one is ready, and each trouble has its own words',async()=>{
  const phone=(devices,text='')=>({run:async a=>a[0]==='devices'?'List of devices attached\r\n'+devices:text});
  await assert.rejects(finder.find(phone('')),/Plug it in/);
  await assert.rejects(finder.find(phone('X1\tunauthorized')),/Tap Allow/);
  await assert.rejects(finder.find(phone('X1\tdevice')),/not on that phone/);
  await assert.rejects(finder.find(phone('X1\tdevice','app\n')),/not written the key/);
  let met=0;assert.deepEqual(await finder.find({...phone('X1\tdevice',`app\nauthKey="${KEY}\n`),onPhone:()=>met++}),[KEY]);assert.equal(met,1);
});
test('connecting tries every key the phone has and keeps the one that works',async()=>{
  fitness.forget();fitness._test.use(fakeWatch());fitness._test.phone({find:async({onPhone})=>{onPhone();return [OTHER,KEY];}});
  const steps=[];fitness.start({emit:(_c,m)=>m?.step&&steps.push(m.step)});
  const o=await fitness.connect({address:MAC,name:'Test watch'});
  assert.equal(o.watch.ready,true);assert.equal(steps.join(),'phone,key,watch,read,done');assert.ok(!JSON.stringify([o,steps]).includes(KEY));
  assert.deepEqual(Object.keys(o.watch.took),['key','watch','read'],'each part is timed');
  fitness._test.phone({find:async()=>{throw Error('the phone is not needed again');}});
  const again=await fitness.connect({address:MAC});
  assert.equal(again.watch.ready,true);assert.equal(again.watch.took.key,undefined,'a saved key takes no time');
});
test('only without a phone on the cable is its owner asked to turn Bluetooth off by hand',async()=>{
  const steps=[],go=async rest=>{fitness.forget();fitness._test.use(fakeWatch());fitness._test.phone({find:async()=>[KEY]});fitness._test.usb({restBluetooth:rest},0);steps.length=0;await fitness.connect({address:MAC,pause:true});return steps.includes('hand');};
  fitness.start({emit:(_c,m)=>m?.step&&steps.push(m.step)});
  assert.equal(await go(async()=>null),false,'it is off already');assert.equal(await go(async()=>{throw Error('No phone found.');}),true);
});
test('a failed connection leaves what worked before, or only the choice',async()=>{
  fitness.forget();fitness._test.use(fakeWatch({key:'ff'.repeat(16)}));fitness._test.phone({find:async()=>[OTHER]});
  await assert.rejects(fitness.connect({address:MAC,name:'Test watch'}),/another watch/);
  assert.equal(fitness.overview().watch.ready,false);assert.equal(fitness.overview().watch.name,'Test watch');
  fitness._test.use(fakeWatch());await fitness.connect({address:MAC,key:KEY});
  await assert.rejects(fitness.connect({address:MAC,key:OTHER}),/another watch/);
  assert.equal((await fitness.connect({address:MAC})).watch.ready,true,'the working key is still there');
});
test('a silent watch is not blamed on the key, and the phone may be unplugged by the next try',async()=>{
  fitness.forget();let asked=0;
  fitness._test.phone({find:async()=>{if(asked++)throw Error('No phone found.');return [KEY];}});
  fitness._test.use({...fakeWatch(),connect:async()=>{throw Error('The watch did not answer.');}});
  await assert.rejects(fitness.connect({address:MAC,name:'Test watch'}),/did not answer/);assert.equal(asked,1);
  fitness._test.use(fakeWatch());assert.equal((await fitness.connect({address:MAC,name:'Test watch'})).watch.ready,true);
});

// ── The phone holds the watch ──
const usb=require('../electron/services/phone-usb.cjs'),silent=()=>Object.assign(Error('The watch did not answer.'),{silent:true});
test('Bluetooth rests only on the phone with the watch app, and comes back',async()=>{
  let on=true;const asked=[],run=async a=>{asked.push(a.join(' '));const what=a[3]||'';return a[0]==='devices'?'List\nA1\tdevice\nB2\tdevice\n':a[1]!=='B2'?'':/svc bluetooth disable/.test(what)?'timer 4321\n':on?'on\n':'';};
  const wake=await usb.restBluetooth({seconds:60,run}),rest=asked.find(a=>a.includes('-s B2')&&a.includes('svc bluetooth disable'));
  assert.ok(rest.indexOf('sleep 60')<rest.indexOf('svc bluetooth disable'),'the phone has its own timer before anything is turned off');
  assert.equal(await wake(),'on');assert.equal(asked.at(-1).includes('-s B2'),true);
  assert.match(asked.at(-1),/bluetooth_on\)" != 0 \] && kill -9 4321/,'its timer goes only once Bluetooth is on');
  on=false;assert.equal(await wake(),'soon','and it says so when that did not work');
  assert.equal(await usb.restBluetooth({seconds:60,run:async a=>a[0]==='devices'?'List\nA1\tdevice\n':''}),null);
});
test('a phone that refuses is asked with its own question, and nothing goes on while Bluetooth stays on',async()=>{
  let taps=2,asks=0;const sent=[],run=async a=>{const what=a[3]||'';sent.push(what);
    return a[0]==='devices'?'List\nB2\tdevice\n':/svc bluetooth disable/.test(what)?'refused\n':/settings get global bluetooth_on/.test(what)?taps-->0?'1\n':'0\n':'on\n';};
  const wake=await usb.restBluetooth({run,look:1,onAsk:()=>asks++});
  assert.equal(asks,1);assert.ok(sent.some(x=>/REQUEST_DISABLE/.test(x)));
  assert.equal(await wake(),'asked');assert.match(sent.at(-1),/REQUEST_ENABLE/);
  taps=99;await assert.rejects(usb.restBluetooth({run,look:1,tries:3}),e=>e.phoneOn&&/still on/.test(e.message));
});
test('while the phone rests, the watch gets time to answer, and its days come over the same link',async()=>{
  fitness.forget();const said=[],waits=[],w=fakeWatch({store:[summary(),minutes()]});
  fitness._test.phone({find:async()=>[KEY]});
  fitness._test.usb({restBluetooth:async()=>{said.push('rest');return async()=>{said.push('wake');return 'on';};}},20);
  fitness._test.use({...w,connect:async(...a)=>{waits.push(a[2]);return w.connect(...a);}});
  const o=await fitness.connect({address:MAC,name:'Test watch',pause:true});
  assert.equal(said.join(),'rest,wake');assert.deepEqual(waits,[20],'one link, tried for as long as it may take');assert.ok(o.watch.ready&&o.watch.at&&o.watch.pause);
  await fitness.sync({wait:2000});assert.equal(said.join(),'rest,wake','a free watch is read without asking the phone');assert.equal(waits.at(-1),0);
  let taken=true;fitness._test.use({...w,connect:async(...a)=>{waits.push(a[2]);if(taken){taken=false;throw silent();}return w.connect(...a);}});
  await fitness.sync({wait:2000});assert.equal(said.join(),'rest,wake,rest,wake','the phone lets go only when it has the watch');
  await fitness.sync({wait:2000,auto:true});assert.equal(said.length,4,'the hourly try leaves the phone alone');assert.equal(waits.at(-1),0,'and does not wait for the watch');
  fitness._test.use({...w,connect:async()=>{throw silent();}});
  await assert.rejects(fitness.sync({auto:true}));assert.equal(fitness.overview().watch.error,'','a watch that is with the phone is no error then');
  await assert.rejects(fitness.sync());assert.match(fitness.overview().watch.error,/did not answer/);assert.equal(said.at(-1),'wake','the phone is woken after a failure too');
  await assert.rejects(fitness.connect({address:MAC,pause:false}));assert.equal(said.length,6);
});
test('every reading ends the link, also the one Windows keeps, and Disconnect stops one that runs',async()=>{
  fitness.forget();const w=fakeWatch({store:[summary(),minutes()]}),freed=[];let silentOnes=0;
  fitness._test.usb({restBluetooth:async()=>null},20);
  fitness._test.use({...w,drop:async mac=>{freed.push(mac);}});
  await fitness.connect({address:MAC,key:KEY,name:'Test watch'});assert.equal(freed.length,1);
  await fitness.sync({wait:2000});assert.deepEqual(freed,[MAC,MAC]);
  // Nobody answers, so it would go on trying. Disconnect gives up at once and is no error.
  fitness._test.use({...w,drop:async()=>{freed.push('again');},connect:(_m,on)=>new Promise((_ok,fail)=>{silentOnes++;on.stop(()=>fail(Object.assign(Error('Stopped.'),{stopped:true})));})});
  const reading=fitness.sync();await new Promise(r=>setTimeout(r,20));
  const o=await fitness.disconnect();await reading;
  assert.equal(silentOnes,1);assert.ok(o.watch.away&&!o.watch.error&&!o.watch.busy);assert.equal(freed.at(-1),'again');
  fitness._test.use(w);await fitness.sync({wait:2000});assert.equal(fitness.overview().watch.away,false,'reading by hand connects it again');
});
test('the watch is read unasked only while the phone brings nothing from it',()=>{
  const now=Date.now(),wants=fitness._test.wants,w={key:'x',at:now-2*3600e3},today=fitness.overview({now:new Date(now)}).today,clear=()=>memory.exec("DELETE FROM fitness_days WHERE source='phone'");
  clear();assert.equal(wants(w,now),true);assert.equal(wants({...w,at:now-600e3},now),false,'once an hour is enough');
  fitness.save('phone',{[today]:{steps:900}},now);assert.equal(wants(w,now),true,'a phone counts steps on its own');
  fitness.save('phone',{[today]:{steps:900,hr:{rest:60}}},now);assert.equal(wants(w,now),false,'a pulse can only come from the watch');
  assert.equal(wants(w,now+4*3600e3),true,'and it is read again once the phone falls silent');
  assert.equal(wants({...w,auto:'hourly'},now),true);assert.equal(wants({...w,auto:'off'},now+4*3600e3),false);assert.equal(wants({...w,away:true,auto:'hourly'},now),false);clear();
});
test('reading while the pulse is live uses the link that is open',async()=>{
  fitness.forget();let links=0;const w=fakeWatch({store:[summary(),minutes()]});
  fitness._test.usb({restBluetooth:async()=>null},20);
  fitness._test.use({...w,connect:async(...a)=>{links++;return w.connect(...a);}});
  await fitness.connect({address:MAC,key:KEY,name:'Test watch'});links=0;
  await fitness.startLive({wait:2000});const r=await fitness.sync();
  assert.equal(links,1);assert.ok(r.files>=1);fitness.stopLive();await new Promise(r=>setTimeout(r,350));
});
test('own CCM gives what the library gives, for every length',()=>{
  const crypto=require('node:crypto'),{seal,open}=require('../electron/services/watch-xiaomi.cjs');
  if(!crypto.getCiphers().includes('aes-128-ccm'))return;
  for(let n=0;n<=200;n+=7){
    const key=crypto.randomBytes(16),nonce=crypto.randomBytes(12),plain=crypto.randomBytes(n),c=crypto.createCipheriv('aes-128-ccm',key,nonce,{authTagLength:4});
    const lib=Buffer.concat([c.update(plain),c.final(),c.getAuthTag()]);
    assert.deepEqual(seal(key,nonce,plain),lib,n+' bytes');assert.deepEqual(open(key,nonce,lib),plain);
  }
});
test('work on a day is joined over short pauses and stays inside the day',()=>{
  const put=(time,minutes,category='productive',source='desktop')=>sessions.push({source,category,minutes,started_at:new Date('2027-02-03T'+time).toISOString()});
  put('09:00:00',30);put('09:35:00',25);put('09:50:00',20,'productive','timer');put('12:00:00',40,'neutral');put('14:00:00',3);put('23:30:00',60);
  assert.deepEqual(fitness.workOn('2027-02-03'),[[540,610],[1410,1440]]);assert.deepEqual(fitness.workOn('nope'),[]);
});
test('the page gets the last weeks in full, older days in short, and work next to them',()=>{
  memory.exec('DELETE FROM fitness_days');
  const now=new Date(2027,5,30,12),day=n=>{const d=new Date(2027,5,30-n,12);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  fitness.save('file',{[day(0)]:{steps:900,strain:[[600,40]]},[day(3)]:{steps:5000,pulse:[[600,70]]},[day(400)]:{steps:7000,pulse:[[600,70]],hr:{rest:55}}},+now);
  minutesOfWork=[{date:day(3),category:'productive',mins:120},{date:day(3),category:'distraction',mins:15},{date:day(3),category:'productive',mins:30}];
  const o=fitness.overview({now});
  assert.equal(o.days.map(d=>d.date).join(),[day(0),day(3)].join());assert.equal(o.past.length,1);assert.equal(o.past[0].pulse,undefined);assert.equal(o.past[0].hr.rest,55);
  assert.equal(o.work[day(3)],150);assert.equal(o.away[day(3)],15);assert.equal(o.plan.wake,'07:00');
  assert.equal(o.days[0].strain[0].join(),'600,40');
  assert.equal(fitness.weeks(1,now)[0].today,true);assert.equal(fitness.one(day(400)).pulse.length,1);assert.equal(fitness.one('nonsense').steps,undefined);
  minutesOfWork=[];
});
test('the phone can take the watch back and give it to the PC again',async()=>{
  fitness.forget();assert.equal(fitness.fromPhone({}).watch,null);
  fitness._test.usb({restBluetooth:async()=>null},20);fitness._test.use(fakeWatch({store:[summary(),minutes()]}));await fitness.connect({address:MAC,key:KEY,name:'Test watch'});
  assert.deepEqual(fitness.fromPhone({}).watch,{name:'Test watch',away:false});
  assert.equal((await fitness.handOver({on:false})).watch.away,true);assert.equal(fitness.overview().watch.away,true);
  assert.equal((await fitness.handOver({on:true})).watch.away,false);await new Promise(r=>setTimeout(r,80));assert.equal(fitness.overview().watch.away,false);
});
test('the phone shares its switches and learns the times of the classes',()=>{
  const at=Date.now()-1000,r=fitness.fromPhone({alerts:{stress:66,at},said:{move:at}},{classes:[{start_time:'09:00',end_time:'09:50',subject:'Networks'},{start_time:'10:00',end_time:'10:50',subject:'Off',override_status:'cancelled'}]});
  assert.equal(r.alerts.stress,66);assert.equal(r.said.move,at);assert.equal(JSON.stringify(r.classes),'[{"start":540,"end":590,"name":"Networks"}]');
  assert.equal(JSON.stringify(fitness.fromPhone({}).classes),'[]');
});
