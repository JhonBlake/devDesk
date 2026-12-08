'use strict';

const YAML = require('yaml');

const LIMITS = Object.freeze({
  inputBytes: 5 * 1024 * 1024,
  depth: 64,
  nodes: 100000,
  aliases: 100,
  changes: 1000,
  outputBytes: 4 * 1024 * 1024,
  previewBytes: 512,
  pathBytes: 8192,
  numberChars: 4096,
  yamlTokens: 800000
});
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const budget = () => {
  let nodes = 0;
  return depth => {
    if (depth > LIMITS.depth) fail('DEPTH_LIMIT', `结构深度超过 ${LIMITS.depth} 层。`);
    if (++nodes > LIMITS.nodes) fail('NODE_LIMIT', `节点数超过 ${LIMITS.nodes}（包括对象键及展开的别名）。`);
  };
};

// Decimal coefficient + arbitrary-size decimal exponent: no IEEE-754 conversion,
// and no expansion of e.g. 1e999999999 into an enormous string of zeroes.
class ExactNumber {
  constructor(source) {
    if (source.length > LIMITS.numberChars) fail('NUMBER_LIMIT', `数字词法长度超过 ${LIMITS.numberChars}。`);
    if (/^0[ox]/i.test(source)) source = BigInt(source).toString();
    const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(source);
    if (!match || !(match[2] || match[3])) fail('NUMBER_FORMAT', '不支持非有限数或此数字格式。');
    const [, sign, integer, fraction = '', exponent = '0'] = match;
    const digits = (integer + fraction).replace(/^0+/, '');
    const coefficient = digits.replace(/0+$/, '');
    this.key = coefficient ? `${sign === '-' ? '-' : ''}${coefficient}e${BigInt(exponent) - BigInt(fraction.length) + BigInt(digits.length - coefficient.length)}` : '0';
    // JSON-compatible spelling for YAML +1, .5, 01 and 1.; preserve all digits.
    this.text = `${sign === '-' ? '-' : ''}${integer.replace(/^0+/, '') || '0'}${match[3] === undefined ? '' : `.${fraction || '0'}`}${match[4] === undefined ? '' : `e${exponent}`}`;
  }
}
const typeOf = value => value instanceof ExactNumber ? 'number' : value instanceof Map ? 'object' :
  Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;

function parseJson(source) {
  let position = 0;
  const tick = budget();
  const number = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  const invalid = () => fail('JSON_SYNTAX', `JSON 语法错误，位置 ${position}。`);
  const space = () => { while (' \t\r\n'.includes(source[position]) && position < source.length) position++; };
  const string = () => {
    const start = position++;
    while (position < source.length) {
      const char = source[position++];
      if (char === '"') {
        try { return JSON.parse(source.slice(start, position)); } // strings ONLY
        catch { invalid(); }
      }
      if (char.charCodeAt(0) < 32) invalid();
      if (char === '\\') {
        const escape = source[position++];
        if (escape === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(source.slice(position, position + 4))) invalid();
          position += 4;
        } else if (!escape || !'"\\/bfnrt'.includes(escape)) invalid();
      }
    }
    invalid();
  };
  const value = depth => {
    tick(depth);
    space();
    const char = source[position];
    if (char === '"') return string();
    if (char === '{' || char === '[') {
      position++;
      const object = char === '{', result = object ? new Map() : [], close = object ? '}' : ']';
      space();
      if (source[position] === close) { position++; return result; }
      while (true) {
        space();
        if (object) {
          tick(depth + 1);
          if (source[position] !== '"') invalid();
          const key = string();
          if (result.has(key)) fail('DUPLICATE_KEY', `JSON 含重复键，位置 ${position}。`);
          space();
          if (source[position++] !== ':') invalid();
          result.set(key, value(depth + 1));
        } else result.push(value(depth + 1));
        space();
        if (source[position] === close) { position++; return result; }
        if (source[position++] !== ',') invalid();
      }
    }
    if (char === '-' || (char >= '0' && char <= '9')) {
      number.lastIndex = position;
      const match = number.exec(source);
      if (!match) invalid();
      position = number.lastIndex;
      return new ExactNumber(match[0]);
    }
    for (const [text, literal] of [['true', true], ['false', false], ['null', null]]) {
      if (source.startsWith(text, position)) { position += text.length; return literal; }
    }
    invalid();
  };
  const result = value(0);
  space();
  if (position !== source.length) invalid();
  return result;
}

