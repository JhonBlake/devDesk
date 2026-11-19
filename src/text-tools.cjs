'use strict';

const MAX_BYTES = 1024 * 1024;
const MAX_ITEMS = 100000;
const MAX_OUTPUT_BYTES = 4 * MAX_BYTES;
const DECIMAL = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d{1,6}))?$/;
const IDENTIFIER = /^\p{L}[\p{L}\p{M}\p{Nd}]*(?:[_-][\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}]*)*$/u;

function choice(value, fallback, choices, label) {
  const selected = value === undefined ? fallback : value;
  if (!choices.includes(selected)) throw new Error(`${label}不支持，请选择：${choices.join(' / ')}`);
  return selected;
}
function flag(value, fallback, label) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') throw new Error(`${label}必须是布尔值`);
  return value;
}
function textValue(value, label, limit = MAX_BYTES) {
  if (typeof value !== 'string') throw new Error(`${label}必须是字符串`);
  if (Buffer.byteLength(value) > limit) throw new Error(`${label}超过大小限制（${limit} 字节）`);
  return value;
}
function lines(text) { return text === '' ? [] : text.split(/\r\n|\r|\n/); }
function decodeSeparator(text, enabled) {
  if (!enabled) return text;
  const escapes = { n: '\n', r: '\r', t: '\t', '\\': '\\' };
  let output = '';
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\\') { output += text[i]; continue; }
    const next = text[++i];
    if (!Object.hasOwn(escapes, next)) throw new Error('分隔符只支持 \\n、\\r、\\t、\\\\ 转义；其他反斜杠请关闭解码或写成 \\\\');
    output += escapes[next];
  }
  return output;
}
function joined(items, separator) {
  let size = 0;
  const gap = Buffer.byteLength(separator);
  for (let i = 0; i < items.length; i++) {
    size += Buffer.byteLength(items[i]) + (i ? gap : 0);
    if (size > MAX_OUTPUT_BYTES) throw new Error('批处理输出不能超过 4 MiB，请减少内容、分隔符或前后缀');
  }
  return items.join(separator);
}

