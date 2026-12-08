'use strict';

const MAX_BYTES = 1024 * 1024;
const MAX_TOKENS = 100000;
const MAX_OUTPUT_BYTES = 4 * MAX_BYTES;
const SPACE = /[ \t\r\n\f\v]/;
const WORD_START = /[A-Za-z_\u0080-\uffff]/;
const WORD_PART = /[A-Za-z0-9_$\u0080-\uffff]/;
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const CLAUSES = new Set(['SELECT', 'FROM', 'WHERE', 'HAVING', 'LIMIT', 'OFFSET', 'RETURNING', 'VALUES', 'SET', 'UNION', 'EXCEPT', 'INTERSECT']);
const SQL_NOTICE = '仅整理 SQL 文本，不执行、不校验语法，也不进行 AST 或语义重写；请人工复核。';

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
  if (Buffer.byteLength(value, 'utf8') > limit) throw new Error(`${label}不能超过 ${limit / MAX_BYTES} MiB`);
  return value;
}
function lines(text) { return text === '' ? [] : text.split(/\r\n|\r|\n/); }
function checkedJoin(parts, separator = '') {
  let bytes = 0;
  const separatorBytes = Buffer.byteLength(separator);
  for (let i = 0; i < parts.length; i++) {
    bytes += Buffer.byteLength(parts[i]) + (i ? separatorBytes : 0);
    if (bytes > MAX_OUTPUT_BYTES) throw new Error('SQL 输出不能超过 4 MiB，请减少输入或参数重复次数');
  }
  return parts.join(separator);
}

// A lexer, not a SQL parser. Whitespace tokens retain their original position;
// the renderer never removes an existing boundary between non-whitespace tokens.
function tokenize(text, dialect) {
  const tokens = [];
  const pg = dialect === 'postgresql';
  const dollar = /\$(?:[A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/y;
  const numeric = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
  let i = 0;
  function push(type, start) {
    if (tokens.length >= MAX_TOKENS) throw new Error('SQL 超过 100000 个词法 token，请缩小输入');
    tokens.push({ type, text: text.slice(start, i), start, end: i });
  }
  while (i < text.length) {
    const start = i, ch = text[i];
    if (ch === '\0') throw new Error('SQL 中不能包含 NUL 字符');
    if (SPACE.test(ch)) {
      while (i < text.length && SPACE.test(text[i])) i++;
      push('space', start); continue;
    }
    if ((text.startsWith('--', i) && (pg || i + 2 === text.length || /[\x00-\x20\x7f]/.test(text[i + 2]))) || (!pg && ch === '#')) {
      while (i < text.length && text[i] !== '\r' && text[i] !== '\n') i++;
      push('lineComment', start); continue;
    }
    if (text.startsWith('/*', i)) {
      i += 2;
      let depth = 1;
      while (i < text.length && depth) {
        if (pg && text.startsWith('/*', i)) { depth++; i += 2; }
        else if (text.startsWith('*/', i)) { depth--; i += 2; }
        else i++;
      }
      if (depth) throw new Error('SQL 块注释未闭合');
      push('blockComment', start); continue;
    }
    if (pg && ch === '$') {
      dollar.lastIndex = i;
      const match = dollar.exec(text);
      if (match) {
        const end = text.indexOf(match[0], i + match[0].length);
        if (end < 0) throw new Error('PostgreSQL dollar-quote 字符串未闭合');
        i = end + match[0].length;
        push('quoted', start); continue;
      }
      if (/\d/.test(text[i + 1] || '')) {
        i += 2;
        while (i < text.length && /\d/.test(text[i])) i++;
        push('parameter', start); continue;
      }
    }
    // PostgreSQL E strings alone interpret backslash escapes. Standard strings,
    // U& strings and quoted identifiers use doubled quote delimiters.
    let quote = ch, prefix = 0, escapes = !pg && (ch === "'" || ch === '"');
    if (pg && /[eE]/.test(ch) && text[i + 1] === "'") { quote = "'"; prefix = 1; escapes = true; }
    else if (pg && /[bBxX]/.test(ch) && text[i + 1] === "'") { quote = "'"; prefix = 1; }
    else if (pg && /[uU]/.test(ch) && text[i + 1] === '&' && (text[i + 2] === "'" || text[i + 2] === '"')) { quote = text[i + 2]; prefix = 2; }
    if (pg && quote === "'" && prefix === 0) {
      // PostgreSQL implicitly continues a string across a newline. An E-string's
      // backslash mode also continues into the next unprefixed quoted fragment.
      // Keep that mode, or escaped quotes can expose literal contents as SQL tokens.
      let previous = tokens.length - 1, newline = false;
      while (previous >= 0 && ['space', 'lineComment', 'blockComment'].includes(tokens[previous].type)) {
        newline ||= /[\r\n]/.test(tokens[previous].text);
        previous--;
      }
      if (newline && tokens[previous]?.escapeString) escapes = true;
    }
    if (quote === "'" || quote === '"' || (!pg && quote === '`')) {
      i += prefix + 1;
      let closed = false;
      while (i < text.length) {
        if (escapes && text[i] === '\\') { i += Math.min(2, text.length - i); continue; }
        if (text[i] === quote) {
          if (text[i + 1] === quote) { i += 2; continue; }
          i++; closed = true; break;
        }
        i++;
      }
      if (!closed) throw new Error('SQL 字符串或引号标识符未闭合，请检查所选方言与转义设置');
      push('quoted', start);
      tokens.at(-1).escapeString = pg && quote === "'" && escapes;
      continue;
    }
    if (WORD_START.test(ch) || (!pg && ch === '$')) {
      i++;
      while (i < text.length && WORD_PART.test(text[i])) i++;
      push('word', start); continue;
    }
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(text[i + 1] || ''))) {
      numeric.lastIndex = i;
      const match = numeric.exec(text);
      i += match[0].length;
      push('number', start); continue;
    }
    i++;
    push(!pg && ch === '?' ? 'parameter' : 'symbol', start);
  }
  return tokens;
}

