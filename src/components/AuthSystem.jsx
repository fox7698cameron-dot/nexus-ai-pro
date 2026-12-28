import React, { useState } from 'react';
import logo from '../../assets/app-icon.svg';

import { apiRequest } from '../client/api.js';
function request(url, body, token) {
  return apiRequest(url, { method: 'POST', body, token });
}

export default function AuthSystem({ onAuthSuccess }) {
  const [register, setRegister] = useState(false);
  const [recover, setRecover] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [pendingSession, setPendingSession] = useState(null);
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
        if (result.recoveryKey) setPendingSession(result);
        else onAuthSuccess(result);
      } else {
        const result = await request(recover ? '/api/auth/recover' : register ? '/api/auth/register' : '/api/auth/login', recover ? { username, recoveryKey: recoveryKey.trim().toLowerCase(), password } : { username, email, password });
        setRecoveryKey('');
        setPassword('');
        if (result.requiresMFA === false && result.developmentSession === true && result.token && result.refreshToken) onAuthSuccess(result);
        else setChallenge(result);
      }
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const input = {};
  return (
    <main className="nx-auth">
      <form onSubmit={submit}>
        <img src={logo} alt=""/><h1>Nexus AI Pro</h1>
        {pendingSession ? <>
          <h2>Save your recovery key</h2>
          <p>Store this one-time key offline in a secure place. It can reset both your password and authenticator. It will not be shown again.</p>
          <code style={{ display: 'block', overflowWrap: 'anywhere', userSelect: 'all' }}>{pendingSession.recoveryKey}</code>
          <button type="button" className="nx-button" onClick={() => { const { recoveryKey: _key, ...session } = pendingSession; onAuthSuccess(session); }}>I saved my recovery key — continue</button>
        </> : <>
        <h2>{challenge ? 'Authenticator verification' : recover ? 'Recover account' : register ? 'Create account' : 'Sign in'}</h2>
        {challenge ? <>
          {challenge.totp && <p>In your authenticator app, add an account using this setup key. Keep it private. <code style={{ display: 'block', overflowWrap: 'anywhere', userSelect: 'all' }}>{challenge.totp.secret}</code></p>}
          <label>Authenticator code<input style={input} value={code} onChange={e => setCode(e.target.value)} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} /></label>
        </> : <>
          <label>{register ? 'Choose a unique username' : 'Username'}<input style={input} value={username} onChange={e => setUsername(e.target.value)} required autoComplete="username" maxLength={64} /></label>
          {register && <><p>Your username and email must each be unused. Changing only the email will not free an existing username.</p><label>Email<input style={input} type="email" value={email} onChange={e => setEmail(e.target.value)} required maxLength={254} autoComplete="email" /></label></>}
          {recover && <label>Offline recovery key<input style={input} value={recoveryKey} onChange={e => setRecoveryKey(e.target.value)} required minLength={64} maxLength={64} autoComplete="off" /></label>}
          <label>{recover ? 'New password' : 'Password'}<input style={input} type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete={register || recover ? 'new-password' : 'current-password'} /></label>
          {(register || recover) && <p>Use at least 13 characters with uppercase, lowercase, number and symbol.</p>}
        </>}
        {error && <p role="alert" className="nx-error">{error}</p>}
        <button type="submit" disabled={busy} className="nx-button nx-primary">{busy ? 'Please wait…' : challenge ? 'Verify' : recover ? 'Reset and enroll authenticator' : register ? 'Register' : 'Sign in'}</button>
        <button type="button" disabled={busy} onClick={() => { if (challenge) { setChallenge(null); setCode(''); setRegister(false); setRecover(false); } else { if (!register && !recover) { setUsername(''); setEmail(''); } setRecover(false); setRegister(recover ? false : !register); } setPassword(''); setError(''); }} className="nx-button">{challenge ? 'Return to sign in' : recover ? 'Return to sign in' : register ? 'Already have an account?' : 'Create account'}</button>
        {!challenge && !register && !recover && <button type="button" className="nx-button" disabled={busy} onClick={() => { setRecover(true); setError(''); setPassword(''); }}>Recover with offline key</button>}
        <p>Authenticator-app MFA is supported. Biometric, SMS and hardware-key verification are not yet available.</p>
        </>}
      </form>
    </main>
  );
}
