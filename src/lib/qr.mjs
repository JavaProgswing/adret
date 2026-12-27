// A small QR encoder: bytes, correction level L, versions 1 to 5 (106 bytes).
const DATA=[19,34,55,80,108],ECC=[7,10,15,20,26];
function times(a,b){let z=0;for(let i=7;i>=0;i--){z=(z<<1)^((z>>>7)*0x11d);z^=((b>>>i)&1)*a;}return z;}
export function correction(data,count){
  const gen=Array(count).fill(0);gen[count-1]=1;let root=1;
  for(let i=0;i<count;i++){for(let j=0;j<count;j++){gen[j]=times(gen[j],root);if(j+1<count)gen[j]^=gen[j+1];}root=times(root,2);}
  const out=Array(count).fill(0);
  for(const b of data){const f=b^out.shift();out.push(0);gen.forEach((g,i)=>{out[i]^=times(g,f);});}
  return out;
}
const MASKS=[(x,y)=>(x+y)%2,(x,y)=>y%2,x=>x%3,(x,y)=>(x+y)%3,(x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2,(x,y)=>x*y%2+x*y%3,(x,y)=>(x*y%2+x*y%3)%2,(x,y)=>((x+y)%2+x*y%3)%2];
function badness(m){
  const n=m.length;let bad=0,dark=0;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    if(m[y][x])dark++;
    if(x&&y&&m[y][x]===m[y-1][x]&&m[y][x]===m[y][x-1]&&m[y][x]===m[y-1][x-1])bad+=3;
  }
  for(const line of [...m,...m.map((_,x)=>m.map(row=>row[x]))]){
    const s=line.map(v=>v?1:0).join('');
    for(const run of s.match(/0{5,}|1{5,}/g)||[])bad+=run.length-2;
    bad+=40*((s.match(/(?=10111010000)/g)||[]).length+(s.match(/(?=00001011101)/g)||[]).length);
  }
  return bad+10*Math.floor(Math.abs(dark*20-n*n*10)/(n*n));
}
/** Rows of true (dark) and false. Throws when the text is too long. */
export function qr(text){
  const bytes=[...new TextEncoder().encode(text)],v=DATA.findIndex(n=>bytes.length+2<=n)+1;
  if(!v)throw new Error('Too long for a QR code');
  const bits=[0,1,0,0];
  const push=(value,len)=>{for(let i=len-1;i>=0;i--)bits.push((value>>>i)&1);};
  push(bytes.length,8);bytes.forEach(b=>push(b,8));
  push(0,Math.min(4,DATA[v-1]*8-bits.length));while(bits.length%8)bits.push(0);
  const data=[];for(let i=0;i<bits.length;i+=8)data.push(parseInt(bits.slice(i,i+8).join(''),2));
  for(let pad=236;data.length<DATA[v-1];pad^=236^17)data.push(pad);
  const all=[...data,...correction(data,ECC[v-1])],n=17+4*v;
  const m=Array.from({length:n},()=>Array(n).fill(false)),fixed=Array.from({length:n},()=>Array(n).fill(false));
  const set=(x,y,on)=>{m[y][x]=!!on;fixed[y][x]=true;};
  for(let i=0;i<n;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
  for(const [cx,cy] of [[3,3],[n-4,3],[3,n-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
    const x=cx+dx,y=cy+dy,d=Math.max(Math.abs(dx),Math.abs(dy));if(x>=0&&y>=0&&x<n&&y<n)set(x,y,d!==2&&d!==4);}
  if(v>1)for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(n-7+dx,n-7+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
  const format=mask=>{
    let rem=8|mask;const head=rem;for(let i=0;i<10;i++)rem=(rem<<1)^((rem>>>9)*0x537);
    const word=(head<<10|rem)^0x5412,bit=i=>(word>>>i)&1;
    for(let i=0;i<=5;i++)set(8,i,bit(i));
    set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));
    for(let i=9;i<15;i++)set(14-i,8,bit(i));
    for(let i=0;i<8;i++)set(n-1-i,8,bit(i));
    for(let i=8;i<15;i++)set(8,n-15+i,bit(i));
    set(8,n-8,true);
  };
  format(0);
  let k=0;
  for(let right=n-1;right>=1;right-=2){
    if(right===6)right=5;
    for(let step=0;step<n;step++)for(let j=0;j<2;j++){
      const x=right-j,y=((right+1)&2)===0?n-1-step:step;
      if(!fixed[y][x]&&k<all.length*8){m[y][x]=!!((all[k>>>3]>>>(7-(k&7)))&1);k++;}
    }
  }
  let best=null;
  MASKS.forEach((mask,i)=>{
    format(i);
    const out=m.map((row,y)=>row.map((on,x)=>fixed[y][x]?on:on!==(mask(x,y)===0)));
    const bad=badness(out);if(!best||bad<best.bad)best={bad,out};
  });
  return best.out;
}
