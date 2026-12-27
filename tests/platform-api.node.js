import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveApiUrl } from '../src/client/api.js';
import { configuredProviders, requestAssistant } from '../src/api/assistant.js';
test('relative web and explicit HTTPS native endpoints; insecure and malformed origins rejected', () => {
  assert.equal(resolveApiUrl('/api/auth/login'), '/api/auth/login');
  assert.equal(resolveApiUrl('/api/auth/login', { native: true, origin: 'https://api.example.test' }), 'https://api.example.test/api/auth/login');
  assert.throws(() => resolveApiUrl('/api/auth/login', { native: true }));
  for (const origin of ['http://example.test','https://user:pass@example.test','https://example.test/path','https://example.test/?q=1']) assert.throws(() => resolveApiUrl('/api/profile', { origin }));
  assert.throws(() => resolveApiUrl('//example.test/api/profile'));
});
test('provider transport uses operator model and fixed endpoint, validates messages and normalizes results', async () => {
  const env = { OPENAI_API_KEY: 'test-only', OPENAI_CHAT_MODEL: 'operator-model' };
  assert.deepEqual(configuredProviders(env), [{id:'openai',name:'OpenAI',model:'operator-model'}]);
  const result = await requestAssistant({ provider:'openai', model:'untrusted', messages:[{role:'user',content:'hello'}] }, { env, fetcher: async (url, options) => {
    assert.equal(url,'https://api.openai.com/v1/chat/completions');
    assert.equal(JSON.parse(options.body).model,'operator-model');
    assert.equal(options.headers.Authorization,'Bearer test-only');
    return { ok:true,json:async()=>({ choices:[{message:{content:'real provider response fixture'}}] }) };
  }});
  assert.equal(result.text,'real provider response fixture');
  await assert.rejects(requestAssistant({provider:'openai',messages:[{role:'system',content:'bad'}]}, {env}), {status:400});
  await assert.rejects(requestAssistant({provider:'openai',messages:[{role:'user',content:'hi'}]}, {env:{}}), {status:503});
  await assert.rejects(requestAssistant({provider:'openai',messages:[{role:'user',content:'hi'}]}, {env,fetcher:async()=>({ok:false})}), {status:502});
});

test('local Ollama is opt-in and fixed to the loopback API, never enabled in production', async () => {
  const env={NODE_ENV:'development',OLLAMA_CHAT_MODEL:'qwen2.5:3b'};
  assert.equal(configuredProviders(env)[0].id,'ollama');
  assert.equal(configuredProviders({...env,NODE_ENV:'production'}).length,0);
  const response=await requestAssistant({provider:'ollama',messages:[{role:'user',content:'hello'}],url:'https://untrusted.example'}, {env,fetcher:async(url,options)=>{assert.equal(url,'http://127.0.0.1:11434/api/chat');assert.equal(JSON.parse(options.body).model,'qwen2.5:3b');return {ok:true,json:async()=>({message:{content:'local reply'}})};}});
  assert.equal(response.text,'local reply');
});
