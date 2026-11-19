'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { dispatch } = require('../src/core.cjs');
const { parseRequest } = require('../src/request-import.cjs');
const parse = (text, options = {}) => parseRequest({ mode: 'import', text, ...options });
const curl = (text, shell = 'bash') => parse(text, { inputFormat: 'curl', inputShell: shell });
const reject = (text, options = {}, pattern = /[\u3400-\u9fff]/) => assert.throws(() => parse(text, options), pattern);

// All imported commands below are data only. No subprocesses, network requests or
// user-path reads are used to verify their semantics.
test('browser curl JSON preserves Chinese, duplicate headers and raw query spelling', async () => {
  const input = `curl 'https://example.com/api?q=%e4%b8%ad&q=two+words&empty=' \\\n  -H 'Content-Type: application/json' \\\n  -H 'X-Tag: first' -H 'X-Tag: second' \\\n  --data-raw '{"name":"中文","quote":"a\\"b"}' --compressed`;
  const result = await dispatch('request', { mode: 'import', text: input });
  assert.equal(result.detectedFormat, 'curl');
  assert.equal(result.detectedShell, 'bash');
  assert.deepEqual(result.request, {
    method: 'POST', url: 'https://example.com/api?q=%e4%b8%ad&q=two+words&empty=',
    headers: 'Content-Type: application/json\nX-Tag: first\nX-Tag: second',
    query: '', body: '{"name":"中文","quote":"a\\"b"}', bodyPresent: true
  });
  assert.ok(result.warnings.some(w => /原始编码.*重复参数/.test(w)));
  assert.ok(result.warnings.some(w => /客户端/.test(w)));
});

test('Bash single-quote concatenation and double-quote escapes retain literal data', () => {
  const command = String.raw`curl 'https://example.com/' --data-raw 'O'\''Reilly: $HOME $(id) ` + '`id`' + `'`;
  const result = parse(command);
  assert.equal(result.detectedShell, 'bash');
  assert.equal(result.request.body, "O'Reilly: $HOME $(id) `id`");
  assert.equal(curl('curl https://example.com --data-raw "a\\"b \\\\ \\$HOME \\`id\\`"').request.body, 'a"b \\ $HOME `id`');
});

test('ANSI-C quotes decode UTF-8 byte escapes, Unicode and common escapes', () => {
  const result = parse(String.raw`curl https://example.com --data-raw $'中文\n\t\xC3\xA9\u4e2d\U00020BB7\047\"\\'`);
  assert.equal(result.detectedShell, 'bash');
  assert.equal(result.request.body, '中文\n\té中𠮷\'"\\');
  assert.equal(curl(String.raw`curl https://example.com -d $'\101\a\b\e\f\r\v'`).request.body, 'A\x07\b\x1b\f\r\v');
  for (const escape of ['\\0', '\\x00', '\\xFF', '\\uD800', '\\U00110000', '\\x', '\\cA', '\\q']) {
    reject(`curl https://example.com -d $'${escape}'`, { inputShell: 'bash' });
  }
});

test('Bash and PowerShell continuation preserves newlines inside quoted body', () => {
  const bash = curl("curl https://example.com \\\r\n  --data-raw 'first\r\nsecond' \\\n  -H 'X-Test: yes'");
  assert.equal(bash.request.body, 'first\r\nsecond');
  const powershell = parse("curl.exe 'https://example.com/' `\r\n  --data-raw 'O''Reilly\n$env:PATH $(id) `id`'");
  assert.equal(powershell.detectedShell, 'powershell');
  assert.equal(powershell.request.body, "O'Reilly\n$env:PATH $(id) `id`");
  assert.equal(curl('curl.exe https://example.com --data-raw "a`"b`n`$HOME"', 'powershell').request.body, 'a"b\n$HOME');
  assert.equal(curl('curl.exe https://example.com --data-raw "a""b"', 'powershell').request.body, 'a"b');
});

