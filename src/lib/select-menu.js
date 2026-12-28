// Windows draws its own grey list for a <select>. This shows an Adret menu instead, for every
// <select> in the app. The element stays the source of truth, so its onChange works as before.
const OPEN_KEYS=new Set([' ','Enter','F4']);
let menu=null;

const usable=e=>e instanceof HTMLSelectElement&&!e.disabled&&!e.multiple&&e.size<2;
const label=o=>o.label||o.textContent;

function open(select){
  close();
  if(!select.options.length)return;
  const box=document.createElement('div');
  box.className='pick-menu';box.setAttribute('role','listbox');box.setAttribute('popover','manual');box.id='pick-menu';
  if(select.getAttribute('aria-label'))box.setAttribute('aria-label',select.getAttribute('aria-label'));
  const rows=[];
  let group=null;
  for(const option of select.options){
    if(option.hidden)continue;
    const parent=option.parentElement;
    if(parent instanceof HTMLOptGroupElement&&parent!==group){
      group=parent;const head=document.createElement('div');head.className='pick-group';head.textContent=group.label;box.append(head);
    }
    const row=document.createElement('div');
    row.className='pick-option';row.id='pick-'+rows.length;row.setAttribute('role','option');row.textContent=label(option);
    row.setAttribute('aria-selected',String(option.selected));
    if(option.disabled||parent.disabled)row.setAttribute('aria-disabled','true');
    rows.push({row,option,off:option.disabled||parent.disabled});box.append(row);
  }
  // Inside a dialog or another menu, anything outside of it cannot be clicked.
  (select.closest('dialog[open],[popover]')||document.querySelector('.app')||document.body).append(box);
  menu={select,box,rows,at:-1,typed:'',typedAt:0};
  box.showPopover();
  place();
  mark(rows.findIndex(r=>r.option.selected));
  select.setAttribute('aria-expanded','true');
  box.addEventListener('mousedown',e=>e.preventDefault());
  box.addEventListener('mousemove',e=>{const i=rows.findIndex(r=>r.row===e.target);if(i>=0&&i!==menu?.at)mark(i,false);});
  box.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();const i=rows.findIndex(r=>r.row===e.target);if(i>=0)choose(i);});
}
function place(){
  const {select,box}=menu,r=select.getBoundingClientRect(),gap=5,edge=8;
  if(!r.width||r.bottom<0||r.top>innerHeight){close();return;}
  box.style.minWidth=Math.min(r.width,innerWidth-2*edge)+'px';
  const below=innerHeight-r.bottom-gap-edge,above=r.top-gap-edge;
  box.style.maxHeight='';
  const want=Math.min(box.scrollHeight+2,340),up=want>below&&above>below;
  box.style.maxHeight=Math.min(340,Math.max(80,up?above:below))+'px';
  const w=box.offsetWidth,right=r.left+r.width/2>innerWidth/2,left=right?r.right-w:r.left;
  box.style.left=Math.max(edge,Math.min(left,innerWidth-w-edge))+'px';
  box.style.top=(up?r.top-gap-box.offsetHeight:r.bottom+gap)+'px';
  box.dataset.up=String(up);
}
function mark(i,scroll=true){
  if(!menu||i<0||menu.rows[i].off)return;
  menu.rows[menu.at]?.row.removeAttribute('data-at');
  menu.at=i;const {row}=menu.rows[i];
  row.setAttribute('data-at','');menu.select.setAttribute('aria-activedescendant',row.id);
  if(scroll)row.scrollIntoView({block:'nearest'});
}
function step(by){
  const {rows}=menu;
  for(let i=menu.at+by;i>=0&&i<rows.length;i+=by)if(!rows[i].off){mark(i);return;}
}
function choose(i){
  const {select,rows}=menu,pick=rows[i];
  if(!pick||pick.off)return;
  close();
  if(pick.option.selected)return;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'selectedIndex').set.call(select,pick.option.index);
  select.dispatchEvent(new Event('input',{bubbles:true}));
  select.dispatchEvent(new Event('change',{bubbles:true}));
}
function close(){
  if(!menu)return;
  const {select,box}=menu;menu=null;
  select.removeAttribute('aria-expanded');select.removeAttribute('aria-activedescendant');
  box.remove();
}
function type(key){
  const now=Date.now();
  menu.typed=now-menu.typedAt>700?key:menu.typed+key;menu.typedAt=now;
  const q=menu.typed.toLowerCase(),n=menu.rows.length,from=menu.typed.length>1?menu.at:menu.at+1;
  for(let k=0;k<n;k++){const i=(Math.max(0,from)+k)%n;if(!menu.rows[i].off&&menu.rows[i].row.textContent.trim().toLowerCase().startsWith(q)){mark(i);return;}}
}
function keydown(e){
  if(!menu){
    if(usable(e.target)&&(OPEN_KEYS.has(e.key)||e.altKey&&/^Arrow(Up|Down)$/.test(e.key))){e.preventDefault();e.stopPropagation();open(e.target);}
    return;
  }
  if(!menu.select.isConnected){close();return;}
  if(e.key==='Tab'){close();return;}
  const act={ArrowDown:()=>step(1),ArrowUp:()=>step(-1),Home:()=>{menu.at=-1;step(1);},End:()=>{menu.at=menu.rows.length;step(-1);},
    PageDown:()=>{for(let i=0;i<8;i++)step(1);},PageUp:()=>{for(let i=0;i<8;i++)step(-1);},Enter:()=>choose(menu.at),Escape:close,F4:close}[e.key];
  if(act)act();
  else if(e.key===' '&&Date.now()-menu.typedAt>700)choose(menu.at);
  else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey)type(e.key);
  else return;
  e.preventDefault();e.stopPropagation();
}
export function installSelectMenu(){
  document.addEventListener('mousedown',e=>{
    if(menu&&!menu.box.contains(e.target)){const same=menu.select===e.target;close();if(same){e.preventDefault();return;}}
    if(e.button===0&&usable(e.target)){e.preventDefault();e.target.focus({preventScroll:true});open(e.target);}
  },true);
  document.addEventListener('keydown',keydown,true);
  document.addEventListener('scroll',e=>{if(menu&&!menu.box.contains(e.target))place();},true);
  window.addEventListener('resize',close);
  window.addEventListener('blur',close);
  document.addEventListener('focusout',e=>{if(menu&&e.target===menu.select)close();},true);
}
