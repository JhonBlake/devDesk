'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { textBatch } = require('../src/text-tools.cjs');
const run = (text, options = {}) => textBatch({ text, ...options });
const reject = (text, options = {}, pattern = /[\u3400-\u9fff]/) => assert.throws(() => run(text, options), pattern);

test('stable dedupe keeps first spelling, Unicode and optional case matching', () => {
  const input = 'Beta\r\n中文\r\nbeta\r\n中文\r\nALPHA\r\nalpha';
  assert.equal(run(input).output, 'Beta\n中文\nbeta\nALPHA\nalpha');
  const result = run(input, { ignoreCase: true });
  assert.equal(result.output, 'Beta\n中文\nALPHA');
  assert.equal(result.originalLines, 6);
  assert.equal(result.resultLines, 3);
  assert.equal(result.duplicatesRemoved, 3);
});

test('ignoreCase deliberately does not normalize Unicode or perform full case folding', () => {
  const result = run('É\né\ne\u0301\nSS\nß\nİ\ni', { ignoreCase: true });
  assert.equal(result.output, 'É\ne\u0301\nSS\nß\nİ\ni');
  assert.match(result.warnings.join(' '), /不做.*归一化/);
});

test('empty input, CRLF, CR, trailing blank rows and whitespace-only rows have explicit statistics', () => {
  const empty = run('', { mode: 'clean' });
  assert.equal(empty.originalLines, 0);
  assert.equal(empty.resultLines, 0);
  assert.equal(empty.resultItems, 0);
  const untouched = run(' a \r\n\r\nb\r \r\n', { mode: 'clean' });
  assert.equal(untouched.output, ' a \n\nb\n \n');
  assert.equal(untouched.originalLines, 5);
  assert.equal(untouched.resultLines, 5);
  const result = run(' a \r\n\r\nb\r \r\n', { mode: 'clean', trim: true, removeEmpty: true });
  assert.equal(result.output, 'a\nb');
  assert.equal(result.removedEmpty, 3);
  assert.equal(result.resultItems, 2);
  assert.equal(run('\n', { mode: 'clean' }).resultLines, 2);
});

test('trim and removal of blank items are independent and run before dedupe', () => {
  assert.equal(run(' x \nx\n \n', { trim: true }).output, 'x\n');
  assert.equal(run(' x \n\t\nx', { removeEmpty: true }).output, ' x \nx');
  assert.equal(run(' x \nx\n', { trim: true, removeEmpty: true }).output, 'x');
  const result = run(' \n', { mode: 'clean', trim: true });
  assert.equal(result.resultItems, 2);
  assert.equal(result.output, '\n');
});

test('lexical ordering is deterministic UTF-16 ordering with ascending and descending choices', () => {
  assert.equal(run('中\nb\nA\na\n', { mode: 'sort' }).output, '\nA\na\nb\n中');
  assert.equal(run('中\nb\nA\na\n', { mode: 'sort', direction: 'desc' }).output, '中\nb\na\nA\n');
});

test('numeric sorting is exact for safe and unsafe integers without changing spelling', () => {
  const input = '9007199254740993\n9007199254740991\n9007199254740992\n-9007199254740993\n-9007199254740992';
  assert.equal(run(input, { mode: 'sort', sortType: 'number' }).output, '-9007199254740993\n-9007199254740992\n9007199254740991\n9007199254740992\n9007199254740993');
  const result = run('9007199254740991.2\n9007199254740991.1', { mode: 'sort', sortType: 'number' });
  assert.equal(result.output, '9007199254740991.1\n9007199254740991.2');
  assert.match(result.warnings.join(' '), /不会转为浮点数/);
});

test('decimal/exponent ordering handles negative, underflow, huge exponent and equal values stably', () => {
  const input = '1.20\n1.2\n12e-1\n+.5\n-.5\n-2\n-0\n0\n1e-999999\n1e999999\n1.21\n1.2001';
  const output = run(input, { mode: 'sort', sortType: 'number' }).output;
  assert.equal(output, '-2\n-.5\n-0\n0\n1e-999999\n+.5\n1.20\n1.2\n12e-1\n1.2001\n1.21\n1e999999');
  assert.equal(run('1.0\n1\n2\n-2\n-1', { mode: 'sort', sortType: 'number', direction: 'desc' }).output, '2\n1.0\n1\n-1\n-2');
});

