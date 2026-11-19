const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { sm4Cbc } = require('../src/sm4.cjs');
test('bundled SM4 matches the national standard single-block test vector', () => {
  const key = Buffer.from('0123456789abcdeffedcba9876543210', 'hex');
  const result = sm4Cbc('encrypt', key, key, Buffer.alloc(16));
  assert.equal(result.subarray(0, 16).toString('hex'), '681edf34d206965e86b3e94f536e4246');
  assert.deepEqual(sm4Cbc('decrypt', result, key, Buffer.alloc(16)), key);
});
test('bundled SM4 CBC interoperates with OpenSSL with PKCS7', () => {
  const key = Buffer.from('0123456789abcdef'), iv = Buffer.from('fedcba9876543210');
  for (const text of ['', 'abc', '1234567890123456', '中文 SM4 / 离线工具']) {
    const input = Buffer.from(text);
    const cipher = crypto.createCipheriv('sm4-cbc', key, iv);
    const expected = Buffer.concat([cipher.update(input), cipher.final()]);
    const actual = sm4Cbc('encrypt', input, key, iv);
    assert.deepEqual(actual, expected);
    assert.deepEqual(sm4Cbc('decrypt', expected, key, iv), input);
  }
});
test('SM4 rejects truncated ciphertext and invalid padding', () => {
  assert.throws(() => sm4Cbc('decrypt', Buffer.alloc(3), Buffer.alloc(16), Buffer.alloc(16)), /长度/);
  const cipher = crypto.createCipheriv('sm4-cbc', Buffer.alloc(16), Buffer.alloc(16));
  cipher.setAutoPadding(false);
  const invalid = Buffer.concat([cipher.update(Buffer.alloc(16)), cipher.final()]);
  assert.throws(() => sm4Cbc('decrypt', invalid, Buffer.alloc(16), Buffer.alloc(16)), /填充/);
});
