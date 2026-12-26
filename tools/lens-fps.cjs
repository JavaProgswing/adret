// Feed the production decoder a synthetic, continuously moving phone screen.
const {spawn}=require("node:child_process");
const ffmpeg=require("ffmpeg-static");
const {openFeed}=require("../electron/services/lens/phone.cjs");
const times=[];
let sourceFinished=false;
openFeed({
  adb:"fixture",serial:"usb",
  launch(command,args,opts){
    if (command!=="fixture") return spawn(command,args,opts);
    const source=spawn(ffmpeg,[
      "-hide_banner","-loglevel","error","-re","-f","lavfi","-i","testsrc2=size=1080x2376:rate=60",
      "-t","6","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-b:v","6000000",
      "-f","h264","pipe:1"],opts);
    source.on("exit",code=>{sourceFinished=code===0});
    return source;
  },
  onFrame(jpeg,ms){times.push(ms)},
  onEnd(info){
    const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
    const fps=(times.length-1)*1000/(times.at(-1)-times[0]);
    console.log({frames:info.frames,fps:fps.toFixed(1),medianMs:gaps[Math.floor(gaps.length/2)],p95Ms:gaps[Math.floor(gaps.length*.95)]});
    if (!sourceFinished || times.length<2 || times.at(-1)-times[0]<4500) {
      console.error("Stream ended prematurely",info.reason);
      process.exitCode=1;
    }
  }
});