function layout(tokens, mode) {
  const significant = [], gaps = [];
  let gap = '';
  for (const token of tokens) {
    if (token.type === 'space') gap += token.text;
    else { significant.push(token); gaps.push(gap); gap = ''; }
  }
  const pieces = [];
  let depth = 0;
  for (let i = 0; i < significant.length; i++) {
    const token = significant[i], previous = significant[i - 1];
    const word = token.type === 'word' ? token.text.toUpperCase() : '';
    const nextWord = significant[i + 1]?.type === 'word' ? significant[i + 1].text.toUpperCase() : '';
    // Existing newlines are never flattened: PostgreSQL adjacent string literals
    // separated by a newline concatenate, and line comments must keep their end.
    const originalGap = gaps[i];
    let separator = i && originalGap ? (/[\r\n]/.test(originalGap) ? '\n' : ' ') : '';
    if (previous?.type === 'lineComment') separator = '\n';
    if (mode === 'format') {
      if (token.type === 'symbol' && token.text === ')') depth = Math.max(0, depth - 1);
      const clause = CLAUSES.has(word) || ((word === 'GROUP' || word === 'ORDER') && nextWord === 'BY') || word === 'JOIN' || (['LEFT', 'RIGHT', 'INNER', 'OUTER', 'CROSS', 'FULL'].includes(word) && ['JOIN', 'OUTER'].includes(nextWord));
      const joinContinuation = word === 'JOIN' && ['LEFT', 'RIGHT', 'INNER', 'OUTER', 'CROSS', 'FULL'].includes(previous?.text.toUpperCase());
      const comma = previous?.type === 'symbol' && previous.text === ',' && depth === 0;
      const terminator = previous?.type === 'symbol' && previous.text === ';';
      // Only rearrange existing keyword boundaries. Do not separate prefixes,
      // dotted identifiers, operators, numbers or placeholders that were adjacent.
      if (i && (comma || terminator || (originalGap && clause && !joinContinuation))) separator = '\n';
      if (separator === '\n') {
        const extra = clause || terminator ? 0 : 1;
        separator += '  '.repeat(Math.min(depth + extra, 16));
      }
      if (token.type === 'symbol' && token.text === '(') depth++;
    }
    pieces.push(separator, token.text);
  }
  if (significant.at(-1)?.type === 'lineComment' && /[\r\n]/.test(gap)) pieces.push('\n');
  return checkedJoin(pieces);
}

