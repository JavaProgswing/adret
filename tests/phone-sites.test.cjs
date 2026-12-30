const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const at=p=>fs.readFileSync(path.join(__dirname,'../mobile_android/app/src/main',p),'utf8').replaceAll('\r','');
const kt=at('java/dev/adret/mobile/Sites.kt'),pages=require('../electron/services/pages.cjs');
const rows=kt.match(/LIST = """\n([^]*?)\n\s*"""/)[1].trim().split('\n').map(l=>l.trim().split('|'));

test('every site on the phone has a host, a name and a known group',()=>{
  assert(rows.length>50);
  for(const r of rows){
    assert.equal(r.length,4,r.join('|'));assert.match(r[0],/^[a-z0-9-]+(\.[a-z0-9-]+)*\.([a-z]{2,}|\*)$/,r[0]);assert(r[1]);
    assert(['social','video','movies','games','other'].includes(r[2]),r[0]);assert.match(r[3],/^$|^[\w.]+$/);
  }
  assert.equal(new Set(rows.map(r=>r[0])).size,rows.length,'listed once');
});
test('the phone and the desktop agree on what a site is',()=>{
  const group={hotstar:'JioHotstar'};
  for(const [host,name,kind] of rows){
    const there=pages.site((group[host]||name)+' - Brave');
    if(there)assert.equal(there.group,kind,name);
  }
  for(const name of ['Instagram','YouTube','Reddit','Netflix','Discord'])assert(pages.site(name+' - Brave')&&rows.some(r=>r[1]===name),name);
});
test('the browsers the guard reads are the ones Android tells it about',()=>{
  const read=[...kt.match(/BARS = mapOf\(([^]*?)\n    \)/)[1].matchAll(/"([\w.]+)" to/g)].map(m=>m[1]).sort();
  const told=at('res/xml/browser_watch.xml').match(/packageNames="([^"]+)"/)[1].split(',').sort();
  assert.deepEqual(read,told);
});
