import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { AuthStore, attachSecureRoutes, requireAuth, requireRole, totpAt } from '../src/api/secureRoutes.js';

test('real credentials, persisted identity, MFA, role isolation, refresh rotation and logout', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-auth-'));
  const key = 'ab'.repeat(32);
  let now = 1800000000000;
  const config = { directory, key, now: () => now };
  const store = new AuthStore(config);
  const app = express();
  app.use(express.json());
  attachSecureRoutes(app, { store });
  app.get('/private', requireAuth(store), (req, res) => res.json(req.user));
  app.get('/admin', requireAuth(store), requireRole('admin'), (_req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => { server.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  const base = 'http://127.0.0.1:' + server.address().port;
  async function req(route, body, token) {
    const response = await fetch(base + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, data: await response.json() };
  }
  const password = 'Long-Example-Password1';
  const registration = await req('/api/auth/register', { username: 'tester😀', email: 'test@example.test', password, role: 'admin' });
  assert.equal(registration.status, 201);
  const { token, user, totp } = registration.data;
  assert.equal(user.role, 'user');
  assert.equal((await req('/private', undefined, token)).status, 401);
  assert.equal((await req('/api/auth/login', { username: user.username, password: 'Wrong-Password123!' })).status, 401);
  assert.equal((await req('/api/auth/register', { username: user.username, email: 'other@example.test', password })).status, 409);
  assert.equal((await req('/api/auth/mfa/verify', { method: 'sms', code: '123456' }, token)).status, 400);
  const correct = totpAt(totp.secret, Math.floor(now / 30000));
  const wrong = correct === '000000' ? '111111' : '000000';
  assert.equal((await req('/api/auth/mfa/verify', { method: 'totp', code: wrong, secret: totp.secret }, token)).status, 401);
  const verified = await req('/api/auth/mfa/verify', { method: 'totp', code: correct }, token);
  assert.equal(verified.status, 200);
  const session = verified.data;
  assert.equal((await req('/admin', undefined, session.token)).status, 403);
  assert.equal((await req('/private', undefined, session.token)).data.id, user.id);
  assert.equal((await req('/api/auth/mfa/verify', { method: 'totp', code: correct }, token)).status, 401);
  assert.equal((await req('/api/auth/refresh', { refreshToken: 'a'.repeat(64) })).status, 401);
  assert.equal((await req('/api/auth/refresh', { refreshToken: session.token })).status, 401);
  const login = await req('/api/auth/login', { username: user.username, password });
  assert.equal(login.status, 200);
  assert.equal(login.data.totp, undefined);
  assert.equal((await req('/api/auth/mfa/verify', { method: 'totp', code: correct }, login.data.token)).status, 401);
  const reloaded = new AuthStore(config);
  assert.equal(reloaded.authenticate(session.token).id, user.id);
  assert.throws(() => new AuthStore({ ...config, key: 'cd'.repeat(32) }));
  const contents = fs.readFileSync(path.join(directory, 'auth.enc'), 'utf8');
  for (const secret of [password, totp.secret, user.email, session.token]) assert.ok(!contents.includes(secret));
  now += 16 * 60_000;
  assert.equal((await req('/private', undefined, session.token)).status, 401);
  const refreshed = await req('/api/auth/refresh', { refreshToken: session.refreshToken });
  assert.equal(refreshed.status, 200);
  assert.equal(refreshed.data.user.id, user.id);
  assert.equal((await req('/api/auth/refresh', { refreshToken: session.refreshToken })).status, 401);
  assert.equal((await req('/api/auth/logout', {}, refreshed.data.token)).status, 200);
  assert.equal((await req('/private', undefined, refreshed.data.token)).status, 401);
  assert.equal((await req('/api/auth/refresh', { refreshToken: refreshed.data.refreshToken })).status, 401);
});
