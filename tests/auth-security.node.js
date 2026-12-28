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
  const duplicateUsername = await req('/api/auth/register', { username: user.username, email: 'other@example.test', password });
  assert.equal(duplicateUsername.status, 409);
  assert.match(duplicateUsername.data.error, /username is taken/);
  const duplicateEmail = await req('/api/auth/register', { username: 'newuser', email: ' TEST@example.test ', password });
  assert.equal(duplicateEmail.status, 409);
  assert.match(duplicateEmail.data.error, /email/);
  const second = await req('/api/auth/register', { username: 'newuser', email: ' other@example.test ', password });
  assert.equal(second.status, 201);
  assert.notEqual(second.data.user.id, user.id);
  assert.equal(second.data.user.email, 'other@example.test');
  const resumed = await req('/api/auth/login', { username: 'newuser', password });
  assert.equal(resumed.status, 200);
  assert.ok(resumed.data.totp.secret, 'unfinished enrollment can be resumed by signing in');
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

test('offline recovery is one-time, revokes sessions, re-enrolls MFA and survives restart', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-recovery-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const config = { directory, key: 'cd'.repeat(32), now: () => 1800000000000 };
  const store = new AuthStore(config);
  const registration = await store.register({ username: 'recoverme', email: 'recover@example.test', password: 'Long-Example-Password1' });
  const session = store.verify(registration.token, { method: 'totp', code: totpAt(registration.totp.secret, Math.floor(config.now() / 30000)) });
  assert.match(session.recoveryKey, /^[a-f0-9]{64}$/);
  const reloaded = new AuthStore(config);
  await assert.rejects(reloaded.recover({ username: 'recoverme', recoveryKey: 'a'.repeat(64), password: 'New-Example-Password2' }), { status: 401 });
  const request = { username: 'recoverme', recoveryKey: session.recoveryKey, password: 'New-Example-Password2' };
  const results = await Promise.allSettled([reloaded.recover(request), reloaded.recover(request)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const recovery = results.find(result => result.status === 'fulfilled').value;
  assert.notEqual(recovery.totp.secret, registration.totp.secret);
  assert.throws(() => reloaded.authenticate(session.token), { status: 401 });
  assert.throws(() => reloaded.refresh(session.refreshToken), { status: 401 });
  await assert.rejects(reloaded.login({ username: 'recoverme', password: 'Long-Example-Password1' }), { status: 401 });
  const enrolled = reloaded.verify(recovery.token, { method: 'totp', code: totpAt(recovery.totp.secret, Math.floor(config.now() / 30000)) });
  assert.notEqual(enrolled.recoveryKey, session.recoveryKey);
  await assert.rejects(reloaded.recover(request), { status: 401 });
});

test('encrypted conversation persists across restart, has revision protection and isolates accounts', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-history-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const config = { directory, key: 'f0'.repeat(32) };
  const store = new AuthStore(config);
  const a = await store.register({ username: 'historya', email: 'a@example.test', password: 'Long-Example-Password1' });
  const b = await store.register({ username: 'historyb', email: 'b@example.test', password: 'Long-Example-Password1' });
  const messages = [{ role: 'user', content: 'confidential message' }];
  assert.deepEqual(store.saveConversation(a.user.id, { revision: 0, messages }), { revision: 1, messages });
  assert.throws(() => store.saveConversation(a.user.id, { revision: 0, messages: [] }), { status: 409 });
  assert.deepEqual(store.getConversation(b.user.id), { revision: 0, messages: [] });
  assert.ok(!fs.readFileSync(path.join(directory, 'auth.enc'), 'utf8').includes(messages[0].content));
  const reopened = new AuthStore(config);
  assert.deepEqual(reopened.getConversation(a.user.id), { revision: 1, messages });
  assert.deepEqual(reopened.saveConversation(a.user.id, { revision: 1, messages: [] }), { revision: 2, messages: [] });
});

test('local password-only sessions require a real password, cannot become production sessions, and renew exposed enrollment keys', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-local-auth-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const config = { directory, key: 'fe'.repeat(32) };
  const normal = new AuthStore(config);
  const credentials = { username:'localtest', email:'local@example.test', password:'Long-Example-Password1' };
  const initial = await normal.register(credentials);
  const dev = new AuthStore({ ...config, localPasswordOnly: true });
  await assert.rejects(dev.login({ ...credentials, password: 'Wrong-Password123' }), { status:401 });
  const session = await dev.login(credentials);
  assert.equal(session.requiresMFA, false);
  assert.equal(session.developmentSession, true);
  assert.equal(dev.authenticate(session.token).id, initial.user.id);
  assert.equal(dev.state.users[0].enrolled, false);
  assert.notEqual(dev.state.users[0].totpSecret, initial.totp.secret);
  assert.throws(() => dev.verify(initial.token, { method:'totp', code:'123456' }), {status:401});
  const rotated = dev.refresh(session.refreshToken);
  assert.equal(rotated.developmentSession, true);
  const stricter = new AuthStore(config);
  assert.throws(() => stricter.authenticate(rotated.token), {status:401});
  assert.throws(() => stricter.refresh(rotated.refreshToken), {status:401});
  assert.equal((await stricter.login(credentials)).requiresMFA, true);
  const { localPasswordOnlyEnabled } = await import('../src/api/secureRoutes.js');
  assert.equal(localPasswordOnlyEnabled({ NODE_ENV:'development', NEXUS_DEV_SKIP_MFA:'1' }), true);
  assert.equal(localPasswordOnlyEnabled({ NODE_ENV:'production' }), false);
  assert.throws(() => localPasswordOnlyEnabled({ NODE_ENV:'production', NEXUS_DEV_SKIP_MFA:'1' }));
  assert.throws(() => localPasswordOnlyEnabled({ NEXUS_DEV_SKIP_MFA:'1' }));
});

test('account metrics record real usage per user and persist on restart', async t=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'nexus-metrics-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const config={directory,key:'ef'.repeat(32),localPasswordOnly:true};const store=new AuthStore(config);
  const a=await store.register({username:'metricsA',email:'a@example.test',password:'Long-Example-Password1'});const b=await store.register({username:'metricsB',email:'b@example.test',password:'Long-Example-Password1'});
  store.recordAIUsage(a.user.id,'ollama',true);store.recordAIUsage(a.user.id,'openai',false);store.recordAIUsage(a.user.id,'untrusted',true);
  const reloaded=new AuthStore(config);assert.deepEqual(reloaded.accountMetrics(a.user.id).totals,{success:1,failed:1});assert.deepEqual(reloaded.accountMetrics(b.user.id).totals,{success:0,failed:0});assert.equal(reloaded.accountMetrics(a.user.id).daily.reduce((n,d)=>n+d.requests,0),2);
});
