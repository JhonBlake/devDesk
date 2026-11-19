'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sql } = require('../src/sql-tools.cjs');
const run = (text, options = {}) => sql({ text, ...options });
const reject = (text, options = {}, pattern = /[\u3400-\u9fff]/) => assert.throws(() => run(text, options), pattern);
const parameters = (text, values, dialect = 'mysql') => run(text, { mode: 'parameters', dialect, parameters: JSON.stringify(values) });

test('PostgreSQL E-string continuation retains backslash semantics and literal whitespace', () => {
  const fragment = "'\\' FROM --? $9'";
  const input = "SELECT E''\n" + fragment;
  for (const mode of ['format', 'minify']) {
    const output = run(input, { dialect: 'postgresql', mode }).output;
    assert.ok(output.includes(fragment), 'continued literal must stay byte-for-byte intact');
  }
  assert.equal(parameters(input + ', $1', [42], 'postgresql').output, input + ', (42)');
  const third = "SELECT E''\n''\n" + fragment + ', $1';
  assert.equal(parameters(third, [42], 'postgresql').output, "SELECT E''\n''\n" + fragment + ', (42)');
});

test('format is a conservative lexer layout, not an AST or syntax checker', () => {
  const result = run('SELECT id, name FROM users WHERE active = TRUE ORDER BY id;');
  assert.equal(result.output, 'SELECT id,\n  name\nFROM users\nWHERE active = TRUE\nORDER BY id;');
  assert.match(result.warnings[0], /不校验语法/);
  assert.equal(run('SELECT FROM WHERE').output, 'SELECT\nFROM\nWHERE');
  assert.equal(result.originalLines, 1);
  assert.equal(result.resultLines, 5);
  assert.ok(result.tokenCount > 0);
});

