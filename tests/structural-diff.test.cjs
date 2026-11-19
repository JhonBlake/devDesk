'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { structuralDiff, LIMITS } = require('../src/structural-diff.cjs');
const diff = (left, right, leftFormat = 'json', rightFormat = leftFormat) => structuralDiff({ left, right, leftFormat, rightFormat });
const equal = (left, right, leftFormat = 'json', rightFormat = leftFormat) => {
  const result = diff(left, right, leftFormat, rightFormat);
  assert.deepEqual(result.changes, []);
  assert.deepEqual(result.counts, { added: 0, removed: 0, changed: 0, total: 0, complete: true });
  assert.equal(result.truncated, false);
  assert.match(result.output, /无差异/);
  return result;
};
const reject = (left, format, code) => assert.throws(() => diff(left, 'null', format, 'json'), error =>
  code instanceof RegExp ? code.test(error.code) : error.code === code);

test('Properties EOF lone backslash creates an empty record only without newline', () => {
  const result = diff('\\', '{}', 'properties', 'json');
  assert.equal(result.counts.removed, 1);
  assert.equal(result.changes[0].path, '/');
  assert.equal(result.changes[0].before.text, '""');
  equal('\\', '{"":""}', 'properties', 'json');
  equal('\\\n', '{}', 'properties', 'json');
  equal('\\\r\n', '{}', 'properties', 'json');
  equal('\\\n\\', '{"":""}', 'properties', 'json');
});

// Tests invoke only this standalone module, never core.cjs or the Electron GUI.
test('object key order is ignored recursively, with an explicit no-difference report', () => {
  equal('{"z":1,"a":{"乙":null,"甲":true},"xs":[1,2]}', '{"xs":[1,2],"a":{"甲":true,"乙":null},"z":1}');
});

test('JSON adjacent large integers, negative integers, fractions and exponents stay exact', () => {
  for (const [before, after] of [
    ['9007199254740992', '9007199254740993'],
    ['-9007199254740992', '-9007199254740993'],
    ['18446744073709551616', '18446744073709551617'],
    ['0.123456789012345678901', '0.123456789012345678902'],
    ['9007199254740992.0', '9007199254740993.0'],
    ['9007199254740992e2', '9007199254740993e2'],
    ['1e100000000000000000000', '1e100000000000000000001']
  ]) {
    const result = diff(before, after);
    assert.equal(result.counts.changed, 1);
    assert.equal(result.changes[0].before.type, 'number');
    assert.equal(result.changes[0].before.text, before);
    assert.equal(result.changes[0].after.text, after);
    assert.equal(result.changes[0].path, '');
    assert.doesNotThrow(() => JSON.stringify(result)); // IPC-safe; no native BigInt leaks
  }
});

test('numeric equivalence ignores spelling without rounding or exponent expansion', () => {
  for (const [a, b] of [['1', '1.000e0'], ['100', '1e2'], ['0.010', '1e-2'], ['-0', '0.000e99999999999999999'],
    ['9007199254740993', '90071992547409930e-1'], ['1e999999999999999999', '10e999999999999999998']]) equal(a, b);
  const integer = '9'.repeat(1000);
  equal(integer, integer + '.0');
  assert.equal(diff(integer, integer.slice(0, -1) + '8').counts.changed, 1);
});

test('JSON strings are decoded but never confused with numbers, booleans or null', () => {
  for (const [a, b, beforeType, afterType] of [
    ['null', '"null"', 'null', 'string'], ['null', '{}', 'null', 'object'],
    ['{}', '[]', 'object', 'array'], ['false', '0', 'boolean', 'number'],
    ['"1"', '1', 'string', 'number'], ['[]', 'null', 'array', 'null']
  ]) {
    const change = diff(a, b).changes[0];
    assert.equal(change.before.type, beforeType);
    assert.equal(change.after.type, afterType);
    assert.equal(change.kind, 'changed');
  }
  equal('"\\u4e2d\\u6587\\n\\\"\\\\"', JSON.stringify('中文\n"\\'));
});

