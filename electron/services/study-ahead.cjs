// Writes one explanation at a time, and may write the next section's while the
// reader is still on this one. Arriving at that section joins the running text
// or shows it finished. Anything the reader asks for always goes first.
function createExplainer(run, keep = 8) {
  const ready = new Map();
  let job = null;
  function start(key, make, ahead) {
    job?.stop.abort();
    const mine = { key, ahead, text: '', hear: null, stop: new AbortController() };
    job = mine;
    mine.done = (async () => {
      const prompt = await make();
      if (mine.stop.signal.aborted) return { stopped: true };
      const r = await run(prompt, { signal: mine.stop.signal, onDelta: (more) => { mine.text += more; mine.hear?.(more); } });
      if (r.aborted || mine.stop.signal.aborted) return { stopped: true };
      if (!r.ok) throw new Error(r.error);
      return { text: r.content };
    })().finally(() => { if (job === mine) job = null; });
    return mine;
  }
  return {
    /** The explanation for `key`, streamed to `hear`. */
    async get(key, make, hear) {
      const text = ready.get(key);
      if (text) { ready.delete(key); return { text }; }
      const mine = job?.key === key ? job : start(key, make, false);
      mine.ahead = false;
      if (mine.text) hear(mine.text);
      mine.hear = hear;
      return mine.done;
    },
    /** Write `key` early, only when nothing else is being written. */
    async ahead(key, make) {
      if (job || ready.has(key)) return;
      const mine = start(key, make, true);
      const r = await mine.done.catch(() => null);
      if (!r?.text || !mine.ahead) return; // the reader got there first
      ready.set(key, r.text);
      if (ready.size > keep) ready.delete(ready.keys().next().value);
    },
    /** Leaving a section stops its text but not the one written ahead. */
    stop(all) { if (job && (all || !job.ahead)) job.stop.abort(); if (all) ready.clear(); },
  };
}
module.exports = { createExplainer };
