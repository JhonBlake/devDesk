'use strict';

const LIMITS = Object.freeze({ maxLength: 100000, maxLines: 2000, maxTokens: 12000 });
const LANGUAGES = new Set(['json', 'sql', 'sql-mysql', 'sql-postgresql', 'yaml', 'properties', 'http', 'shell']);
const SQL_WORDS = new Set(('select from where join inner left right full outer cross on as and or not null is in exists between like ilike escape case when then else end distinct all union intersect except order by asc desc group having limit offset fetch with recursive over partition rows range current row insert into values update set delete returning create alter drop table view index schema database if primary foreign key references unique constraint default check cascade truncate explain analyze begin commit rollback transaction grant revoke use show describe true false unknown cast collate window filter conflict do nothing duplicate replace top lateral natural using').split(' '));
// The app parses YAML 1.2: yes/no/on/off are plain strings, not booleans.
const YAML_WORDS = new Set(['true', 'false', 'null', '~']);
const SHELL_WORDS = new Set(['curl', 'curl.exe', 'export', 'env', 'if', 'then', 'else', 'fi', 'for', 'in', 'do', 'done']);
const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'CONNECT', 'TRACE']);
const digit = c => c >= '0' && c <= '9';
const nameStart = c => !!c && (/[A-Za-z_]/.test(c) || c.charCodeAt(0) >= 128);
const namePart = c => nameStart(c) || digit(c);
const space = c => !!c && /\s/.test(c);
const horizontal = c => c === ' ' || c === '\t' || c === '\f';
const newline = c => c === '\r' || c === '\n';

function lineEnd(text, start) {
  let end = start;
  while (end < text.length && !newline(text[end])) end++;
  let next = end;
  if (next < text.length) next += text[next] === '\r' && text[next + 1] === '\n' ? 2 : 1;
  return { end, next };
}

function quoted(text, start, end, escapes, doubled) {
  const quote = text[start];
  let i = start + 1;
  while (i < end) {
    if (escapes && text[i] === '\\') { i = Math.min(i + 2, end); continue; }
    if (text[i++] === quote) {
      if (doubled && text[i] === quote && i < end) { i++; continue; }
      return { end: i, closed: true };
    }
  }
  return { end, closed: false };
}

function numberEnd(text, start, end) {
  let i = start;
  if (text[i] === '-' || text[i] === '+') i++;
  if (text[i] === '0' && /[xX]/.test(text[i + 1] || '')) {
    i += 2;
    while (i < end && /[0-9a-fA-F]/.test(text[i])) i++;
    return i;
  }
  while (i < end && digit(text[i])) i++;
  if (i < end && text[i] === '.') {
    i++;
    while (i < end && digit(text[i])) i++;
  }
  if (i < end && (text[i] === 'e' || text[i] === 'E')) {
    let exponent = i + 1;
    if (text[exponent] === '+' || text[exponent] === '-') exponent++;
    if (digit(text[exponent])) {
      i = exponent + 1;
      while (i < end && digit(text[i])) i++;
    }
  }
  return i;
}

// KMP keeps even a long PostgreSQL dollar tag with repeated prefixes linear.
function delimiterEnd(text, start, delimiter) {
  const prefix = new Array(delimiter.length).fill(0);
  for (let i = 1, j = 0; i < delimiter.length; i++) {
    while (j && delimiter[i] !== delimiter[j]) j = prefix[j - 1];
    if (delimiter[i] === delimiter[j]) j++;
    prefix[i] = j;
  }
  for (let i = start, j = 0; i < text.length; i++) {
    while (j && text[i] !== delimiter[j]) j = prefix[j - 1];
    if (text[i] === delimiter[j]) j++;
    if (j === delimiter.length) return i + 1;
  }
  return text.length;
}

function json(text, start, out) {
  let i = start;
  while (i < text.length && !out.full) {
    const begin = i, c = text[i];
    let type = 'plain';
    if (c === '"') {
      const quote = quoted(text, i, text.length, true, false);
      i = quote.end;
      let next = i;
      while (next < text.length && space(text[next])) next++;
      type = quote.closed && text[next] === ':' ? 'key' : 'string';
    } else if (digit(c) || (c === '-' && digit(text[i + 1]))) {
      i = numberEnd(text, i, text.length);
      type = 'number';
    } else if (nameStart(c)) {
      while (i < text.length && namePart(text[i])) i++;
      if (['true', 'false', 'null'].includes(text.slice(begin, i))) type = 'keyword';
    } else {
      i++;
      if ('{}[],:'.includes(c)) type = 'operator';
    }
    out.emit(type, i);
  }
}

