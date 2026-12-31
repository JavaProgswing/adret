// Send only normalized positions and the answer itself, as hex. Start the companion on the selected phone.
// Android overlay permission stays under user control. No taps or accessibility actions are sent.
const {execFile,spawn}=require("node:child_process");
const pkg="dev.adret.mobile";
function rows(marks,size,text=true) {
  const answer=marks.find(m=>m.numeric===true && m.kind==="text" && m.confidence===1 && /^-?\d{1,9}(\.\d{1,4})?$/.test(m.text));
  if(answer){
    const pos=Math.round(1000*(answer.y+answer.h/2)/size.h);
    if(pos>=40 && pos<=960)return [size.h>=size.w?"p":"l","n",pos,answer.text].join("_");
  }
  // A short written answer goes just under its question, clear of it, as hex so that nothing in
  // it can be taken for a command.
  const open=text && marks.length===1 && marks[0].kind==="text" && !marks[0].code && marks[0].confidence>=0.6 && marks[0];
  const hex=open && open.text.trim().length<=40 && Buffer.from(open.text.trim()).toString("hex");
  if(hex && hex.length<=120){
    const pos=Math.round(1000*Math.min(size.h*.95,open.y+open.h+size.h*(size.h>=size.w?.038:.08))/size.h);
    if(pos>=40 && pos<=960)return [size.h>=size.w?"p":"l","t",pos,hex].join("_");
  }
  const values=marks.filter(m=>m.kind!=="text" && m.confidence>=0.6)
    .map(m=>Math.round(1000*(m.y+m.h/2)/size.h)).filter(y=>y>=40 && y<=960);
  return [size.h>=size.w?"p":"l",...new Set(values.slice(0,10))].join("_");
}
// One serialised ADB channel per Lens session. The command is fixed and
// only positions, numbers and hex are accepted, so no page or model text can
// reach the shell as itself.
function markerSender(launch=spawn, fallback=execFile, patience=950) {
  let channel=null, pending=null, disabled=false;
  function close(){
    const child=channel;
    channel=null;
    child?.stdin.end();
    child?.kill();
  }
  function finish(error,output) {
    const task=pending;
    if(!task)return;
    pending=null;
    clearTimeout(task.timer);
    if(error){
      disabled=true;
      close();
      return fallback(task.cmd,task.args,task.opts,task.done);
    }
    if(task.stop)close();
    task.done(null,output);
  }
  return (cmd,args,opts,done)=>{
    if(disabled || args[4]!=="broadcast")return fallback(cmd,args,opts,done);
    const payload=args.at(-1);
    if(pending || !/^(?:stop|[pl]_n_\d{1,3}_-?\d{1,9}(?:\.\d{1,4})?|[pl]_t_\d{1,3}_(?:[0-9a-f]{2}){1,60}|[pl](?:_\d{1,3}){0,10})$/.test(payload))
      return done(Error("Invalid marker request"));
    pending={cmd,args,opts,done,stop:payload==="stop",
      timer:setTimeout(()=>finish(Error("No answer from the phone")),patience)};
    try {
      if(!channel){
        const child=channel=launch(cmd,["-s",args[1],"shell","-T"],{windowsHide:true,stdio:["pipe","pipe","ignore"]});
        const fail=()=>{if(channel===child){close();finish(Error("Phone disconnected"))}};
        child.on("error",fail);
        child.on("close",fail);
        child.stdin.on("error",fail);
        child.stdout.on("error",fail);
        let buffer="";
        child.stdout.on("data",part=>{
          if(channel!==child)return;
          buffer+=part.toString();
          const end=buffer.match(/Broadcast completed:\s*result=-?\d+[^\r\n]*[\r\n]/);
          if(end){buffer="";finish(null,end[0])}
          else if(buffer.length>8192)fail();
        });
      }
      channel.stdin.write("cmd activity broadcast --receiver-foreground -a "+pkg+".LENS_MARKS -p "+pkg+" --es rows "+payload+"\n");
    }catch(error){finish(error)}
  };
}
// Wi-Fi takes longer to answer than the cable, most of all when the phone rests its radio.
function bridge(adb,serial,onStatus,send,wifi=false) {
  send ??= markerSender(spawn,execFile,wifi?2500:950);
  let attempted=false;
  let text=true, seen=null, latest="p", sent="", busy=false, active=false, stopped=false, timer;
  function post(force=false) {
    clearTimeout(timer);
    if (busy || stopped && sent==="stop") return;
    if (!force && latest===sent) return;
    const payload=latest;
    busy=true;
    sent=payload;
    send(adb,["-s",serial,"shell","am","broadcast","--receiver-foreground",
      "-a",pkg+".LENS_MARKS","-p",pkg,"--es","rows",payload],
      {windowsHide:true,timeout:wifi?5000:2000,maxBuffer:8192},(err,out)=>{
        busy=false;
        const ok=!err && /result=43\b/.test(out);
        // An older companion app does not know written answers.
        if(!ok && !err && active && /_t_/.test(sent)){
          text=false;
          latest=rows(...seen,text);
          return post();
        }
        if (!stopped && active!==ok) onStatus(ok);
        active=ok;
        // An unplugged phone can outlive the service timeout. Retry a fresh
        // attachment after transport loss, never on a normal Android Stop.
        if (err && /device .*not found|device offline|no devices|transport closed/i.test(err.message)) attempted=false;
        // Start once per connection. A manual Stop on Android wins.
        if (!stopped && !attempted && !err && !ok) {
          attempted=true;
          busy=true;
          send(adb,["-s",serial,"shell","am","start-foreground-service","-n",pkg+"/.LensMarkerService"],
            {windowsHide:true,timeout:wifi?7000:3500,maxBuffer:8192},()=>{
              busy=false;
              if (stopped) return post();
              timer=setTimeout(()=>post(true),280);
            });
          return;
        }
        if (ok) attempted=true;
        if (latest!==sent) return post();
        if (!stopped) timer=setTimeout(()=>post(true),active ? (sent.length>1 ? 1500 : 3500) : 5000);
      });
  }
  post();
  return {
    update(marks,size){
      seen=[marks,size];
      const value=rows(marks,size,text);
      if (stopped || value===latest) return;
      latest=value;
      post();
    },
    stop(){stopped=true;latest="stop";post()}
  };
}
// Where the companion puts a payload, as parts of the screen, with some room.
// Phones may record it, so Lens has to look past its own popup.
function popup(payload) {
  const [side,kind,pos,value]=payload.split("_"),wide=side==="l";
  const half=wide?0.075:0.034,width=wide?800:360;
  if(kind==="n" || kind==="t"){
    const text=kind==="t"?Buffer.from(value,"hex").toString():value;
    const w=Math.min(0.72,(44+text.length*(kind==="t" && value.length>24?9.5:12.5))/width),y=pos/1000;
    return [{x:1-w,y:y-half,w,h:half*2}];
  }
  return payload.split("_").slice(1).map(v=>({x:1-20/width,y:v/1000-half/2,w:20/width,h:half}));
}
module.exports={rows,popup,bridge,markerSender};