test('added and removed null retain presence and types; absent sides are omitted', () => {
  const result = diff('{"gone":null}', '{"new":null}');
  assert.deepEqual(result.changes.map(c => [c.path, c.kind]), [['/gone', 'removed'], ['/new', 'added']]);
  assert.equal(result.changes[0].before.text, 'null');
  assert.equal(Object.hasOwn(result.changes[0], 'after'), false);
  assert.equal(Object.hasOwn(result.changes[1], 'before'), false);
  assert.deepEqual(result.counts, { added: 1, removed: 1, changed: 0, total: 2, complete: true });
});

test('RFC 6901 escaping distinguishes dots, slashes, tildes, empty keys and nesting', () => {
  const input = { 'a.b': 1, a: { b: 1 }, 'a/b': 1, 'a~b': 1, '~1': 1, '': 1, '换行\n键': 1 };
  const result = diff(JSON.stringify(input), JSON.stringify({ ...input, 'a.b': 2, a: { b: 2 }, 'a/b': 2, 'a~b': 2, '~1': 2, '': 2, '换行\n键': 2 }));
  assert.deepEqual(result.changes.map(c => c.path), ['/a.b', '/a/b', '/a~1b', '/a~0b', '/~01', '/', '/换行\n键']);
  assert.match(result.output, /换行\\n键/); // Paths are quoted in exports, not injected lines.
  const key = '中文/𠮷~';
  assert.equal(diff(JSON.stringify({ [key]: 1 }), '{}').changes[0].path, '/中文~1𠮷~0');
});

test('arrays compare by index, including nested changes, append, removal and reorder', () => {
  assert.deepEqual(diff('[1,2]', '[2,1,3]').changes.map(c => [c.path, c.kind]), [['/0', 'changed'], ['/1', 'changed'], ['/2', 'added']]);
  assert.deepEqual(diff('[{"x":1},null]', '[{"x":2}]').changes.map(c => [c.path, c.kind]), [['/0/x', 'changed'], ['/1', 'removed']]);
  assert.equal(diff('[]', '[{"x":[1,2]}]').changes[0].after.text, '{"x":[1,2]}');
  assert.equal(diff('[]', '[1]').arrayMode, 'index');
  assert.match(diff('[]', '[1]').output, /数组按索引/);
});

test('prototype-like keys remain input data and expose no inherited values', () => {
  equal('{"__proto__":{"polluted":1},"constructor":2,"toString":3}', '{"toString":3,"constructor":2,"__proto__":{"polluted":1}}');
  const result = diff('{}', '{"__proto__":{"polluted":1}}');
  assert.deepEqual(result.changes.map(c => c.path), ['/__proto__']);
  assert.equal(result.changes[0].after.text, '{"polluted":1}');
  assert.equal({}.polluted, undefined);
  equal('__proto__=safe\nconstructor=literal', '{"__proto__":"safe","constructor":"literal"}', 'properties', 'json');
});

test('JSON malformed syntax and duplicate decoded keys error rather than overwrite', () => {
  for (const source of ['', ' ', '01', '+1', '.1', '1.', 'NaN', 'Infinity', '[1,]', '{"a":1,}', '{a:1}',
    'true false', '"bad\nline"', '"\\x41"', '"\\u123"', '"unterminated', '[}', '{"a" 1}']) reject(source, 'json', 'JSON_SYNTAX');
  reject('{"a":1,"\\u0061":2}', 'json', 'DUPLICATE_KEY');
});

test('YAML numbers use exact custom resolvers for ints, decimals, exponents, hex and octal', () => {
  equal('a: 9007199254740993\nb: 0x20000000000001\nc: 0o400000000000000001\nd: +001\ne: .50\nf: 1.\ng: 9.007199254740993e15',
    '{"a":9007199254740993,"b":9007199254740993,"c":9007199254740993,"d":1,"e":0.5,"f":1,"g":9007199254740993}', 'yaml', 'json');
  const result = diff('a: 9007199254740992.0', 'a: 9007199254740993.0', 'yaml');
  assert.equal(result.counts.changed, 1);
  assert.equal(result.changes[0].after.text, '9007199254740993.0');
  equal('1e99999999999999999', '10e99999999999999998', 'yaml');
  equal('!!int 9007199254740993', '9007199254740993', 'yaml', 'json');
  equal('!!float 9007199254740993.0', '9007199254740993', 'yaml', 'json');
});

