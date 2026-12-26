import {useCallback,useEffect,useState} from 'react';
import api from '../lib/api.js';
export default function useAccountability(){
 const [state,setState]=useState(null),[error,setError]=useState('');
 const load=useCallback(async()=>{try{setState(await api.accountability.state());setError('');}catch(e){setError(e.message);}},[]);
 useEffect(()=>{load();const off=api.accountability.onChanged?.(load),timerOff=api.timer.onUpdate?.(load),refresh=setInterval(load,30000);return()=>{off?.();timerOff?.();clearInterval(refresh);};},[load]);
 return {state,error,load,setState};
}
