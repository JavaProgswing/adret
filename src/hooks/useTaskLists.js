import {useEffect,useState} from 'react';
import api from '../lib/api.js';

let cache=[];
const heard=new Set();
export async function loadLists(){
  try{cache=await api.tasks.lists()||[];}catch{/* keep the last known lists */}
  heard.forEach(f=>f(cache));
  return cache;
}
if(typeof window!=='undefined')window.addEventListener('adret:lists',loadLists);
/** The user's task lists in order: {name, hue?}. */
export function useTaskLists(){
  const [lists,set]=useState(cache);
  useEffect(()=>{heard.add(set);loadLists();return()=>{heard.delete(set);};},[]);
  return lists;
}
/** The icon and colour a task shows: its own, then its list's colour. */
export const lookOf=(task,lists)=>{
  const hue=task?.look?.hue??lists.find(l=>l.name===task?.category)?.hue;
  return task?.look?.icon||hue!=null?{icon:task?.look?.icon,hue}:undefined;
};
export const editTask=what=>window.dispatchEvent(new CustomEvent('adret:task',{detail:what}));