test('CMD caret continuation and CRT quoting decode without executing a shell', () => {
  const command = 'curl.exe "https://example.com/" ^\r\n  --data-raw "{\\"name\\":\\"中文\\"}"';
  const result = parse(command);
  assert.equal(result.detectedShell, 'cmd');
  assert.equal(result.request.body, '{"name":"中文"}');
  assert.equal(curl('curl.exe https://example.com --data-raw ^"a^&b^|c^<d^>e^(f^)^^^%^!^"', 'cmd').request.body, 'a&b|c<d>e(f)^%!');
  assert.equal(curl('curl.exe https://example.com --data-raw "a""b"', 'cmd').request.body, 'a"b');
});

test('auto inference accepts shared syntax but refuses ambiguous quote semantics', () => {
  const result = parse("curl 'https://example.com/' -H 'X-Test: yes'");
  assert.equal(result.detectedShell, undefined);
  assert.ok(result.warnings.some(w => /未推断终端/.test(w)));
  const ambiguous = "curl https://example.com --data-raw 'O''Reilly'";
  reject(ambiguous, {}, /终端/);
  assert.equal(curl(ambiguous, 'bash').request.body, 'OReilly');
  assert.equal(curl(ambiguous, 'powershell').request.body, "O'Reilly");
  reject(String.raw`curl https://example.com --data-raw "a\\b"`, {}, /终端/);
  reject('curl https://example.com --data-raw "$HOME"', {}, /终端|展开/);
  reject('curl https://example.com --data-raw "%PATH%"', {}, /终端|展开/);
  reject('curl https://example.com --data-raw "O\'Reilly %PATH%"', {}, /终端|展开/);
});

test('curl defaults, explicit methods, short clusters and equals options', () => {
  assert.deepEqual(curl('curl https://example.com/').request, {
    method: 'GET', url: 'https://example.com/', headers: '', query: '', body: '', bodyPresent: false
  });
  for (const option of ['-d', '--data', '--data-raw', '--data-binary']) {
    const result = curl(`curl --url=https://example.com/ ${option} 'a=1'`);
    assert.equal(result.request.method, 'POST');
    assert.equal(result.request.headers, 'Content-Type: application/x-www-form-urlencoded');
    assert.equal(result.request.body, 'a=1');
  }
  const explicit = curl("curl -sSLkXPUT --url=https://example.com/ -H'Content-Type: text/plain' --data-raw=x");
  assert.equal(explicit.request.method, 'PUT');
  assert.equal(explicit.request.headers, 'Content-Type: text/plain');
  assert.equal(curl('curl -XGET -d a https://example.com').request.method, 'GET');
  assert.equal(curl('curl -XPUT -XPATCH https://example.com').request.method, 'PATCH');
  assert.equal(curl('curl -- https://example.com').request.url, 'https://example.com');
});

test('empty bodies remain present and multiple data parts preserve order', async () => {
  for (const option of ['-d', '--data-raw', '--data-binary', '--json', '--data-urlencode']) {
    const result = curl(`curl https://example.com ${option} ''`);
    assert.equal(result.request.body, '');
    assert.equal(result.request.bodyPresent, true);
    assert.equal(result.request.method, 'POST');
    const { output } = await dispatch('request', { ...result.request, shell: 'bash' });
    assert.match(output, /'--data-raw' ''/);
    assert.deepEqual(curl(output).request, result.request);
  }
  const multiple = curl("curl https://example.com -d a=1 --data-binary 'b=2' --data-raw '@literal' -d ''");
  assert.equal(multiple.request.body, 'a=1&b=2&@literal&');
  assert.equal(curl("curl https://example.com --data-raw '@abc'").request.body, '@abc');
});

test('data-urlencode supports literal content forms and rejects filename forms', () => {
  const result = curl("curl https://example.com --data-urlencode 'q=张 三&x' --data-urlencode '=a=b' --data-urlencode 'hello world' --data-urlencode 'x=@literal'");
  assert.equal(result.request.body, 'q=%E5%BC%A0%20%E4%B8%89%26x&a%3Db&hello%20world&x=%40literal');
  for (const data of ['@missing.json', 'field@missing.json', '@-']) {
    reject(`curl https://example.com --data-urlencode '${data}'`, { inputShell: 'bash' }, /文件/);
  }
});