test('YAML Core types, comments, quoted scalar escapes and block scalar text work', () => {
  equal('%YAML 1.2\n---\nname: 中文\nenabled: true\nnone: null\nyesWord: yes\ntext: |\n  第一行\n  第二行\n',
    JSON.stringify({ name: '中文', enabled: true, none: null, yesWord: 'yes', text: '第一行\n第二行\n' }), 'yaml', 'json');
  equal('# comment\na: "\\u4e2d"\nb: !!str 1\nc: ! 2', '{"c":"2","b":"1","a":"中"}', 'yaml', 'json');
  equal('', 'null', 'yaml', 'json');
  equal('a: |\n  !custom %YAML 1.1 *alias [[[[\nb: "!custom"\nc: "%TAG bad"',
    JSON.stringify({ a: '!custom %YAML 1.1 *alias [[[[\n', b: '!custom', c: '%TAG bad' }), 'yaml', 'json');
});

test('YAML aliases are resolved without coercion and anchor rebinding follows source order', () => {
  equal('a: &x {n: 9007199254740993}\nb: *x', '{"a":{"n":9007199254740993},"b":{"n":9007199254740993}}', 'yaml', 'json');
  equal('a: &x one\nb: *x\nc: &x two\nd: *x', '{"a":"one","b":"one","c":"two","d":"two"}', 'yaml', 'json');
});

test('YAML duplicate keys, including escapes and block strings, are errors', () => {
  reject('a: 1\na: 2', 'yaml', 'DUPLICATE_KEY');
  reject('a: 1\n"\\u0061": 2', 'yaml', 'DUPLICATE_KEY');
  reject('{"__proto__": 1, "__proto__": 2}', 'yaml', 'DUPLICATE_KEY');
  reject('? |\n  a\n: 1\n"a\\n": 2', 'yaml', 'DUPLICATE_KEY');
});

test('YAML complex, non-string and alias keys are explicitly rejected', () => {
  for (const source of ['? [a, b]\n: x', '? {a: b}\n: x', '1: x', 'true: x', 'null: x', 'a: &x name\n*x : y']) {
    reject(source, 'yaml', 'YAML_KEY');
  }
  equal('"1": one\n"true": yes', '{"1":"one","true":"yes"}', 'yaml', 'json');
});

test('YAML cycles, unresolved aliases and forward aliases fail safely', () => {
  reject('&a [*a]', 'yaml', 'YAML_CYCLE');
  reject('a: &a {b: *a}', 'yaml', 'YAML_CYCLE');
  reject('a: *missing', 'yaml', 'YAML_ALIAS');
  reject('a: *later\nb: &later ok', 'yaml', 'YAML_ALIAS');
});

test('YAML alias count AND recursive expansion count have enforced limits', () => {
  reject(`a: &a x\nb: [${Array(LIMITS.aliases + 1).fill('*a').join(',')}]`, 'yaml', 'ALIAS_LIMIT');
  reject('a: &a [1,2]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: [*b,*b,*b,*b,*b,*b,*b,*b,*b,*b]', 'yaml', 'ALIAS_LIMIT');
  equal(`a: &a x\nb: [${Array(LIMITS.aliases).fill('*a').join(',')}]`, JSON.stringify({ a: 'x', b: Array(LIMITS.aliases).fill('x') }), 'yaml', 'json');
});

test('YAML custom tags, non-JSON tags, non-finite numbers and unresolved explicit tags error', () => {
  for (const source of ['!custom abc', '!!binary SGVsbG8=', '!!timestamp 2020-01-01', '!!set {a: null}', '!!omap [{a: 1}]', '!<tag:example.com,2026:secret> x']) {
    reject(source, 'yaml', 'YAML_TAG');
  }
  for (const source of ['.inf', '-.Inf', '.nan', '!!int invalid', '!!float invalid']) reject(source, 'yaml', 'YAML_SYNTAX');
  equal('".inf"', '".inf"', 'yaml', 'json');
});