function sqlString(value, dialect) {
  if (dialect === 'postgresql') {
    if (value.includes('\0')) throw new Error('PostgreSQL 字符串参数不支持 NUL 字符');
    // E makes the backslash policy explicit, regardless of standard_conforming_strings.
    return "E'" + value.replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\u0008/g, '\\b') + "'";
  }
  const controls = { '\0': '\\0', '\b': '\\b', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\x1a': '\\Z' };
  return "'" + value.replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/[\0\b\n\r\t\x1a]/g, c => controls[c]) + "'";
}
function literal(value, dialect) {
  if (value === null) return 'NULL';
  if (typeof value === 'string') return sqlString(value, dialect);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('参数数字必须有限，不能是 NaN 或 Infinity');
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) throw new Error('JSON 整数参数超过安全整数范围；请用字符串传递，避免精度损失');
    return Object.is(value, -0) ? '-0' : String(value);
  }
  throw new Error('参数只支持 null、布尔值、有限数字和字符串；不支持对象或嵌套数组');
}
function restoreParameters(text, tokens, p, dialect) {
  const json = textValue(p.parameters === undefined ? '[]' : p.parameters, '参数 JSON');
  let values;
  try { values = JSON.parse(json); } catch { throw new Error('参数必须是合法的 JSON 数组'); }
  if (!Array.isArray(values)) throw new Error('参数必须是 JSON 数组');
  if (values.length > MAX_TOKENS) throw new Error('参数数量不能超过 100000');
  const literals = values.map(value => literal(value, dialect));
  const placeholders = tokens.filter(t => t.type === 'parameter');
  if (dialect === 'postgresql' && tokens.some(t => t.type === 'symbol' && t.text === '?')) {
    throw new Error('PostgreSQL 的 ? 可能是 JSON/自定义运算符，不能安全还原；本模式仅支持 $1、$2 等占位符');
  }
  if (dialect === 'mysql' && tokens.some(t => t.type === 'blockComment' && /^\/\*(?:!|M!)/i.test(t.text))) {
    throw new Error('MySQL 可执行注释可能包含有效参数，无法安全还原；请移除可执行注释后再调试（格式化/压缩会原样保留）');
  }
  let indexes;
  if (dialect === 'mysql') {
    if (placeholders.length !== values.length) throw new Error(`参数数量不匹配：SQL 有 ${placeholders.length} 个 ?，JSON 有 ${values.length} 项`);
    indexes = placeholders.map((_, index) => index);
  } else {
    indexes = placeholders.map(t => {
      if (!/^\$[1-9]\d*$/.test(t.text)) throw new Error('PostgreSQL 参数编号必须从 $1 开始，不允许 $0 或前导零');
      const n = Number(t.text.slice(1));
      if (!Number.isSafeInteger(n) || n > values.length) throw new Error('PostgreSQL 参数编号超过 JSON 数组长度，参数数量不匹配');
      return n - 1;
    });
    if (new Set(indexes).size !== values.length) throw new Error('PostgreSQL 参数数量不匹配：编号须连续覆盖 JSON 数组，可重复引用，但不能跳号或多传');
  }
  const pieces = [];
  let previous = 0, bytes = 0;
  const append = chunk => {
    bytes += Buffer.byteLength(chunk);
    if (bytes > MAX_OUTPUT_BYTES) throw new Error('参数还原输出不能超过 4 MiB');
    pieces.push(chunk);
  };
  placeholders.forEach((token, index) => {
    const before = text[token.start - 1] || '', after = text[token.end] || '';
    if ((before && (WORD_PART.test(before) || /['"`?$]/.test(before))) || (after && (WORD_PART.test(after) || /['"`?$]/.test(after)))) {
      throw new Error('占位符与标识符、引号或其他占位符紧邻，无法安全还原；请使用独立的值占位符');
    }
    append(text.slice(previous, token.start));
    // Parentheses keep a negative parameter separate from a preceding minus
    // (e.g. SELECT -? must not become a -- comment or a different operator).
    append(`(${literals[indexes[index]]})`);
    previous = token.end;
  });
  append(text.slice(previous));
  return { output: pieces.join(''), parameterCount: values.length, replacements: placeholders.length };
}

function sql(p = {}) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('SQL 参数必须是对象');
  const mode = choice(p.mode, 'format', ['format', 'minify', 'in', 'parameters'], 'SQL 模式');
  const dialect = choice(p.dialect, 'mysql', ['mysql', 'postgresql'], 'SQL 方言（仅支持 MySQL / PostgreSQL）');
  const text = textValue(p.text === undefined ? '' : p.text, 'SQL / IN 输入');
  const warnings = [SQL_NOTICE, dialect === 'mysql'
    ? 'MySQL 按默认反斜杠转义及非 ANSI_QUOTES 模式处理；不支持 NO_BACKSLASH_ESCAPES 或客户端 DELIMITER 指令。'
    : 'PostgreSQL 普通字符串按 standard_conforming_strings=on 处理；支持 E 字符串、dollar-quote 和嵌套块注释。'];
  let result;
  if (mode === 'in') {
    const valueType = choice(p.valueType, 'string', ['string', 'number'], 'IN 值类型');
    const outputStyle = choice(p.outputStyle, 'in', ['in', 'list'], 'IN 输出样式');
    const trim = flag(p.trim, true, '去首尾空白'), removeEmpty = flag(p.removeEmpty, true, '去空行'), dedupe = flag(p.dedupe, false, '去重');
    let values = lines(text);
    if (values.length > MAX_TOKENS) throw new Error('IN 输入不能超过 100000 行');
    if (trim) values = values.map(v => v.trim());
    if (removeEmpty) values = values.filter(v => v.trim() !== '');
    if (dedupe) values = [...new Set(values)];
    if (!values.length) throw new Error('IN 输入为空或处理后没有值，不会生成 IN()');
    const items = values.map((value, index) => {
      if (valueType === 'string') return sqlString(value, dialect);
      if (!DECIMAL.test(value)) throw new Error(`IN 第 ${index + 1} 项不是严格十进制数字（支持正负号、小数、科学计数；不支持空白、十六进制、NaN 或表达式）`);
      return value;
    });
    const list = checkedJoin(items, ', ');
    result = { output: checkedJoin(outputStyle === 'in' ? ['IN(', list, ')'] : [list]), itemCount: values.length };
    warnings.push('IN 数字保留原始十进制文本，不转为 JS Number；字符串按所选方言转义。去重按处理后的文本精确匹配。');
  } else {
    const tokens = tokenize(text, dialect);
    if (mode === 'parameters') {
      result = restoreParameters(text, tokens, p, dialect);
      warnings.push('参数还原仅供调试，不是可执行语句或安全绑定的替代品。替换值加括号以保留词法边界；JSON 小数受 JS Number 精度限制，整数须在安全范围内。');
    } else result = { output: layout(tokens, mode) };
    result.tokenCount = tokens.length;
  }
  return { ...result, originalLines: lines(text).length, resultLines: lines(result.output).length, inputBytes: Buffer.byteLength(text), outputBytes: Buffer.byteLength(result.output), warnings };
}

module.exports = { sql };