test('json supplies default headers and concatenates json fragments without ampersands', () => {
  const result = curl(`curl https://example.com --json '{"name":' --json '"中文"}'`);
  assert.equal(result.request.body, '{"name":"中文"}');
  assert.equal(result.request.headers, 'Content-Type: application/json\nAccept: application/json');
  const custom = curl("curl https://example.com --json '{}' -H 'content-type: text/plain' -H 'accept: application/problem+json'");
  assert.equal(custom.request.headers, 'content-type: text/plain\naccept: application/problem+json');
  assert.equal(curl("curl https://example.com --json a -d b --json c").request.body, 'a&bc');
});

test('get moves data to the URL without re-encoding existing query; head supports get data', () => {
  const result = curl("curl -G 'https://example.com/?a=%2f&a=2#fragment' --data-urlencode 'q=中 文' -d 'a=3'");
  assert.equal(result.request.url, 'https://example.com/?a=%2f&a=2&q=%E4%B8%AD%20%E6%96%87&a=3#fragment');
  assert.equal(result.request.query, '');
  assert.equal(result.request.body, '');
  assert.equal(result.request.bodyPresent, false);
  assert.equal(result.request.method, 'GET');
  assert.equal(result.request.headers, '');
  assert.equal(curl("curl https://example.com -GXPOST -d a=1").request.method, 'POST');
  assert.equal(curl("curl https://example.com -IG -d a=1").request.method, 'HEAD');
  assert.equal(curl("curl https://example.com -G -d ''").request.url, 'https://example.com');
  const jsonGet = curl("curl https://example.com -G --json 'a=1'");
  assert.equal(jsonGet.request.headers, 'Content-Type: application/json\nAccept: application/json');
  assert.equal(jsonGet.request.bodyPresent, false);
  reject("curl https://example.com -I -d x", { inputShell: 'bash' }, /请求体/);
  reject("curl https://example.com -I -XPOST", { inputShell: 'bash' }, /方法/);
  reject("curl https://example.com -G -d 'a=hello world'", { inputShell: 'bash' }, /URL/);
});

test('agent, referer, cookie and Basic auth become headers without exposing credentials in errors', () => {
  const result = curl("curl https://example.com -A Agent -e https://example.org/ -b 'session=a; other=b' -u 'alice:secret:part'");
  assert.equal(result.request.headers, 'User-Agent: Agent\nReferer: https://example.org/\nCookie: session=a; other=b\nAuthorization: Basic ' + Buffer.from('alice:secret:part').toString('base64'));
  assert.ok(result.warnings.some(w => /敏感/.test(w)));
  const overridden = curl("curl https://example.com -A default -H 'User-Agent: custom' -u 'alice:secret' -H 'Authorization: Bearer literal'");
  assert.equal(overridden.request.headers, 'User-Agent: custom\nAuthorization: Bearer literal');
  for (const value of ['-u SECRET_PRIVATE', '-b SECRET_PRIVATE', '-H SECRET_PRIVATE']) {
    assert.throws(() => curl(`curl https://example.com ${value}`), error => !error.message.includes('SECRET_PRIVATE') && /[\u3400-\u9fff]/.test(error.message));
  }
  reject("curl https://example.com -b 'a=1' -b 'b=2'", { inputShell: 'bash' }, /Cookie/);
  reject("curl https://example.com -e 'https://example.com/;auto'", { inputShell: 'bash' }, /Referer/);
});

test('explicit empty headers roundtrip while removal and injection semantics are rejected', async () => {
  const result = curl("curl https://example.com -H 'X-Empty;' -H 'Content-Type;' -d x");
  assert.equal(result.request.headers, 'X-Empty: \nContent-Type: ');
  const generated = await dispatch('request', { ...result.request, shell: 'bash' });
  assert.deepEqual(curl(generated.output).request, result.request);
  for (const header of ['Content-Type:', 'X: ', 'Bad Name: value', ': bad', '#Hidden: value', 'X: a\r\nY: b', 'X: a\x01b', 'X: a\x7fb']) {
    reject(`curl https://example.com -H '${header}'`, { inputShell: 'bash' }, /请求头/);
  }
  assert.equal(curl("curl https://example.com -H 'X-Test: a\tb'").request.headers, 'X-Test: a\tb');
});

