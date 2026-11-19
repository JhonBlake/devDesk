const esbuild = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.cpSync(path.join(root, 'public'), path.join(root, 'dist'), { recursive: true });
esbuild.buildSync({
  entryPoints: [path.join(root, 'src/renderer/App.jsx')],
  bundle: true, outdir: path.join(root, 'dist'), entryNames: 'app',
  platform: 'browser', target: 'chrome140', jsx: 'automatic', minify: true,
  sourcemap: false, define: { 'process.env.NODE_ENV': '"production"' }
});
esbuild.buildSync({
  entryPoints: [path.join(root, 'src/renderer/qr-reader-worker.js')],
  bundle: true, outfile: path.join(root, 'dist/qr-reader-worker.js'),
  platform: 'browser', format: 'iife', target: 'chrome140', minify: true,
  sourcemap: false, define: { 'process.env.NODE_ENV': '"production"' }
});
esbuild.buildSync({
  entryPoints: [path.join(root, 'public/color-picker.js')],
  bundle: true, outfile: path.join(root, 'dist/color-picker.js'),
  platform: 'browser', format: 'iife', target: 'chrome140', minify: true,
  sourcemap: false
});
console.log('Built offline renderer, QR decoder worker and localized screen picker.');
