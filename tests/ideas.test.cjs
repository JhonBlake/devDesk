'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { emptyIdeas, validateIdeas, MAX_CONTENT } = require('../src/ideas-data.cjs');
const { createIdeasStorage } = require('../src/ideas-storage.cjs');
const { createIdeasStore } = require('../src/renderer/ideas-store.cjs');
const item = { id: 'one', content: '离线灵感\n第二行', createdAt: '2026-11-18T00:00:00.000Z', updatedAt: '2026-11-18T00:00:00.000Z' };
const tick = () => new Promise(resolve => setImmediate(resolve));

test('灵感校验保留中文多行与草稿、移除非数据字段', () => {
  const value = validateIdeas({ version: 1, draft: '未添加的想法', items: [{ ...item, ignored: true }], extra: 1 });
  assert.deepEqual(value, { version: 1, draft: '未添加的想法', items: [item] });
  assert.notEqual(value.items[0], item);
});
test('灵感校验拒绝错误版本、重复ID、超限和错误时间', () => {
  for (const data of [null, { ...emptyIdeas(), version: 2 }, { ...emptyIdeas(), draft: 'a'.repeat(MAX_CONTENT + 1) }, { ...emptyIdeas(), items: [item, item] }, { ...emptyIdeas(), items: [{ ...item, id: '../x' }] }, { ...emptyIdeas(), items: [{ ...item, updatedAt: 'invalid' }] }, { ...emptyIdeas(), items: [{ ...item, updatedAt: '2025-11-18T00:00:00.000Z' }] }]) assert.throws(() => validateIdeas(data));
});
test('独立存储原子写入、备份上一版本，不改原笔记', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devdesk-ideas-test-'));
  try {
    const notes = '{"entries":{"2026-11-18":"旧版工作"}}';
    fs.writeFileSync(path.join(dir, 'notes.json'), notes);
    const storage = createIdeasStorage(dir);
    assert.throws(() => storage.save(emptyIdeas()), /先成功读取/);
    assert.deepEqual(storage.load(), emptyIdeas());
    storage.save({ ...emptyIdeas(), draft: 'draft' });
    storage.save({ ...emptyIdeas(), items: [item] });
    assert.deepEqual(createIdeasStorage(dir).load().items, [item]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'ideas.backup.json'))).draft, 'draft');
    assert.equal(fs.readFileSync(path.join(dir, 'notes.json'), 'utf8'), notes);
    assert.equal(fs.readdirSync(dir).some(name => name.endsWith('.tmp')), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('坏文件不覆盖且不能保存；加载后文件损坏也不覆写备份', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devdesk-ideas-test-'));
  try {
    const file = path.join(dir, 'ideas.json'), backup = path.join(dir, 'ideas.backup.json');
    fs.writeFileSync(file, '{broken');
    fs.writeFileSync(backup, 'existing backup');
    const storage = createIdeasStorage(dir);
    assert.throws(() => storage.load(), /未覆盖/);
    assert.throws(() => storage.save(emptyIdeas()));
    fs.writeFileSync(file, JSON.stringify(emptyIdeas()));
    storage.load();
    fs.writeFileSync(file, '{broken again');
    assert.throws(() => storage.save(emptyIdeas()));
    assert.equal(fs.readFileSync(file, 'utf8'), '{broken again');
    assert.equal(fs.readFileSync(backup, 'utf8'), 'existing backup');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('store加载失败不触发保存；重新加载后允许编辑', async () => {
  let bad = true, saves = 0;
  const store = createIdeasStore(() => ({ loadIdeas: async () => { if (bad) throw new Error('坏文件'); return emptyIdeas(); }, saveIdeas: async () => { saves++; return { ok: true }; } }));
  assert.equal(await store.load(), false);
  assert.equal(store.change({ ...emptyIdeas(), draft: '不可写' }), false);
  assert.equal(await store.flush(), false);
  assert.equal(saves, 0);
  bad = false;
  assert.equal(await store.load(), true);
  store.change({ ...emptyIdeas(), draft: '可以写' });
  await store.beforeClose();
  assert.equal(saves, 1);
});
test('store去重加载、单writer等待更新snapshot且flush关闭保留最新草稿', async () => {
  let reads = 0, release;
  const saved = [];
  const store = createIdeasStore(() => ({ loadIdeas: async () => { reads++; return emptyIdeas(); }, saveIdeas: data => {
    saved.push(structuredClone(data));
    return saved.length === 1 ? new Promise(resolve => { release = resolve; }) : Promise.resolve({ ok: true });
  } }));
  const a = store.load(), b = store.load();
  assert.equal(a, b); await a; assert.equal(reads, 1);
  store.change({ ...emptyIdeas(), draft: 'first' });
  const first = store.flush(); await tick();
  store.change({ ...emptyIdeas(), draft: 'latest' });
  const second = store.flush(); assert.equal(first, second);
  release({ ok: true }); await store.beforeClose();
  assert.deepEqual(saved.map(data => data.draft), ['first', 'latest']);
  assert.equal(store.state.revision, store.state.savedRevision);
});
test('保存失败阻止关闭且可重试，内存草稿和条目不丢失', async () => {
  let fail = true;
  const store = createIdeasStore(() => ({ loadIdeas: async () => emptyIdeas(), saveIdeas: async () => { if (fail) throw new Error('磁盘不可写'); return { ok: true }; } }));
  await store.load();
  store.change({ ...emptyIdeas(), draft: '保留草稿', items: [item] });
  await assert.rejects(store.beforeClose(), /保存失败/);
  assert.equal(store.state.data.draft, '保留草稿');
  assert.equal(store.state.data.items.length, 1);
  assert.equal(store.state.savedRevision, 0);
  fail = false;
  await store.beforeClose();
  assert.equal(store.state.savedRevision, store.state.revision);
  assert.equal(store.state.error, '');
});
