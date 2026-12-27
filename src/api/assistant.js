export class AssistantError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const providers = {
  openai: { name: 'OpenAI', key: 'OPENAI_API_KEY', model: 'OPENAI_CHAT_MODEL', fallback: 'gpt-4o-mini' },
  anthropic: { name: 'Anthropic', key: 'ANTHROPIC_API_KEY', model: 'ANTHROPIC_CHAT_MODEL' },
  google: { name: 'Google Gemini', key: 'GOOGLE_API_KEY', model: 'GOOGLE_CHAT_MODEL' },
  ollama: { name: 'Ollama (local)', model: 'OLLAMA_CHAT_MODEL', local: true }
};
export function configuredProviders(env = process.env) {
  return Object.entries(providers).filter(([, p]) => (p.local ? env.NODE_ENV === 'development' : typeof env[p.key] === 'string' && env[p.key].trim() && !/^(your_|change_me|replace_me)/i.test(env[p.key])) && (env[p.model] || p.fallback)).map(([id, p]) => ({ id, name: p.name, model: env[p.model] || p.fallback }));
}
export async function requestAssistant(body, { env = process.env, fetcher = fetch } = {}) {
  const { provider, messages } = body || {};
  const available = configuredProviders(env).find(p => p.id === provider);
  if (!available) throw new AssistantError(503, 'Selected AI provider is not configured.');
  if (!Array.isArray(messages) || !messages.length || messages.length > 30 ||
      messages.some(m => !m || !['user','assistant'].includes(m.role) || typeof m.content !== 'string' || !m.content.trim() || m.content.length > 12000) ||
      messages.reduce((n,m) => n + m.content.length, 0) > 48000 || messages.at(-1).role !== 'user') {
    throw new AssistantError(400, 'Invalid or oversized conversation.');
  }
  const model = available.model;
  const clean = messages.map(({ role, content }) => ({ role, content }));
  let url, headers = { 'Content-Type': 'application/json' }, payload, extract;
  if (provider === 'openai') {
    url = 'https://api.openai.com/v1/chat/completions';
    headers.Authorization = 'Bearer ' + env.OPENAI_API_KEY;
    payload = { model, messages: clean, max_tokens: 2048 };
    extract = data => data.choices?.[0]?.message?.content;
  } else if (provider === 'anthropic') {
    url = 'https://api.anthropic.com/v1/messages';
    headers['x-api-key'] = env.ANTHROPIC_API_KEY;
    headers['anthropic-version'] = '2023-06-01';
    payload = { model, messages: clean, max_tokens: 2048 };
    extract = data => data.content?.filter(x => x.type === 'text').map(x => x.text).join('\n');
  } else if (provider === 'ollama') {
    url = 'http://127.0.0.1:11434/api/chat';
    payload = { model, messages: clean, stream: false, options: { num_predict: 2048 } };
    extract = data => data.message?.content;
  } else {
    url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
    headers['x-goog-api-key'] = env.GOOGLE_API_KEY;
    payload = { contents: clean.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })), generationConfig: { maxOutputTokens: 2048 } };
    extract = data => data.candidates?.[0]?.content?.parts?.filter(x => typeof x.text === 'string').map(x => x.text).join('\n');
  }
  const response = await fetcher(url, { method: 'POST', headers, body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(provider === 'ollama' ? 120000 : 60000) });
  if (!response.ok) throw new AssistantError(502, 'AI provider rejected the request.');
  const text = extract(await response.json());
  if (typeof text !== 'string' || !text.trim()) throw new AssistantError(502, 'AI provider returned no text.');
  return { provider, model, text };
}
