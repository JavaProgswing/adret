/** 95 as 1h 35m. */
export const shortTime=n=>n>=60?Math.floor(n/60)+'h'+(n%60?' '+n%60+'m':''):n+'m';
/** 14:05, as the timetable and the phone write it. With an offset in seconds, on the clock of that place. */
export const clock=(at,offset)=>{const d=new Date(+new Date(at)+(offset??0)*1000);return Number.isNaN(+d)?'':offset==null?d.toTimeString().slice(0,5):d.toISOString().slice(11,16);};
