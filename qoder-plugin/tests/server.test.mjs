import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const server = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'devdesk', 'server.mjs');
const UI_EXTENSION = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } };

function start(t, { apps = true, capabilities = {}, protocol = '2025-11-25', env = {} } = {}) {
  const dataDir = path.join(os.tmpdir(), `devdesk-server-test-${process.pid}-${Math.random().toString(36).slice(2)}`);
  const child = spawn(process.execPath, [server], { env: { ...process.env, QODER_CONFIG_DIR: path.join(dataDir, 'qoder'), ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '', stderr = '';
  const waiting = [];
  let nextId = 0;
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdout.on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      const message = JSON.parse(line);
      const index = waiting.findIndex(item => item.id === message.id);
      if (index >= 0) waiting.splice(index, 1)[0].resolve(message);
      else waiting.push({ orphan: message });
    }
  });
  const send = (method, params, notify = false) => {
    const id = notify ? undefined : ++nextId;
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...(notify ? {} : { id }), method, params })}\n`);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No reply to ${method}`)), 30000);
      timer.unref();
      waiting.push({ id, resolve: message => { clearTimeout(timer); resolve(message); } });
    });
  };
  t.after(async () => {
    await rm(dataDir, { recursive: true, force: true });
    child.stdin.end();
    await new Promise(resolve => { child.once('exit', resolve); setTimeout(() => { child.kill(); resolve(); }, 5000); });
    assert.equal(stderr, '', 'server wrote to stderr');
    await rm(dataDir, { recursive: true, force: true });
  });
  return { child, send, dataDir, info: async () => (await send('tools/call', { name: 'open_devdesk', arguments: {} })).result.structuredContent.info };
}

async function ready(t, options = {}) {
  const { apps = true, protocol = '2025-11-25', capabilities = {} } = options;
  const session = start(t, options);
  const init = await session.send('initialize', { protocolVersion: protocol, capabilities: { ...(apps ? UI_EXTENSION : {}), ...capabilities }, clientInfo: { name: 'test', version: '1' } });
  return { ...session, init };
}

test('initialize advertises tools and resources and honours a known protocol', async t => {
  const { init } = await ready(t);
  assert.equal(init.result.protocolVersion, '2025-11-25');
  assert.deepEqual(init.result.capabilities, { tools: {}, resources: {} });
  assert.deepEqual(init.result.serverInfo, { name: 'devdesk', version: '0.1.0' });
  const newer = await ready(t, { capabilities: {}, protocol: '2025-03-26' });
  assert.equal(newer.init.result.protocolVersion, '2025-03-26');
  assert.equal((await ready(t, { protocol: '1999-01-01' })).init.result.protocolVersion, '2025-11-25');
});

test('tools: entry tool only with UI capability, page-only tools otherwise, all prefixed', async t => {
  const names = result => result.tools.map(tool => tool.name).sort();
  const plain = await ready(t, { apps: false });
  assert.deepEqual(names((await plain.send('tools/list')).result), ['devdesk_ideas_load', 'devdesk_ideas_save', 'devdesk_notes_load', 'devdesk_notes_save', 'devdesk_run']);
  const ui = await ready(t);
  const tools = (await ui.send('tools/list')).result.tools;
  assert.deepEqual(names({ tools }), ['devdesk_ideas_load', 'devdesk_ideas_save', 'devdesk_notes_load', 'devdesk_notes_save', 'devdesk_run', 'open_devdesk']);
  const entry = tools.find(tool => tool.name === 'open_devdesk');
  assert.equal(entry.annotations.readOnlyHint, true);
  assert.equal(entry._meta.ui.resourceUri, 'ui://devdesk/index.html');
  assert.deepEqual(entry._meta['qoder/ui'].entrypoints, [{ type: 'global' }, { type: 'thread' }]);
  assert.match(entry.icons[0].src, /^data:image\/png;base64,/);
  for (const tool of tools) {
    assert.deepEqual(tool._meta.ui.visibility, ['app']);
    if (tool.name !== 'open_devdesk') assert.equal(tool._meta['qoder/ui'], undefined);
  }
  const hidden = await ui.send('tools/call', { name: 'open_devdesk', arguments: {} });
  assert.equal(hidden.result.isError, undefined);
  const denied = await plain.send('tools/call', { name: 'open_devdesk', arguments: {} });
  assert.equal(denied.result.isError, true);
});

