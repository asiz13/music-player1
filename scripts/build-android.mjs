import { spawnSync } from 'node:child_process';
import path from 'node:path';

const isWindows = process.platform === 'win32';
const command = isWindows ? 'gradlew.bat' : 'bash';
const args = isWindows ? ['assembleDebug'] : ['./gradlew', 'assembleDebug'];
const result = spawnSync(command, args, {
  cwd: path.resolve('android'),
  shell: isWindows,
  stdio: 'inherit'
});

if (result.error) throw result.error;
process.exit(result.status ?? 1);
