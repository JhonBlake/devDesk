'use strict';

const crypto = require('node:crypto');
const { promisify, TextDecoder } = require('node:util');
const YAML = require('yaml');
const { diffLines } = require('diff');
const { sm4Cbc } = require('./sm4.cjs');
const { parseRequest } = require('./request-import.cjs');
const { cron } = require('./cron.cjs');
const { sql } = require('./sql-tools.cjs');
const { textBatch } = require('./text-tools.cjs');
const { structuralDiff } = require('./structural-diff.cjs');
const generateKeyPair = promisify(crypto.generateKeyPair);

function fail(message) { throw new Error(message); }
function check(condition, message) { if (!condition) fail(message); }
function text(value, name = '文本', fallback) {
  if (value === undefined && fallback !== undefined) return fallback;
  check(typeof value === 'string', `${name}必须是字符串`);
  check(value.length <= 10_000_000, `${name}过长（最多 1000 万字符）`);
  return value;
}
function choice(value, choices, name, fallback) {
  const selected = value === undefined ? fallback : value;
  check(choices.includes(selected), `${name}仅支持：${choices.join('、')}`);
  return selected;
}
function integer(value, min, max, name, fallback) {
  const n = value === undefined ? fallback : Number(value);
  check(value !== '' && value !== null && typeof value !== 'boolean' && Number.isInteger(n) && n >= min && n <= max,
    `${name}必须是 ${min}～${max} 的整数`);
  return n;
}
function boolean(value, fallback, name) {
  check(value === undefined || typeof value === 'boolean', `${name}必须是布尔值`);
  return value === undefined ? fallback : value;
}
function bytes(value, encoding, name) {
  const input = text(value, name);
  if (encoding === 'utf8') return Buffer.from(input, 'utf8');
  if (encoding === 'hex') {
    check(/^(?:[0-9a-fA-F]{2})*$/.test(input), `${name}不是有效的十六进制（必须为偶数位）`);
    return Buffer.from(input, 'hex');
  }
  if (encoding === 'base64') {
    const compact = input.replace(/[\t\r\n ]/g, '');
    check(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}(?:==)?|[A-Za-z0-9+/]{3}=?)?$/.test(compact),
      `${name}不是有效的 Base64`);
    const result = Buffer.from(compact, 'base64');
    check(result.toString('base64').replace(/=+$/, '') === compact.replace(/=+$/, ''), `${name}不是规范的 Base64`);
    return result;
  }
  fail(`${name}编码不受支持`);
}
function utf8(buffer, name = '结果') {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer); }
  catch { fail(`${name}不是有效的 UTF-8 文本`); }
}

function hash(p) {
  const algorithm = choice(p.algorithm, ['md5', 'sha1', 'sha256', 'sha512'], '摘要算法', 'sha256');
  const encoding = choice(p.encoding, ['hex', 'base64'], '输出编码', 'hex');
  return { output: crypto.createHash(algorithm).update(text(p.text)).digest(encoding) };
}

function cipher(p) {
  const mode = choice(p.mode, ['encrypt', 'decrypt'], '加密模式');
  const algorithm = choice(p.algorithm, ['aes-256-cbc', 'aes-128-cbc', 'aes-256-gcm', 'sm4-cbc'], '加密算法');
  const keyEncoding = choice(p.keyEncoding, ['utf8', 'hex', 'base64'], '密钥编码', 'utf8');
  const inputEncoding = choice(p.inputEncoding, ['base64', 'hex'], '密文输入编码', 'base64');
  const outputEncoding = choice(p.outputEncoding, ['base64', 'hex'], '密文输出编码', 'base64');
  check(algorithm === 'sm4-cbc' || crypto.getCiphers().includes(algorithm), `当前运行环境不支持 ${algorithm}`);
  const key = bytes(p.key, keyEncoding, '密钥');
  const iv = bytes(p.iv, keyEncoding, 'IV');
  const gcm = algorithm === 'aes-256-gcm';
  const keyLength = algorithm.startsWith('aes-256') ? 32 : 16;
  check(key.length === keyLength, `密钥必须为 ${keyLength} 字节，当前为 ${key.length} 字节`);
  check(iv.length === (gcm ? 12 : 16), `IV 必须为 ${gcm ? 12 : 16} 字节，当前为 ${iv.length} 字节`);
  const input = mode === 'encrypt' ? Buffer.from(text(p.text), 'utf8') : bytes(p.text, inputEncoding, '密文');
  if (algorithm === 'sm4-cbc') {
    const result = sm4Cbc(mode, input, key, iv);
    return { output: mode === 'encrypt' ? result.toString(outputEncoding) : utf8(result, '解密结果') };
  }
  let tag;
  if (gcm && mode === 'decrypt') {
    check(typeof p.tag === 'string' && p.tag.length > 0, 'GCM 解密必须提供 Base64 认证标签 tag');
    tag = bytes(p.tag, 'base64', 'GCM 认证标签');
    check(tag.length === 16, 'GCM 认证标签必须为 16 字节');
  }
  let output;
  let engine;
  try {
    const options = gcm ? { authTagLength: 16 } : undefined;
    engine = mode === 'encrypt' ? crypto.createCipheriv(algorithm, key, iv, options) : crypto.createDecipheriv(algorithm, key, iv, options);
    if (tag) engine.setAuthTag(tag);
    output = Buffer.concat([engine.update(input), engine.final()]);
  } catch { fail(mode === 'decrypt' ? '解密失败：请检查密钥、IV、密文和认证标签，数据也可能已被篡改' : '加密失败：请检查算法、密钥和 IV'); }
  if (mode === 'decrypt') return { output: utf8(output, '解密结果') };
  return { output: output.toString(outputEncoding), ...(gcm ? { tag: engine.getAuthTag().toString('base64') } : {}) };
}

