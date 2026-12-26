// Numeric-entry cards. The keypad is deliberately outside the read region.
// Read signs from their geometry: Windows OCR often drops an isolated minus.
const promptLine = lines => lines.find(l=>/^(?:type(?: out)?|enter|input) (?:your |the )?(?:answer|result)\b/i.test(l.n));
function spans(start,end,occupied) {
  const out=[];
  for(let n=start;n<end;){
    if(!occupied(n)){n++; continue}
    const first=n++;
    while(n<end && occupied(n)) n++;
    out.push([first,n]);
  }
  return out;
}
// Every connected shape between two rows, copied in order with room between.
function sideBySide(light, ink, bg, w, a, b) {
  const h = b - a, label = new Uint16Array(w * h), boxes = [];
  for (let x = 1; x < w - 1; x++) for (let y = 0; y < h; y++) {
    if (label[y * w + x] || !ink(x, y + a)) continue;
    const id = boxes.length + 1, box = [x, x + 1], stack = [y * w + x];
    label[y * w + x] = id;
    while (stack.length) {
      const at = stack.pop(), px = at % w, py = (at - px) / w;
      box[0] = Math.min(box[0], px);
      box[1] = Math.max(box[1], px + 1);
      for (const [nx, ny] of [[px - 1, py], [px + 1, py], [px, py - 1], [px, py + 1]]) {
        if (nx < 1 || nx >= w - 1 || ny < 0 || ny >= h || label[ny * w + nx] || !ink(nx, ny + a)) continue;
        label[ny * w + nx] = id;
        stack.push(ny * w + nx);
      }
    }
    boxes.push(box);
  }
  const GAP = 8, total = boxes.reduce((n, [x0, x1]) => n + x1 - x0 + GAP, GAP);
  const data = Buffer.alloc(total * h, bg);
  let to = GAP;
  boxes.forEach(([x0, x1], i) => {
    // The soft edge goes along with its shape, the neighbour does not.
    for (let y = 0; y < h; y++) for (let x = Math.max(1, x0 - 2); x < Math.min(w - 1, x1 + 2); x++) {
      let own = label[y * w + x];
      for (let d = 1; !own && d <= 2; d++) own = label[y * w + x - d] || label[y * w + x + d] || label[(y - d) * w + x] || label[(y + d) * w + x] || 0;
      if (own === i + 1) data[y * total + to + x - x0] = light(x, y + a);
    }
    to += x1 - x0 + GAP;
  });
  return { data, w: total, h, boxes, shapes: boxes.length };
}
// Column runs between rows a and b, each with its own top and bottom.
function shapesAt(ink,left,right,a,b) {
  return spans(left,right,x=>{
    for(let y=a;y<b;y++)if(ink(x,y))return true;
    return false;
  }).map(([x,end])=>{
    let y0=b,y1=a,bar=0,col=0,parts=0,on=false;
    for(let y=a;y<b;y++){
      let n=0;
      for(let k=x;k<end;k++)if(ink(k,y))n++;
      if(n){y0=Math.min(y,y0);y1=y+1;bar=Math.max(bar,n);if(!on)parts++}
      on=n>0;
    }
    for(let k=x;k<end;k++){
      let n=0;
      for(let y=y0;y<y1;y++)if(ink(k,y))n++;
      col=Math.max(col,n);
    }
    return {x,y:y0,w:end-x,h:y1-y0,bar,col,parts};
  });
}
// Which sign a shape smaller than the digits is, from its geometry.
function signOf(ink,g,height) {
  if(g.w<height*.2 || g.w>height)return;
  const flat=g.bar>=g.w*.86;
  if(g.parts===3)return flat && g.h<height*.95 ? "/" : undefined;
  if(g.parts===2)return flat && g.h<height*.6 ? "=" : undefined;
  // A plus is about as tall as it is wide, a hyphen can be quite short.
  if(flat && g.h<=g.w*.6 && g.h<height*.25)return "-";
  const ratio=g.h/g.w;
  if(ratio<.65 || ratio>1.35)return;
  if(flat)return g.col>=g.h*.88 ? "+" : undefined;
  // A cross: ink in the middle and the corners, none halfway along the sides.
  const dark=(fx,fy)=>{
    const cx=g.x+fx*(g.w-1),cy=g.y+fy*(g.h-1),r=Math.max(1,g.w*.07);
    for(let y=Math.ceil(cy-r);y<=cy+r;y++)for(let x=Math.ceil(cx-r);x<=cx+r;x++)
      if(x>=g.x && x<g.x+g.w && y>=g.y && y<g.y+g.h && ink(x,y))return true;
    return false;
  };
  return dark(.5,.5) && [[.1,.1],[.9,.1],[.1,.9],[.9,.9]].every(p=>dark(...p)) &&
    ![[.5,.04],[.5,.96],[.04,.5],[.96,.5]].some(p=>dark(...p)) ? "*" : undefined;
}
// One number between rows a and b: an optional sign, then digits.
// maxWide lets touching digits through, for the caller to separate.
function numberAt(ink,left,right,a,b,height,maxWide=.98) {
  const glyphs=shapesAt(ink,left,right,a,b);
  if(!glyphs.length || glyphs.length>10 || glyphs[0].x===left || glyphs.at(-1).x+glyphs.at(-1).w===right)return;
  let op="+",signed=false;
  if(glyphs[0].h<height*.82){
    const g=glyphs.shift();
    op=signOf(ink,g,height);
    signed=true;
    if(!op || op==="=")return;
  }
  if(!glyphs.length || glyphs.length>8 || glyphs.some(g=>g.h<height*.82 || g.w>height*maxWide))return;
  return {op,sign:op==="-"?-1:1,signed,glyphs};
}
// Digits such as 74 can overlap without touching. Lift each shape out.
function apart(light,ink,bg,w,row,a,b,height) {
  if(!row?.glyphs.some(g=>g.w>height*.86))return row;
  const glyphs=[];
  for(const g of row.glyphs){
    const only=(x,y)=>x>=g.x && x<g.x+g.w && ink(x,y);
    const spread=g.w>height*.86 && sideBySide(light,only,bg,w,a,b);
    if(!spread || spread.shapes<2){glyphs.push(g);continue}
    const own=(x,y)=>spread.data[y*spread.w+x];
    // Halfway between the background and the brightest pixel.
    let peak=0;
    for(const v of spread.data)peak=Math.max(peak,Math.abs(v-bg));
    const inked=(x,y)=>Math.abs(own(x,y)-bg)>peak/2;
    for(const part of shapesAt(inked,0,spread.w,0,spread.h))glyphs.push({...part,light:own,ink:inked});
  }
  return glyphs.every(g=>g.h>=height*.82 && g.w<=height*1.05) ? {...row,glyphs} : undefined;
}
// 12 × 7, 40 + 8 - 3 or 84 ÷ 4 = ? written on one line.
function lineAt(light,ink,bg,w,a,b) {
  const height=b-a,shapes=shapesAt(ink,1,w-1,a,b),rows=[];
  if(shapes.length>24)return;
  let current=null;
  for(const g of shapes){
    if(g.h>=height*.82){
      if(!current)rows.push(current={op:"+",sign:1,signed:rows.length>0,glyphs:[]});
      current.glyphs.push(g);
      continue;
    }
    const op=signOf(ink,g,height);
    if(!op || (rows.length && !rows.at(-1).glyphs.length))return;
    if(op==="=")break;
    if(!rows.length && op!=="-")return;
    rows.push(current={op,sign:op==="-"?-1:1,signed:true,glyphs:[]});
  }
  if(rows.length<2 || rows.some(r=>!r.glyphs.length || r.glyphs.length>8))return;
  const out=rows.map(r=>apart(light,ink,bg,w,r,a,b,height));
  if(out.some(r=>!r || r.glyphs.some(g=>g.w>height*1.05)))return;
  return {rows:out,glyphs:out.flatMap(r=>r.glyphs),ink,light,bg,height};
}
function extract(light,{w,h},label) {
  const cx=Math.round(label.x+label.w/2);
  const radius=Math.min(Math.round(label.w*.95),cx,w-cx);
  const left=cx-radius,right=cx+radius, bottom=Math.floor(label.y-label.h*1.4);
  const top=Math.max(Math.round(h*.04),Math.floor(bottom-48*label.h));
  if(radius<40 || bottom<=top || bottom>=h)return;
  const bg=light(left,bottom-1);
  const ink=(x,y)=>bg<128 ? light(x,y)>Math.max(150,bg+80) : light(x,y)<Math.min(112,bg-80);
  const bands=spans(top,bottom,y=>{
    for(let x=left;x<right;x++)if(ink(x,y))return true;
    return false;
  });
  if(!bands.length)return;
  const [a,b]=bands.at(-1),height=b-a;
  if(height<12 || height<label.h*.85 || height>6*label.h)return;
  return column(light,ink,bg,w,left,right,bands,height,label) || lineAt(light,ink,bg,w,a,b);
}
// Where the shapes above the answer box are, for working out an unread layout.
function outline(light,{w,h},label) {
  const bottom=Math.floor(label.y-label.h*1.4),top=Math.round(h*.04),bg=light(2,Math.max(0,bottom-1));
  const ink=(x,y)=>Math.abs(light(x,y)-bg)>70;
  return spans(top,bottom,y=>{
    for(let x=1;x<w-1;x++)if(ink(x,y))return true;
    return false;
  }).slice(-6).map(([a,b])=>shapesAt(ink,1,w-1,a,b).slice(0,24).map(g=>[g.x,g.y,g.w,g.h,g.parts]));
}
function column(light,ink,bg,w,left,right,bands,height) {
  const rows=[];
  // Upwards from the answer box. The first number of a sum has no sign, so
  // anything above it (a score, a timer, an address bar) is not part of it.
  for(const [a,b] of [...bands].reverse()){
    if(rows.length>9)return;
    if(Math.abs((b-a)-height)>height*.22)return;
    const row=apart(light,ink,bg,w,numberAt(ink,left,right,a,b,height,5),a,b,height);
    if(!row)return;
    // Measured before overlapping digits were lifted out.
    let end=right-1;
    while(end>left){let any=false;for(let y=a;y<b && !any;y++)any=ink(end,y);if(any)break;end--}
    if(rows.length && (Math.abs(rows[0].right-end-1)>height*.46 || rows[0].top-b>height*2.4))return;
    rows.unshift({...row,right:end+1,top:a});
    if(!row.signed)break;
  }
  return rows.length>1 ? {rows,glyphs:rows.flatMap(r=>r.glyphs),ink,light,bg,height} : undefined;
}
// Multiplication and division first, as written. null when it cannot be shown.
function total(rows,digits) {
  let sum=0,term=0,i=0;
  for(const [n,r] of rows.entries()){
    const value=Number(digits.slice(i,i+=r.glyphs.length));
    if(n && r.op==="*")term*=value;
    else if(n && r.op==="/"){
      if(!value)return null;
      term/=value;
    }else{
      sum+=term;
      term=r.op==="-" ? -value : value;
    }
  }
  const result=Math.round((sum+term)*1e4)/1e4;
  return Math.abs(result)<1e9 ? result : null;
}
const mark=(value,label)=>({kind:"text",numeric:true,text:String(value),confidence:1,
  x:label.x,y:label.y,w:label.w,h:label.h});
async function calculate(img,size,label,digits) {
  if(!label || !img.toBitmap)return null;
  const bitmap=img.toBitmap(),{w,h}=size;
  if(bitmap.length!==w*h*4)return null;
  const card=extract((x,y)=>{
    const i=(y*w+x)*4;
    return (bitmap[i]+2*bitmap[i+1]+bitmap[i+2])>>2;
  },size,label);
  const read=card && await digits.read(card);
  const value=read ? total(card.rows,read) : null;
  return value===null ? null : mark(value,label);
}
module.exports={promptLine,spans,shapesAt,signOf,numberAt,sideBySide,extract,outline,total,mark,calculate};
