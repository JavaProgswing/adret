// Messages between a phone and this PC that nobody in between can read or change:
// AES-256-GCM under a key both sides agree on (ECDH P-256) for one visit. Mixing in the
// phone's link token (`salt`) also proves who is on the other end. The phone's half is Seal.kt.
const crypto = require("node:crypto");
const fail = (status, detail) => Object.assign(new Error(detail), { status });
const BROKEN = "That did not arrive intact. Try again.";

function pair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  return { privateKey, pub: publicKey.export({ format: "der", type: "spki" }).toString("base64") };
}
/** The key both sides end up with. Throws when `pub` is not a key. */
function agree(privateKey, pub, salt, label) {
  const publicKey = crypto.createPublicKey({ key: Buffer.from(String(pub || ""), "base64"), format: "der", type: "spki" });
  return Buffer.from(crypto.hkdfSync("sha256", crypto.diffieHellman({ privateKey, publicKey }), salt, label, 32));
}
function seal(key, value) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final(), c.getAuthTag()]);
  return Buffer.concat([iv, body]).toString("base64");
}
function unseal(key, box) {
  try {
    const all = Buffer.from(String(box || ""), "base64"), d = crypto.createDecipheriv("aes-256-gcm", key, all.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(all.subarray(all.length - 16));
    return JSON.parse(Buffer.concat([d.update(all.subarray(12, all.length - 16)), d.final()]).toString("utf8"));
  } catch { throw fail(400, BROKEN); }
}
module.exports = { pair, agree, seal, unseal, fail, BROKEN };
