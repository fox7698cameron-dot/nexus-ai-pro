// Startup checks exercise the running encryption and session implementation.
// This is deliberately not a vulnerability scan or a claim of compliance.
export function runRuntimeSecurityChecks({ encrypt, decrypt, authenticate, localPasswordOnly = false, now = Date.now }) {
  const checks = [];
  const check = (name, operation) => {
    let passed = false;
    try { passed = operation() === true; } catch { /* failed check */ }
    checks.push({ name, status: passed ? 'pass' : 'fail' });
  };
  const rejects = (operation, expected = () => true) => {
    try { operation(); return false; }
    catch (error) { return expected(error); }
  };
  const text = 'Nexus runtime encryption self-test';
  const aad = 'nexus-runtime-check-v1';
  let envelope;
  check('AES-256-GCM authenticated round trip', () => {
    envelope = encrypt(text, aad);
    return /^[0-9a-f]{24}$/i.test(envelope.iv) &&
      /^[0-9a-f]{32}$/i.test(envelope.tag) &&
      envelope.encrypted !== Buffer.from(text).toString('hex') &&
      decrypt(envelope, aad) === text;
  });
  check('AES-GCM fresh nonce', () => !!envelope && encrypt(text, aad).iv !== envelope.iv);
  check('AES-GCM tamper rejection', () => {
    if (!envelope) return false;
    const flip = hex => (Number.parseInt(hex.slice(0, 2), 16) ^ 1).toString(16).padStart(2, '0') + hex.slice(2);
    return rejects(() => decrypt({ ...envelope, tag: flip(envelope.tag) }, aad)) &&
      rejects(() => decrypt({ ...envelope, encrypted: flip(envelope.encrypted) }, aad)) &&
      rejects(() => decrypt(envelope, aad + '-wrong'));
  });
  check('Malformed and unknown sessions rejected', () =>
    rejects(() => authenticate('invalid'), error => error?.status === 401) &&
    rejects(() => authenticate('0'.repeat(64)), error => error?.status === 401));
  const passed = checks.every(item => item.status === 'pass');
  return {
    timestamp: now(),
    status: passed ? 'runtime_checks_passed' : 'runtime_checks_failed',
    scope: 'runtime_self_test',
    encryptionActive: checks.slice(0, 3).every(item => item.status === 'pass'),
    authenticationMode: localPasswordOnly ? 'local_password_only' : 'mfa_required',
    assessmentStatus: 'not_run',
    vulnerabilities: [],
    checks
  };
}
