import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { totpAt } from '../src/api/secureRoutes.js';

test('actual backend enforces session and object ownership, including legacy routes', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-server-'));
  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, NODE_ENV: 'test', NEXUS_DEV_SKIP_MFA: '0', PORT: String(port), AUTH_DATA_DIR: directory, AUTH_STORE_KEY: 'cd'.repeat(32) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', data => { output += data.toString(); });
  child.stderr.on('data', data => { output += data.toString(); });
  t.after(async () => {
    if (child.exitCode === null) { child.kill(); await once(child, 'exit'); }
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + port;
  let healthy = false;
  for (let i = 0; i < 100; i++) {
    try { healthy = (await fetch(base + '/api/health')).ok; if (healthy) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(healthy, 'server started');
  assert.match(output, /Security Status: RUNTIME CHECKS PASSED/);
  assert.match(output, /Vulnerability assessment: NOT RUN IN SERVER/);
  async function call(route, method = 'GET', body, token) {
    const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  }
  async function register(username) {
    const result = await call('/api/auth/register', 'POST', { username, email: username + '@example.test', password: 'Test-Password-12345' });
    assert.equal(result.status, 201);
    const verified = await call('/api/auth/mfa/verify', 'POST', { method: 'totp', code: totpAt(result.data.totp.secret, Math.floor(Date.now() / 30000)) }, result.data.token);
    assert.equal(verified.status, 200);
    return verified.data;
  }
  assert.equal((await call('/api/security/audit')).status, 401);
  assert.equal((await call('/api/chat', 'POST', {})).status, 401);
  assert.equal((await call('/api/assistant/providers')).status, 401);
  assert.equal((await call('/api/assistant/history')).status, 401);
  assert.equal((await call('/api/assistant/chat', 'POST', {})).status, 401);
  assert.equal((await call('/api/memory/any')).status, 401);
  assert.equal((await call('/api/account/metrics')).status,401);
  const a = await register('alice'), b = await register('bob');
  const metric = await call('/api/account/metrics', 'GET', undefined, a.token);
  assert.equal(metric.status,200);
  assert.equal(metric.data.user.id,a.user.id);
  assert.deepEqual(metric.data.totals,{success:0,failed:0});
  assert.equal((await call('/api/account/metrics?userId='+b.user.id,'GET',undefined,a.token)).data.user.id,a.user.id);
  assert.equal((await call('/api/assistant/history', 'PUT', { revision: 0, userId: b.user.id, messages: [{role:'user',content:'private'}] }, a.token)).status, 200);
  assert.deepEqual((await call('/api/assistant/history', 'GET', undefined, b.token)).data.messages, []);
  assert.equal((await call('/api/assistant/providers', 'GET', undefined, a.token)).status, 200);
  assert.equal((await call('/api/assistant/chat', 'POST', { provider: 'not-configured', messages: [{role:'user',content:'hi'}] }, a.token)).status, 503);
  assert.equal((await call('/api/security/scan', 'POST', {}, a.token)).status, 403);
  assert.equal((await call('/api/workflows', 'POST', {}, a.token)).status, 403);
  const chat = await call('/api/chats', 'POST', { userId: b.user.id }, a.token);
  assert.equal(chat.data.userId, a.user.id);
  assert.equal((await call('/api/chat/' + chat.data.id, 'GET', undefined, b.token)).status, 404);
  assert.equal((await call('/api/chat/' + chat.data.id, 'DELETE', undefined, b.token)).status, 404);
  assert.equal((await call('/api/chats/' + a.user.id, 'GET', undefined, b.token)).status, 403);
  const updated = await call('/api/chat/' + chat.data.id, 'PUT', { userId: b.user.id, title: 'Updated' }, a.token);
  assert.equal(updated.data.userId, a.user.id);
  const memory = await call('/api/memory', 'POST', { userId: b.user.id, content: 'private' }, a.token);
  assert.equal(memory.data.userId, a.user.id);
  assert.equal((await call('/api/memory/' + memory.data.id, 'DELETE', undefined, b.token)).status, 404);
  assert.equal((await call('/api/payment/create-intent', 'POST', { planId: 'pro' }, a.token)).status, 503);
  assert.equal((await call('/api/translate', 'POST', { text: 'hello', targetLanguage: 'fr' }, a.token)).status, 503);
});
