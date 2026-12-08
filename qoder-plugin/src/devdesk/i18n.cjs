'use strict';

// All UI translations ship with the application. Never translate user values,
// file contents or generated code; callers opt in only for application messages.
const dictionaries = [
  require('./locales/en-common.cjs'),
  require('./locales/en-dev.cjs'),
  require('./locales/en-desktop.cjs'),
  require('./locales/en-json.cjs'),
  require('./locales/en-productivity.cjs'),
  require('./locales/en-errors.cjs'),
  require('./locales/en-qoder.cjs'),
];
const english = Object.freeze(Object.assign(Object.create(null), ...dictionaries));
const LOCALES = Object.freeze(['zh-CN', 'en']);
const STORAGE_KEY = 'devdesk-qoder-locale';
const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const placeholder = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;
const normalizeLocale = value => value === 'en' ? 'en' : 'zh-CN';
// Exact UI-only overrides keep copied components honest without changing their logic.
// Do not match substrings or apply these replacements to user data.
const dshMessages = Object.freeze({
  'DevDesk · 离线开发工具箱': 'DevDesk · Qoder 开发工具箱',
  '桌面接口不可用，请在 DevDesk 桌面应用中打开。': 'Qoder 插件接口不可用，请从 Qoder 的 DevDesk 入口打开。',
  '桌面端未确认保存成功': 'Qoder 插件服务未确认保存成功',
});
function interpolate(template, values = {}) {
  return template.replace(placeholder, (token, key) => owns(values, key) ? String(values[key]) : token);
}
function translate(locale, source, values) {
  if (typeof source !== 'string') return source;
  if (owns(dshMessages, source)) source = dshMessages[source];
  const template = normalizeLocale(locale) === 'en' && owns(english, source) ? english[source] : source;
  return interpolate(template, values);
}
function splitTemplate(text) {
  const parts = [], names = [];
  let end = 0;
  for (const match of text.matchAll(placeholder)) {
    parts.push(text.slice(end, match.index)); names.push(match[1]); end = match.index + match[0].length;
  }
  parts.push(text.slice(end));
  return { parts, names };
}
// Literal delimiters, a single forward scan, and a length cap: no regex built
// from user input, no backtracking and no execution of interpolated content.
function matchTemplate(text, pattern) {
  const { parts, names } = pattern;
  if (!text.startsWith(parts[0])) return null;
  let cursor = parts[0].length;
  const values = Object.create(null);
  for (let index = 0; index < names.length; index++) {
    const delimiter = parts[index + 1];
    if (!delimiter && index < names.length - 1) return null;
    const next = !delimiter ? text.length : index === names.length - 1
      ? (text.endsWith(delimiter) ? text.length - delimiter.length : -1)
      : text.indexOf(delimiter, cursor);
    if (next < cursor) return null;
    const value = text.slice(cursor, next);
    if (owns(values, names[index]) && values[names[index]] !== value) return null;
    values[names[index]] = value;
    cursor = next + delimiter.length;
  }
  return cursor === text.length ? values : null;
}
const reverse = new Map();
const patterns = [];
for (const [source, target] of Object.entries(english)) {
  if (!reverse.has(target)) reverse.set(target, source);
  const zh = splitTemplate(source), en = splitTemplate(target);
  if (zh.names.length) patterns.push({ source, zh, en });
}
// Prefer an explicit diagnostic prefix over catch-all compound messages. A
// filename may itself contain words such as “窗口恢复失败”; it must stay data.
patterns.sort((a, b) => Number(!a.zh.parts[0] || !a.en.parts[0]) - Number(!b.zh.parts[0] || !b.en.parts[0]));
function translateMessage(locale, value, depth = 0) {
  if (typeof value !== 'string') return value;
  const text = value.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  if (owns(english, text)) return translate(locale, text);
  if (reverse.has(text)) return translate(locale, reverse.get(text));
  if (text.length > 40000 || depth > 3) return text;
  for (const { source, zh, en } of patterns) {
    const values = matchTemplate(text, zh) || matchTemplate(text, en);
    if (!values) continue;
    // Only error/message slots contain nested UI diagnostics; paths, names,
    // tokens, excerpts and all other values remain byte-for-byte untouched.
    for (const key of ['error', 'message']) {
      if (owns(values, key)) values[key] = translateMessage(locale, values[key], depth + 1);
    }
    return translate(locale, source, values);
  }
  return text;
}
function createTranslator(locale) {
  const normalized = normalizeLocale(locale);
  return {
    locale: normalized,
    t: (source, values) => translate(normalized, source, values),
    message: value => translateMessage(normalized, value),
  };
}
module.exports = { LOCALES, STORAGE_KEY, english, normalizeLocale, interpolate, translate, translateMessage, createTranslator };
