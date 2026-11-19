'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const YAML = require('yaml');
const { dispatch } = require('../src/core.cjs');

const rejects = (action, params, pattern = /[\u3400-\u9fff]/) => assert.rejects(dispatch(action, params), pattern);
const convert = (mode, text, options = {}) => dispatch('config', { mode, text, ...options });
const yamlValue = source => YAML.parse(source, { intAsBigInt: true });
async function roundtrip(source) {
  const properties = await convert('yaml-to-properties', source, { preserveMetadata: true });
  const yaml = await convert('properties-to-yaml', properties.output);
  assert.deepEqual(yamlValue(yaml.output), yamlValue(source));
  return { properties, yaml };
}
const rsaKeys = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
const ecKeys = crypto.generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
function unsignedToken(header, payload, signature = Buffer.from('invalid')) {
  return [header, payload].map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).concat(signature.toString('base64url')).join('.');
}

test('dispatch rejects unknown actions and non-object arguments in Chinese', async () => {
  for (const action of ['unknown', '__proto__', 'toString', null]) await rejects(action, {});
  for (const p of [null, [], 'bad']) await rejects('hash', p);
  assert.deepEqual(Object.keys(require('../src/core.cjs')), ['dispatch']);
});

test('hash: all algorithms and encodings match known crypto results', async () => {
  for (const algorithm of ['md5', 'sha1', 'sha256', 'sha512']) {
    for (const encoding of ['hex', 'base64']) {
      const input = '中文 café \u{1f680}\n';
      assert.deepEqual(await dispatch('hash', { text: input, algorithm, encoding }), {
        output: crypto.createHash(algorithm).update(input).digest(encoding)
      });
    }
  }
  assert.equal((await dispatch('hash', { text: '', algorithm: 'md5' })).output, 'd41d8cd98f00b204e9800998ecf8427e');
  await rejects('hash', { text: 'x', algorithm: 'sha3' }, /摘要算法/);
  await rejects('hash', { text: 'x', encoding: 'utf8' }, /编码/);
  await rejects('hash', { text: 123 }, /字符串/);
});

for (const algorithm of ['aes-256-cbc', 'aes-128-cbc', 'aes-256-gcm', 'sm4-cbc']) {
  test(`cipher: ${algorithm} interoperates and roundtrips all encodings`, async () => {
    const key = Buffer.alloc(algorithm.startsWith('aes-256') ? 32 : 16, 97);
    const iv = Buffer.alloc(algorithm.endsWith('gcm') ? 12 : 16, 98);
    if (!crypto.getCiphers().includes(algorithm)) {
      await rejects('cipher', { mode: 'encrypt', algorithm, key: key.toString(), iv: iv.toString(), text: '' }, /不支持/);
      return;
    }
    for (const keyEncoding of ['utf8', 'hex', 'base64']) {
      for (const outputEncoding of ['base64', 'hex']) {
        const params = { algorithm, keyEncoding, key: key.toString(keyEncoding), iv: iv.toString(keyEncoding), outputEncoding };
        for (const input of ['Unicode 中文 \u{1f680}\0', '']) {
          const encrypted = await dispatch('cipher', { ...params, mode: 'encrypt', text: input });
          const independent = crypto.createDecipheriv(algorithm, key, iv);
          if (algorithm.endsWith('gcm')) {
            assert.equal(Buffer.from(encrypted.tag, 'base64').length, 16);
            independent.setAuthTag(Buffer.from(encrypted.tag, 'base64'));
          } else assert.equal(encrypted.tag, undefined);
          assert.equal(Buffer.concat([independent.update(Buffer.from(encrypted.output, outputEncoding)), independent.final()]).toString(), input);
          const decrypted = await dispatch('cipher', { ...params, mode: 'decrypt', text: encrypted.output, inputEncoding: outputEncoding, tag: encrypted.tag });
          assert.equal(decrypted.output, input);
        }
      }
    }
  });
}

test('cipher validates byte lengths, strict encodings, padding and GCM authentication', async () => {
  const p = { algorithm: 'aes-256-gcm', key: 'k'.repeat(32), iv: 'i'.repeat(12), mode: 'encrypt', text: 'secret' };
  await rejects('cipher', { ...p, key: '中'.repeat(32) }, /96 字节/);
  await rejects('cipher', { ...p, iv: 'short' }, /12 字节/);
  await rejects('cipher', { ...p, keyEncoding: 'hex', key: 'xz' }, /十六进制/);
  await rejects('cipher', { ...p, keyEncoding: 'base64', key: 'YWJ=' }, /Base64/);
  await rejects('cipher', { ...p, mode: 'other' }, /模式/);
  const encrypted = await dispatch('cipher', p);
  const decrypt = { ...p, mode: 'decrypt', text: encrypted.output, tag: encrypted.tag };
  await rejects('cipher', { ...decrypt, tag: undefined }, /tag/);
  await rejects('cipher', { ...decrypt, tag: 'YQ==' }, /16 字节/);
  await rejects('cipher', { ...decrypt, tag: Buffer.alloc(16).toString('base64') }, /解密失败/);
  await rejects('cipher', { ...decrypt, key: 'x'.repeat(32) }, /解密失败/);
  await rejects('cipher', { ...decrypt, text: '***' }, /Base64/);
  await rejects('cipher', { ...p, algorithm: 'aes-256-cbc', iv: 'i'.repeat(16), mode: 'decrypt', text: '' }, /解密失败/);
});

