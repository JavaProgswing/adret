import React, { useEffect, useRef, useState } from 'react';
import api from '../../lib/api.js';
import { MarkdownBlock } from '../../lib/markdown.jsx';

function problem(message) {
  if (/402|credit|quota/i.test(message)) return 'The model reached its usage limit. Choose another local model and retry.';
  if (/404|not found/i.test(message)) return 'Repository or model unavailable. Check GitHub access and your installed models.';
  if (/fetch failed|ECONN|Ollama/i.test(message)) return 'Could not connect. Check GitHub and local Ollama, then retry.';
  return 'Comparison failed. Retry or choose a different model.';
}

function Comparison({repo, match, model, children}) {
  const [history, setHistory] = useState([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const stream = useRef(null);
  const mine = match.repo;
  const shared = [...new Set([...match.overlapTopics, ...match.overlapKeywords, ...match.overlapLangs])];
  const languageOnly = !match.overlapTopics.length && !match.overlapKeywords.length;

  useEffect(() => {
    const box = stream.current;
    if (box?.lastElementChild) box.scrollTop = box.lastElementChild.offsetTop;
  }, [history]);

  async function request(e) {
    e.preventDefault();
    const question = history.length ? draft.trim() : '';
    if (!model || pending || (history.length && !question)) return;
    setPending(true);
    setError('');
    try {
      const result = await api.repo.compareWithMine({
        repoId: repo.id, mineFullName: mine.full_name, model, question, history: history.slice(-6),
      });
      const answer = result?.content || result?.text;
      if (!result?.ok || !answer?.trim()) throw Error(result?.error || 'No reply');
      const turn = question ? [{role:'user', content:question}] : [];
      setHistory(prev => [...prev, ...turn, {role:'assistant', content:answer}]);
      setDraft('');
    } catch (e) {
      setError(problem(e.message));
    } finally {
      setPending(false);
    }
  }

  const follow = history.length > 0;
  return <>
    <form className="compare-row" onSubmit={request}>
      {children}
      {!follow && <button className="primary" disabled={pending || !model}>{pending ? 'Comparing…' : error ? 'Try again' : 'Compare'}</button>}
    </form>
    <p className="repo-facts">{languageOnly ? 'Only the language is shared: ' + (repo.language || shared[0]) : 'In common: ' + shared.slice(0,8).join(', ')}</p>
    {pending && !follow && <div className="rs-wait" role="status" aria-label="Comparing"><i/><i/><i/></div>}
    {follow && <div className="compare-stream" ref={stream} aria-live="polite">
      {history.map((msg,i) => <div key={i}>
        {msg.role==='user' ? <p className="journal-asked">{msg.content}</p> : <MarkdownBlock text={msg.content}/>}
      </div>)}
    </div>}
    {error && <p role="alert">{error}</p>}
    {follow && <form className="compare-row" onSubmit={request}>
      <input aria-label="Comparison follow-up" placeholder="Ask about either one" value={draft} disabled={pending} onChange={e=>setDraft(e.target.value)}/>
      <button className="primary" disabled={pending || !draft.trim()}>{pending ? 'Thinking…' : 'Ask'}</button>
    </form>}
  </>;
}

export default function RepoCompare({repo, model}) {
  const [result,setResult] = useState(null);
  const [index,setIndex] = useState(0);
  const [attempt,retry] = useState(0);
  useEffect(() => {
    let live=true;
    setResult(null);
    setIndex(0);
    api.repo.similarToMine({repoId:repo.id}).then(r=>{
      if(live)setResult(r || {ok:false});
    }).catch(()=>{if(live)setResult({ok:false});});
    return ()=>{live=false;};
  },[repo.id,attempt]);
  if (!result) return <p role="status">Looking for matches…</p>;
  if (!result.ok) return <div className="compare-shared" role="alert">
    {result.error==='no-username' ? 'Add your GitHub username in Settings to compare repositories.' : 'Could not load your GitHub repositories.'}
    <button className="ghost small" onClick={()=>retry(n=>n+1)}>Retry</button>
  </div>;
  const matches=result.matches || [];
  if (!matches.length) return <p className="subtle">None of your repositories are close to this one.</p>;
  const match=matches[index];
  const fullName=match.repo.full_name || result.myUsername+'/'+match.repo.name;
  return <section className="compare-workspace">
    <Comparison key={repo.id+'/'+fullName+'/'+model} repo={repo} model={model}
      match={{...match,repo:{...match.repo,full_name:fullName}}}>
    <select aria-label="Your repository" value={index} onChange={e=>setIndex(Number(e.target.value))}>
        {matches.map((m,i)=><option value={i} key={m.repo.full_name || m.repo.name}>{m.repo.name}</option>)}
      </select>
    </Comparison>
  </section>;
}
