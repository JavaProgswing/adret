// Talks to a Xiaomi or Redmi watch over a Bluetooth serial link: the framing, the sign-in and the few questions
// this app asks. The format was worked out by the Gadgetbridge project (https://codeberg.org/Freeyourgadget/Gadgetbridge);
// this is an own implementation of it. Days are only read, never marked as taken, so the maker's own app still gets
// everything. The one thing it changes is a setting that the user switched.
const crypto=require('node:crypto');

// ── The bit of Protocol Buffers it needs ─────────────────────
function varint(n){const out=[];while(n>127){out.push(n%128+128);n=Math.floor(n/128);}out.push(n);return Buffer.from(out);}
/** `fields` is [number, value] pairs: a number, text, bytes, or {float}. */
function pack(fields){
  return Buffer.concat(fields.flatMap(([no,v])=>{
    if(typeof v==='number')return [varint(no*8),varint(v)];
    if(v?.float!==undefined){const b=Buffer.alloc(4);b.writeFloatLE(v.float);return [varint(no*8+5),b];}
    const b=Buffer.from(v);return [varint(no*8+2),varint(b.length),b];
  }));
}
/** Every field in order: {no, value, raw}, with `raw` the bytes it was written in. */
function fields(b){
  const out=[];let at=0;
  const next=()=>{let n=0,by=1;for(;;){if(at>=b.length)throw Error('cut off');const x=b[at++];n+=(x&127)*by;if(x<128)return n;by*=128;}};
  while(at<b.length){
    const from=at,tag=next(),no=Math.floor(tag/8),type=tag%8;let value;
    if(type===0)value=next();
    else if(type===2){const size=next();if(at+size>b.length)throw Error('cut off');value=b.subarray(at,at+=size);}
    else if(type===5)value=b.subarray(at,at+=4);
    else if(type===1)value=b.subarray(at,at+=8);
    else throw Error('not a message');
    out.push({no,value,raw:b.subarray(from,at)});
  }
  return out;
}

/** The last value of every field, by number. */
const unpack=b=>Object.fromEntries(fields(b).map(f=>[f.no,f.value]));

// ── Frames: older watches use the first kind, newer ones the second ──
function crc16(b){let c=0;for(const x of b){c^=x;for(let i=0;i<8;i++)c=c&1?(c>>1)^0xA001:c>>1;}return c;}
const OLD=Buffer.from([0xba,0xdc,0xfe]),NEW=Buffer.from([0xa5,0xa5]);
const PLAIN=0,LOCKED=1,SIGNIN=2;
function oldFrame({channel,op,serial,type,body=Buffer.alloc(0),answer=false}){
  const h=Buffer.alloc(10);OLD.copy(h);h[3]=channel;h[4]=answer?0xc0:0x80;h.writeUInt16LE(body.length+3,5);h[7]=op;h[8]=serial&255;h[9]=type;
  return Buffer.concat([h,body,Buffer.from([0xef])]);
}
const ACK=1,SESSION=2,DATA=3;
function newFrame(type,serial,body=Buffer.alloc(0)){
  const h=Buffer.alloc(8);NEW.copy(h);h[2]=type;h[3]=serial&255;h.writeUInt16LE(body.length,4);h.writeUInt16LE(body.length?crc16(body):0,6);
  return Buffer.concat([h,body]);
}
/** The first whole frame in the bytes so far: {frame, rest}. Noise before it is dropped. */
function nextFrame(b){
  for(let i=0;i<b.length;i++){
    const c=b.subarray(i);
    if(c[0]===OLD[0]){
      if(c.length<11){if(c.subarray(0,3).equals(OLD.subarray(0,Math.min(3,c.length))))return {rest:c};continue;}
      if(!c.subarray(0,3).equals(OLD))continue;
      const size=c.readUInt16LE(5)+8;if(c.length<size)return {rest:c};
      if(c[size-1]!==0xef)continue;
      return {rest:c.subarray(size),frame:{old:true,channel:c[3]&15,type:c[9],body:c.subarray(10,size-1)}};
    }
    if(c[0]===NEW[0]){
      if(c.length>1&&c[1]!==NEW[1])continue;
      if(c.length<8)return {rest:c};
      const size=c.readUInt16LE(4)+8;if(c.length<size)return {rest:c};
      const body=c.subarray(8,size);if(body.length&&crc16(body)!==c.readUInt16LE(6))continue;
      return {rest:c.subarray(size),frame:{type:c[2]&15,serial:c[3],body}};
    }
  }
  return {rest:Buffer.alloc(0)};
}
// What a phone sends to open a session: version 1.0.0, frame size, window and timeout.
const HELLO=Buffer.from('01010300010000020200 00fc03020020000402001027'.replace(/ /g,''),'hex');

