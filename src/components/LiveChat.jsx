import React, { useEffect, useState } from 'react';
import { Bot, CircleAlert, Send, Plus, Server } from 'lucide-react';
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
  return <section className="nx-page">
    <div className="nx-page-heading"><div><p className="nx-eyebrow">Conversation</p><h1>AI Workspace</h1><p>Saved on your server; messages are sent to the selected provider.</p></div><button className="nx-button" disabled={busy || revision === null} onClick={clearHistory}><Plus size={18}/> New chat</button></div>
    {providers === null && !error && <p role="status">Loading providers…</p>}
    {providers?.length === 0 && <div className="nx-card"><div className="nx-card-heading"><h2><Server size={20}/> Connect an AI provider</h2></div><p className="nx-muted">No provider credentials or local model are configured. Configure one of the following on the server, then restart it. Never enter API keys into chat.</p><div className="nx-provider-row"><strong>Ollama · local development</strong><code>OLLAMA_CHAT_MODEL</code></div><div className="nx-provider-row"><strong>OpenAI</strong><code>OPENAI_API_KEY</code></div><div className="nx-provider-row"><strong>Anthropic</strong><code>ANTHROPIC_API_KEY + ANTHROPIC_CHAT_MODEL</code></div><div className="nx-provider-row"><strong>Google Gemini</strong><code>GOOGLE_API_KEY + GOOGLE_CHAT_MODEL</code></div><p className="nx-muted">See .env.example for the required server variables. Local models must already be installed and running.</p></div>}
    {providers?.length > 0 && <div className="nx-card nx-chat-tools"><label htmlFor="nx-provider">Model</label><select id="nx-provider" className="nx-select" value={provider} onChange={e=>setProvider(e.target.value)} disabled={busy}>{providers.map(p=><option key={p.id} value={p.id}>{p.name} — {p.model}</option>)}</select><span className="nx-muted">Configured · availability checked on request</span></div>}
    <div className="nx-card nx-chat-messages" aria-live="polite">{messages.length===0?<div className="nx-loading" style={{height:'auto',minHeight:180}}><Bot size={34}/> {providers?.length?'Start a conversation':'Your saved conversation will appear here'}</div>:messages.map((m,i)=><div key={i} className={`nx-message ${m.role==='user'?'nx-message-user':''}`}><strong>{m.role==='user'?'You':'Assistant'}</strong><div>{m.content}</div></div>)}{busy&&<p className="nx-muted">Waiting for provider…</p>}</div>
    <form className="nx-card nx-chat-form" onSubmit={send}><label htmlFor="chat-prompt">Message</label><textarea id="chat-prompt" required value={input} maxLength={12000} onChange={e=>setInput(e.target.value)} disabled={busy||!provider} placeholder={provider?'Ask a question…':'Connect a provider to start'} rows={4}/><button className="nx-button nx-primary" disabled={busy||revision===null||!provider||!input.trim()} type="submit"><Send size={16}/> Send message</button><p className="nx-muted">History is encrypted at rest, not end-to-end encrypted. New chat removes the saved conversation.</p></form>
    {error&&<p className="nx-error" role="alert"><CircleAlert size={16}/> {error}</p>}
  </section>;
}