test('the app resource is a self-contained page sized for the host response limit', async t => {
  const ui = await ready(t);
  const list = await ui.send('resources/list');
  assert.deepEqual(list.result.resources, [{ uri: 'ui://devdesk/index.html', name: 'DevDesk', mimeType: 'text/html;profile=mcp-app' }]);
  const read = await ui.send('resources/read', { uri: 'ui://devdesk/index.html' });
  const [page] = read.result.contents;
  assert.equal(page.mimeType, 'text/html;profile=mcp-app');
  assert.deepEqual(page._meta['qoder/ui'], { availableDisplayModes: ['fullscreen'], preferredDisplayMode: 'fullscreen' });
  assert.match(page.text, /^<!doctype html>/);
  assert.ok(page.text.includes('<div id="root">'));
  assert.ok(!page.text.includes('/* APP_SCRIPT */'));
  assert.equal(page.text.split('</script>').length, 2, 'exactly the shell closes the script element');
  // Bundled React carries literal <script> strings; only a closing tag can end the element early.
  assert.ok(!/<script[^>]+src=|<link[^>]+href=/i.test(page.text), 'no external assets');
  assert.ok(Buffer.byteLength(page.text) < 4 * 1024 * 1024 - 64 * 1024);
  assert.equal((await ui.send('resources/read', { uri: 'ui://devdesk/other' })).error.code, -32602);
});

test('app-only tools run calculations and persist notes and ideas with revision checks', async t => {
  const ui = await ready(t);
  const call = (name, args) => ui.send('tools/call', { name, arguments: args }).then(message => message.result);
  const info = (await call('open_devdesk', {})).structuredContent.info;
  assert.equal(info.version, '0.1.0');
  assert.equal(info.desktopVersion, '1.0.9');
  assert.equal(info.maxExportBytes, 12 * 1024 * 1024);
  assert.equal(info.dataDir, path.join(ui.dataDir, 'qoder', 'plugin-data', 'devdesk'));
  assert.match(info.storageId, /^[0-9a-f]{24}$/);
  assert.deepEqual(Object.keys((await call('open_devdesk', {})).content), []);

  const run = await call('devdesk_run', { action: 'hash', payload: { text: 'abc' } });
  assert.equal(JSON.stringify(run.content), '[]');
  assert.equal(run.structuredContent.result.output, createHash('sha256').update('abc').digest('hex'));
  const bad = await call('devdesk_run', { action: 'hash', payload: 'abc' });
  assert.equal(bad.isError, true);
  assert.deepEqual(bad.structuredContent, { code: 'ERR_INPUT', message: '工具参数必须是对象' });
  const unknown = await call('devdesk_run', { action: 'shell', payload: {} });
  assert.equal(unknown.isError, true);

  const loadRequired = await call('devdesk_notes_save', { value: { entries: {} }, expectedRevision: 'missing' });
  assert.deepEqual(loadRequired.structuredContent, { code: 'ERR_LOAD_REQUIRED', message: '请先成功加载数据再保存' });

  const notes = { entries: { '2024-02-29': '合成记录' } };
  assert.deepEqual((await call('devdesk_notes_load', {})).structuredContent.value, { entries: {} });
  const first = await call('devdesk_notes_save', { value: notes, expectedRevision: 'missing' });
  assert.equal(first.isError, undefined);
  const revision = first.structuredContent.revision;
  const loaded = await call('devdesk_notes_load', {});
  assert.deepEqual(loaded.structuredContent.value, notes);
  assert.equal(loaded.structuredContent.revision, revision);
  const conflict = await call('devdesk_notes_save', { value: notes, expectedRevision: 'outdated' });
  assert.equal(conflict.isError, true);
  assert.equal(conflict.structuredContent.code, 'ERR_REVISION_CONFLICT');

  const ideas = { version: 1, draft: '', items: [{ id: 'idea-1', content: '合成灵感', createdAt: '2024-02-29T10:00:00.000Z', updatedAt: '2024-02-29T10:00:00.000Z' }] };
  assert.deepEqual((await call('devdesk_ideas_load', {})).structuredContent.value, { version: 1, draft: '', items: [] });
  await call('devdesk_ideas_save', { value: ideas, expectedRevision: 'missing' });
  assert.deepEqual((await call('devdesk_ideas_load', {})).structuredContent.value, ideas);

  assert.equal((await call('devdesk_notes_save', { value: null, expectedRevision: 'x' })).isError, true);
  assert.equal((await call('devdesk_no_such_tool', {})).isError, true);
  assert.equal((await ui.send('tools/call', { name: 'devdesk_notes_load', arguments: [] })).error.code, -32602);
});

