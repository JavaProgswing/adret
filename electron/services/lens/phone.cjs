// ADB carries Annex B H.264. FFmpeg is kept open for the lifetime of the
// recording. No video or frames are written to the device or the PC.
const { spawn } = require("node:child_process");
const { performance } = require("node:perf_hooks");

// The gray copy is for reading digits: every frame, no JPEG in between.
const GRAY_WIDTH = 540;
const decoderArgs = (gray) => [
  "-hide_banner", "-loglevel", "error", "-probesize", "32", "-analyzeduration", "1",
  "-threads", "2", "-thread_type", "slice", "-flags", "low_delay", "-f", "h264",
  "-i", "pipe:0", "-filter_complex",
  // Raw H.264 often has incorrect timestamps. Throttle *before* scaling/JPEG.
  // The gray copy comes before the throttle: after a stall many frames arrive
  // at once, and each of them may be the only one that shows a number.
  (gray ? "[0:v]split[a][b];[b]settb=1/30,setpts=N,scale=" + GRAY_WIDTH + ":-2:flags=area,format=gray[gray];[a]" : "[0:v]") +
  "settb=1/1000,setpts=(RTCTIME-RTCSTART)/1000,select='isnan(prev_selected_t)+gt(floor(t*30),floor(prev_selected_t*30))'," +
    // Keep MJPEG timestamps increasing even for frames arriving a millisecond apart.
    "settb=1/30,setpts=N,scale=w='min(iw,1920)':h='min(ih,1920)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=fast_bilinear[color]",
  // A second MJPEG frame thread holds the first picture until another arrives.
  "-map", "[color]", "-fps_mode", "passthrough", "-enc_time_base", "1:30", "-threads", "1", "-c:v", "mjpeg", "-q:v", "4", "-flush_packets", "1",
  "-f", "image2pipe", "pipe:1",
  ...(gray ? ["-map", "[gray]", "-fps_mode", "passthrough", "-c:v", "pgm", "-flush_packets", "1", "-f", "image2pipe", "pipe:3"] : []),
];

// Binary PGM: "P5\nwidth height\n255\n" and then one byte per pixel. Unlike the
// preview nothing is skipped here: a flashed number may last only a few frames.
function grayReader(onFrame) {
  let head = "", frame = null, used = 0;
  return (part) => {
    let at = 0;
    while (at < part.length) {
      if (!frame) {
        head += String.fromCharCode(part[at++]);
        const m = /^P5\s(\d+)\s(\d+)\s255\s$/.exec(head);
        if (m) {
          const w = +m[1], h = +m[2];
          if (!w || !h || w * h > 4e6) throw Error("Invalid gray frame");
          frame = { data: Buffer.allocUnsafe(w * h), w, h };
          used = 0;
        } else if (head.length > 32) throw Error("Invalid gray frame");
        continue;
      }
      const n = part.copy(frame.data, used, at);
      used += n;
      at += n;
      if (used === frame.data.length) {
        const done = frame;
        frame = null;
        head = "";
        onFrame(done);
      }
    }
  };
}

// FFmpeg's MJPEG encoder emits no embedded thumbnails. Pipe chunks may
// split markers or contain several images. Only present the newest one.
function jpegReader(onFrame) {
  let buf = Buffer.alloc(256 * 1024), used = 0;
  const start = Buffer.from([255,216]), end = Buffer.from([255,217]);
  return (part) => {
    if (used + part.length > 8 * 1024 * 1024) throw Error("Oversized phone frame");
    if (used + part.length > buf.length) {
      const bigger = Buffer.alloc(Math.max(used + part.length, buf.length * 2));
      buf.copy(bigger,0,0,used);
      buf = bigger;
    }
    const search = Math.max(0, used - 1);
    used += part.copy(buf,used);
    const data = buf.subarray(0,used);
    let from = 0, at = search, image;
    for (;;) {
      const to = data.indexOf(end, at);
      if (to < 0) break;
      const first = data.indexOf(start,from);
      if (first >= from && first < to) image = Buffer.from(data.subarray(first,to+2));
      at = from = to+2;
    }
    if (from) {
      buf.copy(buf,0,from,used);
      used -= from;
    }
    if (image) onFrame(image);
  };
}

// Every new picture begins with this. The bytes of a picture never hold it.
const startsPicture = (b) => b[0] === 0 && (b.length < 2 || b[1] === 0) && (b.length < 3 || b[2] === 1 || (b[2] === 0 && (b.length < 4 || b[3] === 1)));

