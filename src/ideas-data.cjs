'use strict';

const MAX_ITEMS = 5000;
const MAX_CONTENT = 10000;
const MAX_BYTES = 20 * 1024 * 1024;
const emptyIdeas = () => ({ version: 1, draft: '', items: [] });
function validateIdeas(data) {
  if (!data || data.version !== 1 || typeof data.draft !== 'string' || data.draft.length > MAX_CONTENT || !Array.isArray(data.items) || data.items.length > MAX_ITEMS) {
    throw new Error('灵感数据格式或大小不正确');
  }
  const ids = new Set();
  const validDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
  for (const item of data.items) {
    if (!item || typeof item.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(item.id) || ids.has(item.id) || typeof item.content !== 'string' || item.content.length > MAX_CONTENT || !validDate(item.createdAt) || !validDate(item.updatedAt) || item.updatedAt < item.createdAt) {
      throw new Error('灵感条目格式不正确，已停止保存以保护原数据');
    }
    ids.add(item.id);
  }
  // Normalize only known fields; this object is also the atomic file snapshot.
  const result = { version: 1, draft: data.draft, items: data.items.map(({ id, content, createdAt, updatedAt }) => ({ id, content, createdAt, updatedAt })) };
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > MAX_BYTES) throw new Error('灵感文件超过 20 MiB，请先导出并清理部分条目');
  return result;
}
module.exports = { MAX_ITEMS, MAX_CONTENT, MAX_BYTES, emptyIdeas, validateIdeas };
