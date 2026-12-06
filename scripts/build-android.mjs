import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const isWindows = process.platform === 'win32';
const command = isWindows ? 'gradlew.bat' : 'bash';
const args = isWindows ? ['assembleRelease'] : ['./gradlew', 'assembleRelease'];
const result = spawnSync(command, args, {
  cwd: path.resolve('android'),
  shell: isWindows,
  stdio: 'inherit'
});

if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

const apk = path.resolve('android/app/build/outputs/apk/release/app-release.apk');
const outputDirectory = path.resolve('release');
mkdirSync(outputDirectory, { recursive: true });
copyFileSync(apk, path.join(outputDirectory, 'SixDays-Android.apk'));
console.log('Android release APK ready: release/SixDays-Android.apk');
