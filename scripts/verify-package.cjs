'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const asar = require('@electron/asar');
const root = path.resolve(__dirname, '..');
const version = require('../package.json').version;
const directory = path.resolve(root, process.argv[2] || `release/${version}-verified`);
// Accept a Mac .app bundle or an explicit app.asar, retaining the Windows default.
const archive = directory.endsWith('.app') ? path.join(directory, 'Contents/Resources/app.asar')
  : directory.endsWith('.asar') ? directory : path.join(directory, 'win-unpacked/resources/app.asar');
const packageFiles = asar.listPackage(archive).map(file => file.replace(/\\/g, '/').replace(/^\//, ''));
assert.equal(packageFiles.some(file => /^(data|tests|scripts)(\/|$)/.test(file)), false, 'Do not package user data or test fixtures');
const manifest = require('../package.json');
const files = manifest.build.files.filter(file => !file.includes('*') && file !== 'package.json');
function collect(dir) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) collect(relative); else files.push(relative);
  }
}
collect('dist');
collect('src/locales');
for (const file of files) {
  assert.ok(packageFiles.includes(file), `Missing packaged file: ${file}`);
  // ASAR's nested-directory lookup uses native separators on Windows.
  assert.deepEqual(asar.extractFile(archive, path.normalize(file)), fs.readFileSync(path.join(root, file)), `Stale packaged file: ${file}`);
}
const packagedManifest = JSON.parse(asar.extractFile(archive, 'package.json').toString());
assert.equal(packagedManifest.version, version);
assert.ok(asar.extractFile(archive, 'dist/qr-reader-worker.js').length > 50000, 'QR decoder library must be bundled in the offline worker');
const result = { success: true, version, archive, checkedFiles: files, noUserDataOrTests: true, checkedAt: new Date().toISOString() };
const artifacts = path.join(root, 'tests/artifacts');
fs.mkdirSync(artifacts, { recursive: true });
fs.writeFileSync(path.join(artifacts, 'asar-result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