test('HTTP Client import retains multiline body and CRLF with metadata and duplicate headers', () => {
  const source = '### 请求名字\r\n# @name test\r\n// note\r\nPOST https://example.com/api?q=%2f&q=a+b HTTP/1.1\r\nContent-Type: application/json\r\nX-Tag: one\r\nX-Tag: two\r\n\r\n{\r\n  "中文": "value"\r\n}\r\n';
  const result = parse(source);
  assert.equal(result.detectedFormat, 'http');
  assert.equal(result.detectedShell, undefined);
  assert.equal(result.request.url, 'https://example.com/api?q=%2f&q=a+b');
  assert.equal(result.request.headers, 'Content-Type: application/json\nX-Tag: one\nX-Tag: two');
  assert.equal(result.request.body, '{\r\n  "中文": "value"\r\n}\r\n');
  assert.equal(result.request.bodyPresent, true);
  assert.equal(parse('GET https://example.com\n').request.bodyPresent, false);
  assert.equal(parse('GET https://example.com\n\n').request.bodyPresent, true);
  assert.equal(parse('GET https://example.com\n### trailing comment\n# note').request.bodyPresent, false);
  assert.equal(parse('POST https://example.com\n\n<root>XML</root>').request.body, '<root>XML</root>');
});

test('HTTP and curl roundtrip preserve explicit empty, absent and multiline bodies', async () => {
  for (const body of [undefined, '', 'line one\nline two\n']) {
    const initial = { method: 'POST', url: 'https://EXAMPLE.com/api?q=%2f&q=two+words', headers: 'Content-Type: text/plain\nX-Tag: a\nX-Tag: b', query: '', body: body || '', bodyPresent: body !== undefined };
    const http = await dispatch('request', { ...initial, format: 'http' });
    const result = parse(http.output);
    assert.deepEqual(result.request, initial);
    for (const shell of ['bash', 'powershell']) {
      const generated = await dispatch('request', { ...result.request, format: 'curl', shell });
      assert.deepEqual(parse(generated.output, { inputShell: shell }).request, initial);
    }
  }
});

test('all three generated shell forms roundtrip adversarial literal characters', async () => {
  const bodies = [
    'a"b & literal %DEVDESK_TEST% !mark! end\\',
    '" & | < > ( ) ^ % !', 'a\\\\"b\\\\', '@local-file.json',
    'two %20 encoded %25 sequences', "O'Reilly $HOME $(id) `whoami`", ''
  ];
  for (const shell of ['bash', 'powershell', 'cmd']) {
    for (const body of bodies) {
      const initial = {
        method: 'POST', url: 'https://example.com/api?a=1&b=%20&b=%2f',
        headers: "Content-Type: text/plain\nX-Name: O'Reilly\nX-Tag: a\nX-Tag: b", query: '', body, bodyPresent: true
      };
      const generated = await dispatch('request', { ...initial, shell });
      assert.deepEqual(parse(generated.output, { inputShell: shell }).request, initial, `${shell}: ${body}`);
      assert.deepEqual(parse(generated.output).request, initial, `auto ${shell}: ${body}`);
    }
  }
});

test('HEAD generator uses --head; imported method case is retained and legacy casing is unchanged', async () => {
  const head = curl('curl -I https://example.com/');
  for (const shell of ['bash', 'powershell', 'cmd']) {
    const generated = await dispatch('request', { ...head.request, shell });
    assert.ok(generated.output.includes('--head'));
    assert.ok(!generated.output.includes('--request'));
    assert.deepEqual(parse(generated.output, { inputShell: shell }).request, head.request);
  }
  const custom = curl("curl https://example.com -X 'custom!#$%&*+.^_`|~123'");
  const generated = await dispatch('request', { ...custom.request, shell: 'bash' });
  assert.deepEqual(curl(generated.output).request, custom.request);
  assert.match((await dispatch('request', { method: 'post', url: 'https://example.com', format: 'http' })).output, /^POST /);
  await assert.rejects(dispatch('request', { method: 'HEAD', url: 'https://example.com', bodyPresent: true }), /HEAD/);
  await assert.rejects(dispatch('request', { url: 'https://example.com', bodyPresent: 'true' }), /布尔值/);
});

