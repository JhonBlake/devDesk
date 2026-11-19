'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { tokenize, LIMITS } = require('../src/renderer/syntax.cjs');

const languages = ['json', 'sql', 'sql-mysql', 'sql-postgresql', 'yaml', 'properties', 'http', 'shell'];
const types = new Set(['plain', 'key', 'string', 'number', 'keyword', 'comment', 'operator', 'variable']);

function inspect(text, language) {
  const tokens = tokenize(text, language);
  assert.ok(Array.isArray(tokens), `${language} unexpectedly fell back`);
  assert.equal(tokens.map(token => token.text).join(''), text, `${language} must preserve every UTF-16 unit`);
  assert.ok(tokens.length <= LIMITS.maxTokens);
  for (let i = 0; i < tokens.length; i++) {
    assert.deepEqual(Object.keys(tokens[i]).sort(), ['text', 'type']);
    assert.ok(types.has(tokens[i].type));
    assert.ok(tokens[i].text.length > 0);
    if (i) assert.notEqual(tokens[i - 1].type, tokens[i].type, 'adjacent equal types should merge');
  }
  return {
    tokens,
    mark(snippet, type, from = 0) {
      const start = text.indexOf(snippet, from);
      assert.ok(start >= 0, `missing fixture snippet: ${snippet}`);
      const end = start + snippet.length;
      let offset = 0;
      for (const token of tokens) {
        if (offset < end && offset + token.text.length > start) {
          assert.equal(token.type, type, `${language}: ${JSON.stringify(snippet)} overlaps ${JSON.stringify(token)}`);
        }
        offset += token.text.length;
      }
    }
  };
}

test('CommonJS contract, frozen limits, empty input, unknown languages and invalid input', () => {
  assert.equal(typeof tokenize, 'function');
  assert.deepEqual(LIMITS, { maxLength: 100000, maxLines: 2000, maxTokens: 12000 });
  assert.ok(Object.isFrozen(LIMITS));
  for (const language of languages) assert.deepEqual(tokenize('', language), []);
  for (const language of ['html', 'javascript', 'JSON', '', '__proto__', null, undefined, {}]) {
    assert.equal(tokenize('<script>alert(1)</script>', language), null);
  }
  for (const value of [null, undefined, 42, {}, [], new String('hello')]) {
    assert.equal(tokenize(value, 'json'), null);
  }
});

test('JSON distinguishes keys by the following colon without decoding strings or numbers', () => {
  const text = '{\r\n\t"中文😀" \t: 900719925474099312345678901234567890, "escape": "\\u4e2d\\n\\\"", "value": "false: 123", "flag": true, "nil": null, "n": -1.25e+30\r\n}';
  const result = inspect(text, 'json');
  result.mark('"中文😀"', 'key');
  result.mark('900719925474099312345678901234567890', 'number');
  result.mark('"\\u4e2d\\n\\\""', 'string');
  result.mark('"false: 123"', 'string');
  result.mark('true', 'keyword');
  result.mark('null', 'keyword');
  result.mark('-1.25e+30', 'number');
});

test('JSON key lookahead supports line breaks and does not mark word fragments', () => {
  const text = '"key"\r\n\t: "value" trueish nullable false';
  const result = inspect(text, 'json');
  result.mark('"key"', 'key');
  result.mark('"value"', 'string');
  result.mark('trueish nullable', 'plain');
  result.mark('false', 'keyword');
});

test('MySQL strings, quoted identifiers, comments, numbers, keywords and parameters', () => {
  const text = "SELECT 'it\\'s SELECT -- # /* */', \"WHERE\", `FROM`, 900719925474099312345 FROM t # DROP\r\n-- DELETE\n/* UPDATE */ WHERE id=:id AND a=$1 AND b=? AND c=@name AND d=@@global";
  const result = inspect(text, 'sql-mysql');
  result.mark('SELECT', 'keyword');
  result.mark("'it\\'s SELECT -- # /* */'", 'string');
  result.mark('"WHERE"', 'string');
  result.mark('`FROM`', 'key');
  result.mark('900719925474099312345', 'number');
  for (const comment of ['# DROP', '-- DELETE', '/* UPDATE */']) result.mark(comment, 'comment');
  for (const parameter of [':id', '$1', '?', '@name', '@@global']) result.mark(parameter, 'variable');
});

test('SQL doubled quotes and identifier boundaries prevent keyword leakage', () => {
  const text = "SELECT 'it''s WHERE -- /* # */', \"SELECT\" FROM selection WHERE trueish = :id";
  for (const language of ['sql', 'sql-postgresql', 'sql-mysql']) {
    const result = inspect(text, language);
    result.mark("'it''s WHERE -- /* # */'", 'string');
    result.mark('"SELECT"', language === 'sql-mysql' ? 'string' : 'key');
    result.mark('selection', 'plain');
    result.mark('trueish', 'plain');
    result.mark(':id', 'variable');
  }
});