function sql(text, language, out) {
  const mysql = language === 'sql-mysql', pg = language === 'sql-postgresql';
  let i = 0;
  while (i < text.length && !out.full) {
    const start = i, c = text[i], next = text[i + 1];
    let type = 'plain';
    if ((c === '-' && next === '-' && (!mysql || i + 2 === text.length || space(text[i + 2]) || text.charCodeAt(i + 2) < 32)) || (mysql && c === '#')) {
      i = lineEnd(text, i).end;
      type = 'comment';
    } else if (c === '/' && next === '*') {
      i += 2;
      let depth = 1;
      while (i < text.length && depth) {
        if (pg && text[i] === '/' && text[i + 1] === '*') { depth++; i += 2; }
        else if (text[i] === '*' && text[i + 1] === '/') { depth--; i += 2; }
        else i++;
      }
      type = 'comment';
    } else if (c === "'" || c === '"' || (mysql && c === '`')) {
      i = quoted(text, i, text.length, mysql && c !== '`', true).end;
      type = c === "'" || (mysql && c === '"') ? 'string' : 'key';
    } else if (pg && (c === 'e' || c === 'E') && next === "'") {
      i = quoted(text, i + 1, text.length, true, true).end;
      type = 'string';
    } else if (c === '$') {
      i++;
      if (nameStart(text[i])) while (i < text.length && namePart(text[i])) i++;
      else while (i < text.length && digit(text[i])) i++;
      if (pg && text[i] === '$' && (i === start + 1 || nameStart(text[start + 1]))) {
        i = delimiterEnd(text, i + 1, text.slice(start, i + 1));
        type = 'string';
      } else if (i > start + 1) type = 'variable';
    } else if ((c === ':' && next !== ':' && nameStart(next)) || (c === '@' && (namePart(next) || next === '@'))) {
      i += next === '@' ? 2 : 1;
      while (i < text.length && namePart(text[i])) i++;
      type = 'variable';
    } else if (c === '?') {
      i++;
      type = 'variable';
    } else if (digit(c)) {
      i = numberEnd(text, i, text.length);
      type = 'number';
    } else if (nameStart(c)) {
      while (i < text.length && (namePart(text[i]) || text[i] === '$')) i++;
      if (SQL_WORDS.has(text.slice(start, i).toLowerCase())) type = 'keyword';
    } else {
      i += c === ':' && next === ':' ? 2 : 1;
      if ('+-*/%=<>!~^|&:;,.()[]'.includes(c)) type = 'operator';
    }
    out.emit(type, i);
  }
}

// Probe only at scalar/flow boundaries; never repeatedly scan a line suffix.
function yamlKeyEnd(text, start, end) {
  let i = start;
  while (i < end) {
    const c = text[i];
    if ('{}[],\'"'.includes(c) || (c === '#' && (i === start || space(text[i - 1])))) break;
    if (c === ':') {
      if (i + 1 < end && !space(text[i + 1]) && !'{}[],'.includes(text[i + 1])) return start;
      let keyEnd = i;
      while (keyEnd > start && horizontal(text[keyEnd - 1])) keyEnd--;
      return keyEnd > start ? keyEnd : start;
    }
    i++;
  }
  return start;
}

function blockHeader(text, start, end) {
  let i = start + 1, indent = 0, sign = false;
  while (i < end && !space(text[i])) {
    if ((text[i] === '+' || text[i] === '-') && !sign) sign = true;
    else if (text[i] >= '1' && text[i] <= '9' && !indent) indent = Number(text[i]);
    else return null;
    i++;
  }
  const tokenEnd = i;
  while (i < end && horizontal(text[i])) i++;
  return i === end || text[i] === '#' ? { end: tokenEnd, indent } : null;
}