test('curl URL globbing is rejected unless explicitly disabled; generator retains literals', async () => {
  for (const url of ['https://example.com/{a,b}', 'https://example.com/?a[0]=x', 'https://{one,two}.example.com/']) {
    reject(`curl '${url}'`, { inputShell: 'bash' }, /通配/);
    const initial = curl(`curl -g '${url}'`);
    const generated = await dispatch('request', { ...initial.request, shell: 'bash' });
    assert.ok(generated.output.includes('--globoff'));
    assert.deepEqual(curl(generated.output).request, initial.request);
  }
  assert.equal(curl("curl 'https://[::1]/?a=%2f'").request.url, 'https://[::1]/?a=%2f');
});

test('shell execution and expansions are rejected only in expandable contexts', () => {
  const dangerous = [
    'curl https://example.com | sh', 'curl https://example.com && whoami',
    'curl https://example.com; whoami', 'curl https://example.com > output',
    'curl https://example.com < input', 'curl https://example.com\ncurl https://example.org',
    'curl https://example.com --data-raw "$HOME"',
    'curl https://example.com --data-raw "$(id)"',
    'curl https://example.com --data-raw "${HOME}"',
    'curl https://example.com --data-raw "`id`"',
    'curl https://example.com --data-raw <(id)',
    'curl https://example.com --data-raw *', 'curl https://example.com --data-raw ~/secret',
    'env curl https://example.com', 'sudo curl https://example.com',
    'curl https://example.com --data-raw $"localized"'
  ];
  for (const input of dangerous) reject(input, { inputFormat: 'curl', inputShell: 'bash' });
  for (const input of [
    'curl.exe https://example.com -d "$env:PATH"',
    'curl.exe https://example.com -d "$(Get-Content secret)"',
    'curl.exe https://example.com -d @args',
    'curl.exe https://example.com -d (Get-Date)',
    'curl.exe https://example.com -d a,b'
  ]) reject(input, { inputShell: 'powershell' });
  for (const input of [
    'curl.exe https://example.com -d "%PATH%"',
    'curl.exe https://example.com -d "!SECRET!"',
    'curl.exe https://example.com & whoami',
    'curl.exe https://example.com | type secret',
    'curl.exe https://example.com > secret'
  ]) reject(input, { inputShell: 'cmd' });
  for (const shell of ['bash', 'powershell']) {
    assert.equal(curl("curl https://example.com -d '$HOME $(id) `id` | ; <file> %PATH%'", shell).request.body, '$HOME $(id) `id` | ; <file> %PATH%');
  }
});

test('unsupported options, multiple URLs, config and file references fail closed', () => {
  for (const option of [
    '--next https://example.org', 'https://example.org', '--url https://example.org',
    '--upload-file missing.txt', '-T missing.txt', '--form x=y', '-F x=y',
    '--config missing.conf', '-K missing.conf', '--proxy http://localhost:1',
    '--resolve example.com:443:127.0.0.1', '--http2', '--request-target /different',
    '--header @missing.headers', '--data @missing.json', '--data-binary @-',
    '--json @missing.json', '--cookie missing.cookies', '--cookie @missing.cookies',
    '--data-urlencode x@missing.txt', '--url-query a=b', '--unknown', '--compressed=yes'
  ]) reject(`curl https://example.com ${option}`, { inputShell: 'bash' });
  for (const option of ['--request', '--url', '--header', '--data', '--user', '-H', '-X']) {
    reject(`curl https://example.com ${option}`, { inputShell: 'bash' }, /缺少/);
  }
});

