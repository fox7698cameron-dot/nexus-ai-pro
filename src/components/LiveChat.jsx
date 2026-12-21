import React, { useEffect, useState } from 'react';
import { apiRequest } from '../client/api.js';

export default function LiveChat({ token }) {
  const [providers, setProviders] = useState(null);
  const [provider, setProvider] = useState('');
  const [messages, setMessages] = useState([]);
  const [revision, setRevision] = useState(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setRevision(null);
    Promise.all([apiRequest('/api/assistant/providers', { token, signal: controller.signal }), apiRequest('/api/assistant/history', { token, signal: controller.signal })])
      .then(([result, history]) => {
        if (controller.signal.aborted) return;
        setMessages(history.messages); setRevision(history.revision);
        setProviders(result.providers);
        setProvider(current => result.providers.some(p => p.id === current) ? current : result.providers[0]?.id || '');
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [token]);
  async function send(event) {
    event.preventDefault();
    if (busy || revision === null || !provider || !input.trim()) return;
    const next = [...messages, { role: 'user', content: input.trim() }].slice(-29);
    while (next.length > 1 && next.reduce((n,m) => n + m.content.length, 0) > 36000) next.shift();
    setBusy(true); setError('');
    try {
      const result = await apiRequest('/api/assistant/chat', { method: 'POST', body: { provider, messages: next.slice(-29) }, token });
      const updated = [...next, { role: 'assistant', content: result.text.slice(0, 12000) }];
      const saved = await apiRequest('/api/assistant/history', { method: 'PUT', body: { revision, messages: updated }, token });
      setMessages(saved.messages); setRevision(saved.revision); setInput('');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function clearHistory() {
    if (busy || revision === null || !window.confirm('Delete your saved conversation?')) return;
    setBusy(true); setError('');
    try {
      const saved = await apiRequest('/api/assistant/history', { method: 'PUT', body: { revision, messages: [] }, token });
      setMessages(saved.messages); setRevision(saved.revision); setInput('');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <section style={{ maxWidth: 900, margin: 'auto', padding: '72px 20px 24px', color: '#fff' }}>
    <h1>AI Workspace</h1>
    <p>Live text chat using your server-configured providers. Your latest conversation is saved encrypted on the server; older messages may be removed at the history limit. New chat deletes the saved conversation. Messages are sent to the selected provider; this is not end-to-end encrypted chat.</p>
    {providers === null && !error && <p>Loading providers…</p>}
    {providers?.length === 0 && <p role="status">No AI provider is configured. An administrator must configure provider credentials and model names on the backend.</p>}
    {!!providers?.length && <>
      <label>Provider <select value={provider} onChange={e => setProvider(e.target.value)} disabled={busy}>
        {providers.map(p => <option key={p.id} value={p.id}>{p.name} — {p.model}</option>)}
      </select></label>
      <button type="button" disabled={busy || revision === null} onClick={clearHistory} style={{ marginLeft: 12 }}>New chat</button>
      <div aria-live="polite" style={{ minHeight: 180, padding: '20px 0', display: 'grid', gap: 12 }}>
        {messages.map((m,i) => <div key={i} style={{ background: m.role === 'user' ? '#34315b' : '#242436', borderRadius: 12, padding: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><strong>{m.role === 'user' ? 'You' : 'Assistant'}</strong><div>{m.content}</div></div>)}
      </div>
      <form onSubmit={send}>
        <label htmlFor="chat-prompt">Message</label>
        <textarea id="chat-prompt" required value={input} maxLength={12000} onChange={e => setInput(e.target.value)} disabled={busy} rows={4} style={{ display: 'block', width: '100%', color: '#fff', background: '#242436', padding: 12, borderRadius: 8 }} />
        <button disabled={busy || revision === null || !input.trim()} type="submit" style={{ marginTop: 12, padding: '10px 20px', background: '#635bdb', color: '#fff', border: 0, borderRadius: 8 }}>{busy ? 'Waiting for provider…' : 'Send'}</button>
      </form>
    </>}
    {error && <p role="alert" style={{ color: '#fca5a5' }}>{error}</p>}
  </section>;
}
