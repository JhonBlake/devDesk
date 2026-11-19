const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {
  JsonEngine, byteLength, serialize, MAX_INPUT, EDIT_LIMIT, MAX_DEPTH, PAGE_SIZE,
} = require('../public/json-worker.js');

const parse = (engine, value, revision = 1) => engine.handle({ type: 'parse', text: JSON.stringify(value), revision });
const send = (engine, type, extra = {}) => engine.handle({ type, revision: engine.revision, ...extra });

test('parses primitives, BOM and statistics without returning the parsed object', async () => {
  const engine = new JsonEngine();
  const result = await parse(engine, { list: [null, true, 2, '中'], empty: {} });
  assert.deepEqual(Object.keys(result), ['meta']);
  assert.equal(result.meta.type, 'object');
  assert.equal(result.meta.count, 2);
  assert.equal(result.meta.nodes, 7);
  assert.equal(result.meta.maxDepth, 2);
  assert.deepEqual(result.meta.counts, { object: 2, array: 1, string: 1, number: 1, boolean: 1, null: 1 });
  for (const value of [null, false, 42, 'hello', [], {}]) {
    await parse(engine, value, engine.revision + 1);
    const output = await send(engine, 'output', { indent: 0 });
    assert.deepEqual(JSON.parse(output.text), value);
  }
  await engine.handle({ type: 'parse', revision: 20, text: '\ufeff{"ok":true}' });
  assert.equal(engine.meta.count, 1);
});

test('numeric lexemes roundtrip exactly as numbers through formatting, output, previews and search', async () => {
  const engine = new JsonEngine();
  const literals = ['9223372036854775807', '-9223372036854775808', '9007199254740993',
    '1234567890123456789012345678901234567890', '1.2300', '-0', '-0.000',
    '1e400', '-1E+400', '1e-400', '1E+004', '0e00', '0', '42', '0.10000000000000001'];
  for (const text of literals) {
    const { meta } = await engine.handle({ type: 'parse', text, revision: engine.revision + 1 });
    assert.equal(meta.type, 'number');
    assert.equal(meta.nodes, 1);
    assert.equal(meta.count, 0);
    assert.deepEqual(meta.counts, { object: 0, array: 0, string: 0, number: 1, boolean: 0, null: 0 });
    const row = (await send(engine, 'view')).rows[0];
    assert.equal(row.type, 'number');
    assert.equal(row.preview, text);
    assert.equal(row.expandable, false);
    assert.equal((await send(engine, 'inspect', { nodeId: row.id })).preview, text);
    assert.equal((await send(engine, 'search', { query: text })).results[0].preview, text);
    for (const indent of [0, 2, 4]) {
      assert.equal((await send(engine, 'format', { indent })).text, text);
      assert.equal((await send(engine, 'output', { target: 'value', nodeId: row.id, indent })).text, text);
    }
    await assert.rejects(send(engine, 'output', { target: 'raw', nodeId: row.id }), /字符串/);
  }
  const text = `{"numbers":[${literals.join(',')}],"nested":{"value":1.2300}}`;
  await engine.handle({ type: 'parse', text, revision: engine.revision + 1 });
  assert.equal(engine.meta.counts.number, literals.length + 1);
  assert.equal((await send(engine, 'output', { indent: 0 })).text, text);
  for (const indent of [2, 4]) {
    const unit = ' '.repeat(indent);
    const expected = `{\n${unit}"numbers": [\n${literals.map(n => `${unit.repeat(2)}${n}`).join(',\n')}\n${unit}],\n${unit}"nested": {\n${unit.repeat(2)}"value": 1.2300\n${unit}}\n}`;
    const formatted = await send(engine, 'format', { indent });
    assert.equal(formatted.text, expected);
    assert.equal(formatted.meta.bytes, Buffer.byteLength(expected));
    await engine.handle({ type: 'parse', text: formatted.text, revision: engine.revision + 1 });
    assert.equal((await send(engine, 'output', { indent: 0 })).text, text);
  }
});