test('strict numbers reject blank items, expressions, infinite text, non-decimal and oversized exponents', () => {
  for (const input of ['1\n', ' 1', 'NaN', 'Infinity', '0x10', '1_000', '1,2', '1+2', '1;process.exit()', '.', '+', '１', '1e1000000']) reject(input, { mode: 'sort', sortType: 'number' }, /十进制/);
  assert.equal(run(' 2 \n\n1\n', { mode: 'sort', sortType: 'number', trim: true, removeEmpty: true }).output, '1\n2');
});

test('decimal comparator agrees with BigInt for a deterministic set of large integers', () => {
  const values = Array.from({ length: 160 }, (_, i) => (BigInt((i * 7919) % 161 - 80) * 9007199254740993n).toString());
  const expected = [...values].sort((a, b) => BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0).join('\n');
  assert.equal(run(values.join('\n'), { mode: 'sort', sortType: 'number' }).output, expected);
});

test('separators are literal strings, including regex punctuation and replacement dollar symbols', () => {
  const result = run('a.*b.*c', { mode: 'separator', inputSeparator: '.*', outputSeparator: '$&' });
  assert.equal(result.output, 'a$&b$&c');
  assert.equal(result.originalItems, 3);
  assert.equal(result.originalLines, 1);
  assert.equal(result.resultLines, 1);
  assert.equal(run('a[b[c', { mode: 'separator', inputSeparator: '[', outputSeparator: '' }).output, 'abc');
});

test('separator escape decoding never decodes content and supports explicit CRLF', () => {
  const result = run(String.raw`a\nb` + '\r\n' + String.raw`c\td`, { mode: 'separator', inputSeparator: '\\r\\n', outputSeparator: '\\t' });
  assert.equal(result.output, String.raw`a\nb` + '\t' + String.raw`c\td`);
  assert.equal(result.originalLines, 2);
  assert.equal(result.resultLines, 1);
  assert.equal(run('a\r\nb', { mode: 'separator', inputSeparator: '\\n', outputSeparator: '|' }).output, 'a\r|b');
  assert.equal(run('a\\b', { mode: 'separator', inputSeparator: '\\\\', outputSeparator: '|' }).output, 'a|b');
});

test('separator decoding off treats escape text literally, empty output is valid and empty input separator is not', () => {
  assert.equal(run(String.raw`a\nb\nc`, { mode: 'separator', inputSeparator: '\\n', outputSeparator: '\\t', decodeEscapes: false }).output, String.raw`a\tb\tc`);
  assert.equal(run('a,b', { mode: 'separator', inputSeparator: ',', outputSeparator: '' }).output, 'ab');
  reject('x', { mode: 'separator', inputSeparator: '' }, /不能为空/);
  reject('x', { mode: 'separator', inputSeparator: '\\q' }, /只支持/);
  reject('x', { mode: 'separator', outputSeparator: '\\' }, /只支持/);
});

test('separator trim/removal works per item and counts actual output lines separately', () => {
  const result = run('a, ,b,', { mode: 'separator', inputSeparator: ',', outputSeparator: '\\n', trim: true, removeEmpty: true });
  assert.equal(result.output, 'a\nb');
  assert.equal(result.originalItems, 4);
  assert.equal(result.resultItems, 2);
  assert.equal(result.removedEmpty, 2);
  assert.equal(result.originalLines, 1);
  assert.equal(result.resultLines, 2);
  assert.equal(run('', { mode: 'separator' }).resultItems, 0);
});

test('prefix/suffix are literal and outside quotes; none leaves contents unescaped', () => {
  const result = run('x\ny', { mode: 'quote', quote: 'none', prefix: '\\n[', suffix: ']$&' });
  assert.equal(result.output, '\\n[x]$&\n\\n[y]$&');
  assert.equal(run('x', { mode: 'quote', quote: 'double', prefix: '(', suffix: '),' }).output, '("x"),');
});

test('double quote is JSON, safely roundtrips Unicode, backslashes, control characters and hostile text', () => {
  const values = ['O\'Reilly"\\tmp', '中文𠮷', '\t\0\u2028\ud800', '</script><script>globalThis.__textToolExecuted=true</script>'];
  delete globalThis.__textToolExecuted;
  const output = run(values.join('\n'), { mode: 'quote', quote: 'double' }).output;
  assert.deepEqual(output.split('\n').map(value => JSON.parse(value)), values);
  assert.equal(globalThis.__textToolExecuted, undefined);
});

