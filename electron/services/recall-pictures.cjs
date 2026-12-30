// The few pictures kept with a recap: first and last included, as JPEGs large enough to look at.
const { nativeImage } = require("electron");
const WIDTH = 768, SMALL = 360;

/** At most `max` of these frames, spread over the time. Returns [{ts, b64, mime}]. */
function pick(frames, max = 5, width = WIDTH) {
  if (!frames.length) return [];
  const idxs = [];
  if (frames.length <= max) {
    for (let i = 0; i < frames.length; i++) idxs.push(i);
  } else {
    for (let k = 0; k < max; k++) idxs.push(Math.round((k * (frames.length - 1)) / (max - 1)));
  }
  const out = [];
  for (const i of idxs) {
    try {
      const img = nativeImage.createFromBuffer(Buffer.from(frames[i].b64, "base64"));
      const small = img.getSize().width > width ? img.resize({ width, quality: "good" }) : img;
      out.push({ ts: frames[i].ts, b64: small.toJPEG(width > SMALL ? 68 : 55).toString("base64"), mime: "image/jpeg" });
    } catch { /* skip a bad frame */ }
  }
  return out;
}
module.exports = { pick, WIDTH, SMALL };