test('YAML rejects alternate versions, TAG directives, multiple documents and parse warnings', () => {
  reject('%YAML 1.1\n---\na: yes', 'yaml', 'YAML_DIRECTIVE');
  reject('%TAG !e! tag:example.com,2026:\n---\na: b', 'yaml', 'YAML_DIRECTIVE');
  reject('a: 1\n---\na: 2', 'yaml', 'YAML_DOCUMENTS');
  reject('[1,2', 'yaml', 'YAML_SYNTAX');
  reject('a: *x:', 'yaml', 'YAML_SYNTAX');
});

test('YAML merge-looking keys are ordinary literal keys, with an explicit warning', () => {
  const result = equal('base: &b {a: 1}\nobj: {<<: *b, b: 2}', '{"base":{"a":1},"obj":{"<<":{"a":1},"b":2}}', 'yaml', 'json');
  assert.ok(result.warnings.some(w => /不执行合并/.test(w)));
});

test('Properties values are strings; numeric, boolean and null type differences are visible', () => {
  const result = diff('a=1\nb=true\nc=null', '{"a":1,"b":true,"c":null}', 'properties', 'json');
  assert.equal(result.counts.changed, 3);
  assert.deepEqual(result.changes.map(c => [c.before.type, c.after.type]), [['string', 'number'], ['string', 'boolean'], ['string', 'null']]);
  assert.ok(result.warnings.some(w => /字符串/.test(w)));
  assert.match(result.output, /before \(string\): "1"/);
  assert.match(result.output, /after \(number\): 1/);
  equal('a=1\nb=true\nc=null', '{"a":"1","b":"true","c":"null"}', 'properties', 'json');
});

test('Properties comments, separators, escaped keys, whitespace and literal dots follow Java', () => {
  const source = '  # ignore\r\n\t! ignore too\ra.b = value  \na\\ b:space\na\\=b=equals\na\\:b:colon\n\\#key=hash\nempty\n=empty key\nwhite\t:\tvalue\ninline=x # not comment';
  equal(source, JSON.stringify({ 'a.b': 'value  ', 'a b': 'space', 'a=b': 'equals', 'a:b': 'colon', '#key': 'hash', empty: '', '': 'empty key', white: 'value', inline: 'x # not comment' }), 'properties', 'json');
  assert.deepEqual(diff('a.b=old', 'a.b=new', 'properties').changes.map(c => c.path), ['/a.b']);
  assert.equal(diff('a.b=1', '{"a":{"b":"1"}}', 'properties', 'json').counts.total, 2);
});

test('Properties Unicode and Java escape rules preserve non-ASCII and surrogate pairs', () => {
  equal(String.raw`\u4e2d\u6587=\u4f60\u597d\uD842\uDFB7
escapes=\t\r\n\f\\\b\z\ value
path\/key\~=ok`, JSON.stringify({ '中文': '你好𠮷', escapes: '\t\r\n\f\\bz value', 'path/key~': 'ok' }), 'properties', 'json');
  equal('键=中文\nnonbreaking=\u00a0value', '{"键":"中文","nonbreaking":" value"}', 'properties', 'json');
  for (const source of [String.raw`a=\u123`, String.raw`a=\uZZZZ`, String.raw`a=\uu1234`]) reject(source, 'properties', 'PROPERTIES_ESCAPE');
});

test('Properties continuation removes one odd slash, trims next-line leading space and keeps comments as data', () => {
  equal('a=hello\\\r\n  world\\\n\t!not a comment\nb=one\\\\\nc=three\\\\\\\n next\nd=tail\\',
    JSON.stringify({ a: 'helloworld!not a comment', b: 'one\\', c: 'three\\next', d: 'tail' }), 'properties', 'json');
  equal('a=first\\\n\nsecond=value', '{"a":"first","second":"value"}', 'properties', 'json');
  equal('long\\\n  key=va\\\n lue', '{"longkey":"value"}', 'properties', 'json');
});

test('Properties empty continuation prefixes still recognize comments and blank lines', () => {
  equal('\\\n # ignored\\\n a=one\n\\\n ! ignored\n b=two', '{"a":"one","b":"two"}', 'properties', 'json');
  equal('\\\n\n a=one', '{"a":"one"}', 'properties', 'json');
  equal('key=\\\n #literal', '{"key":"#literal"}', 'properties', 'json');
});

