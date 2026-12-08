// Lists UI literals in the page sources that have no English translation.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const { english } = require(path.join(root, 'src', 'devdesk', 'i18n.cjs'));
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src/devdesk/renderer', 'src/browser'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(file => /\.(jsx?|cjs)$/.test(file));
const literal = String.raw`'((?:[^'\\]|\\.)*)'`;
const patterns = [
  new RegExp(String.raw`\bt\(\s*${literal}`, 'g'),
  // feedback() and message() route through translateMessage, so they need no entry.
  new RegExp(String.raw`throw new Error\(\s*${literal}`, 'g'),
];
const missing = new Set();
for (const file of files) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const key = match[1].replace(/\\'/g, "'").replace(/\\n/g, '\n');
      if (!(key in english)) missing.add(`${file}: ${key}`);
    }
  }
}
if (missing.size) {
  console.error(`UI strings without an English translation (${missing.size}):\n${[...missing].join('\n')}`);
  process.exit(1);
}
console.log(`English translations cover every UI string literal in ${files.length} page files.`);