async function rsaGenerate(p) {
  const bits = integer(p.bits, 2048, 4096, 'RSA 位数', 2048);
  check([2048, 3072, 4096].includes(bits), 'RSA 位数仅支持 2048、3072、4096');
  return generateKeyPair('rsa', {
    modulusLength: bits,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
}
function asymmetricKey(value, privateKey, algorithm) {
  let key;
  try { key = privateKey ? crypto.createPrivateKey(text(value, '私钥')) : crypto.createPublicKey(text(value, '公钥')); }
  catch { fail(`无法读取 ${privateKey ? 'PEM 私钥（不支持加密私钥）' : 'PEM 公钥'}`); }
  if (algorithm === 'ES256') {
    check(key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1', 'ES256 必须使用 P-256（prime256v1）椭圆曲线密钥');
  } else {
    check(key.asymmetricKeyType === 'rsa', '必须使用 RSA 密钥（不支持 RSA-PSS 专用密钥）');
    check(key.asymmetricKeyDetails?.modulusLength >= 2048, 'RSA 密钥长度至少为 2048 位');
  }
  return key;
}
function rsa(p) {
  const mode = choice(p.mode, ['encrypt', 'decrypt'], 'RSA 模式');
  const key = asymmetricKey(p.key, mode === 'decrypt', 'RS256');
  const options = { key, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' };
  const input = mode === 'encrypt' ? Buffer.from(text(p.text), 'utf8') : bytes(p.text, 'base64', 'RSA 密文');
  if (mode === 'encrypt') {
    const maximum = Math.ceil(key.asymmetricKeyDetails.modulusLength / 8) - 66;
    check(input.length <= maximum, `RSA OAEP-SHA256 明文最多 ${maximum} 字节，当前为 ${input.length} 字节`);
  }
  let output;
  try { output = mode === 'encrypt' ? crypto.publicEncrypt(options, input) : crypto.privateDecrypt(options, input); }
  catch { fail('RSA 处理失败：请检查密钥和密文（使用 OAEP-SHA256）'); }
  return { output: mode === 'encrypt' ? output.toString('base64') : utf8(output, 'RSA 解密结果') };
}

const JWT_ALGORITHMS = { HS256: 'sha256', HS384: 'sha384', HS512: 'sha512', RS256: 'sha256', ES256: 'sha256' };
function jsonObject(value, name) {
  let parsed = value;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { fail(`${name}不是有效的 JSON`); }
  }
  check(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed), `${name}必须是 JSON 对象`);
  try {
    const serialized = JSON.stringify(parsed);
    check(serialized !== undefined, `${name}无法序列化`);
    return JSON.parse(serialized);
  } catch { fail(`${name}必须是可序列化的 JSON 对象`); }
}
function base64url(value, name) {
  check(typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value), `${name}不是有效的 Base64URL`);
  const decoded = Buffer.from(value, 'base64url');
  check(decoded.toString('base64url') === value, `${name}不是规范的 Base64URL`);
  return decoded;
}
function jwtKey(value, algorithm, signing) {
  if (!algorithm.startsWith('HS')) return asymmetricKey(value, signing, algorithm);
  const key = text(value, 'HMAC 密钥');
  check(key.length > 0, 'HMAC 密钥不能为空');
  check(!/-----BEGIN [^-]*KEY-----/.test(key), 'HMAC 不允许使用 PEM 公私钥，以防止 JWT 算法混淆');
  return Buffer.from(key, 'utf8');
}
function jwt(p) {
  const mode = choice(p.mode, ['decode', 'sign', 'verify'], 'JWT 模式');
  if (mode === 'sign') {
    const algorithm = choice(p.algorithm, Object.keys(JWT_ALGORITHMS), 'JWT 算法', 'HS256');
    const payload = jsonObject(p.payload, 'JWT 载荷');
    const inputHeader = jsonObject(p.header === undefined || p.header === '' ? {} : p.header, 'JWT 头部');
    check(inputHeader.alg === undefined || inputHeader.alg === algorithm, 'JWT 头部 alg 必须与所选算法一致，禁止 none');
    check(inputHeader.crit === undefined && inputHeader.b64 === undefined, '不支持 JWT crit 或 b64 扩展头部');
    const header = { typ: 'JWT', ...inputHeader, alg: algorithm };
    const data = Buffer.from(`${Buffer.from(JSON.stringify(header)).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`);
    const key = jwtKey(p.key, algorithm, true);
    const signature = algorithm.startsWith('HS')
      ? crypto.createHmac(JWT_ALGORITHMS[algorithm], key).update(data).digest()
      : crypto.sign(JWT_ALGORITHMS[algorithm], data, { key, dsaEncoding: 'ieee-p1363' });
    return { output: `${data.toString()}.${signature.toString('base64url')}` };
  }
  const parts = text(p.token, 'JWT').trim().split('.');
  check(parts.length === 3, 'JWT 必须包含以点分隔的头部、载荷和签名三部分');
  const header = jsonObject(utf8(base64url(parts[0], 'JWT 头部')), 'JWT 头部');
  const payload = jsonObject(utf8(base64url(parts[1], 'JWT 载荷')), 'JWT 载荷');
  check(typeof header.alg === 'string' && header.alg.toLowerCase() !== 'none', 'JWT 禁止 none 或缺失的签名算法');
  const signature = base64url(parts[2], 'JWT 签名');
  const parsed = { header, payload, signature: parts[2] };
  if (mode === 'decode') return { ...parsed, output: JSON.stringify(parsed, null, 2), message: '仅解析 JWT 内容，未验证签名或有效期；请勿据此信任载荷' };
  const algorithm = choice(p.algorithm, Object.keys(JWT_ALGORITHMS), 'JWT 算法', 'HS256');
  const invalid = message => ({ ...parsed, valid: false, message });
  if (header.alg !== algorithm) return invalid('签名未验证：令牌 alg 与所选算法不一致，已拒绝以防止算法混淆');
  if (header.crit !== undefined || header.b64 !== undefined) return invalid('签名未验证：不支持 crit 或 b64 扩展头部');
  const key = jwtKey(p.key, algorithm, false);
  const data = Buffer.from(`${parts[0]}.${parts[1]}`);
  let valid;
  try {
    if (algorithm.startsWith('HS')) {
      const expected = crypto.createHmac(JWT_ALGORITHMS[algorithm], key).update(data).digest();
      valid = expected.length === signature.length && crypto.timingSafeEqual(expected, signature);
    } else {
      valid = (algorithm !== 'ES256' || signature.length === 64) && crypto.verify(JWT_ALGORITHMS[algorithm], data, { key, dsaEncoding: 'ieee-p1363' }, signature);
    }
  } catch { valid = false; }
  if (!valid) return invalid('签名验证失败：密钥不匹配或令牌已被篡改');
  for (const claim of ['exp', 'nbf']) {
    if (payload[claim] !== undefined && (typeof payload[claim] !== 'number' || !Number.isFinite(payload[claim]))) {
      return invalid(`签名有效，但 ${claim} 必须是以秒为单位的数值时间戳`);
    }
  }
  const now = Date.now() / 1000;
  if (payload.exp !== undefined && now >= payload.exp) return invalid('签名有效，但令牌已过期（exp）');
  if (payload.nbf !== undefined && now < payload.nbf) return invalid('签名有效，但令牌尚未生效（nbf）');
  return { ...parsed, valid: true, message: '签名有效，exp / nbf 时间声明校验通过（如有）；未校验签发者或受众' };
}

function password(p) {
  const length = integer(p.length, 4, 256, '密码长度', 16);
  const count = integer(p.count, 1, 100, '密码数量', 5);
  const exclude = boolean(p.excludeSimilar, true, '排除相似字符');
  const options = { upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'abcdefghijklmnopqrstuvwxyz', digits: '0123456789', symbols: '!@#$%^&*()-_=+[]{};:,.?/~' };
  const groups = Object.entries(options).filter(([name]) => boolean(p[name], true, name)).map(([, chars]) => exclude ? chars.replace(/[Il1O0o]/g, '') : chars);
  check(groups.length > 0, '至少启用一种字符类型');
  check(length >= groups.length, '密码长度不足以包含每种已启用字符类型');
  const alphabet = groups.join('');
  const passwords = Array.from({ length: count }, () => {
    const chars = groups.map(group => group[crypto.randomInt(group.length)]);
    while (chars.length < length) chars.push(alphabet[crypto.randomInt(alphabet.length)]);
    for (let i = chars.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
  });
  // Conservative entropy lower bound before shuffling, not a uniform-output claim.
  const entropy = Math.floor(((length - groups.length) * Math.log2(alphabet.length) + groups.reduce((sum, group) => sum + Math.log2(group.length), 0)) * 100) / 100;
  return { output: passwords.join('\n'), passwords, entropy };
}

// Properties remain editable. Escaped dots/brackets are literal map keys; [n]
// addresses arrays. Reserved metadata comments preserve containers and scalar types.
const META_HEADER = '# @devdesk-properties v1';
const META_PREFIX = '# @devdesk ';
const COMMENT_FIELDS = ['commentBefore', 'comment', 'keyCommentBefore', 'keyComment'];
const FORMAT_WARNING = '类型、数组和注释位置通过 @devdesk 元数据尽力保留；缩进、引号、空行数量等原始格式不保证完全一致';
function escapeProperty(value, key = false) {
  return String(value).replace(/[\\\n\r\t\f:=#! .\[\]]/g, (char, offset) => {
    const controls = { '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\f': '\\f' };
    if (controls[char]) return controls[char];
    if (key || (char === ' ' && offset === 0)) return `\\${char}`;
    return char;
  });
}
function propertyPath(path) {
  return path.map((part, index) => typeof part === 'number' ? `[${part}]` : `${index ? '.' : ''}${part === '' ? '\\e' : escapeProperty(part, true)}`).join('');
}
function scalarType(value) {
  if (value === null) return 'null';
  if (typeof value === 'bigint') return 'integer';
  return typeof value;
}
function scalarText(value) {
  if (value === null) return 'null';
  if (Number.isNaN(value)) return '.nan';
  if (value === Infinity) return '.inf';
  if (value === -Infinity) return '-.inf';
  if (Object.is(value, -0)) return '-0';
  return String(value);
}
function yamlToProperties(source, preserveMetadata = false) {
  const doc = YAML.parseDocument(source, { uniqueKeys: false, intAsBigInt: true, keepSourceTokens: true });
  check(doc.errors.length === 0, `YAML 解析失败：${doc.errors.map(error => error.message).join('；')}`);
  check(YAML.isMap(doc.contents) || YAML.isSeq(doc.contents), 'YAML 根节点必须是对象或数组，不能是标量或空文档');
  const warnings = [preserveMetadata ? FORMAT_WARNING : '未添加辅助标记；普通 Properties 的值在转回 YAML 时按字符串处理，空对象、空数组和原始注释位置无法精确还原', ...doc.warnings.map(w => `YAML 提示：${w.message}`)];
  const lines = preserveMetadata ? [META_HEADER] : [];
  // Keep a user's literal version-marker comment readable without activating the
  // metadata reader when this clean output is converted back to YAML.
  const commentLine = line => preserveMetadata && line.startsWith(' @devdesk')
    ? `# @devdesk-comment ${JSON.stringify(line)}`
    : !preserveMetadata && `#${line}` === META_HEADER ? `# ${line}` : `#${line}`;
  function emit(meta, node, key) {
    const comments = { commentBefore: node?.commentBefore, comment: node?.comment, keyCommentBefore: key?.commentBefore, keyComment: key?.comment };
    if (node?.spaceBefore) { lines.push(''); meta.spaceBefore = true; }
    if (key?.spaceBefore) { lines.push(''); meta.keySpaceBefore = true; }
    for (const field of preserveMetadata ? COMMENT_FIELDS : ['keyCommentBefore', 'keyComment', 'commentBefore', 'comment']) {
      if (!preserveMetadata && meta.type === 'document' && field === 'comment') continue;
      if (comments[field] != null) {
        const values = comments[field].split('\n');
        lines.push(...values.map(commentLine));
        if (!preserveMetadata && (meta.type === 'document' || (['map', 'sequence'].includes(meta.type) && field.startsWith('key')))) lines.push('');
        (meta.comments ||= []).push([field, values.length]);
      }
    }
    if (preserveMetadata) lines.push(`${META_PREFIX}${JSON.stringify(meta)}`);
  }
  emit({ type: 'document' }, doc);
  let visited = 0;
  let structureBudget = 0;
  const ancestors = new Set();
  function visit(original, path, key) {
    check(path.length <= 64 && ++visited <= 50_000, 'YAML 结构过深或节点过多（最多 64 层、50000 节点）');
    structureBudget += path.length + 1;
    check(structureBudget <= 200_000, 'YAML 结构过大，请减少节点或嵌套层数');
    let node = original;
    if (YAML.isAlias(node)) {
      warnings.push('YAML 别名已展开，锚点和别名关系无法保留');
      node = node.resolve(doc);
      check(node, 'YAML 别名无法解析');
    }
    check(!ancestors.has(node), '不支持循环 YAML 别名');
    if (node?.anchor) warnings.push('YAML 锚点名称无法保留');
    if (node?.tag) warnings.push('YAML 显式标签写法无法保留，仅保留解析后的值和基本类型');
    if (YAML.isMap(node) || YAML.isSeq(node)) {
      emit({ type: YAML.isMap(node) ? 'map' : 'sequence', path }, node, key);
      ancestors.add(node);
      if (YAML.isMap(node)) {
        const keys = new Map();
        for (const pair of node.items) {
          check(YAML.isScalar(pair.key) && typeof pair.key.value === 'string', '仅支持字符串 YAML 映射键；复杂键或非字符串键请先转换为字符串');
          if (keys.has(pair.key.value)) warnings.push(`重复键 ${propertyPath([...path, pair.key.value])}：使用最后一个值`);
          keys.set(pair.key.value, pair);
        }
        for (const [name, pair] of keys) visit(pair.value, [...path, name], pair.key);
      } else {
        check(node.items.length <= 10001, 'YAML 数组最多支持 10001 个元素');
        node.items.forEach((item, index) => visit(item, [...path, index]));
      }
      ancestors.delete(node);
    } else {
      const value = node == null ? null : node.value;
      const type = scalarType(value);
      check(['string', 'boolean', 'number', 'integer', 'null'].includes(type), '不支持该 YAML 标量类型');
      emit({ type }, node, key);
      lines.push(`${propertyPath(path)}=${escapeProperty(scalarText(value))}`);
    }
  }
  visit(doc.contents, []);
  if (!preserveMetadata && doc.comment != null) {
    if (lines.length && lines.at(-1) !== '') lines.push('');
    lines.push(...doc.comment.split('\n').map(commentLine));
  }
  return { output: `${lines.join('\n')}\n`, warnings: [...new Set(warnings)] };
}
function propertyTokens(raw, key = false) {
  const tokens = [];
  const controls = { n: '\n', r: '\r', t: '\t', f: '\f' };
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== '\\') { tokens.push({ char: raw[i], escaped: false }); continue; }
    check(++i < raw.length, 'Properties 转义不完整');
    let char = raw[i];
    if (char === 'u') {
      const code = raw.slice(i + 1, i + 5);
      check(/^[\da-fA-F]{4}$/.test(code), 'Properties Unicode 转义必须是 \\u 后跟四位十六进制');
      char = String.fromCharCode(parseInt(code, 16));
      i += 4;
    } else if (Object.hasOwn(controls, char)) char = controls[char];
    else if (key && char === 'e') char = '';
    tokens.push({ char, escaped: true });
  }
  return tokens;
}
function parsePropertyPath(raw) {
  const tokens = propertyTokens(raw, true);
  const path = [];
  let i = 0;
  const is = char => tokens[i]?.char === char && !tokens[i].escaped;
  function name() {
    let part = '';
    while (i < tokens.length && !is('.') && !is('[')) {
      check(!is(']'), 'Properties 键中的字面方括号必须使用反斜杠转义');
      part += tokens[i++].char;
    }
    path.push(part);
  }
  if (!is('[')) name();
  while (i < tokens.length) {
    if (is('.')) { i++; name(); }
    else if (is('[')) {
      i++;
      let index = '';
      while (i < tokens.length && !is(']')) index += tokens[i++].char;
      check(is(']') && /^(0|[1-9]\d*)$/.test(index) && Number(index) <= 10000, 'Properties 数组索引必须是 0～10000；字面方括号请转义');
      i++;
      path.push(Number(index));
      check(i === tokens.length || is('.') || is('['), 'Properties 数组索引后的键路径无效');
    } else fail('Properties 键路径无效');
  }
  check(path.length > 0 && path.length <= 64, 'Properties 路径必须包含 1～64 层');
  return path;
}
function splitProperty(line) {
  let i = 0;
  while (i < line.length) {
    if (line[i] === '\\') { i += 2; continue; }
    if (/[ \t\f=:]/.test(line[i])) break;
    i++;
  }
  const key = line.slice(0, i);
  let cursor = i;
  while (/[ \t\f]/.test(line[cursor] || '\0')) cursor++;
  if (line[cursor] === '=' || line[cursor] === ':') cursor++;
  while (/[ \t\f]/.test(line[cursor] || '\0')) cursor++;
  return [key, propertyTokens(line.slice(cursor)).map(t => t.char).join('')];
}
function typedProperty(value, type) {
  if (type === 'string') return value;
  const trimmed = value.trim();
  if (type === 'null') { check(['null', '~', ''].includes(trimmed), 'null 元数据对应的属性值必须为 null、~ 或空值'); return null; }
  if (type === 'boolean') { check(/^(true|false)$/.test(trimmed), '布尔类型属性值必须为 true 或 false'); return trimmed === 'true'; }
  if (type === 'integer') { check(/^[+-]?\d+$/.test(trimmed), '整数类型属性值无效；如需文本，请将元数据 type 改为 string'); return BigInt(trimmed); }
  check(type === 'number', 'Properties 元数据包含未知的标量类型');
  if (/^[+-]?\.inf$/i.test(trimmed)) return trimmed[0] === '-' ? -Infinity : Infinity;
  if (/^\.nan$/i.test(trimmed)) return NaN;
  check(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed) && Number.isFinite(Number(trimmed)), '数值类型属性值无效；如需文本，请将元数据 type 改为 string');
  return Number(trimmed);
}
function propertiesToYaml(source) {
  const warnings = [];
  const doc = new YAML.Document();
  let root = null;
  let pendingComments = [];
  let pendingBlank = false;
  let pendingMeta = null;
  let metadataEnabled = false;
  let structureBudget = 0;
  const seen = new Set();
  const lines = source.split(/\r\n|\n|\r/);
  function comments(meta = {}) {
    const result = {};
    const descriptors = meta.comments || [];
    check(Array.isArray(descriptors), 'Properties 注释元数据无效');
    let required = 0;
    for (const item of descriptors) {
      check(Array.isArray(item) && COMMENT_FIELDS.includes(item[0]) && Number.isInteger(item[1]) && item[1] >= 0, 'Properties 注释元数据无效');
      required += item[1];
    }
    check(required <= pendingComments.length, 'Properties 元数据引用的注释已缺失，请同步更新或删除 comments 字段');
    const ordinary = pendingComments.slice(0, pendingComments.length - required);
    let offset = ordinary.length;
    for (const [field, count] of descriptors) {
      result[field] = pendingComments.slice(offset, offset + count).join('\n');
      offset += count;
    }
    if (ordinary.length) result.commentBefore = [...ordinary, ...(result.commentBefore === undefined ? [] : [result.commentBefore])].join('\n');
    if (pendingBlank || meta.spaceBefore) result.spaceBefore = true;
    if (meta.keySpaceBefore) result.keySpaceBefore = true;
    pendingComments = [];
    pendingBlank = false;
    return result;
  }
  function apply(node, key, fields) {
    for (const name of ['commentBefore', 'comment', 'spaceBefore']) if (fields[name] !== undefined) node[name] = fields[name];
    for (const [name, target] of [['keyCommentBefore', 'commentBefore'], ['keyComment', 'comment'], ['keySpaceBefore', 'spaceBefore']]) {
      if (fields[name] !== undefined) {
        if (key) key[target] = fields[name];
        else if (target !== 'spaceBefore') node[target] = [node[target], fields[name]].filter(v => v !== undefined).join('\n');
      }
    }
  }
  function container(type) { return type === 'sequence' ? new YAML.YAMLSeq() : new YAML.YAMLMap(); }
  function compatible(node, segment) { return typeof segment === 'number' ? YAML.isSeq(node) : YAML.isMap(node); }
  function assign(path, value, fields, isContainer) {
    check(Array.isArray(path) && path.length <= 64 && path.every(part => typeof part === 'string' || (Number.isInteger(part) && part >= 0 && part <= 10000)), 'Properties 元数据路径无效');
    structureBudget += path.length + 1;
    check(structureBudget <= 200_000, 'Properties 结构过大，请减少属性或嵌套层数');
    if (path.length === 0) {
      check(isContainer, 'Properties 根节点不能是标量');
      if (root) check(root.constructor === value.constructor, 'Properties 根节点类型冲突');
      else root = value;
      apply(root, null, fields);
      return;
    }
    if (!root) root = container(typeof path[0] === 'number' ? 'sequence' : 'map');
    let parent = root;
    for (let i = 0; i < path.length; i++) {
      const segment = path[i];
      check(compatible(parent, segment), `Properties 路径类型冲突：${propertyPath(path)}`);
      let child;
      let key;
      let pair;
      if (YAML.isMap(parent)) {
        pair = parent.items.find(item => item.key.value === segment);
        key = pair?.key || new YAML.Scalar(segment);
        child = pair?.value;
      } else child = parent.items[segment];
      const final = i === path.length - 1;
      let next = child;
      if (final) {
        if (isContainer && child) {
          check(child.constructor === value.constructor, `Properties 对象与标量冲突：${propertyPath(path)}`);
        } else {
          check(!YAML.isCollection(child), `Properties 对象与标量冲突：${propertyPath(path)}`);
          next = value;
        }
        apply(next, key, fields);
      } else if (!child) next = container(typeof path[i + 1] === 'number' ? 'sequence' : 'map');
      if (YAML.isMap(parent)) {
        if (pair) pair.value = next;
        else parent.items.push(new YAML.Pair(key, next));
      } else {
        if (segment > parent.items.length) {
          warnings.push('数组存在缺失索引，已用 null 填充');
          structureBudget += segment - parent.items.length;
          check(structureBudget <= 200_000, 'Properties 稀疏数组过大，请减少缺失索引');
        }
        while (parent.items.length < segment) parent.items.push(undefined);
        parent.items[segment] = next;
      }
      parent = next;
    }
  }
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    let line = lines[lineIndex].replace(/^[ \t\f]+/, '');
    if (!line) {
      if (!metadataEnabled && pendingComments.length && !root && seen.size === 0) {
        // A leading comment block separated by a blank line is a document heading,
        // not a comment on the first scalar deep inside a flattened property path.
        doc.commentBefore = [doc.commentBefore, pendingComments.join('\n')].filter(value => value != null).join('\n\n');
        pendingComments = [];
        pendingBlank = false;
      } else if (!metadataEnabled && pendingComments.length) {
        if (lineIndex < lines.length - 1 && pendingComments.at(-1) !== '') pendingComments.push('');
      } else if (lineIndex < lines.length - 1) pendingBlank = true;
      continue;
    }
    if (line === META_HEADER) { metadataEnabled = true; continue; }
    if (/^[#!]/.test(line)) {
      if (metadataEnabled && line.startsWith('# @devdesk-comment ')) {
        let comment;
        try { comment = JSON.parse(line.slice('# @devdesk-comment '.length)); } catch { fail('Properties 转义注释不是有效 JSON'); }
        check(typeof comment === 'string' && !/[\r\n]/.test(comment), 'Properties 转义注释必须是单行字符串');
        pendingComments.push(comment);
      } else if (metadataEnabled && line.startsWith(META_PREFIX)) {
        check(!pendingMeta, 'Properties 标量元数据后缺少属性行');
        let meta;
        try { meta = JSON.parse(line.slice(META_PREFIX.length)); } catch { fail(`第 ${lineIndex + 1} 行 Properties 元数据不是有效 JSON`); }
        check(meta && typeof meta === 'object' && !Array.isArray(meta), 'Properties 元数据必须是对象');
        const fields = comments(meta);
        if (meta.type === 'document') {
          if (doc.commentBefore != null && fields.commentBefore !== undefined) fields.commentBefore = `${doc.commentBefore}\n\n${fields.commentBefore}`;
          apply(doc, null, fields);
        } else if (['map', 'sequence'].includes(meta.type)) assign(meta.path, container(meta.type), fields, true);
        else {
          check(['string', 'integer', 'number', 'boolean', 'null'].includes(meta.type), 'Properties 元数据 type 无效');
          pendingMeta = { type: meta.type, fields };
        }
      } else pendingComments.push(line.slice(1));
      continue;
    }
    while ((line.match(/\\+$/)?.[0].length || 0) % 2 === 1) {
      line = line.slice(0, -1);
      if (lineIndex + 1 >= lines.length) { warnings.push('最后一行的续行反斜杠没有后续内容，已移除'); break; }
      line += lines[++lineIndex].replace(/^[ \t\f]+/, '');
    }
    const [rawKey, value] = splitProperty(line);
    const path = parsePropertyPath(rawKey);
    const id = JSON.stringify(path);
    if (seen.has(id)) warnings.push(`重复键 ${propertyPath(path)}：使用最后一个值`);
    seen.add(id);
    const fields = pendingMeta?.fields || {};
    const extra = comments();
    const commentField = pendingMeta ? 'commentBefore' : 'keyCommentBefore';
    if (extra.commentBefore !== undefined) fields[commentField] = [fields[commentField], extra.commentBefore].filter(v => v !== undefined).join('\n');
    if (extra.spaceBefore) fields[pendingMeta ? 'spaceBefore' : 'keySpaceBefore'] = true;
    const scalar = new YAML.Scalar(typedProperty(value, pendingMeta?.type || 'string'));
    // Keep floats distinct from integer scalars, including negative zero.
    if (pendingMeta?.type === 'number' && Number.isInteger(scalar.value)) scalar.minFractionDigits = 1;
    assign(path, scalar, fields, false);
    pendingMeta = null;
  }
  check(!pendingMeta, 'Properties 标量元数据后缺少属性行');
  if (pendingComments.length) doc.comment = [doc.comment, pendingComments.join('\n')].filter(v => v != null).join('\n');
  doc.contents = root || new YAML.YAMLMap();
  warnings.unshift(metadataEnabled ? FORMAT_WARNING : '普通 Properties 的值按字符串处理；标题与属性注释保留为独立行，原始排版不保证逐字一致');
  return { output: doc.toString({ lineWidth: 0 }), warnings: [...new Set(warnings)] };
}
function config(p) {
  const mode = choice(p.mode, ['yaml-to-properties', 'properties-to-yaml'], '配置转换模式');
  const preserveMetadata = boolean(p.preserveMetadata, false, '保留还原信息');
  return mode === 'yaml-to-properties' ? yamlToProperties(text(p.text), preserveMetadata) : propertiesToYaml(text(p.text));
}