test('single quotes escape delimiters, backslashes, controls and surrogate code units without eval', () => {
  const output = run("O'Reilly\\tmp\t\0\u2028𠮷", { mode: 'quote', quote: 'single' }).output;
  assert.equal(output, String.raw`'O\'Reilly\\tmp\u0009\u0000\u2028\ud842\udfb7'`);
  assert.match(run('x', { mode: 'quote', quote: 'single' }).warnings.join(' '), /不是 SQL/);
});

test('empty lines can be intentionally quoted and counted or removed', () => {
  assert.equal(run('a\n', { mode: 'quote', quote: 'double' }).output, '"a"\n""');
  assert.equal(run('a\n', { mode: 'quote', quote: 'double', removeEmpty: true }).output, '"a"');
  assert.equal(run('', { mode: 'quote', quote: 'double' }).output, '');
});

test('camel/snake/kebab honor acronym boundaries and put digits with preceding word', () => {
  const input = 'XMLParser\nHTTPServer2URL\nuser_id\nhello-world';
  assert.equal(run(input, { mode: 'case', caseStyle: 'camel' }).output, 'xmlParser\nhttpServer2Url\nuserId\nhelloWorld');
  assert.equal(run(input, { mode: 'case', caseStyle: 'snake' }).output, 'xml_parser\nhttp_server2_url\nuser_id\nhello_world');
  assert.equal(run(input, { mode: 'case', caseStyle: 'kebab' }).output, 'xml-parser\nhttp-server2-url\nuser-id\nhello-world');
});

test('identifier conversion retains Unicode and combining marks without transliteration or normalization', () => {
  assert.equal(run('中文名称\nélèveNom\ne\u0301Value\nПользовательИмя', { mode: 'case', caseStyle: 'snake' }).output, '中文名称\nélève_nom\ne\u0301_value\nпользователь_имя');
  assert.equal(run('élève_nom\n用户_名称', { mode: 'case', caseStyle: 'camel' }).output, 'élèveNom\n用户名称');
  assert.equal(run('École\n', { mode: 'case', caseStyle: 'kebab' }).output, 'école\n');
});

test('identifier conversion refuses prose, paths, symbols or lossy separator conventions', () => {
  for (const input of ['hello world', 'a.b', 'a/b', '_private', 'trailing_', 'two__words', 'two--words', '123name', 'hi𝄞', ' SELECT * FROM t ', '$(id)']) reject(input, { mode: 'case' }, /标识符/);
  assert.equal(run(' HelloWorld \n  ', { mode: 'case', caseStyle: 'snake', trim: true, removeEmpty: true }).output, 'hello_world');
});

test('invalid modes and option types throw Chinese errors rather than silently choosing defaults', () => {
  reject('a', { mode: 'execute' });
  reject('a', { mode: 'quote', quote: 'sql' });
  reject('a', { mode: 'sort', direction: 'down' });
  reject('a', { mode: 'sort', sortType: 'auto' });
  reject('a', { mode: 'case', caseStyle: 'title' });
  reject('a', { trim: 'true' });
  reject(12);
  assert.throws(() => textBatch(null), /对象/);
});

test('size, row and expansion limits fail before returning oversized results', () => {
  reject('中'.repeat(350000), {}, /大小限制/);
  reject('\n'.repeat(100000), { mode: 'clean' }, /100000/);
  reject('x', { mode: 'quote', prefix: 'a'.repeat(1025) }, /大小限制/);
  reject('x', { mode: 'separator', outputSeparator: 'a'.repeat(1025) }, /大小限制/);
  reject('x\n'.repeat(80000), { mode: 'quote', prefix: 'a'.repeat(100) }, /4 MiB/);
  reject('x,'.repeat(80000), { mode: 'separator', inputSeparator: ',', outputSeparator: 'a'.repeat(100) }, /4 MiB/);
});

test('batch functions are repeatable and never mutate input options', () => {
  const options = Object.freeze({ text: 'a\nb\na', mode: 'dedupe' });
  assert.deepEqual(textBatch(options), textBatch(options));
  assert.equal(options.text, 'a\nb\na');
});