function yaml(text, out) {
  let start = 0, block = null;
  while (start < text.length && !out.full) {
    const { end, next } = lineEnd(text, start);
    let i = start;
    while (i < end && horizontal(text[i])) i++;
    const indent = i - start;
    if (block) {
      if (i === end || (indent > block.base && indent >= (block.indent || indent))) {
        if (i < end && !block.indent) block.indent = indent;
        out.emit('string', next);
        start = next;
        continue;
      }
      block = null;
    }
    out.emit('plain', i);
    let candidate = true, valueStart = true, keyIndent = indent;
    while (i < end && !out.full) {
      const begin = i, c = text[i];
      let type = 'plain';
      if (horizontal(c)) { i++; }
      else if (c === '#' && (i === start || space(text[i - 1]))) {
        i = end;
        type = 'comment';
      } else if ((c === '|' || c === '>') && valueStart && blockHeader(text, i, end)) {
        const header = blockHeader(text, i, end);
        block = { base: keyIndent, indent: header.indent ? keyIndent + header.indent : 0 };
        i = header.end;
        type = 'operator';
        candidate = valueStart = false;
      } else if (c === '"' || c === "'") {
        const quote = quoted(text, i, end, c === '"', c === "'");
        i = quote.end;
        let after = i;
        while (after < end && horizontal(text[after])) after++;
        type = quote.closed && text[after] === ':' ? 'key' : 'string';
        if (type === 'key') keyIndent = begin - start;
        candidate = valueStart = false;
      } else if ((c === '-' || c === '?') && valueStart && (i + 1 === end || space(text[i + 1]))) {
        i++;
        type = 'operator';
        candidate = true;
      } else if ('{}[],:'.includes(c)) {
        i++;
        type = 'operator';
        candidate = valueStart = c !== '}' && c !== ']';
      } else {
        const keyEnd = candidate ? yamlKeyEnd(text, i, end) : i;
        if (keyEnd > i) {
          keyIndent = i - start;
          i = keyEnd;
          type = 'key';
        } else {
          i++;
          while (i < end && !space(text[i]) && !'{}[],:\'"'.includes(text[i])) i++;
          const word = text.slice(begin, i).toLowerCase();
          if (YAML_WORDS.has(word)) type = 'keyword';
          else if (/^[+-]?(?:\d|\.\d)/.test(word) && numberEnd(text, begin, i) === i) type = 'number';
        }
        candidate = valueStart = false;
      }
      out.emit(type, i);
    }
    out.emit('plain', next);
    start = next;
  }
}

function properties(text, out) {
  let start = 0, continuation = null;
  while (start < text.length && !out.full) {
    const { end, next } = lineEnd(text, start);
    let i = start;
    while (i < end && horizontal(text[i])) i++;
    out.emit('plain', i);
    if (!continuation && (text[i] === '#' || text[i] === '!')) {
      out.emit('comment', end);
    } else {
      let phase = continuation || 'key';
      if (phase === 'key') {
        while (i < end && !horizontal(text[i]) && text[i] !== '=' && text[i] !== ':') {
          i += text[i] === '\\' && i + 1 < end ? 2 : 1;
        }
        out.emit('key', i);
        if (i < end) {
          phase = 'value';
          while (i < end && horizontal(text[i])) i++;
          out.emit('plain', i);
          if (text[i] === '=' || text[i] === ':') out.emit('operator', ++i);
          while (i < end && horizontal(text[i])) i++;
          out.emit('plain', i);
        }
      }
      if (phase === 'value') out.emit('string', end);
      let slashes = 0;
      for (let j = end - 1; j >= start && text[j] === '\\'; j--) slashes++;
      continuation = slashes % 2 ? phase : null;
    }
    out.emit('plain', next);
    start = next;
  }
}