test('DEVDESK_DATA_DIR relocates the records and must be absolute', async t => {
  const custom = path.join(os.tmpdir(), `devdesk-custom-${process.pid}-${Math.random().toString(36).slice(2)}`);
  const session = await ready(t, { env: { DEVDESK_DATA_DIR: custom } });
  const info = (await session.send('tools/call', { name: 'open_devdesk', arguments: {} })).result.structuredContent.info;
  assert.equal(info.dataDir, path.join(custom, 'devdesk'));
  await session.send('tools/call', { name: 'devdesk_notes_load', arguments: {} });
  await session.send('tools/call', { name: 'devdesk_notes_save', arguments: { value: { entries: { '2024-02-29': 'x' } }, expectedRevision: 'missing' } });
  const { readFile } = await import('node:fs/promises');
  assert.equal(JSON.parse(await readFile(path.join(custom, 'devdesk', 'notes.json'), 'utf8')).entries['2024-02-29'], 'x');

  const invalid = spawn(process.execPath, [server], { env: { ...process.env, DEVDESK_DATA_DIR: 'relative' }, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  invalid.stderr.on('data', chunk => { stderr += chunk; });
  const code = await new Promise(resolve => invalid.once('exit', resolve));
  assert.notEqual(code, 0);
  assert.match(stderr, /DEVDESK_DATA_DIR must be an absolute/);
  await rm(custom, { recursive: true, force: true });
});

test('oversized results and malformed requests return structured errors', async t => {
  const ui = await ready(t);
  await ui.send('tools/call', { name: 'devdesk_notes_load', arguments: {} });
  const tooLarge = await ui.send('tools/call', { name: 'devdesk_notes_save', arguments: { value: { entries: { '2024-02-29': 'x'.repeat(21 * 1024 * 1024) } }, expectedRevision: 'missing' } });
  assert.equal(tooLarge.result.structuredContent.code, 'ERR_STORAGE_SIZE');
  const saved = await ui.send('tools/call', { name: 'devdesk_notes_save', arguments: { value: { entries: { '2024-02-29': 'x'.repeat(4.5 * 1024 * 1024) } }, expectedRevision: 'missing' } });
  assert.equal(saved.result.structuredContent.ok, true);
  const oversized = await ui.send('tools/call', { name: 'devdesk_notes_load', arguments: {} });
  assert.equal(oversized.result.isError, true);
  assert.equal(oversized.result.structuredContent.code, 'ERR_RESULT_SIZE');
  assert.ok(Buffer.byteLength(JSON.stringify(oversized.result)) < 1024);
  assert.equal((await ui.send('tools/call', { name: 'devdesk_notes_save', arguments: 'not an object' })).error.code, -32602);
  assert.equal((await ui.send('no/such/method', {})).error.code, -32601);
  assert.equal((await ui.send('ping', [])).error.code, -32602);
  assert.deepEqual((await ui.send('ping', {})).result, {});
});