test('numeric text inside strings and escaped strings is never treated as a number', async () => {
  const engine = new JsonEngine();
  const text = String.raw`{"text":"9223372036854775807 1.2300 -0 1e400","escaped":"\"1e400\" \\ 1.2300 \/ \b\f\n\r\t\u0031\ud800","number":1e400}`;
  const expected = JSON.parse(text);
  await engine.handle({ type: 'parse', text, revision: 1 });
  const output = (await send(engine, 'output', { indent: 0 })).text;
  assert.equal(output, `{"text":${JSON.stringify(expected.text)},"escaped":${JSON.stringify(expected.escaped)},"number":1e400}`);
  assert.equal(engine.meta.counts.string, 2);
  assert.equal(engine.meta.counts.number, 1);
  for (const row of (await send(engine, 'view')).rows.filter(row => row.type === 'string')) {
    const key = JSON.parse(row.label);
    assert.equal((await send(engine, 'output', { target: 'raw', nodeId: row.id })).text, expected[key]);
  }
  const results = (await send(engine, 'search', { query: '1e400' })).results;
  assert.deepEqual(results.map(row => row.type), ['string', 'string', 'number']);
});

test('numeric object keys remain strings and retain native property ordering', async () => {
  const engine = new JsonEngine();
  const text = String.raw`{"10":1e400,"2":-0,"\u0031":1.2300,"1.2300":9223372036854775807,"1e400":1E+004}`;
  await engine.handle({ type: 'parse', text, revision: 1 });
  assert.equal((await send(engine, 'output', { indent: 0 })).text,
    '{"1":1.2300,"2":-0,"10":1e400,"1.2300":9223372036854775807,"1e400":1E+004}');
  assert.equal(engine.meta.counts.number, 5);
  assert.deepEqual((await send(engine, 'view')).rows.slice(1).map(row => row.label),
    ['"1"', '"2"', '"10"', '"1.2300"', '"1e400"']);
});

test('__proto__ and duplicate keys are own data properties, not prototype mutations or wrappers', async () => {
  const engine = new JsonEngine();
  const text = '{"__proto__":{"polluted":1e400},"constructor":{"prototype":{"polluted":-0}},"lexeme":"1e400","toString":1.2300,"n":0,"n":9223372036854775807}';
  await engine.handle({ type: 'parse', text, revision: 1 });
  const value = engine.root.value;
  assert.equal(Object.getPrototypeOf(value), Object.prototype);
  assert.equal(Object.hasOwn(value, '__proto__'), true);
  assert.equal(Object.getPrototypeOf(value.__proto__), Object.prototype);
  assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false);
  assert.equal((await send(engine, 'output', { indent: 0 })).text, text.replace('"n":0,', ''));
  assert.equal(engine.meta.type, 'object');
  assert.equal(engine.meta.counts.number, 4);
  const result = await send(engine, 'search', { query: 'polluted' });
  assert.equal(result.results[0].pointer, '/__proto__/polluted');
  assert.equal(result.results[0].preview, '1e400');
  await engine.handle({ type: 'parse', revision: 2,
    text: '{"__proto__":{"polluted":true},"__proto__":-0,"x":{"lexeme":"1e400"}}' });
  assert.equal(Object.getPrototypeOf(engine.root.value), Object.prototype);
  assert.equal((await send(engine, 'output', { indent: 0 })).text, '{"__proto__":-0,"x":{"lexeme":"1e400"}}');
  assert.equal(engine.meta.counts.object, 2);
});

test('long numeric lexemes have bounded summaries and previews but exact explicit output', async () => {
  const engine = new JsonEngine();
  const text = '1' + '0'.repeat(20000) + '.2300e+400';
  await engine.handle({ type: 'parse', text, revision: 1 });
  const row = (await send(engine, 'view')).rows[0];
  assert.equal(row.type, 'number');
  assert.ok(row.preview.length <= 161);
  const inspected = await send(engine, 'inspect', { nodeId: row.id });
  assert.equal(inspected.truncated, true);
  assert.ok(Buffer.byteLength(inspected.preview) <= 8192);
  const search = await send(engine, 'search', { query: '.2300e+400' });
  assert.equal(search.results.length, 1);
  assert.ok(search.results[0].preview.length <= 161);
  assert.equal((await send(engine, 'output', { indent: 0 })).text, text);
});

test('byte limits use UTF-8, including surrogate pairs, and explicitly reject over 100 MiB', async () => {
  for (const text of ['', 'ascii', '中文', '\ud83d\ude80', '\ud800', 'a\udc00b']) {
    assert.equal(byteLength(text), Buffer.byteLength(text));
  }
  const engine = new JsonEngine();
  await assert.rejects(engine.handle({ type: 'parse', revision: 1, text: ' '.repeat(MAX_INPUT + 1) }),
    error => error.code === 'INPUT_LIMIT' && /100 MiB/.test(error.message));
  assert.equal(engine.root, null);
});

