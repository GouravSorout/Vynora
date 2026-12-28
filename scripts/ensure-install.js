// Runs automatically before `npm start`:
//  1. checks your Node.js version
//  2. installs dependencies on the very first run
import { existsSync } from 'fs';
import { execSync } from 'child_process';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`\nVynora needs Node.js 22.13 or newer (you have ${process.versions.node}).`);
  console.error('Download the current LTS version from https://nodejs.org and try again.\n');
  process.exit(1);
}

const marker = new URL('../node_modules/concurrently', import.meta.url);
if (!existsSync(marker)) {
  console.log('First run: installing dependencies (this takes a minute)...\n');
  execSync('npm install', { stdio: 'inherit' });
}
