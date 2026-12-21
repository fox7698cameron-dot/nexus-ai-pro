import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditSummary } from '../scripts/dependency-security.mjs';

test('dependency audit distinguishes clean, vulnerable, and unavailable states', () => {
  const result = (total, status) => ({ status, stdout: JSON.stringify({ metadata: { vulnerabilities: { total } } }) });
  assert.equal(auditSummary(result(0, 0)).total, 0);
  assert.equal(auditSummary(result(3, 1)).total, 3);
  for (const input of [{ status: 1, stdout: '{}' }, {status: 0, stdout:'network error'}, result(0,1), { status:2, stdout: JSON.stringify({metadata:{vulnerabilities:{total:0}}}) }]) assert.throws(() => auditSummary(input));
});