test('invalid JSON includes understandable line and column, and invalidates old data', async () => {
  const engine = new JsonEngine();
  await parse(engine, { old: true });
  await assert.rejects(engine.handle({ type: 'parse', revision: 2, text: '{\n  "a": 1,\n}' }), error => {
    assert.equal(error.code, 'PARSE_ERROR');
    assert.equal(error.line, 3);
    assert.equal(error.column, 1);
    assert.match(error.message, /JSON 解析失败/);
    return true;
  });
  assert.equal(engine.root, null);
  await assert.rejects(send(engine, 'output'), { code: 'CANCELED' });
});

test('lossless parsing rejects malformed numbers, strings, containers and trailing input', async () => {
  const engine = new JsonEngine();
  const numbers = ['+1', '01', '-01', '00', '.1', '-.1', '1.', '-1.', '1e', '1E+', '1e-',
    '1e+-2', '1.e2', '-', '--1', '0x10', '0b1', '1_000', 'NaN', 'Infinity', '-Infinity', '1n'];
  const malformed = ['', ' ', '[', '{', '[1', '{"a":1', '[1,]', '{"a":1,}', '[,1]', '[1,,2]',
    '{,"a":1}', '{a:1}', '{1:2}', '{"a" 1}', '{"a":}', '{"a":1 "b":2}', '{"a"::1}',
    '[1 2]', '[1}', '{]', 'true false', 'nullx', 'TRUE', 'undefined', '1 2', '[]{}',
    '[truefalse]', '[nullnull]', '/*comment*/1', '1//comment', '\v1', '1\u00a0', '[\ufeff1]',
    '"unterminated', '"control\n"', '"control\t"', '"\u0000"', '"dangling' + '\\',
    String.raw`"\x20"`, String.raw`"\v"`, String.raw`"\u123"`, String.raw`"\uZZZZ"`,
    String.raw`"\u12`, String.raw`"\'"`, String.raw`"escaped\"`];
  for (const number of numbers) malformed.push(number, `[${number}]`, `{"n":${number}}`);
  for (const text of malformed) {
    assert.throws(() => JSON.parse(text), SyntaxError, `Native parser must reject ${JSON.stringify(text)}`);
    await parse(engine, { old: true }, engine.revision + 1);
    await assert.rejects(engine.handle({ type: 'parse', text, revision: engine.revision + 1 }), error => {
      assert.equal(error.code, 'PARSE_ERROR', JSON.stringify(text));
      assert.ok(Number.isInteger(error.position));
      return true;
    });
    assert.equal(engine.root, null);
  }
  await assert.rejects(engine.handle({ type: 'parse', revision: engine.revision + 1,
    text: '\ufeff{\r\n "n": 1e400,\r\n}' }), { code: 'PARSE_ERROR', line: 3, column: 1, position: 18 });
  await engine.handle({ type: 'parse', revision: engine.revision + 1,
    text: '\ufeff \r\n\t{"n" : [1e400, -0, true, false, null, {}, []]} \r\n\t' });
  assert.equal((await send(engine, 'output', { indent: 0 })).text, '{"n":[1e400,-0,true,false,null,{},[]]}');
});

test('broad arrays and objects use child pages and only return requested row summaries', async () => {
  for (const value of [Array.from({ length: 10000 }, (_, i) => i),
    Object.fromEntries(Array.from({ length: 10000 }, (_, i) => [`key${i}`, i]))]) {
    const engine = new JsonEngine();
    await parse(engine, value);
    const first = await send(engine, 'view', { start: 0, count: 8 });
    assert.equal(first.rows.length, 8);
    assert.equal(first.total, PAGE_SIZE + 2);
    assert.equal(first.rows[0].count, 10000);
    assert.ok(first.rows.every(row => !Object.hasOwn(row, 'value')));
    const rootId = first.rows[0].id;
    await send(engine, 'page', { nodeId: rootId, page: 99 });
    const last = await send(engine, 'view', { start: 0, count: 120 });
    assert.equal(last.rows[1].preview, '9900');
    assert.equal(last.rows.at(-1).kind, 'page');
    assert.equal(last.rows.at(-1).end, 10000);
    await send(engine, 'collapse');
    assert.equal((await send(engine, 'view')).total, 1);
  }
});

