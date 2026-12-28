/** 95 as 1h 35m. */
export const shortTime=n=>n>=60?Math.floor(n/60)+'h'+(n%60?' '+n%60+'m':''):n+'m';
