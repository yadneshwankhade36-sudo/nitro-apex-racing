import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const manifestPath = path.join(
  rootDir,
  'android',
  'app',
  'src',
  'main',
  'AndroidManifest.xml'
);

if (!fs.existsSync(manifestPath)) {
  console.log('AndroidManifest.xml not found yet; skipping Android post-config.');
  process.exit(0);
}

let manifest = fs.readFileSync(manifestPath, 'utf8');

// Allow cleartext HTTP/WS connections so players can connect to local LAN Node.js servers.
if (!manifest.includes('android:usesCleartextTraffic')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:usesCleartextTraffic="true"'
  );
}

// Lock MainActivity to landscape for street-racing controls if not already set.
if (!manifest.includes('android:screenOrientation')) {
  manifest = manifest.replace(
    'android:name=".MainActivity"',
    'android:name=".MainActivity"\n            android:screenOrientation="sensorLandscape"'
  );
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('Configured AndroidManifest.xml (cleartext traffic + sensorLandscape).');