function keyValueLines(source, name, trim = value => value.trim()) {
  return text(source, name, '').split(/\r\n|\n|\r/).flatMap((raw, index) => {
    const line = trim(raw);
    if (!line || line.startsWith('#')) return [];
    const separator = line.search(/[:=]/);
    check(separator > 0, `${name}第 ${index + 1} 行必须使用“键:值”或“键=值”`);
    const key = trim(line.slice(0, separator));
    check(key.length > 0, `${name}第 ${index + 1} 行缺少键`);
    return [[key, trim(line.slice(separator + 1))]];
  });
}
function shellQuote(value, shell) {
  check(!value.includes('\0'), '命令行参数不能包含 NUL 字符');
  if (shell === 'bash') return `'${value.replace(/'/g, `'\\''`)}'`;
  if (shell === 'powershell') {
    check(!/[\u2018\u2019]/.test(value), 'PowerShell 弯单引号定界语义暂不支持，请选择 Bash 或 HTTP Client');
    return `'${value.replace(/'/g, "''")}'`;
  }
  check(!/[\r\n]/.test(value), 'cmd 单行命令不支持多行参数或请求体，请选择 PowerShell、bash 或 .http');
  // Escape the Windows CRT argument first, then cmd metacharacters. The generated
  // form targets interactive cmd with delayed expansion disabled, not .bat files.
  const argument = `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
  return argument.replace(/["&|<>()^%!]/g, char => `^${char}`);
}
function request(p) {
  if (p.mode === 'import') return parseRequest(p);
  const imported = p.bodyPresent !== undefined;
  const bodyPresent = boolean(p.bodyPresent, false, '请求体存在标记');
  const suppliedMethod = text(p.method, 'HTTP 方法', 'GET');
  // Imported custom methods are case-sensitive; preserve legacy uppercasing otherwise.
  const method = imported ? suppliedMethod : suppliedMethod.toUpperCase();
  check(/^[!#$%&'*+.^_`|~\da-z-]+$/i.test(method), 'HTTP 方法包含无效字符');
  const format = choice(p.format, ['curl', 'http'], '请求格式', 'curl');
  const shell = choice(p.shell, ['powershell', 'cmd', 'bash'], '终端类型', 'powershell');
  let parsed;
  const rawUrl = text(p.url, 'URL').trim();
  check(!/[\u0000-\u0020\u007f]/.test(rawUrl), 'URL 包含空白或控制字符，请先进行 URL 编码');
  try { parsed = new URL(rawUrl); } catch { fail('URL 无效，请提供完整的 http:// 或 https:// 地址'); }
  check(['http:', 'https:'].includes(parsed.protocol), 'URL 仅支持 HTTP 或 HTTPS');
  parsed.hash = '';
  let url = imported ? rawUrl.split('#')[0] : parsed.href;
  const headers = keyValueLines(p.headers, '请求头', value => value.replace(/^[ \t]+|[ \t]+$/g, ''));
  for (const [key, value] of headers) {
    check(/^[!#$%&'*+.^_`|~\da-z-]+$/i.test(key), '请求头名称无效');
    check(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value), '请求头包含控制字符');
  }
  const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const query = keyValueLines(p.query, '查询参数').map(([key, value]) => `${encode(key)}=${encode(value)}`).join('&');
  if (query) url += `${url.includes('?') ? (/[?&]$/.test(url) ? '' : '&') : '?'}${query}`;
  const body = text(p.body, '请求体', '');
  if (format === 'http') {
    const output = `${method} ${url}\n${headers.map(([key, value]) => `${key}: ${value}`).join('\n')}${headers.length ? '\n' : ''}${imported && !bodyPresent && !body ? '' : `\n${body}`}`;
    // Target-format directives must not turn literal cURL data into file reads,
    // templates, response scripts, special protocols or multiple IDE requests.
    let restored;
    try { restored = parseRequest({ text: output, inputFormat: 'http' }).request; }
    catch (error) { fail(`无法无损生成 HTTP Client：${error.message}；请修改内容或选择 cURL`); }
    check(restored.body === body && restored.method === method, '请求体包含 HTTP Client 分隔符等特殊语义，请选择 cURL');
    return { output };
  }
  check(method !== 'HEAD' || (!body && !bodyPresent), 'HEAD 的 --head 导出不支持请求体，请移除请求体或选择其他方法');
  const args = method === 'HEAD' ? ['--head', '--url', url] : ['--request', method, '--url', url];
  if (/[{}\[\]]/.test(url)) args.push('--globoff');
  for (const [key, value] of headers) args.push('--header', imported && !value ? `${key};` : `${key}: ${value}`);
  if (body || bodyPresent) args.push('--data-raw', body);
  const command = `${shell === 'bash' ? 'curl' : 'curl.exe'} ${args.map(arg => shellQuote(arg, shell)).join(' ')}`;
  return { output: shell === 'powershell'
    ? `# 建议 PowerShell 7.3+ 标准原生命令参数传递；5.1 / Legacy 模式对内嵌双引号的传递可能不同。\n${command}`
    : command };
}

