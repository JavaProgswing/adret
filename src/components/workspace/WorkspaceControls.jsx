import React from 'react';

export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export function CheckButton({checked = false, label, className = '', ...props}) {
  return <button type="button" role="checkbox" aria-checked={checked} aria-label={label} className={`ws-check-control ${checked?'is-checked':''} ${className}`} {...props}>
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m5 10 3.3 3.3L15 6.7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
  </button>;
}
