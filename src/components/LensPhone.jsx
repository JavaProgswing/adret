import React, { useEffect, useState } from "react";
import api from "../lib/api.js";
import { Row } from "./ui/Rows.jsx";
import { Qr } from "./ui/PhoneCode.jsx";

const WHERE = { cable: "On the cable", wifi: "Connected over Wi-Fi", "": "Not connected" };
const TOOLS = "https://developer.android.com/tools/releases/platform-tools";

function Digits({ phone, act, children }) {
  const [address, setAddress] = useState(phone.address || ""), [code, setCode] = useState("");
  const paired = phone.step === "address";
  // The phone tells its address when the network lets it.
  useEffect(() => { if (phone.address) setAddress(phone.address); }, [phone.address]);
  return <form className="lens-digits" onSubmit={(e) => { e.preventDefault(); act(paired ? "address" : "code", { address, code }); }}>
    <p>{paired ? "Paired. Now type the IP address & Port from the Wireless debugging page." : "Or choose Pair device with pairing code, and type what it shows."}</p>
    <input aria-label="Address and port" placeholder="192.168.1.20:37145" value={address} onChange={(e) => setAddress(e.target.value)} />
    {!paired && <input aria-label="Six digits" placeholder="Six digits" inputMode="numeric" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />}
    <button className="ghost small" disabled={!address.trim() || (!paired && code.replace(/\s/g, "").length !== 6)}>{paired ? "Connect" : "Pair"}</button>
    {children}
  </form>;
}

/** The phone the lens looks at, and the way to use it without the cable. */
export default function LensPhone({ phone, act }) {
  // Nothing tells when a cable goes in, so it is asked while this is on the screen.
  useEffect(() => {
    const look = () => !document.hidden && api.lens.phone("look").catch(() => {});
    look();
    const t = setInterval(look, 5000);
    return () => clearInterval(t);
  }, []);
  const stop = <button type="button" className="ghost small" onClick={() => act("stop")}>Cancel</button>;
  if (phone.missing) return <Row label="Phone" sub="Needs Android's platform tools on this PC"><a href={TOOLS} target="_blank" rel="noreferrer">Get them</a></Row>;
  if (phone.step === "allow") return <Row label="Allow it on the phone" sub="Android asks once for each network">{stop}</Row>;
  if (phone.step === "pairing") return <Row label="Connecting…">{stop}</Row>;
  if (phone.step === "scan" || phone.step === "address") return <div className="lens-pair">
    {phone.step === "scan" && <div className="phone-code"><Qr text={phone.qr} label="Code to pair your phone" />
      <div><span>On the phone, open Settings, Developer options, Wireless debugging, then Pair device with QR code.</span><small>Both need the same Wi-Fi.</small></div></div>}
    <Digits phone={phone} act={act}>{stop}</Digits></div>;
  return <Row label="Phone" sub={phone.error || phone.note || WHERE[phone.link]} alert={!!phone.error}>
    {phone.link === "wifi" ? <button type="button" className="ghost small" onClick={() => act("off")}>Turn off</button>
      : <button type="button" className="ghost small" onClick={() => act(phone.link === "cable" ? "cable" : "scan")}>{phone.link === "cable" ? "Use without the cable" : "Connect over Wi-Fi"}</button>}
    {phone.link === "cable" && phone.error && <button type="button" className="ghost small" onClick={() => act("scan")}>Scan a code</button>}</Row>;
}