function finiteNumber(value, name) {
  check((typeof value === 'number' || typeof value === 'string') && String(value).trim() !== '' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(String(value).trim()), `${name}必须是有效数值`);
  const result = Number(value);
  check(Number.isFinite(result), `${name}必须是有限数值`);
  return result;
}
function dateText(date, timezone) {
  const get = name => date[`${timezone === 'utc' ? 'getUTC' : 'get'}${name}`]();
  const year = get('FullYear');
  const formattedYear = year >= 0 && year <= 9999 ? String(year).padStart(4, '0') : `${year < 0 ? '-' : '+'}${String(Math.abs(year)).padStart(6, '0')}`;
  return `${formattedYear}-${String(get('Month') + 1).padStart(2, '0')}-${String(get('Date')).padStart(2, '0')} ${String(get('Hours')).padStart(2, '0')}:${String(get('Minutes')).padStart(2, '0')}:${String(get('Seconds')).padStart(2, '0')}`;
}
function time(p) {
  const mode = choice(p.mode, ['timestamp', 'date', 'duration'], '时间转换模式');
  const unit = choice(p.unit, ['auto', 'seconds', 'milliseconds'], '时间单位', 'auto');
  const timezone = choice(p.timezone, ['local', 'utc'], '时区', 'local');
  if (mode === 'duration') {
    const value = finiteNumber(p.value, '时长');
    const seconds = unit === 'seconds' ? value : value / 1000;
    const result = { seconds, minutes: seconds / 60, hours: seconds / 3600, days: seconds / 86400 };
    return { output: `${result.seconds} 秒\n${result.minutes} 分钟\n${result.hours} 小时\n${result.days} 天`, ...result };
  }
  let date;
  if (mode === 'timestamp') {
    const value = finiteNumber(p.value, '时间戳');
    const effectiveUnit = unit === 'auto' ? (String(Math.trunc(Math.abs(value))).length <= 10 ? 'seconds' : 'milliseconds') : unit;
    const milliseconds = effectiveUnit === 'seconds' ? value * 1000 : value;
    check(Number.isFinite(milliseconds) && Math.abs(milliseconds) <= 8.64e15, '时间戳超出支持的日期范围');
    date = new Date(milliseconds);
  } else {
    const input = text(p.value, '日期时间').trim();
    const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(input);
    check(match, '日期格式必须为 yyyy-MM-dd HH:mm:ss');
    const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
    date = new Date(0);
    if (timezone === 'utc') { date.setUTCFullYear(year, month - 1, day); date.setUTCHours(hour, minute, second, 0); }
    else { date.setFullYear(year, month - 1, day); date.setHours(hour, minute, second, 0); }
    check(dateText(date, timezone) === input, '日期不存在或超出有效范围（请检查闰年、月份、时间和本地夏令时）');
  }
  check(Number.isFinite(date.getTime()), '日期无效');
  const milliseconds = date.getTime();
  const seconds = milliseconds / 1000;
  return { output: mode === 'timestamp' ? dateText(date, timezone) : String(unit === 'milliseconds' ? milliseconds : seconds), milliseconds, seconds, iso: date.toISOString(), timezone };
}
function codec(p) {
  const mode = choice(p.mode, ['url-encode', 'url-decode', 'base64-encode', 'base64-decode'], '编码模式');
  const input = text(p.text);
  if (mode === 'base64-encode') return { output: Buffer.from(input, 'utf8').toString('base64') };
  if (mode === 'base64-decode') return { output: utf8(bytes(input, 'base64', '输入')) };
  try { return { output: mode === 'url-encode' ? encodeURIComponent(input) : decodeURIComponent(input) }; }
  catch { fail(mode === 'url-decode' ? 'URL 解码失败：百分号转义或 UTF-8 编码无效' : 'URL 编码失败：输入包含无效的 Unicode 字符'); }
}
function regex(p) {
  const pattern = text(p.pattern, '正则表达式');
  const flags = text(p.flags, '正则标志', '');
  const input = text(p.text);
  let expression;
  try {
    expression = new RegExp(pattern, flags);
  } catch (error) { fail(`正则表达式或标志无效：${error.message}`); }
  const matches = [];
  let match;
  let truncated = false;
  while ((match = expression.exec(input)) !== null) {
    if (matches.length === 2000) { truncated = true; break; }
    matches.push({ value: match[0], index: match.index, groups: match.slice(1).map(value => value ?? null), ...(match.groups ? { namedGroups: match.groups } : {}) });
    if (!expression.global) break;
    if (match[0] === '') {
      const unicode = expression.unicode || expression.unicodeSets;
      const point = input.codePointAt(expression.lastIndex);
      expression.lastIndex += unicode && point > 0xffff ? 2 : 1;
    }
  }
  return { matches, total: matches.length, truncated };
}
function diff(p) {
  const ignoreWhitespace = boolean(p.ignoreWhitespace, false, '忽略行首尾空白');
  const parts = diffLines(text(p.before, '原始文本'), text(p.after, '修改后文本'), { ignoreWhitespace }).map(part => ({ value: part.value, count: part.count, ...(part.added ? { added: true } : {}), ...(part.removed ? { removed: true } : {}) }));
  return { parts, added: parts.reduce((sum, part) => sum + (part.added ? part.count : 0), 0), removed: parts.reduce((sum, part) => sum + (part.removed ? part.count : 0), 0) };
}

const actions = { hash, cipher, rsaGenerate, rsa, jwt, password, config, request, time, codec, regex, diff, cron, sql, textBatch, structuralDiff };
async function dispatch(action, p = {}) {
  check(typeof action === 'string' && Object.hasOwn(actions, action), '未知工具操作');
  check(p !== null && typeof p === 'object' && !Array.isArray(p), '工具参数必须是对象');
  try { return await actions[action](p); }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(/[\u3400-\u9fff]/.test(message) ? message : `处理失败：${message}`);
  }
}

module.exports = { dispatch };
