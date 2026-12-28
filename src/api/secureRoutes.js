import crypto from 'node:crypto';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const scrypt = promisify(crypto.scrypt);
const roles = new Set(['user', 'moderator', 'dev', 'admin']);
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const digest = token => crypto.createHash('sha256').update(token).digest('hex');
const publicUser = ({ id, username, email, role }) => ({ id, username, email, role });
export const generateToken = (bytes = 32) => crypto.randomBytes(bytes).toString('hex');
export function safeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
export function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 13 || Buffer.byteLength(password) > 256 ||
      !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password) || !/[^\p{L}\p{N}\s]/u.test(password))
    return { valid: false, error: 'Use 13+ characters, mixed case, a number and a symbol (maximum 256 bytes)' };
  return { valid: true };
}
export function validateUsername(username) {
  if (typeof username !== 'string') return { valid: false, error: 'Username required' };
  const name = username.trim().normalize('NFKC');
  if (!/^[\p{L}\p{N}\p{Emoji}_.-]{3,32}$/u.test(name)) return { valid: false, error: 'Invalid username' };
  return { valid: true, username: name };
}
export function generateTOTPSecret() {
  // 32 independent base32 symbols, 160 bits of entropy.
  return Array.from(crypto.randomBytes(32), b => alphabet[b & 31]).join('');
}
function decodeBase32(secret) {
  let bits = 0, value = 0;
  const bytes = [];
  for (const char of secret) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 255); }
  }
  return Buffer.from(bytes);
}
export function totpAt(secret, counter) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', decodeBase32(secret)).update(b).digest();
  return String((h.readUInt32BE(h[h.length - 1] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}
function matchingCounter(secret, code, now, last = -1) {
  if (typeof secret !== 'string' || !/^[A-Z2-7]{32}$/.test(secret) || typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const c = Math.floor(now / 30000);
  for (const n of [c, c - 1, c + 1]) {
    if (n > last && n >= 0 && safeCompare(code, totpAt(secret, n))) return n;
  }
  return null;
}
export function verifyTOTP(secret, code) { return matchingCounter(secret, code, Date.now()) !== null; }
class AuthError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const unauthorized = () => new AuthError(401, 'Invalid or expired credentials');
const keyFor = name => name.normalize('NFKC').toLowerCase();

export function localPasswordOnlyEnabled(env = process.env) {
  if (env.NEXUS_DEV_SKIP_MFA !== '1') return false;
  if (env.NODE_ENV !== 'development') throw new Error('NEXUS_DEV_SKIP_MFA requires NODE_ENV=development. Never enable it in production.');
  return true;
}

export class AuthStore {
  constructor({ directory, key, now = Date.now, localPasswordOnly = false }) {
    this.localPasswordOnly = localPasswordOnly === true;
    if (!/^[a-f0-9]{64}$/i.test(key || '')) throw new Error('AUTH_STORE_KEY must be 32 bytes encoded as hex');
    this.key = Buffer.from(key, 'hex');
    this.dir = directory;
    this.file = path.join(directory, 'auth.enc');
    this.now = now;
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.state = { users: [], tokens: [] };
    if (fs.existsSync(this.file)) {
      const { iv, tag, data } = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const cipher = crypto.createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'hex'));
      cipher.setAuthTag(Buffer.from(tag, 'hex'));
      this.state = JSON.parse(Buffer.concat([cipher.update(Buffer.from(data, 'hex')), cipher.final()]));
    }
  }
  save() {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(this.state)), cipher.final()]);
    const temp = this.file + '.' + generateToken(8);
    try {
      fs.writeFileSync(temp, JSON.stringify({ iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: data.toString('hex') }), { mode: 0o600, flag: 'wx' });
      const fd = fs.openSync(temp, 'r+');
      try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      fs.renameSync(temp, this.file);
    } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
  }
  mutate(fn) {
    const previous = structuredClone(this.state);
    try { const result = fn(); this.save(); return result; }
    catch (error) { this.state = previous; throw error; }
  }
  issue(userId, type, ttl) {
    const token = generateToken();
    this.state.tokens = this.state.tokens.filter(t => t.expires > this.now());
    this.state.tokens.push({ hash: digest(token), userId, type, expires: this.now() + ttl });
    return token;
  }
  resolve(token, type) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw unauthorized();
    const entry = this.state.tokens.find(t => t.hash === digest(token) && t.type === type && t.expires > this.now());
    const user = entry && this.state.users.find(u => u.id === entry.userId);
    if (!user || !roles.has(user.role)) throw unauthorized();
    return { entry, user };
  }
  async register({ username, email, password } = {}) {
    const name = validateUsername(username), pass = validatePasswordStrength(password);
    if (!name.valid || !pass.valid) throw new AuthError(400, name.error || pass.error);
    if (typeof email === 'string') email = email.trim();
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AuthError(400, 'Valid email required');
    const salt = generateToken(16);
    const passwordHash = (await scrypt(password, salt, 64)).toString('hex');
    return this.mutate(() => {
      if (this.state.users.some(u => keyFor(u.username) === keyFor(name.username))) throw new AuthError(409, 'That username is taken. Choose a different username, or sign in if you already registered.');
      if (this.state.users.some(u => keyFor(u.email) === keyFor(email))) throw new AuthError(409, 'Unable to register with that email. Use a different email or sign in to your existing account.');
      const user = { id: generateToken(16), username: name.username, email, role: 'user', salt, passwordHash, totpSecret: generateTOTPSecret(), enrolled: false, lastCounter: -1 };
      this.state.users.push(user);
      return this.signIn(user);
    });
  }
  signIn(user) {
    if (!this.localPasswordOnly) return this.challenge(user);
    // Invalidate outstanding enrollment challenges and discard any previously exposed, unenrolled setup key.
    if (!user.enrolled) {
      user.totpSecret = generateTOTPSecret();
      this.state.tokens = this.state.tokens.filter(t => !(t.userId === user.id && t.type === 'challenge'));
    }
    return this.session(user, true);
  }
  challenge(user) {
    const token = this.issue(user.id, 'challenge', 5 * 60_000);
    const result = { success: true, token, requiresMFA: true, user: publicUser(user) };
    if (!user.enrolled) result.totp = { secret: user.totpSecret, otpauthUrl: 'otpauth://totp/NexusAIPro:' + encodeURIComponent(user.username) + '?secret=' + user.totpSecret + '&issuer=NexusAIPro' };
    return result;
  }
  async login({ username, password } = {}) {
    if (typeof username !== 'string' || username.length > 128 || typeof password !== 'string' || Buffer.byteLength(password) > 256) throw unauthorized();
    let user = this.state.users.find(u => keyFor(u.username) === keyFor(username.trim()));
    if (user?.loginBlockedUntil > this.now()) throw new AuthError(429, 'Try again later');
    const hash = (await scrypt(password, user?.salt || '00000000000000000000000000000000', 64)).toString('hex');
    // Re-read after async hashing: concurrent mutations may replace the state.
    user = this.state.users.find(u => keyFor(u.username) === keyFor(username.trim()));
    if (user?.loginBlockedUntil > this.now()) throw new AuthError(429, 'Try again later');
    if (!user || !safeCompare(hash, user.passwordHash)) {
      if (user) this.mutate(() => {
        user.loginFailures = (user.loginFailures || 0) + 1;
        if (user.loginFailures >= 5) { user.loginBlockedUntil = this.now() + 15 * 60_000; user.loginFailures = 0; }
      });
      throw unauthorized();
    }
    return this.mutate(() => { user.loginFailures = 0; return this.signIn(user); });
  }
  recoveryKey(user) {
    const key = generateToken();
    user.recoveryHash = digest(key);
    return key;
  }
  rotateRecovery(token, code) {
    const { user } = this.resolve(token, 'access');
    if (user.mfaBlockedUntil > this.now()) throw new AuthError(429, 'Try again later');
    const counter = matchingCounter(user.totpSecret, code, this.now(), user.lastCounter);
    if (counter === null) {
      this.mutate(() => { user.mfaFailures = (user.mfaFailures || 0) + 1; if (user.mfaFailures >= 5) { user.mfaBlockedUntil = this.now() + 15 * 60_000; user.mfaFailures = 0; } });
      throw unauthorized();
    }
    return this.mutate(() => { user.lastCounter = counter; user.mfaFailures = 0; return { recoveryKey: this.recoveryKey(user) }; });
  }
  async recover({ username, recoveryKey, password } = {}) {
    if (typeof username !== 'string' || username.length > 128 || typeof recoveryKey !== 'string' || !/^[a-f0-9]{64}$/.test(recoveryKey)) throw unauthorized();
    const pass = validatePasswordStrength(password);
    if (!pass.valid) throw new AuthError(400, pass.error);
    const usernameKey = keyFor(username.trim());
    const keyHash = digest(recoveryKey);
    const find = () => this.state.users.find(u => keyFor(u.username) === usernameKey && safeCompare(u.recoveryHash, keyHash));
    if (!find()) throw unauthorized();
    const salt = generateToken(16);
    const passwordHash = (await scrypt(password, salt, 64)).toString('hex');
    return this.mutate(() => {
      const user = find();
      if (!user) throw unauthorized();
      delete user.recoveryHash;
      Object.assign(user, { salt, passwordHash, totpSecret: generateTOTPSecret(), enrolled: false, lastCounter: -1, loginFailures: 0, mfaFailures: 0, loginBlockedUntil: 0, mfaBlockedUntil: 0 });
      this.state.tokens = this.state.tokens.filter(t => t.userId !== user.id);
      return this.challenge(user);
    });
  }
  session(user, development = false) {
    if (development && !this.localPasswordOnly) throw unauthorized();
    const prefix = development ? 'development-' : '';
    return { success: true, token: this.issue(user.id, prefix + 'access', 15 * 60_000), refreshToken: this.issue(user.id, prefix + 'refresh', 7 * 86400_000), user: publicUser(user), ...(development ? { requiresMFA: false, developmentSession: true } : {}) };
  }
  resolveSession(token, type) {
    try { return this.resolve(token, type); }
    catch (error) { if (!this.localPasswordOnly) throw error; return this.resolve(token, 'development-' + type); }
  }
  verify(token, { method, code } = {}) {
    if (method !== 'totp') throw new AuthError(400, 'Only authenticator-app MFA is currently supported');
    const { entry, user } = this.resolve(token, 'challenge');
    if (user.mfaBlockedUntil > this.now()) throw new AuthError(429, 'Try again later');
    const counter = matchingCounter(user.totpSecret, code, this.now(), user.lastCounter);
    if (counter === null) {
      this.mutate(() => {
        user.mfaFailures = (user.mfaFailures || 0) + 1;
        if (user.mfaFailures >= 5) { user.mfaBlockedUntil = this.now() + 15 * 60_000; user.mfaFailures = 0; }
      });
      throw unauthorized();
    }
    return this.mutate(() => {
      user.mfaFailures = 0;
      user.lastCounter = counter;
      user.enrolled = true;
      this.state.tokens = this.state.tokens.filter(t => t !== entry);
      const session = this.session(user);
      if (!user.recoveryHash) session.recoveryKey = this.recoveryKey(user);
      return session;
    });
  }
  refresh(token) {
    return this.mutate(() => {
      const { entry, user } = this.resolveSession(token, 'refresh');
      const development = entry.type === 'development-refresh';
      const accessType = development ? 'development-access' : 'access';
      this.state.tokens = this.state.tokens.filter(t => t !== entry && !(t.userId === user.id && t.type === accessType));
      return this.session(user, development);
    });
  }
  authenticate(token) { return publicUser(this.resolveSession(token, 'access').user); }
  accountMetrics(userId) {
    const user = this.state.users.find(u => u.id === userId);
    if (!user) throw unauthorized();
    const counts = user.aiUsage || {};
    const days = Array.from({length: 7}, (_, index) => new Date(this.now() - (6-index)*86400000).toISOString().slice(0,10));
    const daily = days.map(date => ({date, requests: Object.values(counts[date] || {}).reduce((n, v) => n + v.success + v.failed, 0)}));
    const providers = {};
    for (const day of days) for (const [id, v] of Object.entries(counts[day] || {})) {
      const result = providers[id] ||= {success:0, failed:0}; result.success += v.success; result.failed += v.failed;
    }
    const totals = Object.values(providers).reduce((a,v)=>({success:a.success+v.success,failed:a.failed+v.failed}),{success:0,failed:0});
    return { user: publicUser(user), mfaEnrolled: user.enrolled === true, savedMessages: user.conversation?.messages?.length || 0, activeSessions: this.state.tokens.filter(t=>t.userId===userId && (t.type==='access' || (this.localPasswordOnly && t.type==='development-access')) && t.expires>this.now()).length, daily, providers, totals };
  }
  recordAIUsage(userId, provider, success) {
    if (!['openai','anthropic','google','ollama'].includes(provider)) return;
    return this.mutate(() => {
      const user = this.state.users.find(u=>u.id===userId);
      if (!user) throw unauthorized();
      const date = new Date(this.now()).toISOString().slice(0,10);
      const cutoff = new Date(this.now()-30*86400000).toISOString().slice(0,10);
      const usage = user.aiUsage ||= {};
      for (const key of Object.keys(usage)) if (key < cutoff) delete usage[key];
      const day = usage[date] ||= {};
      const counters = day[provider] ||= {success:0,failed:0};
      counters[success ? 'success' : 'failed']++;
    });
  }
  getConversation(userId) {
    const user = this.state.users.find(u => u.id === userId);
    if (!user) throw unauthorized();
    return structuredClone(user.conversation || { revision: 0, messages: [] });
  }
  saveConversation(userId, { revision, messages } = {}) {
    if (!Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(messages) || messages.length > 30 ||
        messages.some(m => !m || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string' || !m.content.trim() || m.content.length > 12000) ||
        messages.reduce((n,m) => n + m.content.length, 0) > 48000) throw new AuthError(400, 'Invalid or oversized conversation');
    return this.mutate(() => {
      const user = this.state.users.find(u => u.id === userId);
      if (!user) throw unauthorized();
      if ((user.conversation?.revision || 0) !== revision) throw new AuthError(409, 'Conversation changed in another session; reload before saving');
      user.conversation = { revision: revision + 1, messages: messages.map(({ role, content }) => ({ role, content })) };
      return structuredClone(user.conversation);
    });
  }
  logout(token) {
    return this.mutate(() => {
      const { user } = this.resolveSession(token, 'access');
      this.state.tokens = this.state.tokens.filter(t => t.userId !== user.id);
    });
  }
}
export function bearer(req) {
  const header = req.headers.authorization;
  return typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';
}
export const requireAuth = store => (req, res, next) => {
  try { req.user = store.authenticate(bearer(req)); next(); }
  catch { res.status(401).json({ error: 'Authentication required' }); }
};
export const requireRole = (...allowed) => (req, res, next) =>
  allowed.includes(req.user?.role) ? next() : res.status(403).json({ error: 'Insufficient permissions' });