for (const bits of [2048, 3072, 4096]) {
  test(`rsaGenerate returns ${bits}-bit SPKI and PKCS8 PEM`, async () => {
    const result = await dispatch('rsaGenerate', { bits });
    assert.match(result.publicKey, /^-----BEGIN PUBLIC KEY-----/);
    assert.match(result.privateKey, /^-----BEGIN PRIVATE KEY-----/);
    assert.equal(crypto.createPublicKey(result.publicKey).asymmetricKeyDetails.modulusLength, bits);
    const encrypted = await dispatch('rsa', { mode: 'encrypt', key: result.publicKey, text: '中文 RSA' });
    assert.equal((await dispatch('rsa', { mode: 'decrypt', key: result.privateKey, text: encrypted.output })).output, '中文 RSA');
  });
}

test('RSA uses OAEP SHA256 and enforces input limits and key types', async () => {
  const result = await dispatch('rsa', { mode: 'encrypt', key: rsaKeys.publicKey, text: 'hello' });
  assert.equal(crypto.privateDecrypt({ key: rsaKeys.privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(result.output, 'base64')).toString(), 'hello');
  await rejects('rsaGenerate', { bits: 1024 }, /位数/);
  await rejects('rsaGenerate', { bits: 2050 }, /位数/);
  await rejects('rsa', { mode: 'encrypt', key: rsaKeys.publicKey, text: 'a'.repeat(191) }, /190 字节/);
  await rejects('rsa', { mode: 'decrypt', key: rsaKeys.privateKey, text: 'YQ==' }, /RSA 处理失败/);
  await rejects('rsa', { mode: 'encrypt', key: ecKeys.publicKey, text: '' }, /RSA 密钥/);
  await rejects('rsa', { mode: 'decrypt', key: rsaKeys.publicKey, text: 'YQ==' }, /私钥/);
  await rejects('rsa', { mode: 'encrypt', key: 'bad', text: '' }, /公钥/);
});

for (const algorithm of ['HS256', 'HS384', 'HS512', 'RS256', 'ES256']) {
  test(`JWT ${algorithm}: signs, parses and verifies independently`, async () => {
    const keys = algorithm.startsWith('HS') ? { privateKey: 'test-only secret 中文', publicKey: 'test-only secret 中文' } : algorithm === 'RS256' ? rsaKeys : ecKeys;
    const payload = { sub: '用户', admin: false, nbf: 1, exp: 4102444800 };
    const signed = await dispatch('jwt', { mode: 'sign', algorithm, key: keys.privateKey, header: '{"kid":"test"}', payload: JSON.stringify(payload) });
    const [head, body, sig] = signed.output.split('.');
    const data = Buffer.from(`${head}.${body}`);
    if (algorithm.startsWith('HS')) {
      assert.equal(sig, crypto.createHmac(`sha${algorithm.slice(2)}`, keys.publicKey).update(data).digest('base64url'));
    } else {
      if (algorithm === 'ES256') assert.equal(Buffer.from(sig, 'base64url').length, 64);
      assert.equal(crypto.verify('sha256', data, { key: keys.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), true);
    }
    const decoded = await dispatch('jwt', { mode: 'decode', token: signed.output });
    assert.deepEqual(decoded.payload, payload);
    assert.equal(decoded.header.alg, algorithm);
    assert.equal(decoded.header.kid, 'test');
    assert.equal(decoded.valid, undefined);
    assert.match(decoded.message, /仅解析.*未验证/);
    const verified = await dispatch('jwt', { mode: 'verify', token: signed.output, algorithm, key: keys.publicKey });
    assert.equal(verified.valid, true);
    const tampered = `${head}.${Buffer.from(JSON.stringify({ ...payload, admin: true })).toString('base64url')}.${sig}`;
    assert.equal((await dispatch('jwt', { mode: 'verify', token: tampered, algorithm, key: keys.publicKey })).valid, false);
  });
}

test('JWT enforces pinned algorithms, none rejection, asymmetric key types and P1363', async () => {
  const token = (await dispatch('jwt', { mode: 'sign', payload: {}, algorithm: 'HS256', key: 'secret' })).output;
  const mismatch = await dispatch('jwt', { mode: 'verify', token, algorithm: 'RS256', key: rsaKeys.publicKey });
  assert.equal(mismatch.valid, false);
  assert.match(mismatch.message, /算法混淆/);
  for (const mode of ['decode', 'verify']) await rejects('jwt', { mode, token: unsignedToken({ alg: 'none' }, {}) }, /none/);
  await rejects('jwt', { mode: 'sign', algorithm: 'none', payload: {}, key: 'x' }, /算法/);
  await rejects('jwt', { mode: 'sign', header: { alg: 'HS512' }, algorithm: 'HS256', payload: {}, key: 'x' }, /一致/);
  await rejects('jwt', { mode: 'sign', algorithm: 'HS256', payload: {}, key: rsaKeys.publicKey }, /PEM/);
  await rejects('jwt', { mode: 'verify', algorithm: 'HS256', token, key: rsaKeys.publicKey }, /PEM/);
  await rejects('jwt', { mode: 'sign', algorithm: 'RS256', payload: {}, key: ecKeys.privateKey }, /RSA/);
  await rejects('jwt', { mode: 'sign', algorithm: 'ES256', payload: {}, key: rsaKeys.privateKey }, /P-256/);
  const otherCurve = crypto.generateKeyPairSync('ec', { namedCurve: 'secp384r1', privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  await rejects('jwt', { mode: 'sign', algorithm: 'ES256', payload: {}, key: otherCurve.privateKey }, /P-256/);
  const encoded = unsignedToken({ alg: 'ES256' }, {}).split('.').slice(0, 2).join('.');
  const der = crypto.sign('sha256', Buffer.from(encoded), ecKeys.privateKey);
  assert.equal((await dispatch('jwt', { mode: 'verify', algorithm: 'ES256', token: `${encoded}.${der.toString('base64url')}`, key: ecKeys.publicKey })).valid, false);
});

test('JWT checks exp and nbf only after signature validation', async () => {
  const now = Math.floor(Date.now() / 1000);
  for (const [payload, expected] of [[{ exp: now - 5 }, /已过期/], [{ nbf: now + 3600 }, /尚未生效/], [{ exp: 'tomorrow' }, /必须/], [{ nbf: null }, /必须/]]) {
    const { output: token } = await dispatch('jwt', { mode: 'sign', payload, key: 'right' });
    const invalid = await dispatch('jwt', { mode: 'verify', token, key: 'right' });
    assert.equal(invalid.valid, false);
    assert.match(invalid.message, expected);
    const wrongKey = await dispatch('jwt', { mode: 'verify', token, key: 'wrong' });
    assert.match(wrongKey.message, /签名验证失败/);
    assert.doesNotMatch(wrongKey.message, /已过期|尚未生效/);
    assert.match((await dispatch('jwt', { mode: 'decode', token })).message, /未验证/);
  }
});

test('JWT malformed JSON, tokens, signatures and unsupported critical headers fail clearly', async () => {
  for (const token of ['', 'a.b', 'a.b.c', 'e30=.e30.YQ', unsignedToken({ alg: 'HS256' }, []), 'e30.e30.']) await rejects('jwt', { mode: 'decode', token });
  await rejects('jwt', { mode: 'sign', payload: 'not JSON', key: 'secret' }, /JSON/);
  await rejects('jwt', { mode: 'sign', payload: [], key: 'secret' }, /对象/);
  await rejects('jwt', { mode: 'sign', payload: {}, key: '' }, /不能为空/);
  await rejects('jwt', { mode: 'sign', payload: {}, key: 'secret', header: { crit: ['x'] } }, /扩展/);
  const critical = unsignedToken({ alg: 'HS256', b64: false }, {});
  assert.equal((await dispatch('jwt', { mode: 'verify', token: critical, key: 'secret' })).valid, false);
});

test('password uses cryptographic randomness, includes all enabled groups and obeys limits', async () => {
  const original = Math.random;
  Math.random = () => { throw new Error('Math.random must not be used'); };
  try {
    const result = await dispatch('password', { length: 16, count: 100, upper: true, lower: true, digits: true, symbols: true, excludeSimilar: true });
    assert.equal(result.passwords.length, 100);
    assert.equal(result.output, result.passwords.join('\n'));
    assert.ok(result.entropy > 70 && result.entropy < 120);
    for (const value of result.passwords) {
      assert.equal(value.length, 16);
      for (const pattern of [/[A-Z]/, /[a-z]/, /[0-9]/, /[^a-z0-9]/i]) assert.match(value, pattern);
      assert.doesNotMatch(value, /[Il1O0o]/);
    }
    const minimum = await dispatch('password', { length: 4, count: 20 });
    minimum.passwords.forEach(value => { assert.match(value, /[A-Z]/); assert.match(value, /[a-z]/); assert.match(value, /[0-9]/); });
    const digits = await dispatch('password', { length: 256, count: 1, upper: false, lower: false, digits: true, symbols: false, excludeSimilar: false });
    assert.match(digits.output, /^\d{256}$/);
  } finally { Math.random = original; }
  for (const length of [3, 257, 4.5, '', null]) await rejects('password', { length }, /长度/);
  for (const count of [0, 101]) await rejects('password', { count }, /数量/);
  await rejects('password', { upper: false, lower: false, digits: false, symbols: false }, /至少/);
  await rejects('password', { upper: 'true' }, /布尔/);
});

const headingProperties = '# 应用配置\n\n# HTTP 端口\nserver.port=8080\napp.name=DevDesk\n# 测试\napp.enabled=true\napp.tags[0]=offline\napp.tags[1]=portable\n';
const headingYaml = '# 应用配置\n\nserver:\n  # HTTP 端口\n  port: "8080"\napp:\n  name: DevDesk\n  # 测试\n  enabled: "true"\n  tags:\n    - offline\n    - portable\n';

test('config keeps the user document heading separate and places item comments above keys', async () => {
  for (const newline of ['\n', '\r\n', '\r']) {
    const { output } = await convert('properties-to-yaml', headingProperties.replaceAll('\n', newline));
    assert.equal(output, headingYaml);
    assert.equal((await convert('yaml-to-properties', output)).output, headingProperties);
  }
});

test('config produces clean Properties by default with document and business comments intact', async () => {
  const source = '# 应用配置\n\nserver:\n  port: 8080 # HTTP 端口\napp:\n  name: DevDesk\n  # 测试\n  enabled: true\n  tags: [offline, portable]\n';
  const implicit = await convert('yaml-to-properties', source);
  const explicit = await convert('yaml-to-properties', source, { preserveMetadata: false });
  assert.equal(implicit.output, headingProperties);
  assert.deepEqual(explicit, implicit);
  assert.doesNotMatch(implicit.output, /@devdesk/);
  assert.ok(implicit.warnings.some(w => /字符串/.test(w)));
  assert.deepEqual(YAML.parse((await convert('properties-to-yaml', implicit.output)).output), {
    server: { port: '8080' }, app: { name: 'DevDesk', enabled: 'true', tags: ['offline', 'portable'] }
  });
});

test('config clean output separates a heading attached to a YAML container and retains the footer', async () => {
  const source = '# 应用配置\nserver:\n  port: 8080 # HTTP 端口\n# end note\n';
  const { output } = await convert('yaml-to-properties', source);
  assert.equal(output, '# 应用配置\n\n# HTTP 端口\nserver.port=8080\n\n# end note\n');
  const restored = (await convert('properties-to-yaml', output)).output;
  assert.match(restored, /^# 应用配置\n\nserver:\n  # HTTP 端口\n  port: "8080"/);
  assert.match(restored, /# end note\n$/);
});

test('config plain comments stay on keys and sequence items rather than splitting scalar values', async () => {
  const { output } = await convert('properties-to-yaml', '# root value\nx=one\n\n# enabled\napp.enabled=true\n# list item\napp.tags[0]=first\n');
  assert.match(output, /^# root value\nx: one/);
  assert.match(output, /  # enabled\n  enabled: "true"/);
  assert.match(output, /# list item\n\s+- first/);
  assert.doesNotMatch(output, /enabled:\n\s+#/);
  assert.deepEqual(YAML.parse(output), { x: 'one', app: { enabled: 'true', tags: ['first'] } });
});

test('config clean mode never interprets a literal metadata header as generated metadata', async () => {
  const source = '# @devdesk-properties v1\n# @devdesk {not generated metadata}\nkey: text\n';
  const clean = await convert('yaml-to-properties', source);
  assert.doesNotMatch(clean.output, /^# @devdesk-properties v1$/m);
  const restored = await convert('properties-to-yaml', clean.output);
  assert.deepEqual(YAML.parse(restored.output), { key: 'text' });
  assert.match(restored.output, /@devdesk-properties v1/);
  assert.match(restored.output, /@devdesk \{not generated metadata\}/);
});

test('config retains an added document heading before a legacy metadata file', async () => {
  const legacy = await convert('yaml-to-properties', '# original\n\na: 1\n', { preserveMetadata: true });
  const result = await convert('properties-to-yaml', `# added\n\n${legacy.output}`);
  assert.equal(result.output, '# added\n\n# original\n\na: 1\n');
  assert.deepEqual(YAML.parse(result.output), { a: 1 });
});

test('config metadata remains opt-in and its option is strictly boolean', async () => {
  const input = 'count: 2\nflag: true\nemptyList: []\nemptyMap: {}\n';
  const saved = await convert('yaml-to-properties', input, { preserveMetadata: true });
  assert.match(saved.output, /^# @devdesk-properties v1\n/);
  assert.deepEqual(YAML.parse((await convert('properties-to-yaml', saved.output)).output), YAML.parse(input));
  const clean = await convert('yaml-to-properties', input);
  assert.doesNotMatch(clean.output, /@devdesk/);
  assert.ok(clean.warnings.some(w => /空对象、空数组/.test(w)));
  for (const value of ['true', null, 1]) await rejects('config', { mode: 'yaml-to-properties', text: input, preserveMetadata: value }, /布尔/);
});

test('config roundtrips nested types, arrays, nulls, empty containers and literal dotted keys', async () => {
  const source = `server:\n  port: 8080\n  enabled: true\n  fraction: 1.25\n  huge: 123456789012345678901234567890\n  nothing: null\n  empty: ""\n  numericText: "00123"\n  booleanText: "false"\n  nullText: "null"\n  list:\n    - name: first\n      flags: [true, false]\n    - [1, "2", null, [], {}]\n  emptyMap: {}\n  emptyList: []\n"literal.dot": value\n"literal[0]": bracket\n"":\n  "": empty-keys\n"trailing.": {"x.y": 2}\n`;
  const { properties } = await roundtrip(source);
  assert.match(properties.output, /server\.list\[0\]\.name=first/);
  assert.match(properties.output, /literal\\\.dot=value/);
  assert.match(properties.output, /literal\\\[0\\\]=bracket/);
  assert.match(properties.output, /@devdesk/);
  assert.ok(properties.warnings.some(warning => /格式/.test(warning)));
});

test('config supports root arrays and special numeric YAML values', async () => {
  for (const source of ['[]\n', '{}\n', '- 1\n- null\n- [true, "2"]\n- {}\n', 'a: .inf\nb: -.inf\nc: .nan\nd: -0.0\n']) await roundtrip(source);
});

test('config preserves multiline Unicode strings, escapes, whitespace and unusual property keys', async () => {
  const value = {
    'a.b': ' leading and trailing ',
    'back\\slash': 'C:\\path\\file',
    'a:b=c #!': 'value: with = and #! characters',
    'line\nkey': 'one\ntwo\r\nthree\t\f',
    'non\u00a0breaking\u2028space': 'Unicode separators in keys',
    '[0]': 'literal',
    '\\e': '\\n',
    '': { '': ['empty path', { 'x.y': '中文 \u{1f680}' }] },
    scalar: 'true',
    block: 'first\nsecond\n'
  };
  const { properties, yaml } = await roundtrip(YAML.stringify(value));
  assert.deepEqual(YAML.parse(yaml.output), value);
  assert.match(properties.output, /\\n/);
});

test('config retains document, preceding, inline, collection and trailing comments', async () => {
  const source = `# document introduction\n---\n# before server\nserver: # collection inline\n  # before port\n  port: 8080 # port inline\n\n  name: demo # name inline\n# before list\nlist:\n  # before item\n  - first # item inline\n  - null # null inline\n# final note\n`;
  const { properties, yaml } = await roundtrip(source);
  for (const phrase of ['document introduction', 'before server', 'collection inline', 'before port', 'port inline', 'name inline', 'before list', 'before item', 'item inline', 'null inline', 'final note']) {
    assert.ok(properties.output.includes(phrase), phrase);
    assert.equal(yaml.output.split(phrase).length - 1, 1, `${phrase} restored once`);
  }
  assert.match(yaml.output, /port: 8080 # port inline/);
  assert.match(yaml.output, /first # item inline/);
  assert.match(yaml.output, /\n\n\s+name:/);
  const edited = properties.output.replace('# port inline', '# edited inline');
  const restored = await convert('properties-to-yaml', edited);
  assert.match(restored.output, /port: 8080 # edited inline/);
});

test('config properties handles #/! comments, separators, Java escapes and continuations', async () => {
  const source = '# application\n! second comment\nserver.port: 8080\nserver.name = demo\nkey\\:with\\=separators=value\\nline\\tend\nunicode=\\u4e2d\\u6587\njoined=one\\\n    two\\\n\tthree\nwindows=C:\\\\temp\\\\file\nempty\nspaced\\ key = \\ leading trailing \nliteral\\.dot=true\n# footer\n';
  const result = await convert('properties-to-yaml', source);
  assert.deepEqual(YAML.parse(result.output), {
    server: { port: '8080', name: 'demo' }, 'key:with=separators': 'value\nline\tend', unicode: '中文', joined: 'onetwothree', windows: 'C:\\temp\\file', empty: '', 'spaced key': ' leading trailing ', 'literal.dot': 'true'
  });
  for (const phrase of ['application', 'second comment', 'footer']) assert.ok(result.output.includes(phrase));
  assert.match((await convert('properties-to-yaml', '# comment\\\nx=value')).output, /comment\\/);
});

test('config preserves reserved metadata-looking comments without interpreting their content', async () => {
  const source = '# @devdesk-properties v1\n# @devdesk {"type":"sequence","path":[]}\n# @devdesk-comment arbitrary text\na: 1 # @devdesk inline\n';
  const { yaml } = await roundtrip(source);
  for (const phrase of ['@devdesk-properties v1', '@devdesk {"type":"sequence","path":[]}', '@devdesk-comment arbitrary text', '@devdesk inline']) assert.ok(yaml.output.includes(phrase));
  const plain = await convert('properties-to-yaml', '# @devdesk {not metadata without version header}\na=value');
  assert.match(plain.output, /not metadata without version header/);
});

test('config defaults untyped properties to strings and supports human edits', async () => {
  const { output } = await convert('yaml-to-properties', 'count: 2\nflag: true\nitems: [one, two]\n', { preserveMetadata: true });
  const edited = output.replace('count=2', 'count=15').replace('items[1]=two', 'items[1]=edited') + 'new.value=001\n';
  const result = await convert('properties-to-yaml', edited);
  assert.deepEqual(YAML.parse(result.output), { count: 15, flag: true, items: ['one', 'edited'], new: { value: '001' } });
  await rejects('config', { mode: 'properties-to-yaml', text: output.replace('count=2', 'count=not-a-number') }, /整数/);
});

test('config warns for duplicate keys, aliases, tags and sparse arrays', async () => {
  const yamlDup = await convert('yaml-to-properties', 'a: 1\na: 2\n');
  assert.ok(yamlDup.warnings.some(w => /重复键/.test(w)));
  assert.equal(YAML.parse((await convert('properties-to-yaml', yamlDup.output)).output).a, '2');
  const propertiesDup = await convert('properties-to-yaml', 'a=one\na=two\n');
  assert.ok(propertiesDup.warnings.some(w => /重复键/.test(w)));
  assert.equal(YAML.parse(propertiesDup.output).a, 'two');
  const aliases = await roundtrip('defaults: &base\n  value: 1\ncopy: *base\n');
  assert.ok(aliases.properties.warnings.some(w => /别名/.test(w)));
  const tagged = await convert('yaml-to-properties', 'value: !!str 123\n');
  assert.ok(tagged.warnings.some(w => /标签/.test(w)));
  const sparse = await convert('properties-to-yaml', 'a[2]=third\na[0]=first\n');
  assert.deepEqual(YAML.parse(sparse.output), { a: ['first', null, 'third'] });
  assert.ok(sparse.warnings.some(w => /缺失索引/.test(w)));
});

test('config rejects invalid roots, invalid YAML, cycles, ambiguous paths and broken metadata', async () => {
  for (const source of ['hello', 'null', '2', '', '# comments only', 'a: [', '? [a, b]\n: value\n', '1: number-key\n', 'a: &self [*self]\n']) await rejects('config', { mode: 'yaml-to-properties', text: source });
  for (const source of ['a=scalar\na.b=nested', 'a.b=nested\na=scalar', 'a[no]=value', 'a[10001]=value', 'a=\\uXYZ1', '# @devdesk-properties v1\n# @devdesk {oops}', '# @devdesk-properties v1\n# @devdesk {"type":"string"}']) await rejects('config', { mode: 'properties-to-yaml', text: source });
  const reserved = await convert('properties-to-yaml', '__proto__.polluted=yes\nconstructor.name=safe\n');
  assert.equal({}.polluted, undefined);
  assert.equal(YAML.parse(reserved.output).__proto__.polluted, 'yes');
});

test('request retains existing query, encodes Unicode and creates IDEA HTTP files', async () => {
  const p = { method: 'post', url: 'https://example.com/api?old=1#ignored', headers: 'Content-Type: application/json\nX-Token=abc:def=ghi', query: 'name: 张 三\ntag=a&b\ntag=x=y', body: '{"ok":true}', format: 'http' };
  const { output } = await dispatch('request', p);
  assert.equal(output, 'POST https://example.com/api?old=1&name=%E5%BC%A0%20%E4%B8%89&tag=a%26b&tag=x%3Dy\nContent-Type: application/json\nX-Token: abc:def=ghi\n\n{"ok":true}');
  assert.equal(output.split('?').length, 2);
  assert.equal((await dispatch('request', { url: 'https://example.com/path?', query: 'q=value', format: 'http' })).output, 'GET https://example.com/path?q=value\n\n');
  assert.equal((await dispatch('request', { url: 'https://example.com', format: 'http' })).output, 'GET https://example.com/\n\n');
});

test('request shell quoting handles apostrophes, quotes, shell metacharacters and raw bodies', async () => {
  const p = { url: 'https://example.com', headers: 'X-Name: O\'Reilly', body: '{"name":"O\'Reilly","text":"$HOME & `whoami`"}', method: 'POST' };
  const bash = await dispatch('request', { ...p, shell: 'bash' });
  assert.match(bash.output, /^curl /);
  assert.ok(bash.output.includes("O'\\''Reilly"));
  assert.match(bash.output, /--data-raw/);
  const powershell = await dispatch('request', { ...p, shell: 'powershell' });
  assert.match(powershell.output, /curl\.exe /);
  assert.ok(powershell.output.includes("O''Reilly"));
  assert.match(powershell.output, /5\.1.*双引号/);
  const cmd = await dispatch('request', { ...p, shell: 'cmd' });
  assert.match(cmd.output, /^curl\.exe /);
  assert.equal(cmd.output.split('\n').length, 1);
  assert.ok(cmd.output.includes('^&'));
  assert.ok(cmd.output.includes('\\^"'));
  await rejects('request', { ...p, shell: 'cmd', body: 'line1\nline2' }, /多行/);
});

test('request bash escaping passes arguments literally without command substitution', { skip: process.platform === 'win32' }, async () => {
  const body = 'spaces "quotes" \'apostrophe\' $HOME `true` & %PATH%\nlast\\';
  const { output } = await dispatch('request', { method: 'POST', url: 'https://example.com?a=1', body, shell: 'bash' });
  // Replace curl with an inert argv printer; no network request is executed.
  const probe = output.replace(/^curl /, 'node -e \'process.stdout.write(JSON.stringify(process.argv.slice(1)))\' -- ');
  const execution = spawnSync('bash', ['-c', probe], { encoding: 'utf8', timeout: 5000 });
  assert.equal(execution.status, 0, execution.stderr);
  assert.equal(JSON.parse(execution.stdout).at(-1), body);
});

test('request cmd escaping passes literal argv with delayed expansion disabled', { skip: process.platform !== 'win32' }, async () => {
  for (const body of ['a"b & literal %DEVDESK_TEST% !mark! end\\', '" & | < > ( ) ^ % !', 'a\\\\"b\\\\', '@local-file.json', 'two %20 encoded %25 sequences']) {
    const { output } = await dispatch('request', { method: 'POST', url: 'https://example.com?a=1&b=%20', body, shell: 'cmd' });
    const command = output.replace(/^curl\.exe /, 'node -p "JSON.stringify(process.argv.slice(1))" -- ');
    const execution = spawnSync('cmd.exe', ['/d', '/v:off', '/s', '/c', command], {
      encoding: 'utf8', timeout: 5000, windowsVerbatimArguments: true,
      env: { ...process.env, DEVDESK_TEST: 'MUST_NOT_EXPAND' }
    });
    assert.equal(execution.status, 0, execution.stderr);
    const args = JSON.parse(execution.stdout);
    assert.equal(args.at(-1), body);
    assert.equal(args[3], 'https://example.com/?a=1&b=%20');
  }
});

test('request validation rejects malformed headers, methods, URLs and unsupported formats', async () => {
  const p = { url: 'https://example.com' };
  for (const url of ['relative', 'file:///secret', 'https://example.com/a b']) await rejects('request', { ...p, url });
  await rejects('request', { ...p, method: 'GET\r\nInjected' }, /方法/);
  await rejects('request', { ...p, headers: 'Invalid Header: x' }, /名称/);
  await rejects('request', { ...p, headers: 'X: a\0b' }, /控制字符/);
  await rejects('request', { ...p, query: 'missing separator' }, /第 1 行/);
  await rejects('request', { ...p, format: 'fetch' }, /格式/);
});

test('time handles positive/negative seconds, milliseconds and auto detection', async () => {
  const cases = [[0, 'auto', '1970-01-01 00:00:00', 0], [-1, 'seconds', '1969-12-31 23:59:59', -1000], [-1, 'milliseconds', '1969-12-31 23:59:59', -1], [1704067200, 'auto', '2024-01-01 00:00:00', 1704067200000], [1704067200000, 'auto', '2024-01-01 00:00:00', 1704067200000], [-1704067200000, 'auto', '1916-01-02 00:00:00', -1704067200000], [1.5, 'seconds', '1970-01-01 00:00:01', 1500]];
  for (const [value, unit, expected, milliseconds] of cases) {
    const result = await dispatch('time', { mode: 'timestamp', value, unit, timezone: 'utc' });
    assert.equal(result.output, expected);
    assert.equal(result.milliseconds, milliseconds);
    assert.equal(result.seconds, milliseconds / 1000);
    assert.equal(result.iso, new Date(milliseconds).toISOString());
  }
});

test('time strictly validates calendars and supports UTC and local conversion', async () => {
  const leap = await dispatch('time', { mode: 'date', value: '2024-02-29 12:34:56', timezone: 'utc', unit: 'milliseconds' });
  assert.equal(leap.output, String(Date.UTC(2024, 1, 29, 12, 34, 56)));
  assert.equal((await dispatch('time', { mode: 'date', value: '1970-01-01 00:00:00', timezone: 'utc' })).output, '0');
  const ancient = await dispatch('time', { mode: 'date', value: '0099-01-01 00:00:00', timezone: 'utc' });
  assert.match(ancient.iso, /^0099-/);
  const local = await dispatch('time', { mode: 'date', value: '2024-06-15 12:30:00', timezone: 'local' });
  assert.equal(local.milliseconds, new Date(2024, 5, 15, 12, 30, 0).getTime());
  for (const value of ['2023-02-29 00:00:00', '2024-04-31 00:00:00', '2024-13-01 00:00:00', '2024-01-00 00:00:00', '2024-01-01 24:00:00', '2024-01-01 12:60:00', '2024-01-01 12:00:60', '2024-1-1 00:00:00', '2024-01-01T00:00:00']) await rejects('time', { mode: 'date', value, timezone: 'utc' }, /日期/);
  for (const value of ['', null, '123abc', Infinity, '999999999999999999']) await rejects('time', { mode: 'timestamp', value });
});

test('time duration converts seconds and milliseconds to all requested units', async () => {
  for (const [value, unit] of [[86400000, 'milliseconds'], [86400000, 'auto'], [86400, 'seconds']]) {
    const result = await dispatch('time', { mode: 'duration', value, unit });
    assert.equal(result.seconds, 86400);
    assert.equal(result.minutes, 1440);
    assert.equal(result.hours, 24);
    assert.equal(result.days, 1);
  }
  assert.equal((await dispatch('time', { mode: 'duration', value: -1500, unit: 'milliseconds' })).seconds, -1.5);
});

test('codec roundtrips Unicode and BOM and rejects malformed encodings', async () => {
  for (const value of ['', '中文 \u{1f680} café + / & =\n', '\ufeffBOM', '\0']) {
    for (const [encode, decode] of [['url-encode', 'url-decode'], ['base64-encode', 'base64-decode']]) {
      const encoded = await dispatch('codec', { mode: encode, text: value });
      assert.equal((await dispatch('codec', { mode: decode, text: encoded.output })).output, value);
    }
  }
  assert.equal((await dispatch('codec', { mode: 'url-decode', text: 'a+b' })).output, 'a+b');
  assert.equal((await dispatch('codec', { mode: 'base64-decode', text: 'YQ' })).output, 'a');
  assert.equal((await dispatch('codec', { mode: 'base64-decode', text: 'Y Q==\r\n' })).output, 'a');
  for (const value of ['%', '%GG', '%FF', '%E4%B8']) await rejects('codec', { mode: 'url-decode', text: value }, /URL 解码失败/);
  for (const value of ['YQ=', 'Y', '!!!!', 'YWJ=', '/w==']) await rejects('codec', { mode: 'base64-decode', text: value }, /Base64|UTF-8/);
  await rejects('codec', { mode: 'url-encode', text: '\ud800' }, /Unicode/);
});

test('regex returns capture groups and UTF16 positions and supports all-match mode', async () => {
  const result = await dispatch('regex', { pattern: '(a)(b)?', flags: 'gi', text: 'AB a' });
  assert.deepEqual(result, { matches: [{ value: 'AB', index: 0, groups: ['A', 'B'] }, { value: 'a', index: 3, groups: ['a', null] }], total: 2, truncated: false });
  assert.equal((await dispatch('regex', { pattern: 'z', text: 'abc' })).total, 0);
  assert.deepEqual((await dispatch('regex', { pattern: '(?<word>中)', text: '中' })).matches[0].groups, ['中']);
  assert.equal((await dispatch('regex', { pattern: 'b', flags: 'y', text: 'ab' })).total, 0);
});

test('regex caps at 2000, handles empty/zero-width Unicode matches and reports truncation accurately', async () => {
  const exactly = await dispatch('regex', { pattern: 'a', flags: 'g', text: 'a'.repeat(2000) });
  assert.equal(exactly.total, 2000);
  assert.equal(exactly.truncated, false);
  const over = await dispatch('regex', { pattern: 'a', flags: 'g', text: 'a'.repeat(2001) });
  assert.equal(over.total, 2000);
  assert.equal(over.truncated, true);
  const empty = await dispatch('regex', { pattern: '', flags: 'gu', text: '\u{1f680}a' });
  assert.deepEqual(empty.matches.map(match => match.index), [0, 2, 3]);
  assert.deepEqual((await dispatch('regex', { pattern: '(?=a)', flags: 'g', text: 'aaa' })).matches.map(match => match.index), [0, 1, 2]);
  assert.equal((await dispatch('regex', { pattern: '$', text: 'abc' })).total, 1);
  await rejects('regex', { pattern: '[', text: 'abc' }, /正则/);
  await rejects('regex', { pattern: 'a', flags: 'gg', text: 'abc' }, /标志/);
});

test('regex respects missing g flag and reports named capture groups', async () => {
  const single = await dispatch('regex', { pattern: '(?<word>a)', flags: '', text: 'aaa' });
  assert.equal(single.total, 1);
  assert.equal(single.matches[0].namedGroups.word, 'a');
});

test('diff counts added/removed lines and supports ignored leading/trailing whitespace', async () => {
  const result = await dispatch('diff', { before: 'same\nold\n', after: 'same\nnew\nextra\n' });
  assert.equal(result.added, 2);
  assert.equal(result.removed, 1);
  assert.equal(result.parts.filter(part => !part.added).map(part => part.value).join(''), 'same\nold\n');
  assert.equal(result.parts.filter(part => !part.removed).map(part => part.value).join(''), 'same\nnew\nextra\n');
  const ignored = await dispatch('diff', { before: ' x \n', after: 'x\n', ignoreWhitespace: true });
  assert.equal(ignored.added, 0);
  assert.equal(ignored.removed, 0);
  const exact = await dispatch('diff', { before: ' x \n', after: 'x\n', ignoreWhitespace: false });
  assert.equal(exact.added, 1);
  assert.equal(exact.removed, 1);
  assert.deepEqual(await dispatch('diff', { before: '', after: '' }), { parts: [], added: 0, removed: 0 });
  await rejects('diff', { before: '', after: 1 }, /字符串/);
});

test('all core results are JSON serializable', async () => {
  const cases = [
    ['hash', { text: 'a' }], ['cipher', { mode: 'encrypt', algorithm: 'aes-128-cbc', key: 'k'.repeat(16), iv: 'i'.repeat(16), text: 'a' }],
    ['rsa', { mode: 'encrypt', key: rsaKeys.publicKey, text: 'a' }], ['jwt', { mode: 'sign', payload: {}, key: 'a' }], ['password', {}],
    ['config', { mode: 'yaml-to-properties', text: 'number: 9999999999999999999999999\n' }],
    ['request', { url: 'https://example.com' }], ['time', { mode: 'timestamp', value: 0 }], ['codec', { mode: 'url-encode', text: 'x' }],
    ['regex', { pattern: '(a)?b', text: 'b' }], ['diff', { before: 'a', after: 'b' }]
  ];
  for (const [action, p] of cases) {
    const result = await dispatch(action, p);
    assert.deepEqual(JSON.parse(JSON.stringify(result)), result, action);
  }
});