// ── Sign-in ────────────────────────────────
const hmac=(key,...parts)=>{const h=crypto.createHmac('sha256',key);for(const p of parts)h.update(p);return h.digest();};
/** Both sides make the same keys from the watch's own secret and the two random numbers. */
function keys(secret,mine,theirs){
  const root=hmac(Buffer.concat([mine,theirs]),secret),label=Buffer.from('miwear-auth');
  let block=Buffer.alloc(0),all=Buffer.alloc(0);
  for(let i=1;all.length<64;i++){block=hmac(root,block,label,Buffer.from([i]));all=Buffer.concat([all,block]);}
  return {read:all.subarray(0,16),write:all.subarray(16,32),readNonce:all.subarray(32,36),writeNonce:all.subarray(36,40)};
}
const longNonce=(four,count)=>{const n=Buffer.alloc(12);four.copy(n);n.writeUInt32LE(count,8);return n;};
// AES-CCM with a 4-byte check and a 12-byte nonce (RFC 3610). Put together from two plain modes, because the crypto
// library inside Electron does not have it.
function ccm(key,nonce,body,sealing){
  const iv=Buffer.concat([Buffer.from([2]),nonce,Buffer.alloc(3)]),c=crypto.createCipheriv('aes-128-ctr',key,iv);
  const mask=c.update(Buffer.alloc(16)),out=c.update(body),plain=sealing?body:out;
  const head=Buffer.concat([Buffer.from([10]),nonce,Buffer.alloc(3)]);head.writeUIntBE(plain.length,13,3);
  const mac=crypto.createCipheriv('aes-128-cbc',key,Buffer.alloc(16)).setAutoPadding(false);
  const last=mac.update(Buffer.concat([head,plain,Buffer.alloc((16-plain.length%16)%16)])).subarray(-16);
  return {out,check:Buffer.from(last.subarray(0,4).map((x,i)=>x^mask[i]))};
}
function seal(key,nonce,body){const {out,check}=ccm(key,nonce,body,true);return Buffer.concat([out,check]);}
function open(key,nonce,body){const {out,check}=ccm(key,nonce,body.subarray(0,-4),false);if(!check.equals(body.subarray(-4)))throw Error('not for this key');return out;}
const stream=(key,body)=>{const c=crypto.createCipheriv('aes-128-ctr',key,key);return Buffer.concat([c.update(body),c.final()]);};
/** The key as people copy it: 32 hex characters, with or without 0x. */
function secretOf(text){const hex=String(text||'').trim().replace(/^0x/i,'').replace(/[\s:-]/g,'');return /^[0-9a-f]{32}$/i.test(hex)?Buffer.from(hex,'hex'):null;}

const SIGN=1,SYSTEM=2,HEALTH=8;

/**
 * One connection. `port` is {write(bytes), close()} and hands what it reads to `heard`. `wait` is how long to wait for an answer.
 */
class Watch{
  constructor(port,{key,random=()=>crypto.randomBytes(16),wait=9000,onLive}={}){
    Object.assign(this,{port,secret:secretOf(key),random,wait,onLive,rest:Buffer.alloc(0),waiting:[],serial:0,count:0,chunks:[],sent:[]});
  }
  heard(bytes){
    this.rest=Buffer.concat([this.rest,bytes]);
    for(;;){const {frame,rest}=nextFrame(this.rest);this.rest=Buffer.from(rest);if(!frame)return;this.take(frame);}
  }
  closed(why='The watch ended the connection.'){this.over=why;this.inbox?.end();for(const w of this.waiting.splice(0))w.fail(Error(why));clearTimeout(this.again);}
  close(){this.closed('Closed');this.port.close();}
  /** Resolves with the first message that `test` accepts. */
  until(test,why,wait=this.wait,first){
    if(this.over)return Promise.reject(Error(this.over));
    return new Promise((done,fail)=>{
      const w={test,done:v=>{clearTimeout(t);done(v);},fail:e=>{clearTimeout(t);fail(e);}};
      const t=setTimeout(()=>{this.waiting=this.waiting.filter(x=>x!==w);fail(Error(why));},wait);
      this.waiting.push(w);first?.();
    });
  }
  tell(message){const w=this.waiting.find(x=>x.test(message));if(w){this.waiting=this.waiting.filter(x=>x!==w);w.done(message);}}

