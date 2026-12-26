// Run with a local image of a vertical arithmetic card and its expected total.
const {execFileSync}=require("node:child_process");
const ocr=require("../electron/services/lens/ocr.cjs");
const math=require("../electron/services/lens/arithmetic.cjs");
const {digitReader}=require("../electron/services/lens/digits.cjs");
const {toLines}=require("../electron/services/lens/core.cjs");
const {rows}=require("../electron/services/lens/markers.cjs");
const file=process.argv[2],expected=process.argv[3];
if(!file||!expected)throw Error("Usage: node tools/lens-math-check.cjs image expected-number");
function ff(args,input){
  return execFileSync(require("ffmpeg-static"),["-loglevel","error",...args,"pipe:1"],{input,maxBuffer:16000000,windowsHide:true});
}
async function test(w){
  const jpeg=ff(["-i",file,"-vf","scale="+w+":-2","-q:v","4","-frames:v","1","-f","mjpeg"]);
  const bitmap=ff(["-i","pipe:0","-pix_fmt","bgra","-f","rawvideo"],jpeg);
  const size={w,h:bitmap.length/w/4};
  const start=Date.now();
  const label=math.promptLine(toLines(await ocr.read(jpeg)));
  const mark=await math.calculate({toBitmap:()=>bitmap},size,label,digitReader(async strip=>{
    const data=await ocr.read(strip);
    if(process.env.LENS_DEBUG)console.log(data.map(ws=>ws.map(w=>w.t)));
    return data;
  }));
  const msg=mark&&rows([mark],size);
  console.log(w,mark?.text,msg,Date.now()-start,"ms");
  if(mark?.text!==expected || !msg?.endsWith("_"+expected))process.exitCode=1;
}
(async()=>{for(const w of [1017,872,720,540])await test(w)})().finally(()=>ocr.stop());