test('JSON Pointer escaping is exact for empty keys, slashes, tildes, quotes and arrays', async () => {
  const engine = new JsonEngine();
  await parse(engine, { '': { 'a/b~"\n': ['needle'] }, '__proto__': null });
  const { results } = await send(engine, 'search', { query: 'needle' });
  assert.equal(results.length, 1);
  const selection = await send(engine, 'inspect', { nodeId: results[0].id });
  assert.equal(selection.pointer, '//a~1b~0"\n/0');
  const copied = await send(engine, 'output', { target: 'path', nodeId: results[0].id });
  assert.equal(copied.text, selection.pointer);
  const root = await send(engine, 'inspect', { nodeId: engine.root.id });
  assert.equal(root.pointer, '');
});

test('search reaches collapsed keys and primitive values, caps results, and reveals paged ancestors', async () => {
  const engine = new JsonEngine();
  const value = Array.from({ length: 251 }, (_, i) => ({ hidden: { label: `item-${i}` } }));
  value[247].hidden.label = 'UniqueNeedle';
  await parse(engine, value);
  await send(engine, 'collapse');
  const found = await send(engine, 'search', { query: 'uniqueneedle' });
  assert.equal(found.results.length, 1);
  const revealed = await send(engine, 'reveal', { nodeId: found.results[0].id });
  assert.equal(revealed.selection.pointer, '/247/hidden/label');
  assert.equal(revealed.selection.preview, '"UniqueNeedle"');
  const rows = await send(engine, 'view', { start: revealed.index, count: 1 });
  assert.equal(rows.rows[0].id, revealed.selection.id);
  assert.equal(engine.expanded.get(engine.root.id), 2);
  const bounded = await send(engine, 'search', { query: 'hidden', limit: 100000 });
  assert.equal(bounded.results.length, 100);
  assert.equal(bounded.hasMore, true);
  await parse(engine, { boolean: false, number: 123, nothing: null }, 2);
  for (const query of ['FALSE', '123', 'null', 'boolean']) {
    assert.equal((await send(engine, 'search', { query })).results.length, 1);
  }
});

test('deep nesting parses, searches, previews and minifies without recursion overflow', async () => {
  const engine = new JsonEngine();
  const depth = 20000;
  const text = '['.repeat(depth) + '"deepneedle"' + ']'.repeat(depth);
  await engine.handle({ type: 'parse', revision: 1, text });
  assert.equal(engine.meta.maxDepth, depth);
  const result = await send(engine, 'search', { query: 'deepneedle' });
  const reveal = await send(engine, 'reveal', { nodeId: result.results[0].id });
  assert.equal(reveal.limited, true);
  assert.equal(reveal.selection.depth, depth);
  assert.equal(reveal.selection.pathTruncated, true);
  const rows = await send(engine, 'view', { count: 120 });
  assert.equal(Math.max(...rows.rows.map(row => row.depth)), MAX_DEPTH);
  assert.equal(rows.rows.at(-1).depthLimited, true);
  assert.equal((await send(engine, 'output', { indent: 0 })).text, text);
  assert.equal((await send(engine, 'inspect', { nodeId: engine.root.id })).truncated, true);
  await assert.rejects(send(engine, 'toggle', { nodeId: rows.rows.at(-1).id }), /64/);
});

test('deep mixed containers preserve numeric lexemes and reject incomplete nesting iteratively', async () => {
  const engine = new JsonEngine();
  const levels = 10000;
  const literal = '9223372036854775807';
  const text = '{"n":['.repeat(levels) + literal + ']}'.repeat(levels);
  await engine.handle({ type: 'parse', text, revision: 1 });
  assert.equal(engine.meta.maxDepth, levels * 2);
  assert.equal(engine.meta.nodes, levels * 2 + 1);
  assert.equal(engine.meta.counts.number, 1);
  assert.equal(engine.meta.counts.object, levels);
  assert.equal(engine.meta.counts.array, levels);
  const { results } = await send(engine, 'search', { query: literal });
  assert.equal(results.length, 1);
  assert.equal(results[0].type, 'number');
  assert.equal(results[0].preview, literal);
  const selection = await send(engine, 'inspect', { nodeId: results[0].id });
  assert.equal(selection.preview, literal);
  assert.equal(selection.depth, levels * 2);
  assert.equal((await send(engine, 'output', { target: 'value', nodeId: results[0].id })).text, literal);
  assert.equal((await send(engine, 'format', { indent: 0 })).text, text);
  assert.equal((await send(engine, 'output', { indent: 0 })).text, text);
  assert.equal((await send(engine, 'inspect', { nodeId: engine.root.id })).truncated, true);
  await assert.rejects(engine.handle({ type: 'parse', text: text.slice(0, -1), revision: 2 }),
    { code: 'PARSE_ERROR', position: text.length - 1 });
});