test('HTTP variables, scripts, files, multiple requests and malformed headers are rejected', () => {
  for (const source of [
    'GET https://example.com/{{host}}', 'POST https://example.com\n\n{{body}}',
    '@host = example.com\nGET https://example.com',
    'POST https://example.com\n\n< ./missing.json',
    'POST https://example.com\n\n<@missing.json',
    'GET https://example.com\n\n> {% client.test("x", () => {}); %}',
    'GET https://example.com\n\n> ./handler.js',
    'GET https://example.com\n\n< {% request.variables.set("x", "y"); %}',
    'GET https://example.com\n### second\nGET https://example.org',
    'POST https://example.com\n\nbody\n### second\nPOST https://example.org\n\nbody',
    'GET https://example.com\n\nGET https://example.org',
    'GET https://example.com\n folded: value', 'GET https://example.com\nBad Name: value',
    'GET https://example.com\nX: a\x01b', 'GET https://example.com HTTP/2',
    'GET /relative', 'GET file:///missing.json'
  ]) reject(source, { inputFormat: 'http' });
});

test('remaining ambiguous or unrepresentable semantics fail explicitly', async () => {
  for (const expression of ['$[1+2]', '$((1+2))', '$中文']) {
    reject(`curl https://example.com -d "${expression}"`, { inputShell: 'bash' });
    reject(`curl.exe https://example.com -d "${expression}"`, { inputShell: 'powershell' });
  }
  for (const options of ["-G -d 'a=#hash'", "-XHEAD -d ''", "-A ''", "-e ''"]) {
    reject(`curl https://example.com ${options}`, { inputShell: 'bash' });
  }
  for (const value of [null, undefined, [], 'text']) assert.throws(() => parseRequest(value), /对象/);
  assert.equal(parse('HEAD https://example.com\n\n').request.bodyPresent, false);
  const custom = parse('#METHOD https://example.com\n');
  assert.equal(custom.request.method, '#METHOD');
  const http = await dispatch('request', { ...custom.request, format: 'http' });
  assert.deepEqual(parse(http.output).request, custom.request);
  reject('GET https://example.com\n\n###METHOD https://example.org', { inputFormat: 'http' }, /多个/);
  // A comment-looking line inside a quoted body must not select PowerShell.
  const literal = "curl https://example.com -d 'O'\\''Reilly\n# 建议 PowerShell 7.3+ body text'";
  assert.equal(parse(literal).detectedShell, 'bash');
});

test('deterministic generated-argument roundtrips exercise quote and escape combinations', async () => {
  let state = 12345;
  const alphabet = ['a', '中', "'", '"', '\\', '$', '`', '^', '&', '|', '<', '>', '(', ')', '%', '!', ';', ' ', '\t'];
  for (let index = 0; index < 120; index++) {
    let body = '';
    for (let n = 0; n < 32; n++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      body += alphabet[state % alphabet.length];
    }
    for (const shell of ['bash', 'powershell', 'cmd']) {
      const initial = { method: 'POST', url: 'https://example.com/?q=%2f&q=two+words', headers: 'Content-Type: text/plain', query: '', body, bodyPresent: true };
      const output = await dispatch('request', { ...initial, shell });
      assert.deepEqual(parse(output.output).request, initial, `${shell} case ${index}`);
    }
  }
});

test('HTTP output refuses target directives instead of changing literal curl request bodies', async () => {
  for (const body of ['< ./not-read.json', '{{value}}', '> {% client.test("x", () => {}); %}', 'before\n### title\n# discarded']) {
    const initial = { method: 'POST', url: 'https://example.invalid', headers: 'Content-Type: text/plain', query: '', body, bodyPresent: true };
    await assert.rejects(dispatch('request', { ...initial, format: 'http' }), /HTTP Client/);
    const command = await dispatch('request', { ...initial, format: 'curl', shell: 'bash' });
    assert.deepEqual(curl(command.output).request, initial);
  }
  for (const method of ['GRAPHQL', 'GRPC', 'WEBSOCKET']) {
    reject(`${method} https://example.invalid\n`, { inputFormat: 'http' }, /专用请求/);
    await assert.rejects(dispatch('request', { method, url: 'https://example.invalid', format: 'http' }), /专用请求/);
  }
  for (const name of ['Authorization', 'Proxy-Authorization']) {
    reject(`GET https://example.invalid\n${name}: Basic user secret`, { inputFormat: 'http' }, /Base64/);
    await assert.rejects(dispatch('request', { url: 'https://example.invalid', headers: `${name}: Basic user secret`, format: 'http' }), /Base64/);
  }
});

