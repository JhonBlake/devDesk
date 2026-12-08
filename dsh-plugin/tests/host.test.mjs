import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { readFile, writeFile, stat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { Context } from '@deepseek-ai/cordis';
import WebServer from '@deepseek-ai/dsh-host-webserver';
import { HostConnectionService } from '@deepseek-ai/dsh-client-connection';
import { installConnection } from '@deepseek-ai/dsh-client-connection/client';
import { startFixture } from './host-fixture.mjs';

// Run only this file: node --test tests/host.test.mjs
// ACTUAL: built lib/host.js + lib/core-worker.cjs; Cordis 4.1 lifecycle;
// official WebServer/Connection 0.2.2-rc.1 listen, auth, route registration,
// HTTP bridge, installConnection RPC encoder/correlation/response validation.
// SYNTHETIC: fixture memory credentials, empty protected root, temp data, and
// non-owner principal. Non-owner checks call the registered plugin handler and
// the official shared Fetch handler in-process: the browser HTTP carrier only
// admits owners in this composition. This is not a non-owner HTTP login test.
// The only spy observes registration and delegates it unchanged; no protocol,
// auth, response, Worker, route registry, or Cordis lifecycle is mocked.

const assets = [
  ['page', 'index.html', 'text/html; charset=utf-8'],
  ['app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['app.css', 'app.css', 'text/css; charset=utf-8'],
  ['json-worker.js', 'json-worker.js', 'text/javascript; charset=utf-8'],
  ['qr-reader-worker.js', 'qr-reader-worker.js', 'text/javascript; charset=utf-8'],
];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const missing = file => assert.rejects(stat(file), { code: 'ENOENT' });
const expectedCsp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; font-src 'self'; worker-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

// node:http permits an explicit hostile Host without depending on fetch's
// forbidden-header policy. The TCP destination is always the fixture loopback.
function request(url, { method = 'GET', headers = {}, body } = {}) {
  const target = new URL(url);
  assert.equal(target.hostname, '127.0.0.1');
  return new Promise((resolve, reject) => {
    const req = httpRequest(target, {
      method, headers, agent: false, signal: AbortSignal.timeout(10000),
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function makeClient(t, fixture, cookie = () => undefined) {
  const clientCtx = new Context();
  t.after(() => clientCtx.fiber.dispose());
  await clientCtx.plugin(client => {
    installConnection(client, {
      transport: {
        // Only URL resolution and the browser's absent-in-Node cookie jar are
        // supplied. Official code serializes requests and parses every reply.
        fetch(input, init) {
          const target = new URL(input, `${fixture.url}/`);
          assert.equal(target.origin, fixture.url);
          const headers = new Headers(init.headers);
          headers.set('origin', fixture.url);
          const value = cookie();
          if (value) headers.set('cookie', value);
          const deadline = AbortSignal.timeout(10000);
          return fetch(target, {
            ...init, headers, redirect: 'manual',
            signal: init.signal ? AbortSignal.any([init.signal, deadline]) : deadline,
          });
        },
      },
    });
  });
  const rpc = clientCtx.connection.rpc;
  return {
    call: (method, args = [], signal) => rpc.call('/devdesk-rpc', method, { args }, signal),
    raw: (method, payload) => rpc.call('/devdesk-rpc', method, payload),
  };
}

function success(result) {
  assert.equal(result.ok, true, result.error?.message);
  return result.value;
}
function failure(result, code) {
  assert.equal(result.ok, false);
  assert.equal(result.error.code, code);
  assert.equal(typeof result.error.message, 'string');
  assert.deepEqual(result.error.details, {});
}

// Sequential subtests share one real host and a signed owner cookie. Unload and
// stop are intentionally last. No other test files or application are started.
test('DevDesk built plugin with actual official Cordis/Connection/WebServer', { timeout: 90000 }, async t => {
  let registeredHandler;
  const originalRpc = Object.getOwnPropertyDescriptor(HostConnectionService.prototype, 'rpc').get;
  const observer = t.mock.getter(HostConnectionService.prototype, 'rpc', function () {
    const registry = originalRpc.call(this);
    return {
      ...registry,
      handle(channel, handler) {
        if (channel === '/devdesk-rpc') registeredHandler = handler;
        return registry.handle(channel, handler);
      },
    };
  });
  let fixture;
  try { fixture = await startFixture(); }
  catch (error) {
    if (error.code === 'ERR_FIXTURE_BUILD_MISSING') {
      t.skip(error.message);
      return;
    }
    throw error;
  } finally { observer.mock.restore(); }
  t.after(() => fixture.stop());
  const { ctx, plugin, url, dataDir } = fixture;
  let cookie;
  const anonymous = await makeClient(t, fixture);
  const owner = await makeClient(t, fixture, () => cookie);
  const protectedRequest = (route, options = {}) => request(`${url}${route}`, {
    ...options, headers: { cookie, ...options.headers },
  });

  await t.test('actual service composition and isolated temporary dataDir', async () => {
    assert.ok(Context.is(ctx));
    assert.ok(ctx.webServer instanceof WebServer);
    assert.ok(ctx.connection instanceof HostConnectionService);
    assert.equal(ctx.webServer.host, '127.0.0.1');
    assert.ok(ctx.webServer.port > 0);
    assert.equal(new URL(url).port, String(ctx.webServer.port));
    assert.equal(fixture.loginUrl, ctx.connection.authenticatedUrl(url));
    assert.equal(plugin.ctx.fiber, plugin);
    assert.equal(typeof registeredHandler, 'function');
    assert.ok(path.isAbsolute(dataDir));
    assert.deepEqual(await readdir(dataDir), []);
    const versions = [
      ['@deepseek-ai/cordis', '4.1.0'],
      ['@deepseek-ai/dsh-client-connection', '0.2.2-rc.1'],
      ['@deepseek-ai/dsh-host-webserver', '0.2.2-rc.1'],
      ['@deepseek-ai/dsh-home-paths', '0.2.2-rc.1'],
      ['@deepseek-ai/dsh-credentials', '0.2.2-rc.1'],
    ];
    for (const [name, version] of versions) {
      const manifest = JSON.parse(await readFile(new URL(`../node_modules/${name}/package.json`, import.meta.url), 'utf8'));
      assert.equal(manifest.version, version);
    }
  });

  await t.test('anonymous root/static HTTP and official RPC are 401, including token on an asset', async () => {
    for (const route of ['/', ...assets.map(([route]) => `/api/devdesk/${route}`)]) {
      for (const method of ['GET', 'HEAD']) {
        const response = await request(`${url}${route}`, { method });
        assert.equal(response.status, 401, `${method} ${route}`);
        assert.equal(response.headers['set-cookie'], undefined);
      }
    }
    await assert.rejects(anonymous.call('info'), /HTTP 401/);
    const tokenAsset = new URL(fixture.loginUrl);
    tokenAsset.pathname = '/api/devdesk/page';
    assert.equal((await request(tokenAsset)).status, 401);
    assert.equal((await request(`${url}/?token=invalid-synthetic-token`)).status, 401);
    assert.equal((await request(`${url}/api/devdesk/page`, {
      headers: { cookie: 'dsh-auth-forged=invalid' },
    })).status, 401);
  });

  await t.test('authorizeIndex exchanges login URL for strict signed cookie and clean 303', async () => {
    const response = await request(fixture.loginUrl);
    assert.equal(response.status, 303);
    assert.equal(response.headers.location, './');
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['referrer-policy'], 'no-referrer');
    const cookies = response.headers['set-cookie'];
    assert.equal(cookies?.length, 1);
    assert.match(cookies[0], /^dsh-auth-[^=]+=v1\./);
    assert.match(cookies[0], /; HttpOnly(?:;|$)/);
    assert.match(cookies[0], /; SameSite=Strict(?:;|$)/);
    assert.match(cookies[0], /; Path=\/(?:;|$)/);
    assert.match(cookies[0], /; Max-Age=\d+/);
    cookie = cookies[0].split(';', 1)[0];
    const root = await protectedRequest('/');
    assert.equal(root.status, 200);
    assert.match(root.body.toString(), /<body><\/body>/);
    assert.equal((await request(`${url}/`)).status, 401, 'root has no unauthenticated fallback');
    const tampered = `${cookie.slice(0, -1)}${cookie.endsWith('A') ? 'B' : 'A'}`;
    await assert.rejects((await makeClient(t, fixture, () => tampered)).call('info'), /HTTP 401/);
  });

  await t.test('actual trust fence rejects hostile Host/Origin even with valid cookie or launch token', async () => {
    const attacks = [
      { origin: 'https://attacker.invalid' },
      { origin: 'null' },
      { host: 'attacker.invalid' },
      { host: '127.0.0.1.attacker.invalid', origin: 'http://127.0.0.1.attacker.invalid' },
      { 'sec-fetch-site': 'cross-site', origin: url },
    ];
    for (const headers of attacks) {
      for (const [route, method] of [['/', 'GET'], ['/api/devdesk/page', 'GET'], ['/devdesk-rpc/info', 'POST']]) {
        const response = await protectedRequest(route, { method, headers });
        assert.equal(response.status, 403, `${method} ${route} ${JSON.stringify(headers)}`);
        assert.equal(response.headers['set-cookie'], undefined);
      }
      const login = await request(fixture.loginUrl, { headers });
      assert.equal(login.status, 403);
      assert.equal(login.headers['set-cookie'], undefined);
    }
    assert.equal((await protectedRequest('/api/devdesk/page', { headers: { origin: url } })).status, 200);
    success(await owner.call('info'));
  });

  await t.test('five built static assets have exact bytes, HEAD parity, CSP and no arbitrary file fallback', async () => {
    for (const [route, file, contentType] of assets) {
      const response = await protectedRequest(`/api/devdesk/${route}`);
      assert.equal(response.status, 200, file);
      assert.deepEqual(response.body, await readFile(new URL(`../web/${file}`, import.meta.url)), file);
      assert.ok(response.body.length > 0, file);
      const head = await protectedRequest(`/api/devdesk/${route}`, { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(head.body.length, 0);
      for (const item of [response, head]) {
        assert.equal(item.headers['content-type'], contentType);
        assert.equal(item.headers['content-security-policy'], expectedCsp);
        assert.equal(item.headers['cache-control'], 'no-store');
        assert.equal(item.headers['x-content-type-options'], 'nosniff');
        assert.equal(item.headers['referrer-policy'], 'no-referrer');
        assert.equal(item.headers['x-frame-options'], 'SAMEORIGIN');
      }
      assert.equal((await protectedRequest(`/api/devdesk/${route}`, { method: 'POST' })).status, 404);
    }
    for (const route of ['/api/devdesk/package.json', '/api/devdesk/index.html', '/api/devdesk/page/extra', '/api/devdesk/%2e%2e%2fpackage.json', '/lib/host.js', '/web/app.js']) {
      assert.equal((await protectedRequest(route)).status, 404, route);
    }
  });

  await t.test('official RPC calls real info and hash Worker; rejects unknown method/action and malformed args', async () => {
    const info = success(await owner.call('info'));
    assert.equal(info.version, '0.1.1');
    assert.equal(info.desktopVersion, '1.0.9');
    assert.equal(info.platform, process.platform);
    assert.equal(info.arch, process.arch);
    assert.equal(info.dataDir, path.join(dataDir, 'devdesk'));
    assert.equal(info.storageId, sha256(info.dataDir).slice(0, 24));
    const workers = [];
    const observe = worker => workers.push(worker);
    process.on('worker', observe);
    try {
      assert.equal(success(await owner.call('run', ['hash', { text: 'abc' }])).output, sha256('abc'));
      assert.equal(workers.length, 1);
      assert.ok(workers[0] instanceof Worker);
      assert.equal(workers[0].threadId, -1, 'successful RPC waits for actual Worker termination');
      for (const method of ['unknown', 'constructor', '__proto__']) failure(await owner.call(method), 'not-found');
      for (const action of ['exec', 'fetch', '../hash', '__proto__', null]) {
        failure(await owner.call('run', [action, {}]), 'ERR_ACTION');
      }
      for (const [method, payload] of [
        ['info', null], ['info', {}], ['info', { args: 'not-an-array' }],
        ['info', { args: [1] }], ['run', { args: ['hash'] }], ['saveNotes', { args: [] }],
      ]) failure(await owner.raw(method, payload), 'invalid-argument');
      assert.equal(workers.length, 1, 'invalid calls start no Workers');
      await missing(path.join(dataDir, 'devdesk'));
    } finally { process.off('worker', observe); }
  });

  await t.test('owner-only registered handler and official Fetch registry with a real synthetic non-owner Peer', async () => {
    const guest = ctx.connection.createPeer({ principal: { kind: 'fixture-guest' }, interactions: 'none' });
    await guest.ctx.fiber.await();
    try {
      const signal = new AbortController().signal;
      for (const [method, args] of [
        ['info', []], ['run', ['hash', { text: 'must not execute' }]],
        ['loadNotes', []], ['saveNotes', [{ value: {}, expectedRevision: 'missing' }]],
        ['loadIdeas', []], ['saveIdeas', [{ value: {}, expectedRevision: 'missing' }]],
      ]) {
        // Even a forged owner field in the payload cannot replace the Peer.
        failure(await registeredHandler(method, { args, principal: { kind: 'owner' } }, signal, guest), 'forbidden');
      }
      failure(await registeredHandler('info', { args: [] }, signal, undefined), 'forbidden');
      success(await registeredHandler('info', { args: [] }, signal, ctx.connection.browserPeer));
      const shared = ctx.connection.createSharedFetchHandler('/api');
      const response = await shared.fetch(new Request(`${url}/api/devdesk/page`), guest);
      assert.equal(response.status, 403);
      assert.equal(await response.text(), 'forbidden');
      await missing(path.join(dataDir, 'devdesk'));
    } finally { await guest.dispose(); }
    assert.equal(guest.signal.aborted, true);
  });

  for (const spec of [
    {
      name: 'notes', load: 'loadNotes', save: 'saveNotes', empty: { entries: {} },
      value: text => ({ entries: { '2024-02-29': text } }),
    },
    {
      name: 'ideas', load: 'loadIdeas', save: 'saveIdeas', empty: { version: 1, draft: '', items: [] },
      value: text => ({ version: 1, draft: text, items: [{
        id: 'fixture-idea-1', content: '合成灵感',
        createdAt: '2024-02-29T10:00:00.000Z', updatedAt: '2024-02-29T11:00:00.000Z',
      }] }),
    },
  ]) {
    await t.test(`${spec.name}: official RPC load/save, stale-client and external-edit revision conflicts`, async () => {
      const file = path.join(dataDir, 'devdesk', `${spec.name}.json`);
      const otherPage = await makeClient(t, fixture, () => cookie);
      failure(await owner.call(spec.save, [{ value: spec.value('before load'), expectedRevision: 'missing' }]), 'ERR_LOAD_REQUIRED');
      const initial = success(await owner.call(spec.load));
      assert.deepEqual(initial, { value: spec.empty, revision: 'missing' });
      const stalePage = success(await otherPage.call(spec.load));
      const saved = success(await owner.call(spec.save, [{ value: spec.value('合成第一版'), expectedRevision: initial.revision }]));
      assert.equal(saved.ok, true);
      const firstBytes = await readFile(file);
      assert.equal(saved.revision, sha256(firstBytes));
      assert.deepEqual(JSON.parse(firstBytes), spec.value('合成第一版'));
      failure(await otherPage.call(spec.save, [{ value: spec.value('stale page must not win'), expectedRevision: stalePage.revision }]), 'ERR_REVISION_CONFLICT');
      assert.deepEqual(await readFile(file), firstBytes);
      const loaded = success(await owner.call(spec.load));
      assert.deepEqual(loaded, { value: spec.value('合成第一版'), revision: saved.revision });
      // This file was created by this fixture, never desktop/user data.
      const external = Buffer.from(`${JSON.stringify(spec.value('synthetic external edit'), null, 2)}\r\n`);
      await writeFile(file, external);
      failure(await owner.call(spec.save, [{ value: spec.value('must not overwrite external edit'), expectedRevision: loaded.revision }]), 'ERR_REVISION_CONFLICT');
      assert.deepEqual(await readFile(file), external);
      const fresh = success(await otherPage.call(spec.load));
      assert.equal(fresh.revision, sha256(external));
      const updated = success(await otherPage.call(spec.save, [{ value: spec.value('fresh acknowledged edit'), expectedRevision: fresh.revision }]));
      assert.equal(updated.revision, sha256(await readFile(file)));
      assert.deepEqual(await readFile(path.join(dataDir, 'devdesk', 'backup', `${spec.name}.json`)), external);
      assert.deepEqual(success(await owner.call(spec.load)), { value: spec.value('fresh acknowledged edit'), revision: updated.revision });
      assert.ok((await readdir(path.join(dataDir, 'devdesk'))).every(name => !name.endsWith('.tmp') && !name.endsWith('.lock')));
    });
  }

  await t.test('plugin ctx unload terminates in-flight real Worker, removes all routes, and leaves host alive', async () => {
    const started = once(process, 'worker', { signal: AbortSignal.timeout(10000) });
    // A real built algorithm, not an idle mock Worker. Dispose as soon as Node
    // announces its creation, before the runtime's independent 2s regex limit.
    const pending = owner.call('run', ['regex', { pattern: '(a+)+$', text: `${'a'.repeat(100)}!` }]);
    pending.catch(() => {});
    const [worker] = await started;
    assert.ok(worker.threadId > 0);
    await plugin.ctx.fiber.dispose();
    assert.equal(worker.threadId, -1, 'fiber disposal awaited Worker exit');
    failure(await pending, 'ERR_RUNTIME_DISPOSED');
    assert.equal(plugin.uid, null);
    assert.deepEqual(plugin.getEffects(), []);
    for (const [route] of assets) {
      for (const method of ['GET', 'HEAD']) {
        assert.equal((await protectedRequest(`/api/devdesk/${route}`, { method })).status, 404);
      }
    }
    await assert.rejects(owner.call('info'), /HTTP 404/);
    assert.equal((await protectedRequest('/')).status, 200, 'host and authentication remain alive');
    const reloaded = await ctx.plugin(await import('../lib/host.js'), { dataDir });
    try {
      assert.equal((await protectedRequest('/api/devdesk/page')).status, 200);
      assert.equal(success(await owner.call('run', ['hash', { text: 'after reload' }])).output, sha256('after reload'));
      assert.equal(success(await owner.call('loadNotes')).value.entries['2024-02-29'], 'fresh acknowledged edit');
    } finally { await reloaded.dispose(); }
  });

  await t.test('idempotent fixture stop closes its listener and removes only its temporary data', async () => {
    const first = fixture.stop();
    assert.equal(fixture.stop(), first);
    await first;
    await missing(dataDir);
    await assert.rejects(request(url), { code: 'ECONNREFUSED' });
  });
});
