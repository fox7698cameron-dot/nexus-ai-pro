// Operator-side tooling only. Never executes package-manager commands from HTTP.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function auditSummary(result) {
  if (result.error || result.signal) throw new Error('npm did not complete');
  let payload;
  try { payload = JSON.parse(result.stdout); } catch { throw new Error('npm audit did not return valid JSON'); }
  const counts = payload?.metadata?.vulnerabilities;
  if (payload?.error || !counts || !Number.isSafeInteger(counts.total) || counts.total < 0 || ![0, 1].includes(result.status) || (result.status !== 0 && counts.total === 0)) throw new Error('npm audit unavailable or incomplete');
  return counts;
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packages = [root, path.join(root, 'desktop')];
function npm(dir, args) {
  // npm_execpath is npm-cli.js when launched through npm run; no shell or Windows PS policy dependency.
  const cli = process.env.npm_execpath;
  if (!cli) throw new Error('Run this command through npm run');
  return spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024 });
}
function audit(dir, label) {
  const summary = auditSummary(npm(dir, ['audit', '--json', '--audit-level=low']));
  console.log(`${label}: ${summary.total} known issues (critical ${summary.critical}, high ${summary.high}, moderate ${summary.moderate}, low ${summary.low})`);
  return summary.total;
}
function main() {
  const mode = process.argv[2];
  if (!['scan', 'patch'].includes(mode)) throw new Error('Expected scan or patch');
  if (mode === 'scan') {
    let findings = 0;
    for (const dir of packages) findings += audit(dir, path.relative(root, dir) || 'root');
    return findings ? 1 : 0;
  }
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-patch-'));
  const candidates = [];
  try {
    for (const [index, dir] of packages.entries()) {
      const label = path.relative(root, dir) || 'root';
      const work = path.join(stage, String(index)); fs.mkdirSync(work);
      for (const file of ['package.json','package-lock.json']) fs.copyFileSync(path.join(dir,file),path.join(work,file));
      const before = audit(work, label + ' before');
      if (!before) continue;
      const fix = npm(work, ['audit','fix','--package-lock-only','--ignore-scripts','--no-fund','--json']);
      if (fix.error || fix.signal || ![0,1].includes(fix.status)) throw new Error(`${label} compatible remediation could not complete`);
      const remaining = audit(work, label + ' candidate');
      if (remaining) throw new Error(`${label}: unresolved advisories; no lockfiles changed. Review manually.`);
      if (!fs.readFileSync(path.join(dir,'package.json')).equals(fs.readFileSync(path.join(work,'package.json')))) throw new Error('Candidate modified manifest; manual review needed');
      candidates.push({ dir, work });
    }
    if (!candidates.length) { console.log('No dependency remediation needed. No files modified.'); return 0; }
    // Candidate files are isolated from live source, installed dependencies and the production process.
    const output = fs.mkdtempSync(path.join(os.tmpdir(),'nexus-review-'));
    for (const { dir, work } of candidates) {
      const target = path.join(output, path.relative(root,dir)); fs.mkdirSync(target,{recursive:true});
      fs.copyFileSync(path.join(work,'package-lock.json'),path.join(target,'package-lock.json'));
    }
    console.log(`Remediation candidate lockfiles: ${output}`);
    console.log('Review the lockfile changes, copy them into a clean branch, then run npm ci, desktop npm ci, npm test, npm run build, and security:scan before merging. No running application was modified.');
    return 0;
  } finally { fs.rmSync(stage,{recursive:true,force:true}); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (error) { console.error(error.message); process.exitCode = 2; }
}
