import { Face, ownerPicture } from './ui/Art.jsx';
import React, { useEffect, useState } from 'react';
import api from '../lib/api.js';

/** Public projects on the same subject as `repo` (an id or "owner/name"), each with the reason it matched. */
export default function SimilarRepos({ target, onOpen, quiet }) {
  const [state, setState] = useState({}), [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true; setState({});
    api.repo.study('similar', { ref: target }).then((r) => live && setState(r?.ok ? r : { error: r?.error || 'Could not search GitHub.' })).catch((e) => live && setState({ error: e.message }));
    return () => { live = false; };
  }, [target, attempt]);
  if (state.error) return <p role="alert">{state.error} <button className="ghost small" onClick={() => retry((n) => n + 1)}>Try again</button></p>;
  if (!state.items) return <p role="status">Looking for similar projects…</p>;
  if (!state.items.length) return <p className="subtle">{state.thin && !quiet ? 'This project has no description or topics to search by.' : 'Nothing close enough on GitHub.'}</p>;
  return <RepoCards items={state.items} onOpen={onOpen} />;
}
export function RepoCards({ items, onOpen }) {
  return <div className="repo-cards">{items.map((r) => <button key={r.full_name} type="button" className="repo-topic-card" onClick={() => onOpen(r)}>
    <Face src={ownerPicture(r.full_name)} name={r.full_name} />
    <strong>{r.name}</strong>
    <small>{r.full_name.split('/')[0]}{r.language ? ' · ' + r.language : ''}{r.stars ? ' · ' + r.stars.toLocaleString() + ' stars' : ''}</small>
    <p>{r.description || 'No description'}</p>
    {r.shared && <small>Same: {r.shared.slice(0, 5).join(', ')}{r.reads ? '. ' + r.reads + ' codebase' : ''}</small>}
  </button>)}</div>;
}