test('Properties repeated decoded keys use last value with a non-silent warning', () => {
  const result = equal('a=first\n\\u0061=last', '{"a":"last"}', 'properties', 'json');
  assert.ok(result.warnings.some(w => /覆盖 1 次/.test(w)));
  equal('', '{}', 'properties', 'json');
  equal(' \t# comment\n!other', '{}', 'properties', 'json');
});

test('input type, format and per-side UTF-8 byte caps are enforced', () => {
  assert.throws(() => structuralDiff(null), { code: 'INPUT' });
  assert.throws(() => structuralDiff({ left: {}, right: '', leftFormat: 'json', rightFormat: 'json' }), { code: 'INPUT' });
  assert.throws(() => structuralDiff({ left: '{}', right: '{}', leftFormat: 'xml', rightFormat: 'json' }), { code: 'FORMAT' });
  reject(' '.repeat(LIMITS.inputBytes + 1), 'json', 'INPUT_LIMIT');
  reject('中'.repeat(Math.floor(LIMITS.inputBytes / 3) + 1), 'yaml', 'INPUT_LIMIT');
  assert.throws(() => diff('null', ' '.repeat(LIMITS.inputBytes + 1)), { code: 'INPUT_LIMIT' });
  const atLimit = '"' + 'a'.repeat(LIMITS.inputBytes - 2) + '"';
  equal(atLimit, atLimit);
});

test('JSON and YAML depths are bounded before recursive expansion or composition', () => {
  const nested = n => '['.repeat(n) + '0' + ']'.repeat(n);
  equal(nested(LIMITS.depth), nested(LIMITS.depth));
  equal(nested(LIMITS.depth), nested(LIMITS.depth), 'yaml');
  reject(nested(LIMITS.depth + 1), 'json', 'DEPTH_LIMIT');
  reject(nested(LIMITS.depth + 1), 'yaml', 'DEPTH_LIMIT');
  reject(nested(10000), 'yaml', 'DEPTH_LIMIT');
  const block = Array.from({ length: LIMITS.depth + 2 }, (_, i) => '  '.repeat(i) + 'a:').join('\n');
  reject(block, 'yaml', 'DEPTH_LIMIT');
  equal(JSON.stringify(nested(1000)), JSON.stringify(nested(1000)), 'yaml');
});

test('node limits cover JSON arrays, YAML nodes and Properties entries including overwritten ones', () => {
  const array = '[' + Array(LIMITS.nodes).fill('0').join(',') + ']';
  reject(array, 'json', 'NODE_LIMIT');
  reject(array, 'yaml', 'NODE_LIMIT');
  reject('a=1\n'.repeat(LIMITS.nodes / 2), 'properties', 'NODE_LIMIT');
});

test('YAML expanded nodes cannot evade the node limit using a few large aliases', () => {
  reject('a: &a [' + Array(30000).fill('0').join(',') + ']\nb: [*a,*a,*a]', 'yaml', 'NODE_LIMIT');
});

test('large flat YAML objects are checked without quadratic duplicate comparisons', () => {
  const count = 5000;
  const source = Array.from({ length: count }, (_, i) => `k${i}: ${i}`).join('\n');
  const json = '{' + Array.from({ length: count }, (_, i) => `"k${i}":${i}`).reverse().join(',') + '}';
  equal(source, json, 'yaml', 'json');
});

test('long numeric lexemes and huge pointer paths have explicit safety errors', () => {
  reject('1'.repeat(LIMITS.numberChars + 1), 'json', 'NUMBER_LIMIT');
  reject('1'.repeat(LIMITS.numberChars + 1), 'yaml', 'YAML_SYNTAX');
  const key = 'a'.repeat(LIMITS.pathBytes);
  assert.throws(() => diff(JSON.stringify({ [key]: 1 }), '{}'), { code: 'PATH_LIMIT' });
  assert.equal(diff('{}', JSON.stringify({ [key.slice(1)]: 1 })).changes[0].path.length, LIMITS.pathBytes);
});

