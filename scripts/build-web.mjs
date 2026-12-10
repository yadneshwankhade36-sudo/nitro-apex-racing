import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const clientDir = path.join(rootDir, 'client');
const wwwDir = path.join(rootDir, 'www');

fs.mkdirSync(wwwDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(clientDir, 'src', 'main.js')],
  bundle: true,
  minify: true,
  sourcemap: false,
  format: 'iife',
  target: ['es2020'],
  outfile: path.join(wwwDir, 'app.js'),
});

fs.copyFileSync(path.join(clientDir, 'index.html'), path.join(wwwDir, 'index.html'));
fs.copyFileSync(path.join(clientDir, 'styles.css'), path.join(wwwDir, 'styles.css'));

console.log('Built offline web bundle into www/');