test('HTTP header non-ASCII spaces survive import and all supported output formats', async () => {
  const initial = curl("curl https://example.invalid -H 'X-Test: \u00a0a\u00a0'").request;
  assert.equal(initial.headers, 'X-Test: \u00a0a\u00a0');
  for (const shell of ['bash', 'powershell', 'cmd']) {
    const generated = await dispatch('request', { ...initial, shell });
    assert.deepEqual(curl(generated.output, shell).request, initial);
  }
  const generated = await dispatch('request', { ...initial, format: 'http' });
  assert.deepEqual(parse(generated.output).request, initial);
});

test('unsupported PowerShell smart quote delimiters fail clearly, with safe alternatives', async () => {
  for (const body of ['a\u2018b', 'a\u2019b']) {
    const initial = { method: 'POST', url: 'https://example.invalid', headers: 'Content-Type: text/plain', body, bodyPresent: true, query: '' };
    await assert.rejects(dispatch('request', { ...initial, shell: 'powershell' }), /弯单引号/);
    const generated = await dispatch('request', { ...initial, shell: 'bash' });
    assert.deepEqual(curl(generated.output, 'bash').request, initial);
    const http = await dispatch('request', { ...initial, format: 'http' });
    assert.deepEqual(parse(http.output).request, initial);
    reject(`curl https://example.invalid -d '${body}'`, { inputShell: 'powershell' }, /弯引号/);
  }
  reject('curl https://example.invalid -d \u201cbody\u201d', { inputShell: 'powershell' }, /弯引号/);
  assert.equal(curl("curl https://example.invalid -d '\u201cbody\u201d'", 'powershell').request.body, '\u201cbody\u201d');
});

test('input type, byte size, token/line limits, Unicode, URLs and quote boundaries', () => {
  for (const value of [undefined, null, 42, {}, '', ' \n ', '\0', '\ud800']) reject(value);
  for (const inputFormat of ['bad', null, 1]) reject('curl https://example.com', { inputFormat });
  for (const inputShell of ['bad', null, 1]) reject('curl https://example.com', { inputShell });
  for (const url of ['file:///missing', 'ftp://example.com', '/relative', 'https://', 'https://example.com/a b', 'https://example.com/a\tb', 'https:\\example.com']) {
    reject(`curl '${url}'`, { inputShell: 'bash' });
  }
  for (const source of ["curl 'https://example.com", 'curl https://example.com -d "open', 'curl https://example.com \\', "curl https://example.com -d $'open"]) {
    reject(source, { inputShell: 'bash' });
  }
  reject('curl https://example.com `', { inputShell: 'powershell' });
  reject('curl.exe https://example.com ^', { inputShell: 'cmd' });
  reject('curl.exe "https://example.com', { inputShell: 'cmd' });
  const prefix = "curl https://example.com --data-raw '";
  const exactly = prefix + 'x'.repeat(1024 * 1024 - prefix.length - 1) + "'";
  assert.equal(curl(exactly).request.body.length, 1024 * 1024 - prefix.length - 1);
  reject(exactly + ' ', { inputShell: 'bash' }, /1 MiB/);
  reject(`curl https://example.com -d '${'中'.repeat(350000)}'`, { inputShell: 'bash' }, /1 MiB/);
  reject('curl https://example.com ' + '-s '.repeat(8192), { inputShell: 'bash' }, /参数过多/);
  reject('GET https://example.com\n' + 'X: a\n'.repeat(8192), { inputFormat: 'http' }, /行数过多/);
  assert.equal(parse('\ufeff# comment\ncurl https://example.com').request.url, 'https://example.com');
});