test('changes cap is exact and partial counts and exports explicitly say truncated', () => {
  const atLimit = diff('[]', JSON.stringify(Array(LIMITS.changes).fill(1)));
  assert.equal(atLimit.changes.length, LIMITS.changes);
  assert.equal(atLimit.counts.complete, true);
  assert.equal(atLimit.truncated, false);
  const result = diff('[]', JSON.stringify(Array(LIMITS.changes + 1).fill(1)));
  assert.equal(result.changes.length, LIMITS.changes);
  assert.equal(result.counts.added, LIMITS.changes);
  assert.equal(result.counts.complete, false);
  assert.equal(result.changesTruncated, true);
  assert.equal(result.truncated, true);
  assert.match(result.output, /至少/);
  assert.match(result.output, /变化已截断/);
  assert.ok(result.warnings.some(w => /并非全部差异/.test(w)));
});

test('preview text is bounded but exported values remain full unless explicitly truncated', () => {
  const value = '汉字𠮷'.repeat(500) + 'unique-ending';
  const result = diff('null', JSON.stringify(value));
  assert.equal(result.previewTruncated, true);
  assert.equal(result.changes[0].after.truncated, true);
  assert.ok(Buffer.byteLength(result.changes[0].after.text) <= LIMITS.previewBytes);
  assert.equal(result.outputTruncated, false);
  assert.equal(result.truncated, false);
  assert.ok(result.output.includes('unique-ending'));
  const reportValue = result.output.match(/after \(string\): (.+)\n/)[1];
  assert.equal(JSON.parse(reportValue), value); // Including pairs crossing serializer chunks.
});

test('export truncation is bounded in UTF-8 and never silently represented as complete', () => {
  const value = '\u0000'.repeat(750000); // Escaping grows beyond 4 MiB while input stays below 5 MiB.
  const result = diff('null', JSON.stringify(value));
  assert.equal(result.counts.complete, true);
  assert.equal(result.outputTruncated, true);
  assert.equal(result.truncated, true);
  assert.ok(Buffer.byteLength(result.output) <= LIMITS.outputBytes);
  assert.match(result.output, /output 已截断/);
  assert.ok(result.warnings.some(w => /不是完整报告/.test(w)));
});

test('result text never serializes prototypes or fields absent from the input', () => {
  const result = diff('{}', '{"toString":"user text"}');
  assert.equal(result.changes[0].after.text, '"user text"');
  assert.doesNotMatch(result.output, /native code|process\.env|function toString/);
  assert.equal(Object.keys(result.changes[0]).join(','), 'path,kind,after');
});

