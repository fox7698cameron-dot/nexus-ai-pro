import React, { useState } from 'react';

async function request(url, body, token) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Authentication failed');
  return result;
}

export default function AuthSystem({ onAuthSuccess }) {
  const [register, setRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (challenge) {
        const result = await request('/api/auth/mfa/verify', { method: 'totp', code }, challenge.token);
        onAuthSuccess(result);
      } else {
        const result = await request(register ? '/api/auth/register' : '/api/auth/login', { username, email, password });
        setPassword('');
        setChallenge(result);
      }
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const input = { display: 'block', width: '100%', padding: 12, boxSizing: 'border-box', borderRadius: 8, border: '1px solid #555', background: '#181827', color: 'white', marginBottom: 16 };
  return (
    <main style={{ minHeight: '100vh', background: '#0f0f1a', color: '#fff', display: 'grid', placeItems: 'center', fontFamily: 'system-ui', padding: 20 }}>
      <form onSubmit={submit} style={{ width: '100%', maxWidth: 420, padding: 24, background: '#232336', borderRadius: 16 }}>
        <h1>Nexus AI Pro</h1>
        <h2>{challenge ? 'Authenticator verification' : register ? 'Create account' : 'Sign in'}</h2>
        {challenge ? <>
          {challenge.totp && <p>In your authenticator app, add an account using this setup key. Keep it private. <code style={{ display: 'block', overflowWrap: 'anywhere', userSelect: 'all' }}>{challenge.totp.secret}</code></p>}
          <label>Authenticator code<input style={input} value={code} onChange={e => setCode(e.target.value)} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} /></label>
        </> : <>
          <label>Username<input style={input} value={username} onChange={e => setUsername(e.target.value)} required autoComplete="username" maxLength={64} /></label>
          {register && <label>Email<input style={input} type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" /></label>}
          <label>Password<input style={input} type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete={register ? 'new-password' : 'current-password'} /></label>
          {register && <p>Use at least 13 characters with uppercase, lowercase, number and symbol.</p>}
        </>}
        {error && <p role="alert" style={{ color: '#fca5a5' }}>{error}</p>}
        <button type="submit" disabled={busy} style={{ ...input, background: '#635bdb', cursor: 'pointer' }}>{busy ? 'Please wait…' : challenge ? 'Verify' : register ? 'Register' : 'Sign in'}</button>
        <button type="button" disabled={busy} onClick={() => { if (challenge) { setChallenge(null); setCode(''); } else setRegister(!register); setError(''); }} style={{ ...input, cursor: 'pointer' }}>{challenge ? 'Start over' : register ? 'Already have an account?' : 'Create account'}</button>
        <p>Authenticator-app MFA is supported. Biometric, SMS and hardware-key verification are not yet available.</p>
      </form>
    </main>
  );
}