test('PostgreSQL dollar quotes, E strings, casts and nested comments', () => {
  const text = "SELECT $tag$ SELECT 'x' /* not a comment */ $other$ $tag$, $$WHERE$$, E'it\\'s SELECT', \"key\" FROM t /* outer /* inner */ SELECT 'x' */ WHERE id=$12::bigint";
  const result = inspect(text, 'sql-postgresql');
  result.mark("$tag$ SELECT 'x' /* not a comment */ $other$ $tag$", 'string');
  result.mark('$$WHERE$$', 'string');
  result.mark("E'it\\'s SELECT'", 'string');
  result.mark('"key"', 'key');
  result.mark("/* outer /* inner */ SELECT 'x' */", 'comment');
  result.mark('$12', 'variable');
  result.mark('::', 'operator');
  result.mark('bigint', 'plain');
});

test('SQL dialects distinguish backslash escaping, hash and dash comments', () => {
  const escaped = "'a\\' SELECT 1";
  inspect(escaped, 'sql-mysql').mark(escaped, 'string');
  for (const language of ['sql', 'sql-postgresql']) {
    const result = inspect(escaped, language);
    result.mark("'a\\'", 'string');
    result.mark('SELECT', 'keyword');
    inspect('# SELECT', language).mark('SELECT', 'keyword');
  }
  inspect('# SELECT', 'sql-mysql').mark('# SELECT', 'comment');
  inspect('--notcomment SELECT', 'sql-mysql').mark('SELECT', 'keyword');
  inspect('--notcomment SELECT', 'sql-postgresql').mark('--notcomment SELECT', 'comment');
  inspect('-- comment SELECT', 'sql-mysql').mark('-- comment SELECT', 'comment');
  const nested = '/* outer /* inner */ SELECT */';
  inspect(nested, 'sql-postgresql').mark(nested, 'comment');
  inspect(nested, 'sql-mysql').mark('SELECT', 'keyword');
});

test('YAML keys, quoted scalars, comments, numbers, booleans and flow mappings', () => {
  const text = '标题: "中文😀: #文本"\r\ncount: -1.25e+3\r\nenabled: true\r\n\'quoted key\' : \'it\'\'s #text\'\r\nflow: {child: false, n: 20}\r\nurl: https://example.test/#fragment\r\n# 注释\r\n';
  const result = inspect(text, 'yaml');
  for (const key of ['标题', 'count', 'enabled', "'quoted key'", 'child']) result.mark(key, 'key');
  result.mark('n', 'key', text.indexOf('n: 20'));
  result.mark('"中文😀: #文本"', 'string');
  result.mark("'it''s #text'", 'string');
  result.mark('-1.25e+3', 'number');
  result.mark('20', 'number');
  result.mark('true', 'keyword');
  result.mark('false', 'keyword');
  result.mark('#fragment', 'plain');
  result.mark('# 注释', 'comment');
});

test('YAML block scalars keep apparent keys/comments/booleans opaque until dedent', () => {
  const text = 'description: |- # header\n  fake: true # literal\n\n  SELECT 9007199254740993\nafter: null\nitems:\n  - note: >2-\n      inner: false # literal\n    next: no\noutside: yes';
  const result = inspect(text, 'yaml');
  result.mark('|-', 'operator');
  result.mark('# header', 'comment');
  result.mark('  fake: true # literal\n\n  SELECT 9007199254740993\n', 'string');
  result.mark('after', 'key');
  result.mark('null', 'keyword');
  result.mark('>2-', 'operator');
  result.mark('      inner: false # literal\n', 'string');
  result.mark('next', 'key');
  result.mark('no', 'plain', text.indexOf('next:'));
  result.mark('outside', 'key');
  result.mark('yes', 'plain');
});

test('YAML plain pipe text is not a block header; detected indentation ends a block', () => {
  const text = 'plain: text | not a block\nchild: true\nbody: >\n    literal: false\n  sibling: true\n';
  const result = inspect(text, 'yaml');
  result.mark('child', 'key');
  result.mark('literal: false', 'string');
  result.mark('sibling', 'key');
});

test('Properties respects escaped key separators and keeps all values strings', () => {
  const text = '  # 注释😀\r\n\t! another comment\r\nescaped\\:\\=key\\ with\\ spaces : 900719925474099312345 true # text\r\n\\#key=value\\u4e2d\\n\r\nempty=\r\nkeyOnly\r\nspaceKey\tfalse: yes!\r\na=1=2:3 # value';
  const result = inspect(text, 'properties');
  result.mark('# 注释😀', 'comment');
  result.mark('! another comment', 'comment');
  result.mark('escaped\\:\\=key\\ with\\ spaces', 'key');
  result.mark('900719925474099312345 true # text', 'string');
  result.mark('\\#key', 'key');
  result.mark('value\\u4e2d\\n', 'string');
  result.mark('keyOnly', 'key');
  result.mark('false: yes!', 'string');
  result.mark('1=2:3 # value', 'string');
  assert.ok(result.tokens.every(token => !['number', 'keyword'].includes(token.type)));
});