// Compile and server-render in memory: validates JSX/interface/DOM bounds without
// launching a browser, writing build artifacts, or invoking any desktop APIs.
test('UI uses the shared components, exposes accessible inputs, and renders at most 100 changes', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const Module = require('node:module');
  const { transformSync } = require('esbuild');
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const toolPath = path.resolve(__dirname, '../src/renderer/tools/StructuredDiffTool.jsx');
  const sharedPath = path.resolve(__dirname, '../src/renderer/tools/DevTools.jsx');
  const compile = (filename, overrides = {}) => {
    const instance = new Module(filename, module);
    instance.filename = filename;
    instance.paths = Module._nodeModulePaths(path.dirname(filename));
    const originalRequire = instance.require.bind(instance);
    instance.require = name => Object.hasOwn(overrides, name) ? overrides[name] : originalRequire(name);
    instance._compile(transformSync(fs.readFileSync(filename, 'utf8'), { loader: 'jsx', format: 'cjs' }).code, filename);
    return instance.exports;
  };
  // Compile real JSX dependencies with one shared locale context for SSR.
  const i18n = compile(path.resolve(__dirname, '../src/renderer/i18n.jsx'));
  const editor = compile(path.resolve(__dirname, '../src/renderer/components/CodeArea.jsx'), { '../i18n.jsx': i18n });
  const shared = compile(sharedPath, { '../components/CodeArea.jsx': editor, '../i18n.jsx': i18n });
  let result = diff('[]', JSON.stringify(Array.from({ length: 1001 }, (_, i) => `<img src=x onerror=bad()>${i}`)));
  const Tool = compile(toolPath, { '../i18n.jsx': i18n, './DevTools': { ...shared, useRun: () => ({ result, busy: false, error: '', run() {}, clear() {} }) } }).default;
  assert.equal(typeof Tool, 'function');
  let markup = renderToStaticMarkup(React.createElement(Tool));
  assert.equal((markup.match(/<article /g) || []).length, 100);
  assert.match(markup, /下一页差异/);
  assert.match(markup, /每页最多 100 条/);
  assert.match(markup, /变化已截断/);
  assert.match(markup, /数组按索引比较/);
  assert.doesNotMatch(markup, /<img/);
  assert.match(markup, /&lt;img/);
  assert.match(markup, /data-run/);
  for (const label of ['左侧原始文本', '右侧原始文本', '左侧格式', '右侧格式', '筛选变化类型', '按路径过滤']) assert.ok(markup.includes(`aria-label="${label}"`));
  result = diff('a=1', '{"a":1}', 'properties', 'json');
  markup = renderToStaticMarkup(React.createElement(Tool));
  assert.match(markup, /类型变化：字符串 → 数字/);
  result = equal('{}', '{}');
  markup = renderToStaticMarkup(React.createElement(Tool));
  assert.match(markup, /无差异/);
  const source = fs.readFileSync(toolPath, 'utf8');
  assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|dangerouslySetInnerHTML/);
  assert.match(source, /op\.run\('structuralDiff'/);
  assert.match(source, /op\.clear\(\); setInputError\(''\); setPage\(0\); setter\(value\)/);

  // Exercise the JSX callbacks with an in-memory hook harness, not a GUI.
  const states = [], calls = [];
  let cursor = 0, clears = 0;
  const hooks = { ...React,
    useState(initial) {
      const index = cursor++;
      if (!(index in states)) states[index] = initial;
      return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
    },
    useEffect() {},
    useMemo(create) { return create(); }
  };
  const operation = {
    result: diff('{}', '{"old":1}'), busy: true, error: '',
    clear() { clears++; this.result = null; this.error = ''; this.busy = false; },
    run(action, payload) { calls.push({ action, payload }); }
  };
  const InteractiveTool = compile(toolPath, { react: hooks, '../i18n.jsx': { useI18n: () => require('../src/i18n.cjs').createTranslator('zh-CN') }, './DevTools': { ...shared, useRun: () => operation } }).default;
  const tree = () => { cursor = 0; return InteractiveTool({}); };
  const flatten = node => Array.isArray(node) ? node.flatMap(flatten) : node && typeof node === 'object' ? [node, ...flatten(node.props?.children)] : [];
  const control = label => {
    const found = flatten(tree()).find(node => node.props?.['aria-label'] === label);
    assert.ok(found, `Missing control: ${label}`);
    return found.props;
  };
  const inputs = [['左侧原始文本', ' a=1 \n'], ['右侧原始文本', 'a: 1\n'], ['左侧格式', 'properties'], ['右侧格式', 'yaml']];
  for (const [label, value] of inputs) {
    operation.result = result;
    const previous = clears;
    control(label).onChange(value);
    assert.equal(clears, previous + 1);
    assert.equal(operation.result, null);
  }
  control('比较结构化内容').onClick();
  assert.deepEqual(calls, [{ action: 'structuralDiff', payload: { left: ' a=1 \n', right: 'a: 1\n', leftFormat: 'properties', rightFormat: 'yaml' } }]);
  operation.result = diff('[]', JSON.stringify(Array(150).fill(1)));
  assert.equal(flatten(tree()).filter(node => node.type === 'article').length, 100);
  control('下一页差异').onClick();
  assert.equal(flatten(tree()).filter(node => node.type === 'article').length, 50);
  control('筛选变化类型').onChange('removed');
  assert.equal(flatten(tree()).filter(node => node.type === 'article').length, 0);
  control('筛选变化类型').onChange('all');
  control('按路径过滤').onChange('/149');
  assert.equal(flatten(tree()).filter(node => node.type === 'article').length, 1);
  control('左侧原始文本').onChange('中'.repeat(Math.floor(LIMITS.inputBytes / 3) + 1));
  control('比较结构化内容').onClick();
  assert.equal(calls.length, 1);
  assert.match(flatten(tree()).find(node => node.type === shared.ErrorMessage).props.error, /5 MiB/);
});