const YAML_TAGS = new Set(['str', 'null', 'bool', 'int', 'float', 'map', 'seq']);
function* safeYamlTokens(source) {
  const parser = new YAML.Parser();
  let count = 0, rawScalar = false, aliases = 0;
  for (const lexeme of new YAML.Lexer().lex(source)) {
    if (++count > LIMITS.yamlTokens) fail('NODE_LIMIT', 'YAML 词法节点超过安全上限。');
    // Scalar bodies may themselves start with !, %, * or contain brackets.
    const tokenType = rawScalar ? null : YAML.CST.tokenType(lexeme);
    rawScalar = !rawScalar && lexeme === YAML.CST.SCALAR;
    if (tokenType === 'directive-line' && !/^%YAML[ \t]+1\.2(?:[ \t]|$)/.test(lexeme)) {
      fail('YAML_DIRECTIVE', '仅支持 YAML 1.2；不支持自定义 TAG 指令。');
    }
    if (tokenType === 'tag' && lexeme !== '!') {
      const name = lexeme.startsWith('!!') ? lexeme.slice(2) : /^!<tag:yaml.org,2002:([^>]+)>$/.exec(lexeme)?.[1];
      if (!YAML_TAGS.has(name)) fail('YAML_TAG', '不支持自定义或非 JSON 数据类型的 YAML 标签。');
    }
    if (tokenType === 'alias' && ++aliases > LIMITS.aliases) fail('ALIAS_LIMIT', `YAML 别名数量超过 ${LIMITS.aliases}。`);
    yield* parser.next(lexeme);
    // Check the iterative CST parser BEFORE the recursive composer sees a tree.
    if (parser.stack.length > LIMITS.depth + 4) fail('DEPTH_LIMIT', `YAML 结构深度超过 ${LIMITS.depth} 层。`);
  }
  yield* parser.end();
}

function parseYaml(source) {
  const composer = new YAML.Composer({
    version: '1.2', schema: 'core', strict: true, prettyErrors: false,
    // We never call toJS(). Detect duplicates using Map.has below, in O(n),
    // rather than yaml's O(n²) duplicate scan on large flat mappings.
    uniqueKeys: false,
    customTags: tags => tags.map(tag => /:(int|float)$/.test(tag.tag)
      ? { ...tag, resolve: text => new ExactNumber(text) } : tag)
  });
  let document;
  for (const doc of composer.compose(safeYamlTokens(source), true, source.length)) {
    if (document) fail('YAML_DOCUMENTS', '每侧只支持一个 YAML 文档。');
    document = doc;
    const error = doc.errors[0] || doc.warnings[0];
    if (error) fail('YAML_SYNTAX', `YAML 解析失败（${error.code}，位置 ${error.pos?.[0] ?? 0}）；不会忽略解析警告。`);
  }
  const anchors = new Map(), targets = new WeakMap(), scanTick = budget();
  // Bind aliases in source order once. Expanding an alias must not rebind anchors.
  const scan = (node, depth) => {
    scanTick(depth);
    if (!node) return;
    if (node.anchor) anchors.set(node.anchor, node);
    if (YAML.isAlias(node)) {
      if (!anchors.has(node.source)) fail('YAML_ALIAS', 'YAML 别名引用了尚未定义的锚点。');
      targets.set(node, anchors.get(node.source));
    } else if (YAML.isMap(node)) {
      const keys = new Set();
      for (const pair of node.items) {
        scan(pair.key, depth + 1);
        if (!YAML.isScalar(pair.key) || typeof pair.key.value !== 'string') {
          fail('YAML_KEY', 'YAML 对象键必须是字符串；不支持复杂键、别名键或非字符串键，请显式加引号。');
        }
        if (keys.has(pair.key.value)) fail('DUPLICATE_KEY', 'YAML 含重复键，不会覆盖原值。');
        keys.add(pair.key.value);
        scan(pair.value, depth + 1);
      }
    } else if (YAML.isSeq(node)) {
      for (const child of node.items) scan(child, depth + 1);
    } else if (!YAML.isScalar(node)) fail('YAML_TYPE', '不支持此 YAML 节点类型。');
  };
  scan(document.contents, 0);
  const tick = budget(), active = new Set();
  let expansions = 0;
  const convert = (node, depth) => {
    tick(depth);
    if (!node) return null;
    if (active.has(node)) fail('YAML_CYCLE', 'YAML 含循环引用，无法进行结构化对比。');
    if (YAML.isAlias(node)) {
      if (++expansions > LIMITS.aliases) fail('ALIAS_LIMIT', `YAML 别名展开次数超过 ${LIMITS.aliases}。`);
      active.add(node);
      const result = convert(targets.get(node), depth);
      active.delete(node);
      return result;
    }
    if (YAML.isScalar(node)) {
      const value = node.value;
      if (value === null || typeof value === 'string' || typeof value === 'boolean' || value instanceof ExactNumber) return value;
      fail('YAML_TYPE', '不支持此 YAML 标量类型。');
    }
    active.add(node);
    let result;
    if (YAML.isMap(node)) {
      result = new Map();
      for (const { key, value } of node.items) {
        tick(depth + 1);
        result.set(key.value, convert(value, depth + 1));
      }
    } else result = node.items.map(child => convert(child, depth + 1));
    active.delete(node);
    return result;
  };
  return convert(document.contents, 0);
}

