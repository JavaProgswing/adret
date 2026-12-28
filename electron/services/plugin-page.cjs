// The same page reader plugins get inside Adret, for tests and the checker, which have no browser.
const cheerio=require('cheerio');
function page(html){
  const $=cheerio.load(html);
  const wrap=el=>({get text(){return $(el).text().replace(/\s+/g,' ').trim();},attr:n=>$(el).attr(n)??null,all:s=>$(el).find(s).get().map(wrap),first:s=>{const x=$(el).find(s).get(0);return x?wrap(x):null;}});
  return wrap($.root().get(0));
}
/** Runs a plugin here, with `get` in place of the network. */
async function run(p,told,get){
  const module={exports:{}};
  new Function('module','exports',p.code)(module,module.exports);
  if(typeof module.exports.read!=='function')throw Error('plugin.js has no "read" function.');
  return module.exports.read({...told,get,page,signedOut(){throw Object.assign(Error('Signed out'),{needsLogin:true});}});
}
module.exports={page,run};
