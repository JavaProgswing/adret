// What a measure is, how it reads, and what is usual for adults. Every range names where it comes from; the page links there.
import {far,long,whole} from './fitness.mjs';

const HEART='https://www.heart.org/en/healthy-living/exercise-and-physical-activity/fitness-basics/target-heart-rates';
const bpm=n=>Math.round(n)+' bpm',percent=n=>Math.round(n)+'%';
/** `scale` is the line a value is shown on, `good` the usual part of it, `parts` its named steps. */
export const MEASURES=[
  {key:'steps',icon:'foot',name:'Steps',read:d=>d.steps,say:whole,scale:[0,14000],good:[7000,14000],range:'From 7,000 a day',
    text:'People who walked 7,000 a day had a 47% lower risk of death than those who walked 2,000.',source:'The Lancet Public Health, 2025',url:'https://pubmed.ncbi.nlm.nih.gov/40713949/'},
  {key:'sleep',icon:'moon',name:'Sleep',read:d=>d.sleep?.minutes,say:long,goal:420,scale:[180,660],good:[420,660],range:'7 hours or more',
    text:'Shorter nights go with more obesity, diabetes, high blood pressure, heart disease and mental distress.',source:'CDC',url:'https://www.cdc.gov/mmwr/volumes/65/wr/mm6506a1.htm'},
  {key:'rest',icon:'heart',name:'Resting pulse',read:d=>d.hr?.rest,say:bpm,scale:[40,120],good:[60,100],range:'60 to 100 at rest, lower when fit',
    text:'Stress, anxiety, hormones, medicines and how active you are all move it. Very active people can be near 40.',source:'American Heart Association',url:HEART},
  {key:'pulse',icon:'heart',name:'Pulse',read:d=>d.hr?.avg,say:bpm,scale:[40,200],good:[60,100],range:'60 to 100 while sitting',
    text:'Brisk walking takes it to 50 to 70% of 220 minus your age, a run to 70 to 85%.',source:'American Heart Association',url:HEART},
  {key:'stress',icon:'wind',name:'Stress',read:d=>d.stress,say:whole,scale:[0,100],parts:[[25,'Relaxed'],[50,'Mild'],[80,'Medium'],[100,'High']],
    text:'Worked out from the small differences between heartbeats. A hint, not a diagnosis.',source:'Xiaomi',url:'https://www.mi.com/global/support/faq/details/KA-485535/'},
  {key:'spo2',icon:'drop',name:'Oxygen',read:d=>d.spo2,say:percent,scale:[85,100],good:[95,100],range:'95 to 100% for most',
    text:'Cold skin, poor circulation, tobacco and skin colour can make a reading less accurate.',source:'MedlinePlus Magazine',url:'https://magazine.medlineplus.gov/article/getting-an-accurate-read-on-pulse-oximeters'},
  {key:'hrv',icon:'wave',name:'Variability',read:d=>d.hrv,say:n=>Math.round(n)+' ms',
    text:'How much the time between heartbeats changes. Stress and poor sleep lower it. What is normal differs a lot, so only your own days count, and a wrist measures it roughly.',source:'Cleveland Clinic',url:'https://my.clevelandclinic.org/health/symptoms/21773-heart-rate-variability-hrv'},
  {key:'breath',icon:'wind',name:'Breathing',read:d=>d.breath,say:n=>Math.round(n)+' a minute',scale:[6,30],good:[12,18],range:'12 to 18 at rest',
    text:'Measured in your sleep.',source:'MedlinePlus',url:'https://medlineplus.gov/ency/article/002341.htm'},
  {key:'far',icon:'pin',name:'Distance',read:d=>d.meters,say:far},
  {key:'kcal',icon:'flame',name:'Energy',read:d=>d.kcal,say:n=>whole(n)+' kcal'},
];
export const measure=key=>MEASURES.find(m=>m.key===key);
/** Where a value sits on its line, from 0 to 1. */
export const place=(m,value)=>Math.min(1,Math.max(0,(value-m.scale[0])/(m.scale[1]-m.scale[0])));
/** The word for a value: a named step, or whether it is in the usual part. */
export function word(m,value){
  if(!m.scale||!value)return '';
  if(m.parts)return m.parts.find(([to])=>value<=to)?.[1]||m.parts.at(-1)[1];
  if(value>=m.good[0]&&value<=m.good[1]||m.key==='steps'&&value>m.good[1])return 'Usual';
  return value<m.good[0]?'Below usual':'Above usual';
}