test('Properties odd trailing backslashes continue values and keys without unescaping', () => {
  const text = 'value=first\\\r\n  #not a comment\\\r\n  k=v\r\nkey\\\n  Part=done\nclosed=two\\\\\n# real comment';
  const result = inspect(text, 'properties');
  result.mark('#not a comment\\', 'string');
  result.mark('k=v', 'string');
  result.mark('key\\', 'key');
  result.mark('Part', 'key');
  result.mark('done', 'string');
  result.mark('# real comment', 'comment');
});

test('HTTP methods, headers, comments and JSON bodies share the same token budget', () => {
  const text = '### 示例\r\n// comment\r\nPOST /api HTTP/1.1\r\nContent-Type: application/json\r\nX-Flag: true # literal\r\n\r\n{\r\n\t"中文😀": 900719925474099312345, "safe": "<script>alert(1)</script>"\r\n}';
  const result = inspect(text, 'http');
  result.mark('### 示例', 'comment');
  result.mark('// comment', 'comment');
  result.mark('POST', 'keyword');
  result.mark('Content-Type', 'key');
  result.mark('application/json', 'string');
  result.mark('true # literal', 'string');
  result.mark('"中文😀"', 'key');
  result.mark('900719925474099312345', 'number');
  result.mark('"<script>alert(1)</script>"', 'string');
});

test('Windows cURL executable is highlighted and YAML 1.2 plain words are not booleans', () => {
  inspect('curl.exe --url https://example.invalid', 'shell').mark('curl.exe', 'keyword');
  const result = inspect('values: [yes, no, on, off, true, false]', 'yaml');
  for (const word of ['yes', 'no', 'on', 'off']) result.mark(word, 'plain');
  for (const word of ['true', 'false']) result.mark(word, 'keyword');
});

test('HTTP response and non-JSON bodies remain plain text, not markup', () => {
  const text = 'HTTP/1.1 200 OK\nContent-Type: text/html\n\n<script>fetch("https://invalid.test")</script>';
  const result = inspect(text, 'http');
  result.mark('HTTP/1.1', 'keyword');
  result.mark('<script>fetch("https://invalid.test")</script>', 'string');
});

test('shell highlights curl/options/variables but does not tokenize inside quotes', () => {
  const text = 'curl --request POST -H "X-Name: 中文😀" --data \'{"n":900719925474099312345,"s":"# curl"}\' "$TOKEN" $TOKEN ${HOME} https://example.test/#fragment \\#literal # comment\r\n\t--url https://example.test \\\r\n --silent';
  const result = inspect(text, 'shell');
  result.mark('curl', 'keyword');
  for (const option of ['--request', '-H', '--data', '--url', '--silent']) result.mark(option, 'operator');
  result.mark('"X-Name: 中文😀"', 'string');
  result.mark('\'{"n":900719925474099312345,"s":"# curl"}\'', 'string');
  result.mark('"$TOKEN"', 'string');
  result.mark('$TOKEN', 'variable', text.indexOf('"$TOKEN"') + '"$TOKEN"'.length);
  result.mark('${HOME}', 'variable');
  result.mark('https://example.test/#fragment', 'plain');
  result.mark('\\#literal', 'plain');
  result.mark('# comment', 'comment');
});

test('shell quotes, escaped quotes, substitutions and command-like text stay inert', () => {
  const text = 'curl $\'it\\\'s # curl\' "$(do_not_execute) # text" `not_executed` $1 $? $$ | curl \\--literal';
  const result = inspect(text, 'shell');
  result.mark('$\'it\\\'s # curl\'', 'string');
  result.mark('"$(do_not_execute) # text"', 'string');
  result.mark('`not_executed`', 'string');
  for (const variable of ['$1', '$?', '$$']) result.mark(variable, 'variable');
  result.mark('\\--literal', 'plain');
});

