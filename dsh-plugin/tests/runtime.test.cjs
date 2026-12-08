'use strict';

const { isMainThread, parentPort, workerData, resourceLimits, threadId, Worker } = require('node:worker_threads');

// This file doubles as a real Worker fixture. No extra source/config files are
// needed; only synthetic persistence data is created below artifacts/.
if (!isMainThread) {
  const mode = workerData.payload.fixture;
  if (mode === 'crash') throw new Error('fixture worker failure');
  else if (mode === 'exit') process.exit(0);
  else if (mode === 'invalid') parentPort.postMessage({ unexpected: true });
  else if (mode === 'idle') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
  else {
    parentPort.postMessage({ result: { workerData, resourceLimits, threadId } });
    // Success must terminate this worker rather than waiting for natural exit.
    setInterval(() => {}, 1000);
  }
} else {
  const test = require('node:test');
  const assert = require('node:assert/strict');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { createHash } = require('node:crypto');
  const { createRuntime, allowedActions } = require('../src/runtime.cjs');
  const { emptyIdeas, MAX_BYTES } = require('../src/devdesk/ideas-data.cjs');
  const artifacts = path.resolve(__dirname, '../artifacts');
  const coreWorker = path.resolve(__dirname, '../src/devdesk/core-worker.cjs');
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const errorCode = code => error => error.code === code;
  const missing = file => assert.rejects(fs.stat(file), errorCode('ENOENT'));
  const note = text => ({ entries: { '2024-02-29': text } });
  const idea = text => ({ version: 1, draft: text, items: [{
    id: 'idea-1', content: '合成灵感', createdAt: '2024-02-29T10:00:00.000Z', updatedAt: '2024-02-29T11:00:00.000Z'
  }] });

  async function setup(t, options = {}) {
    const root = await fs.mkdtemp(path.join(artifacts, 'runtime-test-'));
    const runtimes = [];
    const dataDir = path.join(root, 'host-data');
    const makeRuntime = (overrides = {}) => {
      const runtime = createRuntime({ dataDir, workerFile: coreWorker, ...options, ...overrides });
      runtimes.push(runtime);
      return runtime;
    };
    const runtime = makeRuntime();
    t.after(async () => {
      await Promise.all(runtimes.map(runtime => runtime.dispose()));
      await fs.rm(root, { recursive: true, force: true });
    });
    return { root, dataDir, dir: path.join(dataDir, 'devdesk'), runtime, makeRuntime };
  }

  function watchTermination(t) {
    const terminated = [];
    const original = Worker.prototype.terminate;
    t.mock.method(Worker.prototype, 'terminate', function (...args) {
      terminated.push(this);
      return original.apply(this, args);
    });
    return terminated;
  }

  test('whitelist is exact and immutable; configuration is absolute and lazy', async t => {
    assert.deepEqual(allowedActions, ['hash', 'cipher', 'rsaGenerate', 'rsa', 'jwt', 'password', 'config', 'request', 'time', 'codec', 'regex', 'diff', 'cron', 'sql', 'textBatch', 'structuralDiff']);
    assert.throws(() => allowedActions.push('exec'), TypeError);
    assert.throws(() => createRuntime(), /dataDir/);
    assert.throws(() => createRuntime({ dataDir: '.' }), /absolute/);
    const { runtime, dataDir, makeRuntime } = await setup(t);
    assert.throws(() => makeRuntime({ workerFile: 'relative.cjs' }), /absolute/);
    assert.equal(runtime.version, '0.1.1');
    assert.equal(makeRuntime({ version: 'test-version' }).version, 'test-version');
    await missing(dataDir);
    assert.deepEqual(await runtime.loadNotes(), { value: { entries: {} }, revision: 'missing' });
    assert.deepEqual(await runtime.loadIdeas(), { value: emptyIdeas(), revision: 'missing' });
    await missing(dataDir);
  });

  test('real copied algorithms: crypto, conversion, request text, and 1.0.9 tools', async t => {
    const { runtime, dataDir } = await setup(t);
    assert.equal((await runtime.run('hash', { text: 'abc' })).output, hash('abc'));
    const cipher = { algorithm: 'aes-256-gcm', key: 'k'.repeat(32), iv: 'i'.repeat(12) };
    const encrypted = await runtime.run('cipher', { ...cipher, mode: 'encrypt', text: '离线合成数据' });
    assert.equal((await runtime.run('cipher', { ...cipher, mode: 'decrypt', text: encrypted.output, tag: encrypted.tag })).output, '离线合成数据');
    const keys = await runtime.run('rsaGenerate', { bits: 2048 });
    const rsa = await runtime.run('rsa', { mode: 'encrypt', key: keys.publicKey, text: 'synthetic' });
    assert.equal((await runtime.run('rsa', { mode: 'decrypt', key: keys.privateKey, text: rsa.output })).output, 'synthetic');
    const token = await runtime.run('jwt', { mode: 'sign', payload: { sub: 'synthetic' }, key: 'test-only-secret' });
    assert.equal((await runtime.run('jwt', { mode: 'verify', token: token.output, key: 'test-only-secret' })).valid, true);
    const passwords = await runtime.run('password', { length: 24, count: 3 });
    assert.equal(passwords.passwords.length, 3);
    assert.ok(passwords.passwords.every(password => password.length === 24));
    assert.match((await runtime.run('config', { mode: 'yaml-to-properties', text: 'server:\n  port: 8080\n' })).output, /server\.port=8080/);
    // Deliberately non-routable URL and shell syntax are inert strings, not I/O.
    const request = await runtime.run('request', { url: 'https://offline.invalid/example', method: 'POST', shell: 'bash', body: '$(touch forbidden)' });
    assert.match(request.output, /curl /);
    assert.match(request.output, /\$\(touch forbidden\)/);
    const imported = await runtime.run('request', { mode: 'import', inputFormat: 'curl', text: "curl 'https://offline.invalid/example'" });
    assert.equal(imported.request.url, 'https://offline.invalid/example');
    assert.equal((await runtime.run('time', { mode: 'timestamp', timezone: 'utc', value: 0 })).output, '1970-01-01 00:00:00');
    assert.equal((await runtime.run('codec', { mode: 'base64-decode', text: '5Lit5paH' })).output, '中文');
    assert.equal((await runtime.run('regex', { pattern: '\\d+', flags: 'g', text: 'x12 y34' })).total, 2);
    assert.equal((await runtime.run('diff', { before: 'a\n', after: 'b\n' })).added, 1);
    const cron = await runtime.run('cron', { expression: '*/5 * * * *', dialect: 'linux', timezone: 'utc', start: '2024-01-01T00:00:00.000Z', count: 2 });
    assert.equal(cron.next.length, 2);
    assert.equal((await runtime.run('sql', { mode: 'in', text: 'a\nb' })).output, "IN('a', 'b')");
    assert.equal((await runtime.run('textBatch', { text: 'a\na\nb' })).output, 'a\nb');
    const difference = await runtime.run('structuralDiff', { left: '{"a":1}', right: '{"a":2}', leftFormat: 'json', rightFormat: 'json' });
    assert.equal(difference.counts.changed, 1);
    await missing(dataDir);
  });

  test('illegal actions, payloads and algorithm inputs are rejected without leaking slots', async t => {
    const { runtime, dataDir } = await setup(t);
    for (const action of ['exec', 'fetch', 'notes:save', 'constructor', '__proto__', '../hash', '', null, {}]) {
      await assert.rejects(runtime.run(action, {}), errorCode('ERR_ACTION'));
    }
    for (const payload of [null, [], 'abc', 2, new Date()]) {
      await assert.rejects(runtime.run('hash', payload), errorCode('ERR_INPUT'));
    }
    await assert.rejects(runtime.run('hash', { text: 'a' }, { signal: {} }), TypeError);
    await assert.rejects(runtime.run('hash', { text: () => 'a' }), /clone/i);
    for (const [action, payload] of [
      ['hash', { text: 7 }], ['hash', { text: 'a', algorithm: 'unsupported' }],
      ['regex', { pattern: '[', text: 'abc' }], ['codec', { mode: 'base64-decode', text: '!!!' }],
      ['request', { url: 'file:///private' }], ['request', { mode: 'import', inputFormat: 'curl', text: 'curl https://offline.invalid; touch forbidden' }]
    ]) await assert.rejects(runtime.run(action, payload), errorCode('ERR_WORKER_ACTION'));
    for (let round = 0; round < 2; round++) {
      const results = await Promise.all(Array.from({ length: 8 }, () => runtime.run('hash', { text: 'ok' })));
      assert.ok(results.every(result => result.output === hash('ok')));
    }
    await missing(dataDir);
  });

  test('each call owns a 512 MiB Worker and success terminates it before releasing the slot', async t => {
    const terminated = watchTermination(t);
    const { runtime } = await setup(t, { workerFile: __filename });
    const ids = new Set();
    for (let index = 0; index < 10; index++) {
      const result = await runtime.run('hash', { text: 'synthetic', index });
      assert.deepEqual(result.workerData, { action: 'hash', payload: { text: 'synthetic', index } });
      assert.equal(result.resourceLimits.maxOldGenerationSizeMb, 512);
      ids.add(result.threadId);
      assert.equal(terminated.at(-1).threadId, -1);
    }
    assert.equal(ids.size, 10);
    assert.equal(terminated.length, 10);
  });

  test('8-worker ceiling, pre-abort, in-flight abort, and unload cleanup', async t => {
    const terminated = watchTermination(t);
    const { runtime } = await setup(t, { workerFile: __filename });
    const alreadyAborted = AbortSignal.abort('do not log this');
    await assert.rejects(runtime.run('hash', {}, { signal: alreadyAborted }), { name: 'AbortError', code: 'ABORT_ERR' });
    assert.equal(terminated.length, 0);
    const controllers = Array.from({ length: 8 }, () => new AbortController());
    const runs = controllers.map(controller => runtime.run('hash', { fixture: 'idle' }, { signal: controller.signal }));
    const outcomes = Promise.allSettled(runs);
    await assert.rejects(runtime.run('hash', {}), errorCode('ERR_WORKER_LIMIT'));
    controllers[0].abort();
    await assert.rejects(runs[0], { name: 'AbortError', code: 'ABORT_ERR' });
    assert.equal(terminated[0].threadId, -1);
    const replacement = runtime.run('hash', { fixture: 'idle' });
    const replacementOutcome = assert.rejects(replacement, errorCode('ERR_RUNTIME_DISPOSED'));
    const disposal = runtime.dispose();
    assert.equal(runtime.dispose(), disposal);
    await disposal;
    await replacementOutcome;
    const result = await outcomes;
    assert.equal(result[0].reason.code, 'ABORT_ERR');
    assert.ok(result.slice(1).every(item => item.status === 'rejected' && item.reason.code === 'ERR_RUNTIME_DISPOSED'));
    assert.equal(terminated.length, 9);
    assert.ok(terminated.every(worker => worker.threadId === -1));
    await assert.rejects(runtime.run('hash', {}), errorCode('ERR_RUNTIME_DISPOSED'));
    await assert.rejects(runtime.saveNotes({ value: note('no'), expectedRevision: 'missing' }), errorCode('ERR_RUNTIME_DISPOSED'));
    await assert.rejects(runtime.saveIdeas({ value: emptyIdeas(), expectedRevision: 'missing' }), errorCode('ERR_RUNTIME_DISPOSED'));
  });

  test('real catastrophic regex times out after 2 seconds and releases its Worker', { timeout: 12000 }, async t => {
    const terminated = watchTermination(t);
    const { runtime } = await setup(t);
    const start = Date.now();
    await assert.rejects(runtime.run('regex', { pattern: '(a+)+$', text: `${'a'.repeat(100)}!` }), { name: 'TimeoutError', code: 'ERR_TIMEOUT' });
    assert.ok(Date.now() - start >= 1900);
    assert.equal(terminated.length, 1);
    assert.equal(terminated[0].threadId, -1);
    assert.equal((await runtime.run('hash', { text: 'after timeout' })).output, hash('after timeout'));
  });

  test('other actions get a 60-second deadline (virtual clock, real Worker termination)', async t => {
    const { runtime } = await setup(t, { workerFile: __filename });
    const terminated = watchTermination(t);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const operation = runtime.run('hash', { fixture: 'idle' });
    const rejected = assert.rejects(operation, { name: 'TimeoutError', code: 'ERR_TIMEOUT' });
    t.mock.timers.tick(59999);
    assert.equal(terminated.length, 0);
    t.mock.timers.tick(1);
    await rejected;
    assert.equal(terminated.length, 1);
    assert.equal(terminated[0].threadId, -1);
    t.mock.timers.reset();
    await runtime.run('hash', {});
  });

  test('worker crash, early exit, malformed replies, and missing worker all release capacity', async t => {
    const { runtime, makeRuntime } = await setup(t, { workerFile: __filename });
    for (const [fixture, pattern] of [['crash', /fixture worker failure/], ['exit', /意外退出/], ['invalid', /未返回结果/]]) {
      for (let index = 0; index < 9; index++) await assert.rejects(runtime.run('hash', { fixture }), pattern);
    }
    const bad = makeRuntime({ workerFile: path.join(__dirname, 'does-not-exist.cjs') });
    for (let index = 0; index < 9; index++) await assert.rejects(bad.run('hash', {}), /Cannot find module/);
    await runtime.run('hash', {});
  });

  for (const spec of [
    { name: 'notes', load: 'loadNotes', save: 'saveNotes', empty: () => ({ entries: {} }), value: note },
    { name: 'ideas', load: 'loadIdeas', save: 'saveIdeas', empty: emptyIdeas, value: idea }
  ]) {
    const { name, load, save, empty, value } = spec;

    test(`${name}: requires successful load, saves atomically, hashes actual bytes, and backs up valid old bytes`, async t => {
      const { runtime, dir, dataDir } = await setup(t);
      const file = path.join(dir, `${name}.json`);
      const backup = path.join(dir, 'backup', `${name}.json`);
      await assert.rejects(runtime[save]({ value: value('initial'), expectedRevision: 'missing' }), errorCode('ERR_LOAD_REQUIRED'));
      await missing(dataDir);
      assert.deepEqual(await runtime[load](), { value: empty(), revision: 'missing' });
      const first = await runtime[save]({ value: value('first'), expectedRevision: 'missing' });
      const firstBytes = await fs.readFile(file);
      assert.deepEqual(first, { ok: true, revision: hash(firstBytes) });
      await missing(backup);
      assert.deepEqual(await runtime[load](), { value: value('first'), revision: first.revision });
      // Whitespace and UTF-8 bytes, not a reserialized value, define the revision.
      const raw = Buffer.from(`${JSON.stringify(value('合成文本'), null, 2)}\r\n`);
      await fs.writeFile(file, raw);
      const loaded = await runtime[load]();
      assert.equal(loaded.revision, hash(raw));
      const second = await runtime[save]({ value: value('second'), expectedRevision: loaded.revision });
      assert.equal(second.revision, hash(await fs.readFile(file)));
      assert.deepEqual(await fs.readFile(backup), raw);
      // An acknowledged save also supplies the revision for the next save.
      const third = await runtime[save]({ value: value('third'), expectedRevision: second.revision });
      assert.equal(third.revision, hash(await fs.readFile(file)));
      assert.deepEqual(JSON.parse(await fs.readFile(backup, 'utf8')), value('second'));
      assert.deepEqual((await fs.readdir(dir)).sort(), ['backup', `${name}.json`]);
      assert.deepEqual(await fs.readdir(path.join(dir, 'backup')), [`${name}.json`]);
    });

    test(`${name}: stale pages, external formatting edits, deletion, and concurrent writers never silently overwrite`, async t => {
      const { runtime: first, makeRuntime, dir } = await setup(t);
      const second = makeRuntime();
      const file = path.join(dir, `${name}.json`);
      await first[load]();
      await second[load]();
      const race = await Promise.allSettled([
        first[save]({ value: value('one'), expectedRevision: 'missing' }),
        second[save]({ value: value('two'), expectedRevision: 'missing' })
      ]);
      assert.equal(race.filter(result => result.status === 'fulfilled').length, 1);
      assert.ok(['ERR_REVISION_CONFLICT', 'ERR_STORAGE_BUSY'].includes(race.find(result => result.status === 'rejected').reason.code));
      const firstLoad = await first[load]();
      await second[load]();
      const updated = await first[save]({ value: value('new page'), expectedRevision: firstLoad.revision });
      await assert.rejects(second[save]({ value: value('stale page'), expectedRevision: firstLoad.revision }), errorCode('ERR_REVISION_CONFLICT'));
      assert.equal(hash(await fs.readFile(file)), updated.revision);
      const fresh = await second[load]();
      const reformatted = Buffer.from(`${JSON.stringify(fresh.value, null, 2)}\n`);
      await fs.writeFile(file, reformatted);
      await assert.rejects(second[save]({ value: value('no'), expectedRevision: fresh.revision }), errorCode('ERR_REVISION_CONFLICT'));
      assert.deepEqual(await fs.readFile(file), reformatted);
      const beforeDeletion = await second[load]();
      await fs.unlink(file);
      await assert.rejects(second[save]({ value: value('no'), expectedRevision: beforeDeletion.revision }), errorCode('ERR_REVISION_CONFLICT'));
      await missing(file);
      const freshMissing = await second[load]();
      await second[save]({ value: value('recreated intentionally'), expectedRevision: freshMissing.revision });
    });

    test(`${name}: corrupted, invalid UTF-8, invalid schema, and oversized files are never overwritten or backed up`, async t => {
      const { runtime, dir, makeRuntime } = await setup(t);
      const file = path.join(dir, `${name}.json`);
      const backup = path.join(dir, 'backup', `${name}.json`);
      await runtime[load]();
      const first = await runtime[save]({ value: value('one'), expectedRevision: 'missing' });
      await runtime[save]({ value: value('two'), expectedRevision: first.revision });
      const backupBytes = await fs.readFile(backup);
      const validBytes = await fs.readFile(file);
      const corruptions = [Buffer.from('{ broken JSON'), Buffer.from('null'), Buffer.from('{}'), Buffer.from(''), Buffer.from([0xff, 0xfe])];
      for (const bytes of corruptions) {
        await fs.writeFile(file, validBytes);
        const loaded = await runtime[load]();
        await fs.writeFile(file, bytes);
        await assert.rejects(runtime[save]({ value: value('must not overwrite'), expectedRevision: loaded.revision }), errorCode('ERR_STORAGE_INVALID'));
        const newPage = makeRuntime();
        await assert.rejects(newPage[load](), errorCode('ERR_STORAGE_INVALID'));
        await assert.rejects(newPage[save]({ value: value('no'), expectedRevision: hash(bytes) }), errorCode('ERR_LOAD_REQUIRED'));
        assert.deepEqual(await fs.readFile(file), bytes);
        assert.deepEqual(await fs.readFile(backup), backupBytes);
      }
      await fs.writeFile(file, validBytes);
      const loaded = await runtime[load]();
      await fs.truncate(file, MAX_BYTES + 1);
      await assert.rejects(runtime[save]({ value: value('no'), expectedRevision: loaded.revision }), errorCode('ERR_STORAGE_SIZE'));
      await assert.rejects(runtime[load](), errorCode('ERR_STORAGE_SIZE'));
      assert.equal((await fs.stat(file)).size, MAX_BYTES + 1);
      assert.deepEqual(await fs.readFile(backup), backupBytes);
      assert.deepEqual((await fs.readdir(dir)).sort(), ['backup', `${name}.json`]);
    });

    test(`${name}: dispose awaits pending saves and later writes are forbidden`, async t => {
      const { runtime, dir } = await setup(t);
      await runtime[load]();
      const pending = runtime[save]({ value: value('pending'), expectedRevision: 'missing' });
      const rejected = assert.rejects(pending, errorCode('ERR_RUNTIME_DISPOSED'));
      await runtime.dispose();
      await rejected;
      await missing(path.join(dir, `${name}.json`));
      await assert.rejects(runtime[save]({ value: value('later'), expectedRevision: 'missing' }), errorCode('ERR_RUNTIME_DISPOSED'));
    });
  }

  test('atomic saves use exclusive temporary files and fsync/close before each rename', async t => {
    const { runtime, dir } = await setup(t);
    await runtime.loadNotes();
    const first = await runtime.saveNotes({ value: note('first'), expectedRevision: 'missing' });
    const originalOpen = fs.open;
    const originalRename = fs.rename;
    const staged = new Map();
    t.mock.method(fs, 'open', async (file, flags, mode) => {
      const handle = await originalOpen(file, flags, mode);
      if (file.endsWith('.tmp')) {
        assert.equal(flags, 'wx');
        assert.equal(mode, 0o600);
        const state = { synced: false, closed: false };
        staged.set(file, state);
        const sync = handle.sync.bind(handle);
        const close = handle.close.bind(handle);
        t.mock.method(handle, 'sync', async () => { await sync(); state.synced = true; });
        t.mock.method(handle, 'close', async () => { await close(); state.closed = true; });
      }
      return handle;
    });
    t.mock.method(fs, 'rename', async (source, target) => {
      assert.deepEqual(staged.get(source), { synced: true, closed: true });
      assert.equal(path.dirname(source), path.dirname(target));
      return originalRename(source, target);
    });
    const saved = await runtime.saveNotes({ value: note('second'), expectedRevision: first.revision });
    assert.equal(staged.size, 2);
    assert.equal(hash(await fs.readFile(path.join(dir, 'notes.json'))), saved.revision);
    assert.deepEqual((await fs.readdir(dir)).sort(), ['backup', 'notes.json']);
  });

  test('write/sync/rename failures clean temporary files and preserve originals and valid backups', async t => {
    for (const phase of ['write', 'sync', 'backup-rename', 'primary-rename']) {
      await t.test(phase, async t => {
        const { runtime, dir } = await setup(t);
        await runtime.loadNotes();
        const first = await runtime.saveNotes({ value: note('first'), expectedRevision: 'missing' });
        const second = await runtime.saveNotes({ value: note('second'), expectedRevision: first.revision });
        const file = path.join(dir, 'notes.json');
        const backup = path.join(dir, 'backup', 'notes.json');
        const oldBytes = await fs.readFile(file);
        const oldBackup = await fs.readFile(backup);
        const diskError = Object.assign(new Error('synthetic I/O failure'), { code: 'EIO' });
        const originalOpen = fs.open;
        const originalRename = fs.rename;
        const openMock = t.mock.method(fs, 'open', async (...args) => {
          const handle = await originalOpen(...args);
          if (args[0].endsWith('.tmp') && ['write', 'sync'].includes(phase)) {
            t.mock.method(handle, phase === 'write' ? 'writeFile' : 'sync', async () => { throw diskError; });
          }
          return handle;
        });
        const renameMock = t.mock.method(fs, 'rename', async (source, target) => {
          if ((phase === 'backup-rename' && target === backup) || (phase === 'primary-rename' && target === file)) throw diskError;
          return originalRename(source, target);
        });
        await assert.rejects(runtime.saveNotes({ value: note('never committed'), expectedRevision: second.revision }), errorCode('EIO'));
        assert.deepEqual(await fs.readFile(file), oldBytes);
        assert.deepEqual(await fs.readFile(backup), phase === 'primary-rename' ? oldBytes : oldBackup);
        assert.deepEqual((await fs.readdir(dir)).sort(), ['backup', 'notes.json']);
        assert.deepEqual(await fs.readdir(path.join(dir, 'backup')), ['notes.json']);
        openMock.mock.restore();
        renameMock.mock.restore();
        // Failed attempts must release their lock as well as delete temps.
        await runtime.saveNotes({ value: note('retry'), expectedRevision: second.revision });
      });
    }
  });

  test('edits, corruption and disposal during backup replacement still prevent the primary commit', async t => {
    for (const phase of ['edit', 'corrupt', 'dispose']) {
      await t.test(phase, async t => {
        const { runtime, dir } = await setup(t);
        await runtime.loadNotes();
        const first = await runtime.saveNotes({ value: note('first'), expectedRevision: 'missing' });
        const file = path.join(dir, 'notes.json');
        const backup = path.join(dir, 'backup', 'notes.json');
        const originalBytes = await fs.readFile(file);
        const replacement = phase === 'corrupt' ? Buffer.from('{ corrupted externally') : Buffer.from(JSON.stringify(note('external edit')));
        const originalRename = fs.rename;
        let disposal;
        t.mock.method(fs, 'rename', async (source, target) => {
          await originalRename(source, target);
          if (target === backup) {
            if (phase === 'dispose') disposal = runtime.dispose();
            else await fs.writeFile(file, replacement);
          }
        });
        const code = { edit: 'ERR_REVISION_CONFLICT', corrupt: 'ERR_STORAGE_INVALID', dispose: 'ERR_RUNTIME_DISPOSED' }[phase];
        await assert.rejects(runtime.saveNotes({ value: note('must not win'), expectedRevision: first.revision }), errorCode(code));
        if (disposal) await disposal;
        assert.deepEqual(await fs.readFile(file), phase === 'dispose' ? originalBytes : replacement);
        assert.deepEqual(await fs.readFile(backup), originalBytes);
        assert.deepEqual((await fs.readdir(dir)).sort(), ['backup', 'notes.json']);
        assert.deepEqual(await fs.readdir(path.join(dir, 'backup')), ['notes.json']);
      });
    }
  });

  test('notes enforce actual Gregorian dates, string entries, and the serialized 20 MiB boundary', async t => {
    const { runtime, dataDir, dir } = await setup(t);
    await runtime.loadNotes();
    const invalid = [null, [], {}, { entries: null }, { entries: [] }, { entries: { '2024-01-01': 1 } }];
    for (const date of ['2023-02-29', '1900-02-29', '2024-02-30', '2024-04-31', '2024-00-01', '2024-13-01', '2024-01-00', '2024-1-01', '0000-01-01', '2024-01-01T00:00:00Z', '../notes']) {
      invalid.push({ entries: { [date]: 'no' } });
    }
    for (const value of invalid) await assert.rejects(runtime.saveNotes({ value, expectedRevision: 'missing' }), errorCode('ERR_STORAGE_INVALID'));
    await assert.rejects(runtime.saveNotes({ value: note('x'.repeat(MAX_BYTES)), expectedRevision: 'missing' }), errorCode('ERR_STORAGE_SIZE'));
    await missing(dataDir);
    const overhead = Buffer.byteLength(JSON.stringify(note('')));
    const exact = note('x'.repeat(MAX_BYTES - overhead));
    const saved = await runtime.saveNotes({ value: exact, expectedRevision: 'missing' });
    assert.equal((await fs.stat(path.join(dir, 'notes.json'))).size, MAX_BYTES);
    assert.equal((await runtime.loadNotes()).revision, saved.revision);
    const realDates = { entries: { '0001-01-01': '', '0099-02-28': '', '2000-02-29': '', '2024-02-29': '合成' } };
    await runtime.saveNotes({ value: realDates, expectedRevision: saved.revision });
    assert.deepEqual((await runtime.loadNotes()).value, realDates);
  });

  test('ideas use the copied validator, reject duplicate/invalid items, and normalize fields', async t => {
    const { runtime, dataDir, dir } = await setup(t);
    await runtime.loadIdeas();
    const valid = idea('draft');
    const invalid = [null, {}, { ...valid, version: 2 }, { ...valid, draft: 1 }, { ...valid, draft: 'x'.repeat(10001) },
      { ...valid, items: [valid.items[0], valid.items[0]] },
      { ...valid, items: [{ ...valid.items[0], createdAt: '2024-02-30T10:00:00.000Z' }] },
      { ...valid, items: [{ ...valid.items[0], updatedAt: '2024-01-01T10:00:00.000Z' }] },
      { ...valid, items: [{ ...valid.items[0], id: '../../outside' }] }
    ];
    for (const value of invalid) await assert.rejects(runtime.saveIdeas({ value, expectedRevision: 'missing' }));
    const large = { version: 1, draft: '', items: Array.from({ length: 2200 }, (_, index) => ({ ...valid.items[0], id: `id-${index}`, content: 'x'.repeat(10000) })) };
    await assert.rejects(runtime.saveIdeas({ value: large, expectedRevision: 'missing' }), /20 MiB/);
    await missing(dataDir);
    const saved = await runtime.saveIdeas({ value: { ...valid, file: '../../outside', items: [{ ...valid.items[0], extra: 'ignored' }] }, expectedRevision: 'missing' });
    assert.deepEqual((await runtime.loadIdeas()).value, valid);
    assert.equal(hash(await fs.readFile(path.join(dir, 'ideas.json'))), saved.revision);
  });

  test('storage paths ignore request paths and isolate host roots from synthetic desktop data', async t => {
    const { runtime, makeRuntime, root, dir } = await setup(t);
    const desktop = path.join(root, 'data');
    await fs.mkdir(desktop);
    const sentinel = Buffer.from('synthetic desktop sentinel');
    await fs.writeFile(path.join(desktop, 'notes.json'), sentinel);
    await fs.writeFile(path.join(desktop, 'ideas.json'), sentinel);
    const other = makeRuntime({ dataDir: path.join(root, 'other-host') });
    await runtime.loadNotes();
    await runtime.loadIdeas();
    const notes = await runtime.saveNotes({ value: { ...note('isolated'), dataDir: desktop }, expectedRevision: 'missing', file: path.join(desktop, 'notes.json') });
    await runtime.saveIdeas({ value: idea('isolated'), expectedRevision: 'missing', file: path.join(desktop, 'ideas.json') });
    assert.deepEqual(await other.loadNotes(), { value: { entries: {} }, revision: 'missing' });
    assert.deepEqual(await other.loadIdeas(), { value: emptyIdeas(), revision: 'missing' });
    assert.deepEqual(await fs.readFile(path.join(desktop, 'notes.json')), sentinel);
    assert.deepEqual(await fs.readFile(path.join(desktop, 'ideas.json')), sentinel);
    await assert.rejects(runtime.saveNotes({ value: note('no revision') }), errorCode('ERR_INPUT'));
    await assert.rejects(runtime.saveNotes({ value: note('forged revision'), expectedRevision: '0'.repeat(64) }), errorCode('ERR_REVISION_CONFLICT'));
    assert.equal(hash(await fs.readFile(path.join(dir, 'notes.json'))), notes.revision);
    await assert.rejects(runtime.saveNotes({ value: note('cannot reuse ideas revision'), expectedRevision: (await runtime.loadIdeas()).revision }), errorCode('ERR_REVISION_CONFLICT'));
  });

  test('directory symlinks/junctions at dataDir, storage and backup are rejected', async t => {
    for (const where of ['ancestor', 'dataDir', 'storage', 'backup']) {
      await t.test(where, async t => {
        const { runtime, dataDir, dir, root, makeRuntime } = await setup(t);
        const outside = path.join(root, 'outside');
        await fs.mkdir(outside);
        const sentinel = Buffer.from(JSON.stringify(note('outside')));
        await fs.writeFile(path.join(outside, 'notes.json'), sentinel);
        const type = process.platform === 'win32' ? 'junction' : 'dir';
        if (where === 'ancestor') {
          const alias = path.join(root, 'alias');
          await fs.symlink(outside, alias, type);
          const linked = makeRuntime({ dataDir: path.join(alias, 'child') });
          await assert.rejects(linked.loadNotes(), errorCode('ERR_STORAGE_PATH'));
        } else if (where === 'dataDir') {
          await fs.symlink(outside, dataDir, type);
          await assert.rejects(runtime.loadNotes(), errorCode('ERR_STORAGE_PATH'));
        } else if (where === 'storage') {
          await runtime.loadNotes();
          await fs.mkdir(dataDir);
          await fs.symlink(outside, dir, type);
          await assert.rejects(runtime.saveNotes({ value: note('no'), expectedRevision: 'missing' }), errorCode('ERR_STORAGE_PATH'));
        } else {
          await runtime.loadNotes();
          const saved = await runtime.saveNotes({ value: note('first'), expectedRevision: 'missing' });
          await fs.symlink(outside, path.join(dir, 'backup'), type);
          await assert.rejects(runtime.saveNotes({ value: note('no'), expectedRevision: saved.revision }), errorCode('ERR_STORAGE_PATH'));
          assert.equal(hash(await fs.readFile(path.join(dir, 'notes.json'))), saved.revision);
        }
        assert.deepEqual(await fs.readFile(path.join(outside, 'notes.json')), sentinel);
        assert.deepEqual(await fs.readdir(outside), ['notes.json']);
      });
    }
  });

  test('file symlinks (including dangling links and backups) and directory targets are rejected', async t => {
    for (const kind of ['notes', 'ideas', 'dangling', 'backup', 'directory', 'lock']) {
      await t.test(kind, async t => {
        const { runtime, dir, root } = await setup(t);
        const isIdeas = kind === 'ideas';
        const load = isIdeas ? 'loadIdeas' : 'loadNotes';
        const save = isIdeas ? 'saveIdeas' : 'saveNotes';
        const value = isIdeas ? idea : note;
        await runtime[load]();
        const first = await runtime[save]({ value: value('first'), expectedRevision: 'missing' });
        const file = path.join(dir, isIdeas ? 'ideas.json' : 'notes.json');
        let target = file;
        if (kind === 'backup') {
          await fs.mkdir(path.join(dir, 'backup'));
          target = path.join(dir, 'backup', 'notes.json');
        } else if (kind === 'lock') target = path.join(dir, '.notes.lock');
        else await fs.unlink(file);
        const outside = path.join(root, 'synthetic-outside.json');
        const sentinel = Buffer.from(JSON.stringify(value('outside')));
        if (kind !== 'dangling') await fs.writeFile(outside, sentinel);
        if (kind === 'directory') await fs.mkdir(target);
        else {
          try { await fs.symlink(outside, target, 'file'); }
          catch (error) {
            if (error.code === 'EPERM' || error.code === 'ENOTSUP') return t.skip('OS does not grant file-symlink creation');
            throw error;
          }
        }
        await assert.rejects(runtime[save]({ value: value('no'), expectedRevision: first.revision }), errorCode('ERR_STORAGE_PATH'));
        if (['notes', 'ideas', 'dangling', 'directory'].includes(kind)) await assert.rejects(runtime[load](), errorCode('ERR_STORAGE_PATH'));
        if (kind === 'dangling') await missing(outside);
        else assert.deepEqual(await fs.readFile(outside), sentinel);
        if (kind === 'backup' || kind === 'lock') assert.equal(hash(await fs.readFile(file)), first.revision);
      });
    }
  });
}
