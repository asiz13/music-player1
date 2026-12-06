import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, '.pages-dist');
const appOutput = path.join(output, 'app');

const appEntries = [
  'index.html',
  'css',
  'js',
  'vendor',
  'musicfree-plugin-catalog.js',
  'musicfree-worker.js',
  'app-icon.png',
  'pikachu.gif',
  'drop1.png',
  'drop2.png',
  'drop3.png',
  'drop4.png',
  'drop5.png',
  'drop6.png'
];

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
cpSync(path.join(root, 'site'), output, { recursive: true });

for (const entry of appEntries) {
  const source = path.join(root, entry);
  if (!existsSync(source)) throw new Error(`Missing web app entry: ${entry}`);
  cpSync(source, path.join(appOutput, entry), { recursive: true });
}

copyFileSync(
  path.join(root, 'node_modules/crypto-js/crypto-js.js'),
  path.join(appOutput, 'vendor/crypto-js.js')
);

console.log(`GitHub Pages output ready: ${output}`);