function http(text, out) {
  let start = 0;
  while (start < text.length && !out.full) {
    const { end, next } = lineEnd(text, start);
    let i = start;
    while (i < end && horizontal(text[i])) i++;
    out.emit('plain', i);
    if (i === end) {
      out.emit('plain', next);
      i = next;
      while (i < text.length && space(text[i])) i++;
      out.emit('plain', i);
      // Only object/array bodies are delegated to JSON; other bodies stay opaque.
      if (text[i] === '{' || text[i] === '[') json(text, i, out);
      else out.emit('string', text.length);
      return;
    }
    if (text[i] === '#' || (text[i] === '/' && text[i + 1] === '/')) {
      out.emit('comment', end);
    } else {
      let wordEnd = i;
      while (wordEnd < end && !space(text[wordEnd])) wordEnd++;
      const word = text.slice(i, wordEnd);
      if (HTTP_METHODS.has(word) || /^HTTP\/\d(?:\.\d)?$/.test(word)) {
        out.emit('keyword', wordEnd);
        out.emit('plain', end);
      } else {
        let colon = i;
        while (colon < end && /[!#$%&'*+.^_`|~A-Za-z0-9-]/.test(text[colon])) colon++;
        if (colon > i && text[colon] === ':') {
          out.emit('key', colon);
          out.emit('operator', ++colon);
          while (colon < end && horizontal(text[colon])) colon++;
          out.emit('plain', colon);
          out.emit('string', end);
        } else out.emit('plain', end);
      }
    }
    out.emit('plain', next);
    start = next;
  }
}

function shell(text, out) {
  const operators = ';|&()<>';
  let i = 0;
  while (i < text.length && !out.full) {
    const start = i, c = text[i];
    let type = 'plain';
    if (space(c)) i++;
    else if (c === '#' && (i === 0 || space(text[i - 1]) || operators.includes(text[i - 1]))) {
      i = lineEnd(text, i).end;
      type = 'comment';
    } else if (c === "'" || c === '"' || c === '`' || (c === '$' && text[i + 1] === "'")) {
      const ansi = c === '$';
      i = quoted(text, i + (ansi ? 1 : 0), text.length, ansi || c !== "'", false).end;
      type = 'string';
    } else if (c === '$') {
      i++;
      if (text[i] === '{') {
        i++;
        while (i < text.length && text[i] !== '}') i++;
        if (i < text.length) i++;
      } else if (nameStart(text[i])) {
        while (i < text.length && namePart(text[i])) i++;
      } else if (digit(text[i]) || '?$!#@*-'.includes(text[i] || '\0')) i++;
      type = i > start + 1 ? 'variable' : 'plain';
    } else if (operators.includes(c)) {
      i++;
      type = 'operator';
    } else {
      while (i < text.length && !space(text[i]) && !operators.includes(text[i]) && !'\'"`$'.includes(text[i])) {
        if (text[i] === '\\' && i + 1 < text.length) {
          i += text[i + 1] === '\r' && text[i + 2] === '\n' ? 3 : 2;
        } else i++;
      }
      const word = text.slice(start, i);
      if (SHELL_WORDS.has(word)) type = 'keyword';
      else if (/^-[A-Za-z-]/.test(word)) type = 'operator';
    }
    out.emit(type, i);
  }
}

/**
 * Hint-only lexing. Never decode, parse, execute, normalize, or produce HTML.
 * sql is ANSI-like; sql-mysql assumes backslash escapes, sql-postgresql assumes
 * standard_conforming_strings (E'...' still escapes). YAML quotes are line-local.
 * null means the caller must render the entire original text without highlighting.
 */
function tokenize(text, language) {
  if (typeof text !== 'string' || !LANGUAGES.has(language) || text.length > LIMITS.maxLength) return null;
  let lines = 1;
  for (let i = 0; i < text.length; i++) {
    if (newline(text[i])) {
      if (++lines > LIMITS.maxLines) return null;
      if (text[i] === '\r' && text[i + 1] === '\n') i++;
    }
  }

  // Merge adjacent spans before slicing once: no growing-string concatenations.
  const spans = [];
  let cursor = 0;
  const out = {
    full: false,
    emit(type, end) {
      if (this.full || end <= cursor) return;
      const previous = spans[spans.length - 1];
      if (previous && previous.type === type) previous.end = end;
      else if (spans.length === LIMITS.maxTokens) { this.full = true; return; }
      else spans.push({ type, start: cursor, end });
      cursor = end;
    }
  };
  switch (language) {
    case 'json': json(text, 0, out); break;
    case 'sql': case 'sql-mysql': case 'sql-postgresql': sql(text, language, out); break;
    case 'yaml': yaml(text, out); break;
    case 'properties': properties(text, out); break;
    case 'http': http(text, out); break;
    case 'shell': shell(text, out); break;
  }
  return out.full ? null : spans.map(span => ({ type: span.type, text: text.slice(span.start, span.end) }));
}

module.exports = { tokenize, LIMITS };