  take(f){
    if(f.old){
      if(f.channel===0)return this.tell({version:f.body});
      let body=f.body;
      if(f.type===LOCKED&&this.keys)try{body=open(this.keys.read,longNonce(this.keys.readNonce,0),body);}catch{return;}
      return this.message(f.channel===3?5:1,body);
    }
    if(f.type===ACK){const at=this.sent.findIndex(s=>s.serial===f.serial);if(at>=0){this.sent.splice(0,at+1);this.tries=0;this.resend();}return;}
    if(f.type===SESSION)return this.tell({session:f.body[0]});
    if(f.type!==DATA||f.body.length<2)return;
    this.port.write(newFrame(ACK,f.serial));
    // A frame that comes again was already read; only the answer to it got lost.
    if(this.lastSerial===f.serial)return;
    this.lastSerial=f.serial;
    let body=f.body.subarray(2);if(f.body[1]===2){if(!this.keys)return;body=stream(this.keys.read,body);}
    this.message(f.body[0]&15,body);
  }
  message(channel,body){
    if(channel===5)return this.chunk(body);
    let m;try{m=unpack(body);}catch{return;}
    const c={type:m[1],sub:m[2],status:m[100]||0,sign:m[3],system:m[4],health:m[10]};
    if(c.type===HEALTH&&c.sub===47&&c.health){const live=unpack(unpack(c.health)[39]||Buffer.alloc(0));this.onLive?.({steps:live[1],kcal:live[2],bpm:live[4]});return;}
    this.tell(c);
  }
  // A file comes in numbered pieces.
  chunk(b){
    if(b.length<4)return;
    const total=b.readUInt16LE(0),no=b.readUInt16LE(2);if(no===1)this.chunks=[];
    this.chunks.push(b.subarray(4));this.inbox?.more();
    if(no===total){const file=Buffer.concat(this.chunks);this.chunks=[];this.inbox?.take(file);}
  }

  resend(){
    clearTimeout(this.again);
    if(!this.sent.length||this.over)return;
    this.again=setTimeout(()=>{
      if((this.tries=(this.tries||0)+1)>3){this.closed('The watch stopped answering.');this.port.close();return;}
      for(const s of this.sent)this.port.write(s.frame);this.resend();
    },this.wait/3);
    this.again.unref?.();
  }
  send(type,sub,fields=[]){
    const body=pack([[1,type],[2,sub],...fields]),signIn=type===SIGN;
    if(!this.modern){
      let out=body;
      if(!signIn){const n=++this.count,head=Buffer.alloc(2);head.writeUInt16LE(n&0xffff);out=Buffer.concat([head,seal(this.keys.write,longNonce(this.keys.writeNonce,n),body)]);}
      this.port.write(oldFrame({channel:2,op:2,serial:this.serial++,type:signIn?SIGNIN:LOCKED,body:out}));return;
    }
    const serial=this.serial;this.serial=(serial+1)&255;
    const frame=newFrame(DATA,serial,Buffer.concat([Buffer.from([1,signIn?1:2]),signIn?body:stream(this.keys.write,body)]));
    this.sent.push({serial,frame});this.port.write(frame);if(this.sent.length===1)this.resend();
  }
  async ask(type,sub,fields,why='The watch did not answer.'){
    return this.until(m=>m.type===type&&m.sub===sub,why,this.wait,()=>this.send(type,sub,fields));
  }