export function attachSecureRoutes(app, { store, rateLimiter }) {
  const auth = requireAuth(store);
  const endpoint = (fn, status = 200) => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.status(status).json(await fn(req)); }
    catch (err) { res.status(err instanceof AuthError ? err.status : 500).json({ error: err instanceof AuthError ? err.message : 'Request failed' }); }
  };
  const limited = rateLimiter ? [rateLimiter] : [];
  app.post('/api/auth/register', ...limited, endpoint(req => store.register(req.body), 201));
  app.post('/api/auth/login', ...limited, endpoint(req => store.login(req.body)));
  app.post('/api/auth/mfa/verify', ...limited, endpoint(req => store.verify(bearer(req), req.body)));
  app.post('/api/auth/recover', ...limited, endpoint(req => store.recover(req.body)));
  app.post('/api/auth/recovery-key', auth, ...limited, endpoint(req => store.rotateRecovery(bearer(req), req.body?.code)));
  app.post('/api/auth/refresh', ...limited, endpoint(req => store.refresh(req.body?.refreshToken)));
  app.post('/api/auth/logout', auth, endpoint(req => { store.logout(bearer(req)); return { success: true }; }));
  app.get('/api/assistant/history', auth, endpoint(req => store.getConversation(req.user.id)));
  app.put('/api/assistant/history', auth, endpoint(req => store.saveConversation(req.user.id, req.body)));
  app.get('/api/account/metrics', auth, endpoint(req => store.accountMetrics(req.user.id)));
  app.get('/api/profile', auth, endpoint(req => ({ success: true, user: req.user })));
  app.get('/api/admin/stats', auth, requireRole('admin'), endpoint(() => ({ success: true, stats: { totalUsers: store.state.users.length, activeSessions: store.state.tokens.filter(t => t.type === 'access' && t.expires > store.now()).length } })));
  for (const route of ['/api/translate', '/api/payment/create-intent']) {
    app.post(route, auth, (_req, res) => res.status(503).json({ error: 'Provider integration not configured' }));
  }
}
export default attachSecureRoutes;
