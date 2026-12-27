import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
const task = process.argv[2];
if (!['assembleDebug','assembleRelease'].includes(task)) throw new Error('Unsupported Gradle task');
const win = process.platform === 'win32';
const executable = win ? 'gradlew.bat' : './gradlew';
if (!existsSync('android/' + executable)) throw new Error('Run npm run cap:add:android and npm run cap:sync:android first.');
const result = spawnSync(executable, [task], { cwd: 'android', stdio: 'inherit', shell: win });
process.exitCode = result.status ?? 1;
