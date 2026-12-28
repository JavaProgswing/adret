// Draws what the service sends. Marks arrive in captured-image pixels.
const phone = location.hash === "#phone";
document.body.classList.toggle("phone", phone);
const stage = document.getElementById("stage"), frame = document.getElementById("frame"), state = document.getElementById("state");
const LABEL = { watching: "Lens", solving: "Solving", paused: "Lens", error: "Lens" };
let last = null, nextPaint = 0, imageUrl = null, painted = null;

function tick(m, px) {
  const el = document.createElement("div");
  el.className = `tick ${m.kind}`;
  el.style.width = el.style.height = `${px}px`;
  el.innerHTML = '<svg viewBox="0 0 16 16" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.6l3.3 3.2L13 4.6"/></svg>';
  return el;
}
function render() {
  if (!last) return;
  const { marks, size } = last, W = innerWidth, H = innerHeight;
  const k = phone ? Math.min(W / size.w, H / size.h) : W / size.w;
  const ox = phone ? (W - size.w * k) / 2 : 0, oy = phone ? (H - size.h * k) / 2 : 0;
  if (phone && last.frame !== painted) {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    painted=last.frame;
    imageUrl=painted ? URL.createObjectURL(new Blob([painted],{type:"image/jpeg"})) : null;
    if (imageUrl) frame.src=imageUrl;
    else frame.removeAttribute("src");
  }
  if (phone && last.frame) {
    Object.assign(frame.style, { left: `${ox}px`, top: `${oy}px`, width: `${size.w * k}px`, height: `${size.h * k}px` });
  }
  stage.replaceChildren();
  for (const m of marks) {
    const x = ox + m.x * k, y = oy + m.y * k, w = m.w * k, h = m.h * k;
    let el;
    if (m.code) {
      el = document.createElement("pre");
      el.className = "code";
      el.textContent = m.code;
      const r = m.room || { x: size.w * 0.55, y: size.h * 0.06, w: size.w * 0.43, h: size.h * 0.86 };
      Object.assign(el.style, { left: `${ox + r.x * k}px`, top: `${oy + r.y * k}px`, width: `${r.w * k}px`, maxHeight: `${r.h * k}px` });
      stage.append(el);
      // Long code gets smaller before any of it is cut off.
      for (let px = 12; px >= 9 && el.scrollHeight > el.clientHeight + 2; px -= 1) el.style.fontSize = `${px}px`;
      continue;
    }
    if (m.kind === "text") {
      el = document.createElement("div");
      el.className = m.numeric ? "note numeric" : "note";
      el.textContent = m.text;
      if (m.note) {
        const small = document.createElement("small");
        small.textContent = m.note;
        el.append(small);
      }
      stage.append(el);
      // Beside the question when it fits, otherwise under it at the right, clear of the options.
      const beside = x + w + 10 + el.offsetWidth < W - 8;
      el.style.left = `${Math.max(4, beside ? x + w + 10 : W - el.offsetWidth - 8)}px`;
      el.style.top = `${beside ? y + h / 2 - Math.min(el.offsetHeight, 21) / 2 : y + h + 3}px`;
    } else {
      const px = Math.max(12, Math.min(20, m.picture ? 20 : h * 1.05));
      el = tick(m, px);
      el.style.left = `${m.picture ? x + w - px - 4 : Math.min(x + w + 7, W - px - 2)}px`;
      el.style.top = `${m.picture ? y + 4 : y + h / 2 - px / 2}px`;
      stage.append(el);
    }
    if (m.confidence < 0.6) el.classList.add("unsure");
  }
  state.className = last.state;
  const label=last.state==="watching" && phone ? last.transport || "Lens" : LABEL[last.state];
  state.lastElementChild.textContent = [label, last.detail].filter(Boolean).join(" \u00b7 ");
  // Where our own marks are, in captured pixels, so the next capture skips them.
  if (!phone) window.lens.rects([...stage.children, state].map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x / k, y: r.y / k, w: r.width / k, h: r.height / k };
  }));
}
window.lens.onDraw((d) => {
  last={...last,...d};
  if (!nextPaint) nextPaint=requestAnimationFrame(()=>{nextPaint=0;render();});
});
addEventListener("unload",()=>{if (imageUrl) URL.revokeObjectURL(imageUrl);});
addEventListener("resize", render);

// Live view of the screen: a still from Windows takes half a second, a frame
// from an open stream a few hundredths. Frames go to the service and nowhere else.
let video = null, canvas = null;
window.lens.onGrab(async ({ source, width, height }) => {
  if (video && !video.srcObject.active) video = null;
  if (!video) {
    const v = document.createElement("video");
    v.muted = true;
    v.srcObject = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: "desktop", chromeMediaSourceId: source, minWidth: width, maxWidth: width, minHeight: height, maxHeight: height, maxFrameRate: 30 } } });
    await v.play();
    video = v;
    canvas = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  }
  if (video.videoWidth !== width || video.videoHeight !== height) return null;
  canvas.drawImage(video, 0, 0);
  const px = new Uint32Array(canvas.getImageData(0, 0, width, height).data.buffer);
  for (let i = 0; i < px.length; i++) { const p = px[i]; px[i] = (p & 0xff00ff00) | ((p & 0xff) << 16) | ((p >>> 16) & 0xff); } // RGBA -> BGRA
  return new Uint8Array(px.buffer);
});
