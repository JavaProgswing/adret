// Heart rate from any Bluetooth sensor that speaks the standard service: chest straps, and watches that
// can share their pulse. https://www.bluetooth.com/specifications/specs/heart-rate-service-1-0/
import api from './api.js';

/** The first byte says whether the pulse takes one byte or two. */
export function bpmOf(view){return view.getUint8(0)&1?view.getUint16(1,true):view.getUint8(1);}

/** Has to be called from a click. The devices found go to `found`; `pick` in lib/api answers with one. */
export async function listen({onBeat,onEnd}){
  const device=await navigator.bluetooth.requestDevice({filters:[{services:['heart_rate']}]});
  const server=await device.gatt.connect(),pulse=await(await server.getPrimaryService('heart_rate')).getCharacteristic('heart_rate_measurement');
  const heard=e=>{const bpm=bpmOf(e.target.value);if(bpm>=25&&bpm<=230){onBeat(bpm);api.fitness.beat(bpm);}};
  pulse.addEventListener('characteristicvaluechanged',heard);
  device.addEventListener('gattserverdisconnected',()=>onEnd?.(),{once:true});
  await pulse.startNotifications();
  return {name:device.name||'Heart rate sensor',stop:()=>device.gatt.disconnect()};
}