test('format indents nested clauses and retains keyword spelling and function adjacency', () => {
  const output = run('select f(x), z from (select a from t where a > 1) q left join u on q.a=u.a').output;
  assert.match(output, /^select f\(x\),\n  z\nfrom/);
  assert.match(output, /\(select a\n  from t\n  where/);
  assert.match(output, /left join u/);
  assert.equal(run('select count(*) from t').output, 'select count(*)\nfrom t');
  assert.equal(run('select count (*) from t').output, 'select count (*)\nfrom t');
});

test('minify preserves MySQL quotes, doubled backticks and backslash escapes exactly', () => {
  const fragments = ["'  a   b  '", "'O''Reilly'", String.raw`'a\'b\\c'`, '`odd``name`', '"double  quoted"', "_utf8mb4'中文  值'"];
  const text = `  SELECT  ${fragments.join(' ,  ')}  FROM  \`table\`  `;
  const result = run(text, { mode: 'minify' });
  for (const fragment of fragments) assert.ok(result.output.includes(fragment), fragment);
  assert.equal(result.output, `SELECT ${fragments.join(' , ')} FROM \`table\``);
});

test('comments including executable comments and optimizer hints are preserved in both layouts', () => {
  const fragments = ['/* ordinary  comment */', '/*!40101 SET @x = "  x " */', '/*M!100100 SELECT ? */', '/*+ INDEX(t idx) */'];
  for (const mode of ['format', 'minify']) {
    const output = run(`SELECT ${fragments.join('  ')} 1 -- keep  this\r\n FROM t # mysql  line\rWHERE id=1`, { mode }).output;
    for (const fragment of fragments) assert.ok(output.includes(fragment), fragment);
    assert.match(output, /-- keep  this\n\s*FROM/);
    assert.match(output, /# mysql  line\n\s*WHERE/);
    assert.equal(run('SELECT 1 -- ending\r\n', { mode }).output, 'SELECT 1 -- ending\n');
  }
});

test('MySQL -- requires whitespace and does not swallow arithmetic following --x', () => {
  assert.equal(run('SELECT 1--x  +  2', { mode: 'minify' }).output, 'SELECT 1--x + 2');
  assert.equal(run('SELECT 1--x  +  2\nSELECT 3', { mode: 'minify', dialect: 'postgresql' }).output, 'SELECT 1--x  +  2\nSELECT 3');
  assert.equal(run('SELECT 1 - -  2 / * 3', { mode: 'minify' }).output, 'SELECT 1 - - 2 / * 3');
});

test('PostgreSQL dollar quotes, E strings, U& strings, identifiers and nested comments survive', () => {
  const fragments = [
    '$$begin\n  SELECT ?; $1 \' quote\nend$$', '$tag$ a  $1 -- ? $tag$', '$中文$中文  $1$中文$',
    String.raw`E'a\'b\\c'`, String.raw`U&'d\0061t'`, '"odd""name"', "'O''Reilly'",
    '/* outside /* nested $1 ? */ after */',
  ];
  for (const mode of ['format', 'minify']) {
    const output = run(`SELECT  ${fragments.join(' , ')}  FROM t`, { mode, dialect: 'postgresql' }).output;
    for (const fragment of fragments) assert.ok(output.includes(fragment), fragment);
  }
});

test('PostgreSQL standard-string backslashes and newline concatenation do not change', () => {
  const text = String.raw`SELECT 'a\', 'b'` + " , 'first'\r\n   'second' , 'x'  'y'";
  const output = run(text, { mode: 'minify', dialect: 'postgresql' }).output;
  assert.equal(output, String.raw`SELECT 'a\', 'b'` + " , 'first'\n'second' , 'x' 'y'");
  const identifier = 'SELECT name$tag$part FROM table_name';
  assert.equal(run(identifier, { mode: 'minify', dialect: 'postgresql' }).output, identifier);
});

test('compressed operators, prefixes, bind parameters and numbers retain original boundaries', () => {
  const text = "SELECT  1e-3, .5, - -2, a::text, b->>'x', c #>> '{k}', $1, U&\"d\\0061t\" FROM t";
  const output = run(text, { mode: 'minify', dialect: 'postgresql' }).output;
  assert.equal(output, text.replace('SELECT  ', 'SELECT '));
  assert.equal(run("SELECT N'你好', _utf8'x', @name, ?, a < = b", { mode: 'minify' }).output, "SELECT N'你好', _utf8'x', @name, ?, a < = b");
});

test('lexically incomplete quoted forms fail in Chinese without claiming AST validation', () => {
  for (const text of ["SELECT 'oops", 'SELECT `oops', 'SELECT "oops', 'SELECT /* missing']) reject(text);
  for (const text of ['SELECT $$oops', 'SELECT $tag$oops', 'SELECT /* /* nested */', String.raw`SELECT E'end\'`]) reject(text, { dialect: 'postgresql' });
  reject('SELECT 1', { dialect: 'sqlite' }, /方言/);
  reject('SELECT 1', { dialect: 'sqlserver' }, /方言/);
  reject('x', { mode: 'execute' }, /模式/);
  reject(42, {}, /字符串/);
});

test('IN strings use explicit dialect escaping, optional trim, stable dedupe and blank filtering', () => {
  const input = " O'Reilly \r\n中文\r\n \r\n中文\r\n";
  const result = run(input, { mode: 'in', dedupe: true });
  assert.equal(result.output, "IN('O''Reilly', '中文')");
  assert.equal(result.itemCount, 2);
  assert.equal(result.originalLines, 5);
  assert.equal(run(' a \na', { mode: 'in', trim: false, dedupe: true, outputStyle: 'list' }).output, "' a ', 'a'");
  assert.equal(run('x\n', { mode: 'in', removeEmpty: false }).output, "IN('x', '')");
  assert.equal(run('中文', { mode: 'in', dialect: 'postgresql' }).output, "IN(E'中文')");
  const escaped = run("O'Reilly\\tmp\t\0\x1a", { mode: 'in', trim: false }).output;
  assert.equal(escaped, String.raw`IN('O''Reilly\\tmp\t\0\Z')`);
});

test('IN numeric syntax rejects payloads and preserves exact large integer and decimal spelling', () => {
  const input = '9007199254740993\n-42\n+.5\n1.00\n1e9999';
  assert.equal(run(input, { mode: 'in', valueType: 'number' }).output, 'IN(9007199254740993, -42, +.5, 1.00, 1e9999)');
  for (const value of ['0x10', 'NaN', 'Infinity', '1; DROP TABLE t', '1+2', '1_000', '1,2', '--3', '１']) reject(value, { mode: 'in', valueType: 'number' }, /十进制/);
  reject(' 2 ', { mode: 'in', valueType: 'number', trim: false });
  for (const text of ['', ' \r\n\t', '\n']) reject(text, { mode: 'in' }, /不会生成 IN\(\)/);
  reject('', { mode: 'in', removeEmpty: false }, /不会生成/);
  reject('1', { mode: 'in', trim: 'yes' }, /布尔/);
});

test('MySQL parameter replacement ignores strings, identifiers and comments', () => {
  const input = "SELECT ?, '?', `?`, \"?\", ? /* ? */ -- ?\r\n, ? # ?\r\n, ?";
  const result = parameters(input, ["O'Reilly\\tmp", null, true, 3.5]);
  assert.equal(result.output, "SELECT ('O''Reilly\\\\tmp'), '?', `?`, \"?\", (NULL) /* ? */ -- ?\r\n, (TRUE) # ?\r\n, (3.5)");
  assert.equal(result.parameterCount, 4);
  assert.equal(result.replacements, 4);
  assert.ok(result.warnings.some(w => /仅供调试/.test(w)));
});

test('negative and adjacent operator parameters cannot form comments or concatenate tokens', () => {
  assert.equal(parameters('SELECT -?, ~?, ?+1', [-1, 2, false]).output, 'SELECT -(-1), ~(2), (FALSE)+1');
  assert.equal(parameters('SELECT -$1, $1::int', [-2], 'postgresql').output, 'SELECT -(-2), (-2)::int');
  for (const text of ['SELECT ??', 'SELECT ?foo', "SELECT ?'s'", 'SELECT a?']) reject(text, { mode: 'parameters', parameters: text.includes('??') ? '[1,2]' : '[1]' }, /安全还原/);
});

test('PostgreSQL parameters are numbered, reusable and invisible inside every quoted form', () => {
  const input = String.raw`SELECT $2, $1, $2, '$1', E'escaped\' $1', "$1", $$ $1 ? $$, $tag$$2$tag$, name$1 /* $9 /* ? */ */ -- $8`;
  const result = parameters(input, ["O'Reilly\\中文\n", null], 'postgresql');
  assert.ok(result.output.startsWith(String.raw`SELECT (NULL), (E'O''Reilly\\中文\n'), (NULL), '$1'`));
  assert.ok(result.output.endsWith('name$1 /* $9 /* ? */ */ -- $8'));
  assert.equal(result.replacements, 3);
  assert.equal(result.parameterCount, 2);
});

test('parameter JSON and count/type/range mismatches are explicitly rejected', () => {
  for (const json of ['{}', '[', '[{"x":1}]', '[[1]]', '[1e400]', '[9007199254740993]']) reject('SELECT ?', { mode: 'parameters', parameters: json });
  reject('SELECT ?', { mode: 'parameters', parameters: [1] }, /字符串/);
  reject('SELECT ?, ?', { mode: 'parameters', parameters: '[1]' }, /数量/);
  reject('SELECT 1', { mode: 'parameters', parameters: '[1]' }, /数量/);
  assert.equal(parameters('SELECT ?', [Number.MAX_SAFE_INTEGER]).output, 'SELECT (9007199254740991)');
  for (const [text, json] of [['SELECT $0', '[1]'], ['SELECT $01', '[1]'], ['SELECT $2', '[1,2]'], ['SELECT $1', '[1,2]'], ['SELECT $9999999999999999999', '[]'], ['SELECT $1foo', '[1]']]) reject(text, { mode: 'parameters', dialect: 'postgresql', parameters: json });
  assert.equal(parameters('SELECT 1', [], 'postgresql').output, 'SELECT 1');
  reject('SELECT $1', { mode: 'parameters', dialect: 'postgresql', parameters: '["\\u0000"]' }, /NUL/);
});

test('PostgreSQL question-mark operators and MySQL executable comments are never guessed', () => {
  for (const operator of ['?', '?|', '?&', '@?']) reject(`SELECT data ${operator} $1`, { mode: 'parameters', dialect: 'postgresql', parameters: '[1]' }, /运算符/);
  for (const text of ['SELECT ? /*! SELECT ? */', 'SELECT ? /*M! SELECT ? */']) reject(text, { mode: 'parameters', parameters: '[1]' }, /可执行注释/);
  assert.equal(parameters('SELECT ? /*+ hint ? */', [1]).output, 'SELECT (1) /*+ hint ? */');
});

test('dangerous SQL, shell and JavaScript payloads are only returned as inert strings', () => {
  delete globalThis.__sqlToolExecuted;
  const payload = "'); DROP TABLE users; -- globalThis.__sqlToolExecuted = true; $(touch nope)";
  const result = parameters('SELECT ?', [payload]);
  assert.ok(result.output.includes("''); DROP TABLE users; --"));
  assert.equal(globalThis.__sqlToolExecuted, undefined);
  assert.ok(run('DROP TABLE users; SELECT 1', { mode: 'format' }).output.includes('DROP TABLE users;'));
});

test('input byte/token and output amplification limits reject boundedly', () => {
  reject('中'.repeat(350000), {}, /1 MiB/);
  reject('a '.repeat(50001), {}, /token/);
  reject('x\n'.repeat(100000), { mode: 'in' }, /100000 行/);
  reject('SELECT ?', { mode: 'parameters', parameters: ' '.repeat(1024 * 1024 + 1) }, /1 MiB/);
  const input = 'SELECT ' + Array(10).fill('$1').join(', ');
  reject(input, { mode: 'parameters', dialect: 'postgresql', parameters: JSON.stringify(['x'.repeat(500000)]) }, /4 MiB/);
});

test('layouts are idempotent on protected lexical samples and do not mutate options', () => {
  for (const dialect of ['mysql', 'postgresql']) for (const mode of ['format', 'minify']) {
    const text = dialect === 'mysql' ? "SELECT 'a  b', `x``y` FROM t /* comment */ WHERE a=1 -- end\nAND b=?" : "SELECT E'a\\n', $$b\n c$$ FROM t /* /* inner */ */ WHERE x=$1";
    const options = Object.freeze({ text, dialect, mode });
    const output = sql(options).output;
    assert.equal(run(output, { dialect, mode }).output, output);
    assert.equal(options.text, text);
  }
});