// Exact decimal comparison: never convert the mantissa to Number, including
// integers beyond MAX_SAFE_INTEGER. Exponents are bounded to six digits.
function decimalKey(value, index) {
  const m = DECIMAL.exec(value);
  if (!m) throw new Error(`第 ${index + 1} 项不是严格十进制数字：支持正负号、小数、最多六位指数；不支持空白、NaN、Infinity、十六进制或表达式`);
  const integer = m[2] || '', fraction = m[3] === undefined ? (m[4] || '') : m[3];
  const digits = (integer + fraction).replace(/^0+/, '').replace(/0+$/, '');
  if (!digits) return { sign: 0, order: 0, digits: '' };
  const nonzero = (integer + fraction).replace(/^0+/, '');
  return { sign: m[1] === '-' ? -1 : 1, order: nonzero.length + Number(m[5] || 0) - fraction.length, digits };
}
function compareDecimal(a, b) {
  if (a.sign !== b.sign) return a.sign - b.sign;
  if (!a.sign) return 0;
  if (a.order !== b.order) return (a.order < b.order ? -1 : 1) * a.sign;
  // The shorter mantissa is implicitly padded with zeroes. Its last stored
  // digit is nonzero, so ordinary lexicographic order gives the same result.
  return (a.digits === b.digits ? 0 : a.digits < b.digits ? -1 : 1) * a.sign;
}
function identifierCase(value, style, index) {
  if (value === '') return '';
  if (!IDENTIFIER.test(value)) throw new Error(`第 ${index + 1} 行不是受支持的标识符：须以 Unicode 字母开头，仅含字母、组合标记、十进制数字及单个 _ / - 分隔；不处理句子、路径、空格、前后缀下划线或连续分隔符`);
  const words = value
    .replace(/(\p{Lu}\p{M}*)(\p{Lu}\p{M}*\p{Ll})/gu, '$1 $2')
    .replace(/([\p{Ll}\p{Nd}]\p{M}*)(\p{Lu})/gu, '$1 $2')
    .split(/[_\- ]/)
    .map(word => word.toLowerCase());
  if (style === 'snake') return words.join('_');
  if (style === 'kebab') return words.join('-');
  return words.map((word, i) => i ? word.replace(/^./u, ch => ch.toUpperCase()) : word).join('');
}
function singleQuoted(value) {
  const escaped = value.replace(/[\\'\x00-\x1f\u2028\u2029\ud800-\udfff]/g, ch => {
    if (ch === '\\') return '\\\\';
    if (ch === "'") return "\\'";
    return `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
  });
  return `'${escaped}'`;
}

function textBatch(p = {}) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('文本批处理参数必须是对象');
  const text = textValue(p.text === undefined ? '' : p.text, '输入文本');
  const mode = choice(p.mode, 'dedupe', ['dedupe', 'sort', 'clean', 'separator', 'quote', 'case'], '文本模式');
  const trim = flag(p.trim, false, '去首尾空白'), removeEmpty = flag(p.removeEmpty, false, '去空项');
  const warnings = [];
  let items, separator = '\n';
  if (mode === 'separator') {
    const decode = flag(p.decodeEscapes, true, '分隔符转义解码');
    const from = decodeSeparator(textValue(p.inputSeparator === undefined ? '\\n' : p.inputSeparator, '输入分隔符', 1024), decode);
    separator = decodeSeparator(textValue(p.outputSeparator === undefined ? ', ' : p.outputSeparator, '输出分隔符', 1024), decode);
    if (from === '') throw new Error('输入分隔符不能为空；此工具按 literal 字面文本拆分，不使用正则表达式');
    items = text === '' ? [] : text.split(from);
    warnings.push('分隔符按 literal 字面文本匹配，不是正则；转义解码仅作用于两个分隔符，不会解码正文。CRLF 与 LF 不自动等同；去空/trim 作用于拆分后的项。');
  } else {
    items = lines(text);
    warnings.push('按 CRLF / LF / CR 分行，输出统一为 LF；末尾换行计作一个空行，空字符串计 0 行。');
  }
  if (items.length > MAX_ITEMS) throw new Error('文本批处理不能超过 100000 行或分隔项');
  const originalItems = items.length;
  if (trim) items = items.map(value => value.trim());
  if (removeEmpty) items = items.filter(value => value.trim() !== '');
  const removedEmpty = originalItems - items.length;
  let duplicatesRemoved = 0;
  if (mode === 'dedupe') {
    const ignoreCase = flag(p.ignoreCase, false, '忽略大小写');
    const seen = new Set();
    items = items.filter(value => {
      const key = ignoreCase ? value.toLowerCase() : value;
      if (seen.has(key)) { duplicatesRemoved++; return false; }
      seen.add(key); return true;
    });
    warnings.push('稳定去重：保留首次出现的文本；忽略大小写使用 Unicode toLowerCase，不做语言相关折叠或 NFC/NFKC 归一化。');
  } else if (mode === 'sort') {
    const sortType = choice(p.sortType, 'lexical', ['lexical', 'number'], '排序类型');
    const direction = choice(p.direction, 'asc', ['asc', 'desc'], '排序方向');
    const factor = direction === 'asc' ? 1 : -1;
    const rows = items.map((value, index) => ({ value, index, key: sortType === 'number' ? decimalKey(value, index) : value }));
    rows.sort((a, b) => {
      const comparison = sortType === 'number' ? compareDecimal(a.key, b.key) : a.key === b.key ? 0 : a.key < b.key ? -1 : 1;
      return comparison * factor || a.index - b.index;
    });
    items = rows.map(row => row.value);
    warnings.push(sortType === 'number'
      ? '数字按十进制文本精确比较（含超出 JS 安全整数范围的值），不会转为浮点数；指数最多六位；相等值保持原顺序和拼写。'
      : '字典排序按 UTF-16 码元顺序、区分大小写，不使用系统语言或拼音排序。相同值稳定排序。');
  } else if (mode === 'quote') {
    const quote = choice(p.quote, 'none', ['none', 'single', 'double'], '引号类型');
    const prefix = textValue(p.prefix === undefined ? '' : p.prefix, '前缀', 1024);
    const suffix = textValue(p.suffix === undefined ? '' : p.suffix, '后缀', 1024);
    // Preflight affix amplification before allocating all transformed rows.
    if ((Buffer.byteLength(prefix) + Buffer.byteLength(suffix)) * items.length > MAX_OUTPUT_BYTES) throw new Error('前后缀导致输出超过 4 MiB');
    items = items.map(value => prefix + (quote === 'double' ? JSON.stringify(value) : quote === 'single' ? singleQuoted(value) : value) + suffix);
    warnings.push('前后缀为字面文本，放在引号外；single 使用 JS 单引号字符串转义，double 使用 JSON.stringify，不是 SQL 或 shell 转义。仅生成文本，不执行。');
  } else if (mode === 'case') {
    const style = choice(p.caseStyle, 'camel', ['camel', 'snake', 'kebab'], '标识符风格');
    items = items.map((value, index) => identifierCase(value, style, index));
    warnings.push('只转换整行标识符，拒绝自然语言句子。XMLParser → xmlParser / xml_parser；连续大写缩写视为词并转小写，数字归前词；Unicode 使用非语言相关大小写，不音译、不归一化，不猜测中文词界。空行保留。');
  }
  const output = joined(items, separator);
  return { output, originalLines: lines(text).length, resultLines: lines(output).length, originalItems, resultItems: items.length, removedEmpty, duplicatesRemoved, inputBytes: Buffer.byteLength(text), outputBytes: Buffer.byteLength(output), warnings };
}

module.exports = { textBatch };
