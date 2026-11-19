'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { english, LOCALES, STORAGE_KEY, normalizeLocale, interpolate, translate, translateMessage, createTranslator } = require('../src/i18n.cjs');
const { macMenuTemplate } = require('../src/app-platform.cjs');

test('offline locales default to Simplified Chinese and reject unknown preferences', () => {
  assert.deepEqual(LOCALES, ['zh-CN', 'en']);
  assert.ok(Object.isFrozen(LOCALES));
  assert.equal(STORAGE_KEY, 'devdesk-locale');
  for (const value of [undefined, null, '', 'fr', '../en', {}, ['en']]) assert.equal(normalizeLocale(value), 'zh-CN');
  assert.equal(normalizeLocale('en'), 'en');
  assert.equal(translate('zh-CN', '搜索工具'), '搜索工具');
  assert.equal(translate('en', '搜索工具'), 'Search tools');
});
test('translation only interpolates explicit slots, never evaluates or recursively rewrites values', () => {
  const unsafe = '中文<script>alert(1)</script> $& ${process.exit()} {other}';
  assert.equal(interpolate('A {value} B {missing}', { value: unsafe }), `A ${unsafe} B {missing}`);
  assert.equal(interpolate('{toString} {constructor}', {}), '{toString} {constructor}');
  const node = { type: 'span', props: {} };
  assert.equal(translate('en', node), node);
  for (const value of [undefined, null, 1]) assert.equal(translate('en', value), value);
  assert.equal(translate('en', '自定义用户文本'), '自定义用户文本');
});
test('stored notices can switch languages while paths and filenames remain unchanged', () => {
  const file = 'D:/中文/复制/{name}/a.txt';
  const zh = `文件已存在，是否覆盖？\n${file}`;
  const en = `The file already exists. Overwrite it?\n${file}`;
  assert.equal(translateMessage('en', zh), en);
  assert.equal(translateMessage('zh-CN', en), zh);
  const trickyPath = 'D:/中文/截图 窗口恢复失败：未知错误.png';
  assert.equal(translateMessage('en', `已保存：${trickyPath}`), `Saved: ${trickyPath}`);
  assert.equal(translateMessage('zh-CN', `Saved: ${trickyPath}`), `已保存：${trickyPath}`);
  assert.equal(translateMessage('en', '已复制到剪贴板'), 'Copied to clipboard');
  assert.equal(translateMessage('zh-CN', 'Copied to clipboard'), '已复制到剪贴板');
  const error = "Error invoking remote method 'app:set-locale': Error: 语言不受支持";
  assert.equal(translateMessage('en', error), 'Unsupported language');
  assert.equal(translateMessage('en', '保存未完成，已取消关闭：语言不受支持'), 'Closing canceled because saving did not finish: Unsupported language');
});
test('unknown and adversarial diagnostics remain bounded and unmodified', () => {
  const input = '未知'.repeat(100000);
  const started = performance.now();
  assert.equal(translateMessage('en', input), input);
  for (let i = 0; i < 100; i++) assert.equal(translateMessage('en', '未识别：' + 'a'.repeat(1000)), '未识别：' + 'a'.repeat(1000));
  assert.ok(performance.now() - started < 2000);
});
test('every bundled dictionary preserves placeholders and has consistent duplicate keys', () => {
  const seen = new Map();
  const slots = text => [...new Set([...text.matchAll(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g)].map(match => match[1]))].sort();
  for (const name of fs.readdirSync(path.join(__dirname, '../src/locales')).filter(name => name.endsWith('.cjs'))) {
    const dictionary = require('../src/locales/' + name);
    for (const [key, value] of Object.entries(dictionary)) {
      assert.equal(typeof value, 'string', `${name}: ${key}`);
      assert.ok(value.trim(), `${name}: empty translation ${key}`);
      assert.deepEqual(slots(key), slots(value), `${name}: placeholder mismatch: ${key}`);
      if (seen.has(key)) assert.equal(value, seen.get(key), `Conflicting translation for ${key}`);
      seen.set(key, value);
    }
  }
  assert.equal(Object.keys(english).length, seen.size);
  assert.ok(seen.size > 350);
});
test('native menu localization retains OS roles and guarded quit action', () => {
  let quits = 0;
  const menu = macMenuTemplate({ quit() { quits++; } }, createTranslator('en').t);
  assert.equal(menu[1].label, 'Edit');
  const items = menu.flatMap(entry => entry.submenu);
  assert.equal(items.find(item => item.role === 'copy').label, 'Copy');
  items.find(item => item.accelerator === 'Command+Q').click();
  assert.equal(quits, 1);
  assert.ok(items.some(item => item.role === 'close'));
});
test('packaging includes local dictionaries and screen picker bundle with no network dependency', () => {
  const pkg = require('../package.json');
  assert.ok(pkg.build.files.includes('src/i18n.cjs'));
  assert.ok(pkg.build.files.includes('src/locales/**/*'));
  for (const dependency of ['i18next', 'react-i18next']) assert.equal(pkg.dependencies[dependency], undefined);
  const source = fs.readFileSync(path.join(__dirname, '../src/i18n.cjs'), 'utf8');
  assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|innerHTML|\beval\s*\(/);
});
