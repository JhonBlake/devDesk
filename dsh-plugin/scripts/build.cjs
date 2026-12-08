const esbuild = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
for (const dir of ['lib', 'web', 'artifacts']) fs.mkdirSync(path.join(root, dir), { recursive: true });
const results = [];
function build(options) {
  results.push(esbuild.buildSync({ absWorkingDir: root, bundle: true, metafile: true,
    sourcemap: false, legalComments: 'inline', ...options }));
}
build({ entryPoints: ['src/host.js'], outfile: 'lib/host.js', platform: 'node', target: 'node24', format: 'esm',
  banner: { js: "import { createRequire as _createRequire } from 'node:module';\nimport { fileURLToPath as _fileURLToPath } from 'node:url';\nimport { dirname as _dirname } from 'node:path';\nconst require = _createRequire(import.meta.url);\nconst __dirname = _dirname(_fileURLToPath(import.meta.url));" } });
build({ entryPoints: ['src/devdesk/core-worker.cjs'], outfile: 'lib/core-worker.cjs', platform: 'node', target: 'node24', format: 'cjs' });
build({ entryPoints: ['src/client.js'], outfile: 'lib/client.js', platform: 'browser', target: 'chrome120', format: 'iife' });
build({ entryPoints: ['src/bridge.js'], outfile: 'web/app.js', platform: 'browser', target: 'chrome120',
  format: 'iife', jsx: 'automatic', minify: true, define: { 'process.env.NODE_ENV': '"production"' } });
build({ entryPoints: ['src/devdesk/renderer/qr-reader-worker.js'], outfile: 'web/qr-reader-worker.js',
  platform: 'browser', target: 'chrome120', format: 'iife', minify: true });
for (const file of ['index.html', 'json-worker.js']) fs.copyFileSync(path.join(root, 'public', file), path.join(root, 'web', file));

// Preserve bundled dependencies' license texts, including transitive packages.
const packages = new Map();
for (const result of results) for (const input of Object.keys(result.metafile.inputs)) {
  const absolute = path.resolve(root, input);
  if (!absolute.includes(`${path.sep}node_modules${path.sep}`)) continue;
  let dir = path.dirname(absolute);
  while (dir.startsWith(root) && dir !== root) {
    const manifest = path.join(dir, 'package.json');
    if (fs.existsSync(manifest)) {
      const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      if (pkg.name && pkg.version && !packages.has(pkg.name)) packages.set(pkg.name, { pkg, dir });
      break;
    }
    dir = path.dirname(dir);
  }
}
let notices = 'DevDesk DSH — bundled third-party software notices\n\n';
for (const { pkg, dir } of [...packages.values()].sort((a, b) => a.pkg.name.localeCompare(b.pkg.name))) {
  notices += `\n===== ${pkg.name} ${pkg.version} (${pkg.license || 'see below'}) =====\n`;
  const names = fs.readdirSync(dir).filter(name => /^(licen[cs]e|copying|notice)([._-]|$)/i.test(name));
  if (!names.length) throw new Error(`No license file found for bundled package ${pkg.name}`);
  for (const name of names) if (fs.statSync(path.join(dir, name)).isFile()) notices += fs.readFileSync(path.join(dir, name), 'utf8') + '\n';
}
fs.writeFileSync(path.join(root, 'THIRD_PARTY_NOTICES.txt'), notices);
fs.writeFileSync(path.join(root, 'artifacts/build.json'), JSON.stringify({ version: require('../package.json').version, bundles: results.map(result => result.metafile) }, null, 2));
console.log('Built self-contained DSH host, worker, client factory and offline toolbox assets.');
