import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRuntimeSecurityChecks } from '../src/api/runtimeSecurity.js';

test('runtime assessment fails closed when encryption is broken or sessions are accepted', () => {
  const result = runRuntimeSecurityChecks({
    encrypt: value => ({ iv: '00'.repeat(12), tag: '00'.repeat(16), encrypted: Buffer.from(value).toString('hex') }),
    decrypt: value => Buffer.from(value.encrypted, 'hex').toString(),
    authenticate: () => ({ id: 'unexpected' }),
    now: () => 123
  });
  assert.equal(result.status, 'runtime_checks_failed');
  assert.equal(result.encryptionActive, false);
  assert.equal(result.assessmentStatus, 'not_run');
  assert.equal(result.timestamp, 123);
  assert.ok(result.checks.every(check => check.status === 'fail'));
});

test('runtime assessment does not imply independent vulnerability testing or production MFA in local development', () => {
  const result = runRuntimeSecurityChecks({
    encrypt: () => { throw Error('broken'); },
    decrypt: () => { throw Error('broken'); },
    authenticate: () => { throw Object.assign(Error('unauthorized'), { status: 401 }); },
    localPasswordOnly: true
  });
  assert.equal(result.authenticationMode, 'local_password_only');
  assert.equal(result.status, 'runtime_checks_failed');
  assert.equal(result.assessmentStatus, 'not_run');
  assert.equal(result.checks.at(-1).status, 'pass');
});
