const esbuild = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'devdesk');
const generated = path.join(root, 'src', 'generated');
for (const dir of ['web', 'lib', 'assets'].map(name => path.join(out, name))) fs.mkdirSync(dir, { recursive: true });
fs.mkdirSync(generated, { recursive: true });

const common = { absWorkingDir: root, bundle: true, metafile: true, sourcemap: false, legalComments: 'inline' };
const results = [];
function build(options) {
  results.push(esbuild.buildSync({ ...common, ...options }));
}

build({ entryPoints: ['src/devdesk/core-worker.cjs'], outfile: 'devdesk/lib/core-worker.cjs', platform: 'node', target: 'node22', format: 'cjs' });
build({ entryPoints: ['src/runtime.cjs'], outfile: 'devdesk/lib/runtime.cjs', platform: 'node', target: 'node22', format: 'cjs' });

// Each worker is a plain script that starts listening when it loads.
function inlineWorker(name, entry, contents) {
  const file = path.join(generated, `${name}.js`);
  build({ stdin: { contents, resolveDir: path.dirname(path.join(root, entry)), loader: 'js', sourcefile: entry }, outfile: file,
    platform: 'browser', target: 'chrome120', format: 'iife', minify: true });
  return fs.readFileSync(file, 'utf8');
}
// The worker has no CommonJS scope; tests load the engine from the original file.
const commonJsExport = /  if \(typeof module !== 'undefined' && module\.exports\) \{[\s\S]*?\n  \}\n/;
const jsonSource = fs.readFileSync(path.join(root, 'src', 'json-worker.js'), 'utf8');
if (!commonJsExport.test(jsonSource)) throw new Error('json-worker.js no longer has the expected CommonJS export block');
const jsonWorker = inlineWorker('DevDeskJsonWorker', 'src/json-worker.js', jsonSource.replace(commonJsExport, ''));
const qrWorker = inlineWorker('DevDeskQrWorker', 'src/workers/qr-worker.js',
  fs.readFileSync(path.join(root, 'src', 'workers', 'qr-worker.js'), 'utf8'));
fs.writeFileSync(path.join(generated, 'worker-sources.js'),
  `export const JSON_WORKER_SOURCE = ${JSON.stringify(jsonWorker)};\nexport const QR_WORKER_SOURCE = ${JSON.stringify(qrWorker)};\n`);

build({ entryPoints: ['src/bridge.js'], outfile: 'devdesk/web/app.js', platform: 'browser', target: 'chrome120',
  format: 'iife', jsx: 'automatic', minify: true, define: { 'process.env.NODE_ENV': '"production"' } });
fs.copyFileSync(path.join(root, 'src', 'shell.html'), path.join(out, 'web', 'shell.html'));
fs.copyFileSync(path.join(root, '..', 'assets', 'icon.png'), path.join(out, 'assets', 'icon.png'));

// Preserve bundled dependencies' license texts, including transitive packages.
const packages = new Map();
for (const result of results) for (const input of Object.keys((result.metafile ?? result).inputs)) {
  // stdin bundles list their entry as <stdin>, which is not a package file.
  if (input === '<stdin>') continue;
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
let notices = 'DevDesk for Qoder — bundled third-party software notices\n\n';
for (const { pkg, dir } of [...packages.values()].sort((a, b) => a.pkg.name.localeCompare(b.pkg.name))) {
  notices += `\n===== ${pkg.name} ${pkg.version} (${pkg.license || 'see below'}) =====\n`;
  const names = fs.readdirSync(dir).filter(name => /^(licen[cs]e|copying|notice)([._-]|$)/i.test(name));
  if (!names.length) throw new Error(`No license file found for bundled package ${pkg.name}`);
  for (const name of names) if (fs.statSync(path.join(dir, name)).isFile()) notices += fs.readFileSync(path.join(dir, name), 'utf8') + '\n';
}
fs.writeFileSync(path.join(out, 'THIRD_PARTY_NOTICES.txt'), notices);
console.log('Built the DevDesk Qoder plugin: server worker, inline workers and the app page.');