// `quiet` is how long nothing may come before a picture counts as complete, `alive` asks the phone whether it is there.
function openFeed({adb,serial,onFrame,onGray,onEnd,launch=spawn,ffmpeg,seconds=165,quiet=40,alive}) {
  const t0 = performance.now();
  const options = {windowsHide:true,stdio:["pipe","pipe","ignore"]};
  let encoder,decoder,ended=false,frames=0,watch,idle,parts=0,closed=false;
  // Android may stop producing new frames on a static page. An Annex B
  // access unit delimiter lets the parser release the last complete picture.
  const delimiter = Buffer.from([0,0,0,1,9,0xf0]);
  let header = Buffer.alloc(0), video = false;
  function incoming(chunk) {
    if (ended) return;
    if (!video) {
      header=Buffer.concat([header,chunk.subarray(0,256-header.length)]);
      if (header[0] !== 0) {
        // exec-out combines the device's error output and the video stream.
        // Only inspect the initial diagnostic, never log raw device output.
        if (/UNASSIGNED_LAYER_STACK|check your display state|display is off/i.test(header.toString("ascii"))) {
          finish("Unlock phone");
        }
        return;
      }
      video=true;
      header=null;
    }
    // A picture can stall halfway, above all over Wi-Fi. Its rest is then taken for a new one and everything after it is
    // damaged, so the recording has to start over, with more patience.
    if (closed && !startsPicture(chunk)) return finish("Phone stream stalled");
    closed=false;
    clearTimeout(idle);
    const part=++parts;
    // The time may have passed because this app was busy, with the rest of the picture already waiting. The step in
    // between lets it be read first.
    idle=setTimeout(()=>setImmediate(()=>{
      const input=decoder.stdin;
      if (!ended && part===parts && !input.destroyed && !input.writableEnded &&
          !input.writableNeedDrain && !encoder.stdout.isPaused()) { input.write(delimiter); closed=true; }
    }),quiet);
  }
  function finish(reason,notify=true) {
    if (ended) return;
    ended=true;
    clearTimeout(idle);
    clearTimeout(watch);
    if (encoder && decoder) encoder.stdout.unpipe(decoder.stdin);
    for (const proc of [encoder,decoder]) {
      proc?.stdin.destroy();
      proc?.stdout.destroy();
      proc?.stdio?.[3]?.destroy();
      if (proc && proc.exitCode===null) proc.kill();
    }
    if (notify) onEnd({reason,frames,elapsed:performance.now()-t0});
  }
  function watchdog(ms) {
    clearTimeout(watch);
    // A page nobody touches sends no pictures. That is no reason to start over while the phone still answers.
    watch=setTimeout(async()=>{
      const seen=frames, there=seen && alive && await alive();
      if (ended || frames!==seen) return;
      if (there) watchdog(ms);
      else finish("Phone stream timed out");
    },ms);
  }
  function start(cmd,args,opts=options) {
    const proc=launch(cmd,args,opts);
    const failed=()=>finish("Phone stream unavailable");
    proc.on("error",failed);
    proc.stdin.on("error",failed);
    proc.stdout.on("error",failed);
    proc.once("close",()=>finish("Phone stream ended"));
    return proc;
  }
  try {
    decoder=start(ffmpeg || require("ffmpeg-static").replace("app.asar","app.asar.unpacked"),decoderArgs(!!onGray),
      onGray ? {...options,stdio:[...options.stdio,"pipe"]} : options);
    const grayPipe=onGray && decoder.stdio?.[3];
    if (grayPipe) {
      const readGray=grayReader(frame=>onGray(frame,Math.round(performance.now()-t0)));
      grayPipe.on("error",()=>finish("Phone stream unavailable"));
      grayPipe.on("data",chunk=>{
        if (ended) return;
        try { readGray(chunk); } catch { finish("Invalid phone video"); }
      });
    }
    encoder=start(adb,["-s",serial,"exec-out","screenrecord","--output-format=h264",
      "--bit-rate","6000000","--time-limit",String(seconds),"-"]);
    const read=jpegReader((jpeg)=>{
      frames++;
      watchdog(alive ? 12000 : 30000);
      onFrame(jpeg,Math.round(performance.now()-t0));
    });
    decoder.stdout.on("data",chunk=>{
      if (ended) return;
      try { read(chunk); } catch { finish("Invalid phone video"); }
    });
    watchdog(6500);
    encoder.stdout.on("data",incoming);
    encoder.stdout.pipe(decoder.stdin);
  } catch {
    finish("Cannot start phone decoder",false);
    throw Error("Cannot start phone decoder");
  }
  return {stop:()=>finish("Stopped",false)};
}
module.exports={openFeed,jpegReader,grayReader};