const propertySpace = char => char === ' ' || char === '\t' || char === '\f';
function decodeProperty(text) {
  const chunks = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\\') continue;
    chunks.push(text.slice(start, i));
    const escape = text[++i];
    if (escape === 'u') {
      const digits = text.slice(i + 1, i + 5);
      if (!/^[a-fA-F0-9]{4}$/.test(digits)) fail('PROPERTIES_ESCAPE', 'Properties 的 Unicode 转义必须为 \\u 加四位十六进制数字。');
      chunks.push(String.fromCharCode(parseInt(digits, 16)));
      i += 4;
    } else chunks.push(({ t: '\t', r: '\r', n: '\n', f: '\f' })[escape] ?? escape ?? '');
    start = i + 1;
  }
  chunks.push(text.slice(start));
  return chunks.join('');
}

function parseProperties(source, warnings) {
  const result = new Map(), tick = budget();
  let pieces = [], logicalLength = 0, continuing = false, offset = 0, duplicates = 0;
  tick(0);
  const consume = (line, allowEmpty = false) => {
    if (!line.length && !allowEmpty) return;
    let keyEnd = 0, escaped = false;
    while (keyEnd < line.length) {
      const char = line[keyEnd];
      if (!escaped && (propertySpace(char) || char === '=' || char === ':')) break;
      escaped = char === '\\' && !escaped;
      keyEnd++;
    }
    let valueStart = keyEnd;
    while (propertySpace(line[valueStart])) valueStart++;
    if (line[valueStart] === '=' || line[valueStart] === ':') valueStart++;
    while (propertySpace(line[valueStart])) valueStart++;
    tick(1); tick(1);
    const key = decodeProperty(line.slice(0, keyEnd));
    if (result.has(key)) duplicates++;
    result.set(key, decodeProperty(line.slice(valueStart)));
  };
  // Java Properties.load(Reader) semantics: Unicode text, CR/LF/CRLF natural
  // lines, odd trailing backslashes continue; only space/tab/formfeed are trim.
  while (offset < source.length) {
    let end = offset;
    while (end < source.length && source[end] !== '\r' && source[end] !== '\n') end++;
    let line = source.slice(offset, end);
    offset = end + (source[end] === '\r' && source[end + 1] === '\n' ? 2 : 1);
    let start = 0;
    while (propertySpace(line[start])) start++;
    line = line.slice(start);
    // Java's line reader still recognizes a comment if an empty continuation
    // prefix (a lone backslash) precedes it; a nonempty prefix makes #/! data.
    if ((!continuing || logicalLength === 0) && (!line || line[0] === '#' || line[0] === '!')) {
      pieces = []; logicalLength = 0; continuing = false;
      continue;
    }
    let slashes = 0;
    for (let i = line.length - 1; i >= 0 && line[i] === '\\'; i--) slashes++;
    continuing = slashes % 2 === 1;
    const piece = continuing ? line.slice(0, -1) : line;
    pieces.push(piece); logicalLength += piece.length;
    if (!continuing) { consume(pieces.join('')); pieces = []; logicalLength = 0; }
  }
  // At EOF Java returns a zero-length logical record for a lone trailing
  // backslash without a line terminator. It represents an empty key and value.
  if (pieces.length) consume(pieces.join(''), !/[\r\n]$/.test(source));
  if (duplicates) warnings.push(`Properties 按 Java 规范使用最后一个重复键的值，共覆盖 ${duplicates} 次。`);
  return result;
}