test('unterminated quotes, comments and variables are tolerated without losing text', () => {
  const fixtures = [
    ['json', '{"x":"unfinished\\'],
    ['json', '"escaped final quote\\"'],
    ['sql', "SELECT 'unfinished"],
    ['sql-mysql', '/* SELECT unfinished'],
    ['sql-postgresql', '/* outer /* nested */ unfinished'],
    ['sql-postgresql', '$tag$ SELECT unfinished'],
    ['yaml', 'name: "unfinished # text\r\nnext: false'],
    ['properties', 'key=value\\'],
    ['http', 'POST / HTTP/1.1\r\n\r\n{"unfinished'],
    ['shell', "curl 'unfinished # text"],
    ['shell', 'curl ${UNFINISHED']
  ];
  for (const [language, text] of fixtures) inspect(text, language);
  inspect('"escaped final quote\\"', 'json').mark('"escaped final quote\\"', 'string');
  inspect('/* outer /* nested */ unfinished', 'sql-postgresql').mark('/* outer /* nested */ unfinished', 'comment');
});

test('all languages preserve CRLF, bare CR, tabs, Chinese, emoji, escapes and XSS-like input', () => {
  const text = '\t中文😀\r\n<script>alert("x")</script>\r<img src=x onerror=alert(1)>\n&<>\\u4e2d\u0000\ud800';
  for (const language of languages) inspect(text, language);
});

test('calls are deterministic and output mutation cannot affect later calls', () => {
  const text = '{"a":9007199254740993,"b":false}';
  const expected = tokenize(text, 'json');
  const modified = tokenize(text, 'json');
  modified[0].text = 'changed';
  modified.push({ type: 'plain', text: 'extra' });
  assert.deepEqual(tokenize(text, 'json'), expected);
  tokenize('value: |\n  inner: true', 'yaml');
  inspect('key: true', 'yaml').mark('key', 'key');
});

test('UTF-16 length boundary is inclusive and long single lines are allowed', () => {
  for (const language of languages) {
    inspect('x'.repeat(LIMITS.maxLength), language);
    assert.equal(tokenize('x'.repeat(LIMITS.maxLength + 1), language), null);
  }
  inspect('😀'.repeat(LIMITS.maxLength / 2), 'json');
  assert.equal(tokenize('😀'.repeat(LIMITS.maxLength / 2) + 'x', 'json'), null);
});

test('line boundary counts CRLF once, bare CR/LF once, and a final empty line', () => {
  for (const ending of ['\n', '\r\n', '\r']) {
    const exact = ending.repeat(LIMITS.maxLines - 1);
    for (const language of languages) {
      inspect(exact, language);
      assert.equal(tokenize(exact + ending, language), null);
    }
  }
});

test('token cap is inclusive; overflow falls back entirely, including HTTP body tokens', () => {
  const exact = '0,'.repeat(LIMITS.maxTokens / 2);
  assert.equal(inspect(exact, 'json').tokens.length, LIMITS.maxTokens);
  assert.equal(tokenize(exact + '0', 'json'), null);
  for (const language of ['sql', 'sql-mysql', 'sql-postgresql', 'yaml']) {
    assert.equal(tokenize('0,'.repeat(7000), language), null);
  }
  assert.equal(tokenize('curl '.repeat(7000), 'shell'), null);
  assert.equal(tokenize('POST /\n\n[' + exact + ']', 'http'), null);
  assert.equal(inspect(' '.repeat(LIMITS.maxLength), 'json').tokens.length, 1);
});

test('bounded malformed/adversarial inputs complete within a generous CPU budget', { timeout: 15000 }, () => {
  const start = performance.now();
  for (const language of languages) {
    assert.equal(tokenize('x'.repeat(1000000), language), null);
    assert.equal(tokenize('\r\n'.repeat(3000), language), null);
    inspect('"' + '\\'.repeat(99999), language);
  }
  // Repeated colon probes and long unmatched dollar tags must not rescan suffixes.
  assert.equal(tokenize('a:'.repeat(40000), 'yaml'), null);
  const delimiter = '$' + 'a'.repeat(10000) + '$';
  const unterminated = delimiter + ('$' + 'a'.repeat(9999) + 'b').repeat(8);
  inspect(unterminated, 'sql-postgresql').mark(unterminated, 'string');
  inspect('/*'.repeat(20000) + '*/'.repeat(20000), 'sql-postgresql');
  for (let i = 0; i < 10; i++) assert.equal(tokenize('0,'.repeat(10000), 'json'), null);
  assert.ok(performance.now() - start < 10000, 'lexing should remain bounded, even on incomplete input');
});

test('deterministic fuzz preserves every code unit and only emits allowed types', () => {
  const alphabet = ['a', 'Z', '0', '9', '_', ':', '=', ' ', '\t', '\r', '\n', '"', "'", '`', '\\', '#', '!', '$', '@', '?', '/', '*', '-', '+', '{', '}', '[', ']', ',', '|', '>', '<', '中', '😀'];
  let state = 0x12345678;
  for (let sample = 0; sample < 160; sample++) {
    let text = '';
    for (let i = 0; i < sample * 2; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      text += alphabet[state % alphabet.length];
    }
    for (const language of languages) inspect(text, language);
  }
});