test('formatting and minification match JSON.stringify, including escaping and empty containers', () => {
  const values = [null, 2, false, 'a\n"\\\ud800中', [], {}, { a: [1, {}, [], null], 'b\n': { c: true } }];
  for (const indent of [0, 2, 4]) {
    for (const value of values) assert.equal(serialize(value, { indent }).text, JSON.stringify(value, null, indent));
  }
  assert.throws(() => serialize({ x: 'x'.repeat(200) }, { limit: 100 }), { code: 'OUTPUT_LIMIT' });
});

test('large formatting remains worker-only, previews stay bounded, full output is explicit', async () => {
  const engine = new JsonEngine();
  const longString = '中'.repeat(Math.ceil(EDIT_LIMIT / 3) + 10);
  await parse(engine, { payload: longString });
  const format = await send(engine, 'format', { indent: 2 });
  assert.equal(format.large, true);
  assert.equal(format.text, null);
  assert.equal(engine.source.length > 0, true);
  assert.equal(format.meta.bytes, Buffer.byteLength(engine.source));
  const view = await send(engine, 'view');
  assert.ok(JSON.stringify(view).length < 2000);
  const nodeId = view.rows[1].id;
  const inspected = await send(engine, 'inspect', { nodeId });
  assert.equal(inspected.truncated, true);
  assert.ok(Buffer.byteLength(inspected.preview) <= 8192);
  const output = await send(engine, 'output', { target: 'raw', nodeId });
  assert.equal(output.text, longString);
  assert.deepEqual(JSON.parse((await send(engine, 'output', { target: 'value', nodeId })).text), longString);
  await parse(engine, { small: true }, 2);
  const small = await send(engine, 'format', { indent: 0 });
  assert.equal(small.text, '{"small":true}');
  assert.equal(engine.source, small.text);
});

test('long keys have bounded summaries and preview paths but copy their exact complete pointer', async () => {
  const engine = new JsonEngine();
  const key = '/~'.repeat(10000);
  await parse(engine, { [key]: 1 });
  const row = (await send(engine, 'view')).rows[1];
  assert.ok(row.label.length < 110);
  const inspected = await send(engine, 'inspect', { nodeId: row.id });
  assert.equal(inspected.pathTruncated, true);
  assert.ok(inspected.pointer.length <= 8192);
  assert.equal((await send(engine, 'output', { target: 'path', nodeId: row.id })).text, `/${'~1~0'.repeat(10000)}`);
});

test('document revisions discard old trees and stale requests, including active global searches', async () => {
  const engine = new JsonEngine();
  await parse(engine, Array.from({ length: 150000 }, (_, i) => ({ value: i })));
  const search = send(engine, 'search', { query: 'does-not-exist' });
  const cancellation = assert.rejects(search, { code: 'CANCELED' });
  await send(engine, 'invalidate', { revision: 2 });
  await cancellation;
  await assert.rejects(engine.handle({ type: 'view', revision: 1 }), { code: 'CANCELED' });
  await assert.rejects(engine.handle({ type: 'parse', revision: 1, text: '{}' }), { code: 'CANCELED' });
  await parse(engine, { fresh: 'yes' }, 3);
  assert.equal((await send(engine, 'search', { query: 'value' })).results.length, 0);
});

test('classic worker protocol can run offline in a VM and returns structured errors', async () => {
  const messages = [];
  const self = { postMessage: message => messages.push(message) };
  const context = vm.createContext({ self, setTimeout, console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/json-worker.js'), 'utf8'), context);
  await self.onmessage({ data: { id: 1, type: 'parse', revision: 1, text: '{"ok":true}' } });
  assert.equal(messages[0].ok, true);
  assert.equal(messages[0].result.meta.type, 'object');
  await self.onmessage({ data: { id: 2, type: 'view', revision: 1, count: 1 } });
  assert.equal(messages[1].result.rows.length, 1);
  await self.onmessage({ data: { id: 3, type: 'parse', revision: 2, text: '{bad' } });
  assert.equal(messages[2].ok, false);
  assert.equal(messages[2].error.code, 'PARSE_ERROR');
});