// A bounded UTF-8 writer. Chunks and JSON string escaping are incremental;
// rendering a huge value never first allocates its entire escaped output.
function writer(limit) {
  const parts = [];
  let bytes = 0, truncated = false;
  return {
    append(text) {
      if (truncated) return;
      const size = Buffer.byteLength(text);
      if (size <= limit - bytes) { parts.push(text); bytes += size; return; }
      let prefix = Buffer.from(text).subarray(0, limit - bytes).toString('utf8');
      // A cut UTF-8 sequence becomes U+FFFD; drop the incomplete final character.
      if (Buffer.byteLength(prefix) > limit - bytes || prefix.endsWith('\uFFFD')) prefix = prefix.slice(0, -1);
      parts.push(prefix); bytes += Buffer.byteLength(prefix); truncated = true;
    },
    get truncated() { return truncated; },
    text: () => parts.join('')
  };
}
function quoteInto(out, text) {
  out.append('"');
  for (let i = 0; i < text.length && !out.truncated; i += 256) out.append(JSON.stringify(text.slice(i, i + 256)).slice(1, -1));
  out.append('"');
}
function serializeInto(out, value) {
  if (out.truncated) return;
  if (value instanceof ExactNumber) out.append(value.text);
  else if (typeof value === 'string') quoteInto(out, value);
  else if (value instanceof Map) {
    out.append('{');
    let index = 0;
    for (const [key, child] of value) {
      if (out.truncated) break;
      if (index++) out.append(',');
      quoteInto(out, key); out.append(':'); serializeInto(out, child);
    }
    out.append('}');
  } else if (Array.isArray(value)) {
    out.append('[');
    for (let i = 0; i < value.length && !out.truncated; i++) {
      if (i) out.append(',');
      serializeInto(out, value[i]);
    }
    out.append(']');
  } else out.append(String(value));
}
const descriptor = value => {
  const out = writer(LIMITS.previewBytes - 32);
  serializeInto(out, value);
  return { type: typeOf(value), text: out.text() + (out.truncated ? '…[预览截断]' : ''), truncated: out.truncated };
};
function pointer(parent, key) {
  const result = `${parent}/${String(key).replace(/~/g, '~0').replace(/\//g, '~1')}`;
  if (Buffer.byteLength(result) > LIMITS.pathBytes) fail('PATH_LIMIT', `JSON Pointer 路径超过 ${LIMITS.pathBytes} 字节。`);
  return result;
}

/**
 * Synchronous, offline action implementation; no dependency on core.cjs.
 * Input: { left: string, right: string, leftFormat, rightFormat }.
 * Changes use RFC 6901 paths (root = ""). before/after are bounded descriptors
 * { type, text, truncated }, NOT native numbers or ambiguous string coercions.
 * output is a full-value text report up to outputBytes, with explicit warnings.
 * counts describe returned changes; counts.complete=false means a lower bound.
 */
