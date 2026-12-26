import React, { useEffect, useRef, useState } from "react";
import api from "../../lib/api.js";
import "../../styles/harbor.css";

// Harbor: somewhere to land on a hard day. Replies come from the local model,
// grounded in what the user chose to share (journal, chats, ChatGPT history,
// phone calls). It is an AI that quotes real people - it never plays them.

const STARTERS = [
  "Help me recap my day: what happened, how I felt, and one small next step",
  "Help me separate facts from the story I am telling myself",
  "I'm distracted. Help me choose one small action to start",
  "I feel really low today",
  "I can't stop overthinking",
  "I feel lonely",
  "I just need to vent",
  "I can't sleep",
];

function dayLabel(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

export default function Harbor({ embedded = false }) {
  const [status, setStatus] = useState(null);
  const [messages, setMessages] = useState([]); // { role, content, refs?, crisis? }
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(null);
  const [notice, setNotice] = useState("");
  const [savedReplies, setSavedReplies] = useState([]);
  const [savingReply, setSavingReply] = useState(null);
  const [openRef, setOpenRef] = useState(null);
  const [anchorAt, setAnchorAt] = useState(0);
  const endRef = useRef(null);

  useEffect(() => { api.harbor.status().then((s) => { if (!s?.locked) setStatus(s); }).catch(() => {}); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages]);

  const crisis = messages.some((m) => m.crisis);
  const anchors = status?.anchors || [];
  const anchor = anchors.length ? anchors[anchorAt % anchors.length] : null;

  async function send(text) {
    const content = String(text ?? draft).trim();
    if (!content || streaming) return;
    const history = [...messages, { role: "user", content }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setDraft("");
    const streamId = `harbor-${Date.now()}`;
    setStreaming(streamId);
    const off = api.harbor.onStream(streamId, (msg) => {
      setMessages((cur) => {
        const next = [...cur];
        const last = { ...next[next.length - 1] };
        if (msg.delta) last.content += msg.delta;
        // The final text has passed Harbor's memory check; it replaces the raw stream.
        if (msg.done) { last.content = msg.content || last.content; last.refs = msg.refs || []; last.crisis = !!msg.crisis; }
        if (msg.error) last.content = last.content || `Something went wrong: ${msg.error}`;
        next[next.length - 1] = last;
        return next;
      });
    });
    try {
      await api.harbor.chatStream({ streamId, messages: history.map(({ role, content: c }) => ({ role, content: c })) });
    } catch (e) {
      setNotice(e?.message || 'Could not reach the local AI. Check Settings and try again.');
    } finally {
      off?.();
      setStreaming(null);
    }
  }

  async function act(fn, done) {
    try {
      const s = await fn();
      if (s) setStatus(s);
      if (done) setNotice(typeof done === "function" ? done(s) : done);
    } catch (e) { setNotice(e?.message || "Something went wrong."); }
  }

  async function keepReply(index) {
    if (savingReply !== null || savedReplies.includes(index)) return;
    setSavingReply(index);
    try {
      const question = messages[index - 1]?.role === 'user' ? messages[index - 1].content : '';
      const result = await api.dayNotes.appendMoment([question, `AI reflection (review critically):\n${messages[index].content}`].filter(Boolean).join('\n\n'), 'Harbor reflection');
      if (!result?.ok) throw Error(result?.error || 'Could not save this reflection.');
      setSavedReplies(current => [...current, index]);
      setNotice('Appended to today\'s journal. Your existing writing was kept.');
    } catch (e) { setNotice(e.message); }
    finally { setSavingReply(null); }
  }

  function importFiles(kind) {
    act(() => api.harbor.import(kind), (s) => {
      if (s?.canceled) return "";
      return (s?.results || []).map((r) => (r.error ? `${r.file}: ${r.error}` : `${r.file}: ${r.count} items added`)).join(" · ");
    });
  }

  function toggleJournal(on) {
    act(() => api.harbor.journal(on), (s) => (s?.locked ? "Unlock the journal first (Journal page), then turn this on." : on ? "Harbor can now draw on your journal." : "Journal removed from Harbor."));
  }

  function toggleSelf(name) {
    const current = new Set((status?.selfNames || []).map((n) => n.toLowerCase()));
    const key = name.toLowerCase();
    if (current.has(key)) current.delete(key); else current.add(key);
    act(() => api.harbor.setSelfNames([...current]));
  }

  return (
    <div className={"harbor" + (embedded ? " embedded" : "")}>
      <header className="harbor-head">
        <div>
          {!embedded && <h1 className="page-title">Harbor</h1>}
          <p>A quiet place to reflect, recap, or find a small next step. This AI companion uses a local model and the material you choose to share. It is not a therapist.</p>
        </div>
      </header>

      {crisis && (
        <section className="harbor-crisis" role="alert">
          <strong>You don't have to carry this alone, and you deserve to be safe right now.</strong>
          <div className="harbor-crisis-lines">
            {(status?.helplines || []).map((h) => (
              <div key={h.number}><b>{h.name}</b> <span className="harbor-num">{h.display || h.number}</span><small>{h.note}</small></div>
            ))}
          </div>
          {(status?.people || []).filter((p) => !p.muted).length > 0 && (
            <p>Or reach someone who shows up for you: {(status.people || []).filter((p) => !p.muted).slice(0, 3).map((p) => p.name).join(", ")}.</p>
          )}
        </section>
      )}

      <div className="harbor-grid">
        <section className="harbor-chat">
          <div className="harbor-transcript">
            {!messages.length && (
              <div className="harbor-empty">
                <div className="harbor-empty-mark" aria-hidden>⚓</div>
                <strong>What's weighing on you?</strong>
                <p>Say it however it comes out. Harbor will listen first.</p>
                <div className="harbor-starters">
                  {STARTERS.map((s) => <button key={s} type="button" className="ghost small" onClick={() => send(s)}>{s}</button>)}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={"harbor-msg " + m.role}>
                <div className="harbor-bubble">
                  {m.content || (streaming && i === messages.length - 1 ? <span className="harbor-typing"><i /><i /><i /></span> : "")}
                </div>
                {m.role === 'assistant' && m.content && !streaming && <button type="button" className="ghost small" style={{alignSelf:'flex-start'}} disabled={savingReply !== null || savedReplies.includes(i)} onClick={() => keepReply(i)}>{savedReplies.includes(i) ? 'Saved to journal' : 'Keep reflection in journal'}</button>}
                {m.refs?.length > 0 && (
                  <div className="harbor-refs">
                    {m.refs.map((r) => {
                      const key = `${i}-${r.n}`;
                      return (
                        <button key={key} type="button" className={"harbor-ref" + (openRef === key ? " open" : "")}
                          onClick={() => setOpenRef(openRef === key ? null : key)} title={r.text}>
                          <span>[{r.n}]</span> {r.label}
                          {openRef === key && <em>“{r.text}”</em>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <form className="harbor-compose" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <textarea
              value={draft}
              placeholder="Type anything…"
              rows={2}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            />
            {streaming
              ? <button type="button" className="ghost" onClick={() => api.harbor.abort(streaming)}>Stop</button>
              : <button type="submit" className="primary" disabled={!draft.trim()}>Send</button>}
          </form>
          {messages.length > 0 && !streaming && (
            <button type="button" className="ghost small harbor-clear" onClick={() => setMessages([])}>Start over (this chat isn't saved)</button>
          )}
        </section>

        <aside className="harbor-side">
          {anchor && (
            <section className="harbor-card harbor-anchor">
              <small>Someone once told you</small>
              <blockquote>“{anchor.text}”</blockquote>
              <div className="harbor-anchor-foot">
                <span>{anchor.who} · {dayLabel(anchor.at)}</span>
                {anchors.length > 1 && <button type="button" className="ghost small" onClick={() => setAnchorAt((n) => n + 1)}>Another</button>}
              </div>
            </section>
          )}

          <section className="harbor-card">
            <h3>People who show up for you</h3>
            {(status?.people || []).length ? (
              <ul className="harbor-people">
                {status.people.map((p) => (
                  <li key={p.name} className={p.muted ? "muted" : ""}>
                    <div>
                      <strong>{p.name}</strong>
                      <small>
                        {[p.calls ? `${p.calls} calls` : "", p.warm ? `${p.warm} kind messages` : "", p.messages && !p.warm ? `${p.messages} messages` : ""].filter(Boolean).join(" · ") || "—"}
                      </small>
                    </div>
                    <button type="button" className="ghost small" title={p.muted ? "Harbor may quote and suggest this person again" : "Harbor won't quote or suggest this person"}
                      onClick={() => act(() => api.harbor.setMuted(p.name, !p.muted))}>{p.muted ? "Unmute" : "Mute"}</button>
                  </li>
                ))}
              </ul>
            ) : <p className="muted small">Import a WhatsApp chat or turn on call history in Apex Mobile to see who's around you.</p>}
          </section>

          <section className="harbor-card">
            <h3>What Harbor can see</h3>
            <label className="harbor-toggle"><input type="checkbox" checked={!!status?.workspaceContext} onChange={async e=>{const on=e.target.checked;try{await api.settings.set('harbor.workspaceContext',on?'1':'0');setStatus(s=>({...s,workspaceContext:on}));setNotice(on?'Plan, recent progress and saved workspace recaps can now inform replies.':'Workspace context is off.');}catch(e){setNotice(e.message);}}}/><span>Your plan, progress and saved workspace recaps</span></label>
            <label className="harbor-toggle">
              <input type="checkbox" checked={!!status?.journal} onChange={(e) => toggleJournal(e.target.checked)} />
              <span>Your Apex journal <small>(only while unlocked)</small></span>
            </label>
            <div className="harbor-import">
              <button type="button" className="ghost small" onClick={() => importFiles("whatsapp")}>+ WhatsApp chats</button>
              <button type="button" className="ghost small" onClick={() => importFiles("chatgpt")}>+ ChatGPT history</button>
            </div>
            <small className="muted">WhatsApp: open a chat → ⋮ → More → Export chat. ChatGPT: Settings → Data controls → Export data.</small>
            {(status?.sources || []).filter((s) => s.kind !== "journal").length > 0 && (
              <ul className="harbor-sources">
                {status.sources.filter((s) => s.kind !== "journal").map((s) => (
                  <li key={s.id}>
                    <span>{s.kind === "chatgpt" ? "ChatGPT" : s.kind === "echo" ? "Echo" : "WhatsApp"} · {s.label} <small>{s.item_count.toLocaleString()} items</small></span>
                    <button type="button" className="ghost small" onClick={() => act(() => api.harbor.removeSource(s.id), "Forgotten.")}>Forget</button>
                  </li>
                ))}
              </ul>
            )}
            {(status?.senders || []).length > 0 && (
              <div className="harbor-self">
                <small>Which of these is you? (so your own messages aren't counted as kind words)</small>
                <div>
                  {status.senders.slice(0, 12).map((s) => {
                    const on = (status.selfNames || []).includes(s.who.toLowerCase());
                    return <button key={s.who} type="button" className={"harbor-chip" + (on ? " on" : "")} onClick={() => toggleSelf(s.who)}>{s.who}</button>;
                  })}
                </div>
              </div>
            )}
            <small className="muted">
              Phone calls: {status?.callsAt ? `updated ${dayLabel(status.callsAt)}` : "turn on in Apex Mobile → Harbor (shared over your Wi-Fi only)"}
            </small>
          </section>

          {notice && <p className="harbor-notice">{notice}</p>}

          <section className="harbor-card harbor-help">
            <small>If it ever gets too heavy: <b>Tele-MANAS 14416</b> · <b>KIRAN 1800-599-0019</b> (free, 24×7) · <b>112</b> in an emergency.</small>
          </section>
        </aside>
      </div>
    </div>
  );
}