  /** Opens the session and signs in with the watch's key. */
  async start(){
    if(!this.secret)throw Error('The watch key should be 32 letters and numbers.');
    const hello=this.until(m=>m.version||m.session!==undefined,'',5000).catch(()=>null);
    this.port.write(oldFrame({channel:0,op:0,serial:0,type:PLAIN,answer:true}));
    const version=(await hello)?.version;
    if(this.over)throw Error(this.over);
    this.modern=!!version&&version[0]>=2;
    if(this.modern){const ok=this.until(m=>m.session===2,'The watch did not open a session. Close Mi Fitness on the phone, then try again.');this.port.write(newFrame(SESSION,0,HELLO));await ok;}
    const mine=this.random();
    const met=await this.ask(SIGN,26,[[3,pack([[30,pack([[1,mine]])]])]],'The watch did not answer. Close Mi Fitness on the phone, then try again.');
    const theirs=unpack(unpack(met.sign||Buffer.alloc(0))[31]||Buffer.alloc(0));
    if(!theirs[1]||!theirs[2])throw Error('The watch refused to sign in.');
    const k=keys(this.secret,mine,theirs[1]);
    if(!hmac(k.read,theirs[1],mine).equals(theirs[2]))throw Object.assign(Error('This key belongs to another watch, or the watch was paired again since. Get the key once more.'),{wrongKey:true});
    const me=pack([[1,0],[2,{float:30}],[3,'PC'],[4,224],[5,'US']]);
    const proof=pack([[32,pack([[1,hmac(k.write,mine,theirs[1])],[2,seal(k.write,longNonce(k.writeNonce,0),me)]])]]);
    this.keys=k;
    const last=await this.ask(SIGN,27,[[3,proof]]);
    const said=last.sign?unpack(last.sign)[8]:0;
    if(last.status||said>1)throw Error('The watch refused to sign in.');
    return this;
  }
  async battery(){const r=await this.ask(SYSTEM,1),p=unpack(r.system||Buffer.alloc(0))[2];return p?unpack(unpack(p)[1]||Buffer.alloc(0))[1]??null:null;}
  async about(){const r=await this.ask(SYSTEM,2),d=unpack(unpack(r.system||Buffer.alloc(0))[3]||Buffer.alloc(0)),text=v=>v?Buffer.from(v).toString('utf8').slice(0,60):'';return {firmware:text(d[2]),model:text(d[4])};}
  /** The names of the files for today, or for the days before it that nothing has taken yet. */
  async names(past=false){
    const r=await this.ask(HEALTH,past?2:1,past?[]:[[10,pack([[5,pack([[1,0]])]])]]),ids=unpack(r.health||Buffer.alloc(0))[2]||Buffer.alloc(0),out=[];
    for(let i=0;i+7<=ids.length;i+=7)out.push(Buffer.from(ids.subarray(i,i+7)));
    return out;
  }
  /**
   * Files by name. All in one request, because the watch answers a single one for the lists it gave and is silent about
   * any other. Over when all are there, or when nothing more has come for some seconds.
   */
  files(ids){
    if(!ids.length)return Promise.resolve([]);
    return new Promise(done=>{
      const got=new Map(),wanted=new Set(ids.map(id=>id.toString('hex')));
      const end=()=>{clearTimeout(quiet);this.inbox=null;done([...got.values()]);},quiet=setTimeout(end,Math.min(this.wait,4000));
      this.inbox={end,more:()=>quiet.refresh(),take:file=>{const id=file.subarray(0,7).toString('hex');if(wanted.has(id))got.set(id,file);if(got.size===wanted.size)end();}};
      this.send(HEALTH,3,[[10,pack([[2,Buffer.concat(ids)]])]]);
    });
  }
  /** A settings message of the watch as it is, or null when it has none. */
  async health(ask){const r=await this.until(m=>m.type===HEALTH&&m.sub===ask,'No answer.',Math.min(this.wait,3000),()=>this.send(HEALTH,ask));return r.status?null:r.health||null;}
  setHealth(set,message){this.send(HEALTH,set,[[10,message]]);}
  live(on=true){this.send(HEALTH,on?45:46);}
}
module.exports={Watch,pack,unpack,fields,crc16,oldFrame,newFrame,nextFrame,keys,seal,open,stream,hmac,longNonce,secretOf,HELLO};