function structuralDiff(p) {
  if (!p || typeof p !== 'object') fail('INPUT', '请输入左右文本及格式。');
  const warnings = [];
  for (const side of ['left', 'right']) {
    if (typeof p[side] !== 'string') fail('INPUT', `${side} 必须是文本。`);
    if (p[side].length > LIMITS.inputBytes || Buffer.byteLength(p[side]) > LIMITS.inputBytes) fail('INPUT_LIMIT', `${side} 输入不能超过 5 MiB（UTF-8）。`);
    if (!['json', 'yaml', 'properties'].includes(p[`${side}Format`])) fail('FORMAT', `${side} 格式必须为 json、yaml 或 properties。`);
  }
  if (p.leftFormat === 'properties' || p.rightFormat === 'properties') warnings.push('Properties 按 Java Reader 文本规则解析；所有值均为字符串，键中的点不分层。字符串 "1" 与数字 1 不相等。');
  if (p.leftFormat === 'yaml' || p.rightFormat === 'yaml') warnings.push('YAML 使用 1.2 Core：只接受字符串对象键及 JSON 数据类型；注释、锚点名称和排版不参与比较，<< 是普通键（不执行合并）。');
  const parse = (text, format) => format === 'json' ? parseJson(text) : format === 'yaml' ? parseYaml(text) : parseProperties(text, warnings);
  const left = parse(p.left, p.leftFormat), right = parse(p.right, p.rightFormat);
  const changes = [], counts = { added: 0, removed: 0, changed: 0, total: 0, complete: true };
  // Reserve room for the header and all fixed-size warning messages.
  const report = writer(LIMITS.outputBytes - 8192);
  let previewTruncated = false;
  const stop = {};
  const add = (path, kind, before, after) => {
    if (changes.length >= LIMITS.changes) { counts.complete = false; throw stop; }
    const change = { path, kind };
    report.append(`\n${kind} `); quoteInto(report, path); report.append(path === '' ? '（根）\n' : '\n');
    if (kind !== 'added') {
      change.before = descriptor(before);
      report.append(`  before (${typeOf(before)}): `); serializeInto(report, before); report.append('\n');
    }
    if (kind !== 'removed') {
      change.after = descriptor(after);
      report.append(`  after (${typeOf(after)}): `); serializeInto(report, after); report.append('\n');
    }
    previewTruncated ||= !!(change.before?.truncated || change.after?.truncated);
    changes.push(change); counts[kind]++; counts.total++;
  };
  const compare = (before, after, path) => {
    const type = typeOf(before);
    if (type !== typeOf(after)) return add(path, 'changed', before, after);
    if (type === 'object') {
      for (const [key, value] of before) {
        const childPath = pointer(path, key);
        if (!after.has(key)) add(childPath, 'removed', value);
        else compare(value, after.get(key), childPath);
      }
      for (const [key, value] of after) if (!before.has(key)) add(pointer(path, key), 'added', undefined, value);
    } else if (type === 'array') {
      for (let i = 0; i < Math.max(before.length, after.length); i++) {
        const childPath = pointer(path, i);
        if (i >= before.length) add(childPath, 'added', undefined, after[i]);
        else if (i >= after.length) add(childPath, 'removed', before[i]);
        else compare(before[i], after[i], childPath);
      }
    } else if (type === 'number' ? before.key !== after.key : before !== after) add(path, 'changed', before, after);
  };
  try { compare(left, right, ''); } catch (error) { if (error !== stop) throw error; }
  if (!counts.complete) warnings.push(`变化已截断：仅保留前 ${LIMITS.changes} 条，统计为已保留数量，并非全部差异；导出同样不包含余下变化。`);
  if (report.truncated) warnings.push('导出 output 已截断至 4 MiB 安全上限；可能在值中间结束，不是完整报告。');
  if (previewTruncated) warnings.push('列表单值预览已截断；导出使用完整值，除非另有 output 或变化截断警告。');
  const summary = counts.total ? `${counts.complete ? '' : '至少 '}发现 ${counts.total} 处差异：新增 ${counts.added}，删除 ${counts.removed}，修改 ${counts.changed}。` : '无差异：两侧结构和值一致。';
  const output = [summary, '对象忽略键序；数组按索引比较（不是移动检测）；数字按精确数值比较，忽略数字写法；路径使用 JSON Pointer，空路径表示根。', ...warnings.map(w => `警告：${w}`), report.text(), report.truncated ? '\n[output 已截断]' : ''].join('\n');
  return { changes, counts, output, warnings, truncated: !counts.complete || report.truncated,
    changesTruncated: !counts.complete, outputTruncated: report.truncated, previewTruncated,
    arrayMode: 'index', pathFormat: 'json-pointer' };
}

module.exports = { structuralDiff, LIMITS };
