import { packager } from '@electron/packager';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const platform = process.argv[2] || process.platform;
if (platform !== process.platform) throw new Error('Run packaging on the target operating system.');
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-desktop-'));
try {
  for (const file of ['bootstrap.cjs','connection.json']) fs.copyFileSync(file, path.join(stage,file));
  fs.writeFileSync(path.join(stage,'package.json'), JSON.stringify({ name:'nexus-ai-pro-desktop', version:'2.0.0', main:'bootstrap.cjs' }));
  const result = await packager({
    dir: stage, name:'Nexus AI Pro', platform, arch: process.arch,
    electronVersion: require('electron/package.json').version,
    appBundleId: 'com.cameronfox.nexusaipro', asar: true, prune: false,
    out: path.resolve('dist-electron'), overwrite: true
  });
  console.log('Packaged application:', result);
} finally { fs.rmSync(stage, {recursive:true,force:true}); }
