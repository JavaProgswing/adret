// In-memory lexical retrieval. Never scans a vault or uploads material.
// Exact answers require an unambiguous Q/A pair and a unique matching option.
const stop = new Set("about after also and answer are can choose correct does for from how into its most not of one option select that the their these this what when where which who with you".split(" "));
const terms = text => [...new Set((text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])
  .filter(t=>t.length>1 && !stop.has(t)))].slice(0,100);
const key = text => text.normalize("NFC").trim().replace(/\s+/g," ");
const questionKey = text => key(text.replace(/^\s*(?:q(?:uestion)?\s*)?\d{1,2}[):.]\s+/i,""));
function indexStudy(text) {
  if (Buffer.byteLength(text)>1024*1024 || text.includes("\0")) throw Error("Choose a UTF-8 text file up to 1 MB.");
  const cards=new Map(), docs=[], postings=new Map();
  const paragraphs=text.replace(/\r/g,"").split(/\n\s*\n|\n(?=Q:\s)/i);
  for (const block of paragraphs) {
    const pair=/^Q:\s*([^\n]+)\nA:\s*([^\n]+)$/i.exec(block.trim());
    if (pair) {
      const k=questionKey(pair[1]), v=key(pair[2]);
      cards.set(k,cards.has(k) && cards.get(k)!==v ? null : v);
    }
    for (let i=0;i<block.length;i+=520) {
      const excerpt=block.slice(i,i+600).trim(), words=terms(excerpt);
      if (!words.length) continue;
      if (docs.length>=4000) throw Error("Choose a shorter study file (up to 4,000 passages).");
      const id=docs.push({excerpt,length:words.length})-1;
      for (const w of words) {
        if (!postings.has(w)) postings.set(w,[]);
        postings.get(w).push(id);
      }
    }
  }
  if (!docs.length) throw Error("No study text found.");
  function exact(q) {
    if (!q.bare.length || q.multi) return -1;
    const answer=cards.get(questionKey(q.text));
    if (!answer) return -1;
    const opts=q.bare.map(key);
    return opts.indexOf(answer)===opts.lastIndexOf(answer) ? opts.indexOf(answer) : -1;
  }
  function search(query) {
    const scores=new Map(), hits=new Map();
    // The visible question number is layout, not a search term.
    for (const w of terms(questionKey(query)).slice(0,28)) {
      const list=postings.get(w);
      if (!list) continue;
      const weight=Math.log(1+(docs.length+1)/list.length);
      for (const id of list) {
        scores.set(id,(scores.get(id)||0)+weight);
        hits.set(id,(hits.get(id)||0)+1);
      }
    }
    return [...scores].filter(([id])=>hits.get(id)>=2)
      .map(([id,score])=>[id,score/(1+docs[id].length/55)])
      .sort((a,b)=>b[1]-a[1]).slice(0,2).map(([id])=>docs[id].excerpt);
  }
  return {exact,search,count:docs.length};
}
module.exports={indexStudy};
