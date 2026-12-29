// Reads a zip file from disk piece by piece, so one with hundreds of megabytes inside is no problem. Files locked with
// a password open too, in both ways zips do it: the old one, and AES.
const fs=require('node:fs');
const zlib=require('node:zlib');
const crypto=require('node:crypto');
const {Readable,Transform,pipeline}=require('node:stream');

const wrong=()=>Object.assign(Error('That is not the password of this file.'),{password:true});
const TABLE=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xEDB88320^(n>>>1):n>>>1;return n>>>0;});
const step=(crc,byte)=>(TABLE[(crc^byte)&255]^(crc>>>8))>>>0;

/** The old zip lock. Its first twelve bytes are filler, the last of them tells whether the password was right. */
function oldLock(password,check){
  let a=0x12345678,b=0x23456789,c=0x34567890,skip=12;
  const turn=byte=>{a=step(a,byte);b=(Math.imul((b+(a&255))>>>0,134775813)+1)>>>0;c=step(c,b>>>24);};
  for(const byte of Buffer.from(password))turn(byte);
  return new Transform({transform(chunk,_enc,done){
    const out=Buffer.alloc(chunk.length);
    for(let i=0;i<chunk.length;i++){const t=(c|2)&0xffff;out[i]=chunk[i]^((Math.imul(t,t^1)>>>8)&255);turn(out[i]);}
    if(!skip)return done(null,out);
    const from=Math.min(skip,out.length);skip-=from;
    if(!skip&&out[from-1]!==check)return done(wrong());
    done(null,out.subarray(from));
  }});
}
/** The AES lock: salt, two bytes that tell a wrong password, the content, and ten bytes that prove it is whole. */
function aesLock(password,strength,size){
  const long={1:16,2:24,3:32}[strength],salt=long/2;let head=Buffer.alloc(0),cipher,proof,left=size-salt-2-10,tail=Buffer.alloc(0),count=1,mask=Buffer.alloc(0);
  const cover=body=>{
    // The counter runs the other way round than in Node's own mode, so the mask is made block by block.
    const need=Math.ceil(Math.max(0,body.length-mask.length)/16),blocks=Buffer.alloc(need*16);
    for(let i=0;i<need;i++)blocks.writeUIntLE(count++,i*16,6);
    mask=Buffer.concat([mask,cipher.update(blocks)]);
    const out=Buffer.alloc(body.length);for(let i=0;i<body.length;i++)out[i]=body[i]^mask[i];
    mask=mask.subarray(body.length);return out;
  };
  return new Transform({
    transform(chunk,_enc,done){
      if(!cipher){
        head=Buffer.concat([head,chunk]);if(head.length<salt+2)return done();
        const all=crypto.pbkdf2Sync(password,head.subarray(0,salt),1000,long*2+2,'sha1');
        if(!all.subarray(long*2).equals(head.subarray(salt,salt+2)))return done(wrong());
        cipher=crypto.createCipheriv(`aes-${long*8}-ecb`,all.subarray(0,long),null);proof=crypto.createHmac('sha1',all.subarray(long,long*2));
        chunk=head.subarray(salt+2);
      }
      const body=chunk.subarray(0,left);left-=body.length;tail=Buffer.concat([tail,chunk.subarray(body.length)]);
      proof.update(body);done(null,body.length?cover(body):undefined);
    },
    flush(done){done(!proof||proof.digest().subarray(0,10).equals(tail.subarray(0,10))?null:Error('This file is damaged.'));},
  });
}

/** What is in a zip: [{name, size, locked, open(password)}]. `open` gives a stream of the plain content. */
function entries(file){
  const fd=fs.openSync(file,'r');
  try{
    const total=fs.fstatSync(fd).size,read=(at,size)=>{const b=Buffer.alloc(size);fs.readSync(fd,b,0,size,at);return b;};
    const last=read(Math.max(0,total-65557),Math.min(total,65557));let end=last.length-22;
    while(end>=0&&last.readUInt32LE(end)!==0x06054b50)end--;
    if(end<0)throw Error('This is not a zip file.');
    const list=read(last.readUInt32LE(end+16),last.readUInt32LE(end+12)),out=[];
    for(let at=0,i=last.readUInt16LE(end+10);i>0&&at+46<=list.length&&list.readUInt32LE(at)===0x02014b50;i--){
      const flags=list.readUInt16LE(at+8),packed=list.readUInt32LE(at+20),names=list.readUInt16LE(at+28),more=list.readUInt16LE(at+30),where=list.readUInt32LE(at+42);
      const name=list.toString('utf8',at+46,at+46+names),extra=list.subarray(at+46+names,at+46+names+more);
      let method=list.readUInt16LE(at+10),strength=0;
      if(method===99)for(let e=0;e+4<=extra.length;e+=4+extra.readUInt16LE(e+2))if(extra.readUInt16LE(e)===0x9901){strength=extra[e+8];method=extra.readUInt16LE(e+9);}
      const check=flags&8?list.readUInt16LE(at+12)>>8:list.readUInt32LE(at+16)>>>24;
      out.push({name,size:list.readUInt32LE(at+24),locked:!!(flags&1),open(password){
        const f=fs.openSync(file,'r'),h=Buffer.alloc(30);let from;
        try{fs.readSync(f,h,0,30,where);from=where+30+h.readUInt16LE(26)+h.readUInt16LE(28);}finally{fs.closeSync(f);}
        if(!packed)return Readable.from([]);
        if(flags&1&&!password)throw wrong();
        if(method!==8&&method!==0)throw Error('This zip is packed in a way Adret cannot read.');
        const parts=[flags&1&&(strength?aesLock(password,strength,packed):oldLock(password,check)),method===8&&zlib.createInflateRaw()].filter(Boolean),source=fs.createReadStream(file,{start:from,end:from+packed-1});
        // An error anywhere on the way comes out at the end, and the file is closed.
        return parts.length?pipeline(source,...parts,()=>{}):source;
      }});
      at+=46+names+more+list.readUInt16LE(at+32);
    }
    return out;
  }finally{fs.closeSync(fd);}
}
module.exports={entries};
