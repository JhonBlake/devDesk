const { sm4 } = require('sm-crypto');
// Electron uses BoringSSL, which does not provide SM4 through node:crypto.
// Keep the implementation bundled and apply strict PKCS#7 validation here.
function sm4Cbc(mode, input, key, iv) {
  if (key.length !== 16 || iv.length !== 16) throw new Error('SM4 的 KEY 与 IV 必须均为 16 字节');
  const options = { mode: 'cbc', iv: Array.from(iv), padding: 'none', output: 'array' };
  if (mode === 'encrypt') {
    const pad = 16 - input.length % 16;
    const padded = Buffer.concat([input, Buffer.alloc(pad, pad)]);
    return Buffer.from(sm4.encrypt(Array.from(padded), Array.from(key), options));
  }
  if (mode !== 'decrypt') throw new Error('不支持的 SM4 操作');
  if (!input.length || input.length % 16 !== 0) throw new Error('SM4 密文长度必须是 16 字节的正整数倍');
  const plain = Buffer.from(sm4.decrypt(Array.from(input), Array.from(key), options));
  const pad = plain[plain.length - 1];
  if (pad < 1 || pad > 16 || !plain.subarray(-pad).every(byte => byte === pad)) throw new Error('SM4 解密失败：密钥、IV 或密文不正确（PKCS#7 填充校验失败）');
  return plain.subarray(0, -pad);
}
module.exports = { sm4Cbc };
