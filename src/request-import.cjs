'use strict';

// Deliberately static: no shell, filesystem, environment or network access.
const { TextDecoder } = require('node:util');
const MAX_BYTES = 1024 * 1024;
const MAX_TOKENS = 8192;
const TOKEN = /^[!#$%&'*+.^_`|~\da-z-]+$/i;
const QUERY_WARNING = '查询参数保留在 URL 中，query 字段留空；原始编码和重复参数不重新编码。';
const fail = message => { throw new Error(message); };
const check = (condition, message) => { if (!condition) fail(message); };

function validateUrl(url) {
  check(url && !/[\u0000-\u0020\u007f]/.test(url), 'URL 为空或包含空白、控制字符，请先进行 URL 编码');
  check(/^https?:\/\//i.test(url) && !url.includes('\\'), 'URL 仅支持完整的 HTTP 或 HTTPS 地址');
  try {
    const parsed = new URL(url);
    check(parsed.hostname && ['http:', 'https:'].includes(parsed.protocol), 'URL 仅支持 HTTP 或 HTTPS');
  } catch { fail('URL 无效，请提供完整的 HTTP 或 HTTPS 地址'); }
  return url; // Do not serialize URL/URLSearchParams: preserve spelling and duplicate keys.
}

function headerPair(line, curl = false) {
  check(!/[\u0000-\u0008\u000a-\u001f\u007f]/.test(line), '请求头包含换行或控制字符');
  const explicitEmpty = curl && !line.includes(':') && line.endsWith(';');
  if (explicitEmpty) line = `${line.slice(0, -1)}:`;
  const colon = line.indexOf(':');
  check(colon > 0 && TOKEN.test(line.slice(0, colon)), '请求头名称或格式无效');
  const name = line.slice(0, colon);
  // The builder uses # for comments; accepting this would silently drop the header.
  check(!name.startsWith('#'), '请求构建器不支持以 # 开头的请求头名称');
  const value = line.slice(colon + 1).replace(/^[ \t]+|[ \t]+$/g, '');
  check(!curl || explicitEmpty || value !== '', '不支持 cURL 删除默认请求头语义；显式空请求头请使用 Name;');
  return [name, value];
}

function finish(method, url, headers, body, bodyPresent, format, warnings, shell) {
  check(TOKEN.test(method), 'HTTP 方法包含无效字符');
  validateUrl(url);
  if (url.includes('#')) warnings.push('URL 片段不随 HTTP 请求发送，导出时会移除。');
  check(!body.includes('\0'), '请求体不能包含 NUL 字符');
  return {
    request: { method, url, headers: headers.map(([k, v]) => `${k}: ${v}`).join('\n'), query: '', body, bodyPresent },
    detectedFormat: format,
    ...(shell ? { detectedShell: shell } : {}),
    warnings: [...new Set([QUERY_WARNING, ...warnings])]
  };
}

function appendToken(tokens, value) {
  check(tokens.length < MAX_TOKENS, '命令参数过多（最多 8192 个）');
  check(!value.includes('\0'), '命令参数不能包含 NUL 字符');
  tokens.push(value);
}

function dynamicDollar(source, index) {
  return /^[\p{L}\p{N}_{\[(?*$!@#\-^]/u.test(source.slice(index + 1));
}

// ANSI-C quotes produce bytes, not UTF-16 code units (e.g. \xC3\xA9 is é).
function ansiQuote(source, start) {
  const bytes = [];
  const append = value => { for (const byte of Buffer.from(value, 'utf8')) bytes.push(byte); };
  const simple = { a: 7, b: 8, e: 27, E: 27, f: 12, n: 10, r: 13, t: 9, v: 11, '\\': 92, "'": 39, '"': 34, '?': 63 };
  let i = start;
  while (i < source.length) {
    if (source[i] === "'") {
      let value;
      try { value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Uint8Array.from(bytes)); }
      catch { fail('ANSI-C 转义不是有效 UTF-8 文本，不能导入二进制请求体'); }
      check(!value.includes('\0'), 'ANSI-C 转义不能包含 NUL 字符');
      return { value, end: i };
    }
    if (source[i] !== '\\') {
      const begin = i;
      while (i < source.length && source[i] !== '\\' && source[i] !== "'") i++;
      append(source.slice(begin, i));
      continue;
    }
    const escape = source[++i];
    check(escape !== undefined, 'ANSI-C 引号或转义未闭合');
    if (Object.hasOwn(simple, escape)) { bytes.push(simple[escape]); i++; continue; }
    if (/[0-7]/.test(escape)) {
      const match = /^[0-7]{1,3}/.exec(source.slice(i))[0];
      bytes.push(parseInt(match, 8) & 255); i += match.length; continue;
    }
    if (escape === 'x') {
      const match = /^[\da-f]{1,2}/i.exec(source.slice(i + 1));
      check(match, 'ANSI-C 十六进制转义无效');
      bytes.push(parseInt(match[0], 16)); i += 1 + match[0].length; continue;
    }
    if (escape === 'u' || escape === 'U') {
      const digits = escape === 'u' ? 4 : 8;
      const value = source.slice(i + 1, i + 1 + digits);
      check(new RegExp(`^[\\da-f]{${digits}}$`, 'i').test(value), 'ANSI-C Unicode 转义无效');
      const point = parseInt(value, 16);
      check(point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff), 'ANSI-C Unicode 码点无效');
      append(String.fromCodePoint(point)); i += 1 + digits; continue;
    }
    fail('不支持此 ANSI-C 转义，请改为 UTF-8 文字');
  }
  fail('ANSI-C 引号未闭合');
}

function lexPosixOrPowerShell(source, shell) {
  const ps = shell === 'powershell';
  const tokens = [];
  let value = '', active = false, quote = '', ended = false;
  const flush = () => { if (active) appendToken(tokens, value); value = ''; active = false; };
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    check(!ps || (!/[\u2018\u2019]/.test(c) && (quote === "'" || !/[\u201c\u201d]/.test(c))), 'PowerShell 弯引号定界语义暂不支持，请改用普通引号或选择其他终端');
    if (quote === "'") {
      if (c === "'") {
        if (ps && source[i + 1] === "'") { value += "'"; i++; }
        else quote = '';
      } else value += c;
      continue;
    }
    if (!quote && /[ \t\r\n]/.test(c)) {
      flush();
      if (c === '\n' || c === '\r') ended ||= tokens.length > 0;
      continue;
    }
    if (!quote && c === '#' && !active) {
      while (i < source.length && source[i] !== '\r' && source[i] !== '\n') i++;
      i--;
      continue;
    }
    check(!ended, '仅支持单条 cURL 命令；多行命令请使用终端续行符');
    const wasActive = active;
    active = true;
    if (ps && c === '`') {
      const next = source[++i];
      check(next !== undefined, 'PowerShell 反引号转义未完成');
      if (next === '\r' || next === '\n') { if (next === '\r' && source[i + 1] === '\n') i++; active = wasActive; continue; }
      check(next !== 'u', '暂不支持 PowerShell Unicode 反引号转义，请使用文字');
      const escapes = { '0': '\0', a: '\x07', b: '\b', e: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };
      value += Object.hasOwn(escapes, next) ? escapes[next] : next;
      continue;
    }
    if (!ps && c === '\\') {
      const next = source[i + 1];
      check(next !== undefined, 'Bash 反斜杠转义未完成');
      if (next === '\n' || next === '\r') {
        i++; if (next === '\r' && source[i + 1] === '\n') i++;
        active = wasActive;
      } else if (!quote || /[$`"\\]/.test(next)) { value += next; i++; }
      else value += c;
      continue;
    }
    if (c === '"') {
      if (quote && ps && source[i + 1] === '"') { value += '"'; i++; }
      else quote = quote ? '' : '"';
      continue;
    }
    if (!quote && c === "'") { quote = "'"; continue; }
    if (!ps && !quote && c === '$' && source[i + 1] === "'") {
      const parsed = ansiQuote(source, i + 2);
      value += parsed.value; i = parsed.end; continue;
    }
    check(!(c === '$' && (dynamicDollar(source, i) || (!ps && source[i + 1] === '"'))), '不支持变量、命令替换或脚本展开；请使用字面量单引号');
    check(c !== '`', '不支持反引号命令替换；请使用字面量单引号');
    if (!quote) {
      check(!/[;&|<>(){}]/.test(c), '不支持 Shell 管道、重定向、脚本或复合命令');
      check(!(ps ? /[\[\],]/.test(c) || (c === '@' && value === '') : /[*?\[\]~]/.test(c)), '不支持 Shell 展开或表达式；请用引号包裹字面量');
    }
    value += c;
  }
  check(!quote, '命令引号未闭合');
  flush();
  return tokens;
}

function lexCmd(source) {
  // First undo cmd.exe caret escaping; only then apply Windows CRT argv rules.
  let command = '', cmdQuote = false, ended = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '^' && !cmdQuote) {
      const next = source[++i];
      check(next !== undefined, 'CMD 脱字符转义未完成');
      if (next === '\r' || next === '\n') { if (next === '\r' && source[i + 1] === '\n') i++; continue; }
      check(!ended, '仅支持单条 CMD 命令');
      command += next; continue;
    }
    if (c === '\n' || c === '\r') {
      check(!cmdQuote, 'CMD 不支持多行引号参数');
      ended = true; continue;
    }
    check(!ended || /[ \t]/.test(c), '仅支持单条 CMD 命令；请使用 ^ 续行');
    check(c !== '%' && c !== '!', '不支持 CMD 环境变量或延迟展开；字面量请使用本工具的 ^ 转义格式');
    if (c === '"') cmdQuote = !cmdQuote;
    check(cmdQuote || !/[&|<>()]/.test(c), '不支持 CMD 管道、重定向或复合命令');
    command += c;
  }
  check(!cmdQuote, 'CMD 引号未闭合或引号语义不受支持');
  const tokens = [];
  let value = '', active = false, quote = false;
  const flush = () => { if (active) appendToken(tokens, value); value = ''; active = false; };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (!quote && /[ \t]/.test(c)) { flush(); continue; }
    active = true;
    if (c === '\\') {
      let end = i;
      while (command[end] === '\\') end++;
      const count = end - i;
      if (command[end] === '"') {
        value += '\\'.repeat(Math.floor(count / 2));
        if (count % 2) { value += '"'; i = end; continue; }
        i = end - 1; // Let the quote branch handle even backslashes on the next iteration.
      } else { value += '\\'.repeat(count); i = end - 1; }
      continue;
    }
    if (c === '"') {
      if (quote && command[i + 1] === '"') { value += '"'; i++; }
      else quote = !quote;
    } else value += c;
  }
  check(!quote, 'CMD/CRT 参数引号未闭合');
  flush();
  return tokens;
}

function shellHint(source, original) {
  const leadingComments = /^(?:[ \t]*(?:#[^\r\n]*)?(?:\r\n|\r|\n))*/.exec(original)[0];
  if (/^\s*# 建议 PowerShell 7\.3\+/m.test(leadingComments)) return { shell: 'powershell' };
  // All-escaped CRT quotes are the builder's interactive CMD format.
  if (/^curl(?:\.exe)?\s+\^"/i.test(source)) return { shell: 'cmd' };
  const hints = new Set();
  let quote = '', singleQuoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quote === "'") { if (c === "'") quote = ''; continue; }
    if (!quote && c === '$' && source[i + 1] === "'") hints.add('bash');
    if (c === "'" && !quote) { quote = "'"; singleQuoted = true; continue; }
    if (c === '"') { quote = quote ? '' : '"'; continue; }
    if (c === '\\' && (!quote || /[$`"\\\r\n]/.test(source[i + 1] || ''))) {
      if (/[\r\n]/.test(source[i + 1] || '') || (!quote && source[i + 1] === "'")) hints.add('bash');
      i++; continue;
    }
    if (!quote && (c === '^' || c === '`') && /[\r\n]/.test(source[i + 1] || '')) {
      hints.add(c === '^' ? 'cmd' : 'powershell'); i++;
    }
  }
  check(hints.size <= 1, '终端续行语法混用，请选择正确终端并检查输入');
  return { shell: [...hints][0], singleQuoted };
}

function tokenize(source, requested, original) {
  const lex = shell => shell === 'cmd' ? lexCmd(source) : lexPosixOrPowerShell(source, shell);
  const hint = requested === 'auto' ? shellHint(source, original) : { shell: requested };
  if (hint.shell) return { tokens: lex(hint.shell), shell: hint.shell, warnings: [] };
  // Never fall back to CMD after POSIX/PowerShell reject an expansion. A bare $var
  // might be literal in CMD, but auto mode cannot safely infer that intention.
  let bash, ps;
  try { bash = lex('bash'); ps = lex('powershell'); }
  catch { fail('无法安全确定终端语法（可能包含展开或复合命令），请选择 inputShell 并检查引号'); }
  check(JSON.stringify(bash) === JSON.stringify(ps), '终端引号语义不明确，请显式选择 Bash 或 PowerShell');
  if (!hint.singleQuoted) {
    let cmd;
    try { cmd = lex('cmd'); } catch { fail('CMD 展开与其他终端的字面量语义可能不同，请显式选择 inputShell'); }
    check(JSON.stringify(cmd) === JSON.stringify(bash), '终端转义语义不明确，请显式选择 inputShell');
  }
  return { tokens: bash, warnings: ['未发现可区分终端的语法；按 Bash/PowerShell 一致的字面量解析，未推断终端。'] };
}

const VALUE_OPTIONS = new Map([
  ['-X', 'request'], ['--request', 'request'], ['--url', 'url'],
  ['-H', 'header'], ['--header', 'header'], ['-d', 'data'], ['--data', 'data'],
  ['--data-raw', 'raw'], ['--data-binary', 'binary'], ['--data-urlencode', 'urlencode'],
  ['--json', 'json'], ['-A', 'agent'], ['--user-agent', 'agent'],
  ['-e', 'referer'], ['--referer', 'referer'], ['-b', 'cookie'], ['--cookie', 'cookie'],
  ['-u', 'user'], ['--user', 'user']
]);
const FLAGS = new Map([
  ['-G', 'get'], ['--get', 'get'], ['-I', 'head'], ['--head', 'head'],
  ['-g', 'globoff'], ['--globoff', 'globoff']
]);
const CLIENT_OPTIONS = new Set([
  '-L', '--location', '-k', '--insecure', '-s', '--silent', '-S', '--show-error',
  '-v', '--verbose', '-i', '--include', '-f', '--fail', '--fail-with-body',
  '--compressed', '--no-progress-meter', '--progress-bar'
]);
const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function urlencoded(value) {
  const equal = value.indexOf('=');
  if (equal >= 0) return (equal ? `${value.slice(0, equal)}=` : '') + encode(value.slice(equal + 1));
  check(!value.includes('@'), '不支持 --data-urlencode 文件引用，未读取任何文件');
  return encode(value);
}

function parseCurl(tokens, warnings, shell) {
  check(/^curl(?:\.exe)?$/i.test(tokens[0] || ''), '输入必须是单条 curl 或 curl.exe 命令，不能包含启动器或脚本');
  const headers = [], parts = [];
  let url, method, bodyPresent = false, get = false, head = false, globoff = false, json = false;
  let agent, referer, cookie, user;
  const setUrl = value => { check(url === undefined, '不支持多个 URL 或多个请求'); url = value; };
  const apply = (name, value) => {
    const flag = FLAGS.get(name);
    if (flag) {
      if (flag === 'get') get = true;
      if (flag === 'head') head = true;
      if (flag === 'globoff') globoff = true;
      return;
    }
    if (CLIENT_OPTIONS.has(name)) { warnings.push('已略去客户端选项（重定向、TLS 校验、压缩、日志或输出控制）；转换结果不还原这些行为。'); return; }
    const option = VALUE_OPTIONS.get(name);
    check(option, '包含不支持的 cURL 参数；文件、配置、多请求及其他语义不会被静默忽略');
    check(value !== undefined, 'cURL 参数缺少必需的值');
    switch (option) {
      case 'url': setUrl(value); break;
      case 'request': check(TOKEN.test(value), 'HTTP 方法包含无效字符'); method = value; break;
      case 'header':
        check(!value.startsWith('@'), '不支持请求头文件引用，未读取任何文件');
        headers.push(headerPair(value, true)); break;
      case 'agent':
        check(value !== '', '不支持空 User-Agent 的默认请求头删除语义'); agent = value; break;
      case 'referer':
        check(value !== '' && !value.endsWith(';auto'), '不支持空 Referer 或自动 Referer 语义'); referer = value; break;
      case 'cookie':
        check(cookie === undefined, '不支持多个 --cookie 参数，请合并为直接 Cookie 字符串');
        check(value.includes('=') && !value.startsWith('@'), 'Cookie 仅支持直接 name=value 字符串，不支持文件读取');
        cookie = value; break;
      case 'user': check(value.includes(':'), 'Basic 认证必须提供 user:pass，不支持交互式密码输入'); user = value; break;
      default: {
        check(option === 'raw' || option === 'urlencode' || !value.startsWith('@'), '不支持 @ 文件或标准输入读取，未读取任何文件');
        const data = option === 'urlencode' ? urlencoded(value) : value;
        // --json concatenates directly; other data options insert '&', even after an empty part.
        if (bodyPresent && option !== 'json') parts.push('&');
        parts.push(data); bodyPresent = true;
        if (option === 'json') json = true;
      }
    }
  };
  let positional = false;
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (!positional && token === '--') { positional = true; continue; }
    if (positional || !token.startsWith('-')) { setUrl(token); continue; }
    if (token.startsWith('--')) {
      const equal = token.indexOf('=');
      const name = equal < 0 ? token : token.slice(0, equal);
      check(name !== '--next', '不支持 --next 或多个请求');
      check(equal < 0 || VALUE_OPTIONS.has(name), '此 cURL 参数不支持等号赋值');
      apply(name, equal >= 0 ? token.slice(equal + 1) : VALUE_OPTIONS.has(name) ? tokens[++i] : undefined);
    } else {
      check(token.length > 1, '不支持标准输入或空选项');
      for (let j = 1; j < token.length; j++) {
        const name = `-${token[j]}`;
        if (VALUE_OPTIONS.has(name)) { apply(name, token.slice(j + 1) || tokens[++i]); break; }
        apply(name);
      }
    }
  }
  check(url !== undefined, 'cURL 命令缺少 URL');
  validateUrl(url);
  // Brackets in an IPv6 authority are not curl globbing syntax.
  const withoutIpv6 = url.replace(/^(https?:\/\/(?:[^/?#@]*@)?)\[[\da-f:.%]+\]/i, '$1ipv6');
  check(globoff || !/[{}\[\]]/.test(withoutIpv6), '不支持 cURL URL 通配展开，请添加 --globoff 使用字面量 URL');
  check(!head || !bodyPresent || get, '--head 与请求体不能组合；只有 --get 可将数据移入查询参数');
  check(!head || !method || method === 'HEAD', '不支持 --head 与不同自定义方法组合');
  const addDefault = (name, value) => {
    if (value !== undefined && !headers.some(([key]) => key.toLowerCase() === name.toLowerCase())) headers.push(headerPair(`${name}: ${value}`));
  };
  addDefault('User-Agent', agent);
  addDefault('Referer', referer);
  addDefault('Cookie', cookie);
  if (user !== undefined) {
    addDefault('Authorization', `Basic ${Buffer.from(user, 'utf8').toString('base64')}`);
    warnings.push('已将显式凭据转换为 Basic Authorization；结果含敏感信息，请勿公开分享。');
  }
  if (json) { addDefault('Content-Type', 'application/json'); addDefault('Accept', 'application/json'); }
  else if (bodyPresent && !get) addDefault('Content-Type', 'application/x-www-form-urlencoded');
  method ||= head ? 'HEAD' : get || !bodyPresent ? 'GET' : 'POST';
  let body = parts.join('');
  if (get && bodyPresent) {
    check(!body.includes('#'), '--get 的原始数据包含片段分隔符，请使用 --data-urlencode 明确编码');
    if (body) {
      const hash = url.indexOf('#');
      const base = hash < 0 ? url : url.slice(0, hash);
      const fragment = hash < 0 ? '' : url.slice(hash);
      url = base + (base.includes('?') ? base.endsWith('?') ? '' : '&' : '?') + body + fragment;
    }
    body = ''; bodyPresent = false;
    warnings.push('--get 数据已按原始文本追加至 URL；如含空白或非 URL 字符，请使用 --data-urlencode。');
  }
  check(method !== 'HEAD' || !bodyPresent, 'HEAD 请求体无法无损转换为 --head，请移除请求体或选择其他方法');
  if (method === 'HEAD' && !head) warnings.push('HEAD 方法导出时使用 --head，同时停止读取响应体。');
  if (shell === 'powershell') warnings.push('PowerShell 按 7.3+ 标准原生命令参数传递解析；不保证 5.1 / Legacy 模式的内嵌引号语义。');
  if (shell === 'cmd') warnings.push('CMD 按交互终端且关闭延迟展开的语义解析，不支持批处理文件语义。');
  return finish(method, url, headers, body, bodyPresent, 'curl', warnings, shell);
}

function parseHttp(source) {
  check(!/\{\{/.test(source), '不支持 HTTP Client 变量或模板展开');
  const lines = [];
  const pattern = /([^\r\n]*)(\r\n|\r|\n|$)/g;
  let match;
  while ((match = pattern.exec(source)) && match[0]) {
    check(lines.length < MAX_TOKENS, 'HTTP 文本行数过多（最多 8192 行）');
    lines.push({ text: match[1], start: match.index, end: pattern.lastIndex });
  }
  const comment = line => /^\s*(?:#|\/\/)/.test(line) && !requestLine.test(line);
  const requestLine = /^([!#$%&'*+.^_`|~\da-z-]+)[ \t]+(https?:\/\/\S+)(?:[ \t]+HTTP\/1\.1)?[ \t]*$/i;
  let i = 0;
  while (i < lines.length && (!lines[i].text.trim() || comment(lines[i].text))) i++;
  check(i < lines.length, 'HTTP 文本缺少请求行');
  const first = requestLine.exec(lines[i].text);
  check(first, 'HTTP 请求行必须为 METHOD absoluteURL，可选 HTTP/1.1');
  const [, method, url] = first;
  check(!['GRAPHQL', 'GRPC', 'WEBSOCKET'].includes(method.toUpperCase()), '不支持 HTTP Client 的 GraphQL、gRPC 或 WebSocket 专用请求语义，请使用普通 HTTP 请求');
  const headers = [], warnings = [];
  let bodyStart = source.length, bodyEnd = source.length, bodyPresent = false, separated = false;
  for (i++; i < lines.length; i++) {
    const line = lines[i];
    check(!requestLine.test(line.text), '不支持多个 HTTP 请求');
    if (/^\s*###/.test(line.text)) {
      if (!separated) bodyEnd = line.start;
      separated = true; continue;
    }
    if (separated) {
      check(!line.text.trim() || comment(line.text), '不支持多个 HTTP 请求或请求分隔符后的内容');
      continue;
    }
    check(!/^\s*(?:<(?:\s|[{@./~\\]|[a-z]:)|>|\{%|%\})/i.test(line.text), '不支持 HTTP Client 脚本、响应处理或文件引用，未读取任何文件');
    if (bodyPresent) continue;
    if (line.text === '') { bodyPresent = true; bodyStart = line.end; continue; }
    if (comment(line.text)) { warnings.push('HTTP Client 注释或元数据已略去。'); continue; }
    check(!/^[ \t]/.test(line.text), '不支持折叠请求头或缩进表达式');
    const pair = headerPair(line.text);
    check(!/^(?:proxy-)?authorization$/i.test(pair[0]) || !/^Basic[ \t]+\S+[ \t]+\S+/i.test(pair[1]), '不支持 HTTP Client 的 Basic 用户名密码简写，请先提供 Base64 编码的 Basic 认证头');
    headers.push(pair);
  }
  const body = bodyPresent ? source.slice(bodyStart, Math.max(bodyStart, bodyEnd)) : '';
  if (bodyPresent && body === '') {
    if (method === 'HEAD') {
      bodyPresent = false;
      warnings.push('HEAD 后的空白分隔行按无请求体处理。');
    } else warnings.push('HTTP 空行无法区分无请求体和显式空请求体，已按 bodyPresent=true 保留。');
  }
  return finish(method, url, headers, body, bodyPresent, 'http', warnings);
}

function parseRequest(p) {
  check(p && typeof p === 'object' && !Array.isArray(p), '导入参数必须是对象');
  check(typeof p.text === 'string', '导入文本必须是字符串');
  check(Buffer.byteLength(p.text, 'utf8') <= MAX_BYTES, '导入文本过长（最多 1 MiB）');
  check(!p.text.includes('\0'), '导入文本不能包含 NUL 字符');
  check(Buffer.from(p.text, 'utf8').toString('utf8') === p.text, '导入文本包含无效 Unicode 字符');
  check(p.text.trim(), '导入文本不能为空');
  const format = p.inputFormat === undefined ? 'auto' : p.inputFormat;
  const shell = p.inputShell === undefined ? 'auto' : p.inputShell;
  check(['auto', 'curl', 'http'].includes(format), '输入格式仅支持 auto、curl、http');
  check(['auto', 'bash', 'powershell', 'cmd'].includes(shell), '输入终端仅支持 auto、bash、powershell、cmd');
  const source = p.text.replace(/^\uFEFF/, '');
  // Only leading whole-line comments are removed; quoted # and body whitespace survive.
  const command = source.replace(/^(?:[ \t]*(?:#[^\r\n]*)?(?:\r\n|\r|\n))+/, '').trim();
  const detected = format === 'auto' ? /^curl(?:\.exe)?(?:\s|$)/i.test(command) ? 'curl' : 'http' : format;
  if (detected === 'http') return parseHttp(source);
  const result = tokenize(command, shell, source);
  return parseCurl(result.tokens, result.warnings, result.shell);
}

module.exports = { parseRequest };
