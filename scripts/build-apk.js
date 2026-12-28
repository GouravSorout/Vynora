// Builds the Android app (APK).
//
//   npm run apk                              auto-detects this computer's Wi-Fi address
//   npm run apk -- --api http://192.168.1.20:4000
//   npm run apk -- --api https://api.example.com
//   npm run apk -- --studio                  prepare everything, then open Android Studio
//
// What the APK contains: the React app (bundled inside it) pointed at ONE server
// address. The Node server and the databases are NOT inside the APK, so that
// server must be running and reachable from the phone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID = path.join(ROOT, 'android');
const isWin = process.platform === 'win32';
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const fail = (title, lines = []) => {
  console.error(`\n✖ ${title}`);
  for (const l of lines) console.error(`  ${l}`);
  console.error('');
  process.exit(1);
};
const step = (n, text) => console.log(`\n[${n}/4] ${text}`);

// ---------- 1. which server will the app talk to? ----------
function lanAddress() {
  const found = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)) found.push(i.address);
    }
  }
  return found[0];
}

let api = option('api') || process.env.API_URL;
if (!api) {
  const ip = lanAddress();
  if (!ip) {
    fail('Could not work out this computer\'s network address.', [
      'Tell me where your server is, for example:',
      '  npm run apk -- --api http://192.168.1.20:4000',
    ]);
  }
  api = `http://${ip}:4000`;
  console.log(`No --api given, so using this computer's address: ${api}`);
}
try {
  const u = new URL(api);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('protocol');
  if (['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname)) {
    fail(`"${api}" will not work from a phone.`, [
      'On a phone, "localhost" means the phone itself, not your computer.',
      'Use your computer\'s Wi-Fi address (like http://192.168.1.20:4000) or a deployed https:// address.',
    ]);
  }
  api = u.origin;
} catch {
  fail(`"${api}" is not a valid server address.`, ['It should look like http://192.168.1.20:4000 or https://api.example.com']);
}

// ---------- 2. build the web app with that address baked in ----------
function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit', cwd: ROOT, shell: isWin, ...opts });
  if (r.status !== 0) fail(`Command failed: ${cmd} ${cmdArgs.join(' ')}`);
}

step(1, `Building the React app for ${api}`);
if (!fs.existsSync(path.join(ROOT, 'node_modules', '.bin'))) fail('Dependencies are not installed.', ['Run "npm install" first.']);
run('npx', ['vite', 'build', 'client'], { env: { ...process.env, VITE_API_URL: api } });

step(2, 'Copying it into the Android project');
if (!fs.existsSync(ANDROID)) fail('The android folder is missing.', ['Run "npx cap add android" to create it.']);
run('npx', ['cap', 'sync', 'android']);

if (flag('studio')) {
  console.log('\nOpening Android Studio. In it choose: Build > Build Bundle(s) / APK(s) > Build APK(s).');
  run('npx', ['cap', 'open', 'android']);
  process.exit(0);
}

// ---------- 3. check Java and the Android SDK ----------
step(3, 'Checking Java and the Android SDK');

const javaBin = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
const jv = spawnSync(javaBin, ['-version'], { encoding: 'utf8' });
const jvText = `${jv.stderr || ''}${jv.stdout || ''}`;
const jm = jvText.match(/version "(\d+)(?:\.(\d+))?/);
const javaMajor = jm ? (jm[1] === '1' ? Number(jm[2]) : Number(jm[1])) : 0;
if (jv.error || !javaMajor) {
  fail('Java (JDK) was not found.', [
    'Install JDK 21 from https://adoptium.net, or install Android Studio (it includes one).',
    'Then open a NEW terminal and run this command again.',
  ]);
}
if (javaMajor < 21) {
  fail(`Java ${javaMajor} is too old. This app needs JDK 21 or newer.`, [
    'Install JDK 21 from https://adoptium.net, then set JAVA_HOME to it.',
    'Android Studio users: its bundled JDK works, e.g. set JAVA_HOME to the "jbr" folder inside the Android Studio install folder.',
  ]);
}
console.log(`  Java ${javaMajor} OK`);

const home = os.homedir();
const sdkCandidates = [
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
  path.join(home, 'Library', 'Android', 'sdk'),
  path.join(home, 'Android', 'Sdk'),
].filter(Boolean);
const sdk = sdkCandidates.find((p) => fs.existsSync(p));
if (!sdk) {
  fail('The Android SDK was not found.', [
    'Easiest fix: install Android Studio (https://developer.android.com/studio), open it once and let it finish',
    'downloading the SDK, then run this command again.',
    'Already installed somewhere unusual? Set the ANDROID_HOME environment variable to the SDK folder.',
  ]);
}
console.log(`  Android SDK: ${sdk}`);
fs.writeFileSync(path.join(ANDROID, 'local.properties'), `sdk.dir=${sdk.replace(/\\/g, '\\\\')}\n`);

// ---------- 4. compile ----------
step(4, 'Compiling the APK (the first time this downloads Gradle and takes a few minutes)');
const gradle = isWin ? ['gradlew.bat', ['assembleDebug']] : ['sh', ['./gradlew', 'assembleDebug']];
const g = spawnSync(gradle[0], gradle[1], { stdio: 'inherit', cwd: ANDROID, shell: isWin });
if (g.status !== 0) {
  fail('The Android build failed. Read the messages above.', [
    'Common fixes:',
    '- "licenses not accepted": run  sdkmanager --licenses  (Android Studio: SDK Manager > accept licenses)',
    '- "SDK location not found": set ANDROID_HOME to your Android SDK folder',
    '- Network errors on the first build: check your internet / proxy, then run again',
  ]);
}

const built = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!fs.existsSync(built)) fail('The build finished but no APK was produced.', [`Expected: ${built}`]);
const out = path.join(ROOT, 'vynora-debug.apk');
fs.copyFileSync(built, out);

console.log(`\n✔ Done: ${out}  (${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`);
console.log(`  The app will talk to: ${api}`);
console.log('\nInstall it:');
console.log('  - USB:  enable USB debugging on the phone, then  adb install -r vynora-debug.apk');
console.log('  - or copy the file to the phone and open it (allow "Install unknown apps" when asked)');
console.log('\nBefore opening the app: start the server on the computer (npm start), keep the phone on the same Wi-Fi,');
console.log('and allow Node.js through the computer\'s firewall if asked.');
