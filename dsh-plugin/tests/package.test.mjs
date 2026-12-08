import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('packed plugin is self-contained, source/data-free and usable outside the project', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devdesk-dsh-package-'));
  const disposers = [];
  try {
    // npm's own CLI path avoids shell interpolation and .cmd handling on Windows.
    const npm = process.env.npm_execpath;
    assert.ok(npm, 'Run this packaging test through npm test');
    const packed = spawnSync(process.execPath, [npm, 'pack', '--ignore-scripts', '--json', '--pack-destination', temp], { cwd: root, encoding: 'utf8' });
    assert.equal(packed.status, 0, packed.stderr);
    const [manifest] = JSON.parse(packed.stdout);
    assert.equal(manifest.entryCount, 12);
    assert.equal(manifest.files.some(({ path: name }) => /(^|\/)(node_modules|data|\.reference|artifacts|tests|src)\//.test(name)), false);
    assert.equal(manifest.files.some(({ path: name }) => /(^|\/)\.env/.test(name)), false);
    const listing = spawnSync('tar', ['-tzf', manifest.filename], { cwd: temp, encoding: 'utf8' });
    assert.equal(listing.status, 0, listing.stderr);
    assert.ok(listing.stdout.trim().split(/\r?\n/).every(name => name.startsWith('package/') && !name.split('/').includes('..')));
    const extraction = spawnSync('tar', ['-xzf', manifest.filename], { cwd: temp, encoding: 'utf8' });
    assert.equal(extraction.status, 0, extraction.stderr);
    const packageRoot = path.join(temp, 'package');
    const packagedConfig = JSON.parse(await fs.readFile(path.join(packageRoot, 'package.json'), 'utf8'));
    assert.equal(packagedConfig.version, '0.1.1');
    assert.equal(packagedConfig.engines.dsh, '0.2.2-rc.1');
    assert.equal(packagedConfig.engines.node, '>=24.9.0');
    assert.equal(packagedConfig.dsh.manifestVersion, 1);
    for (const name of ['dsh-home-paths', 'dsh-host-webserver', 'dsh-client-connection']) {
      const key = `@deepseek-ai/${name}`;
      assert.equal(packagedConfig.devDependencies[key], packagedConfig.engines.dsh);
    }
    const routes = new Map();
    let handler;
    const ctx = {
      effect(callback) { const dispose = callback(); disposers.push(dispose); return dispose; },
      connection: new class {
        fetch = { register(route) { routes.set(route.path, route); } };
        get rpc() { return { handle(channel, fn) { assert.equal(channel, '/devdesk-rpc'); handler = fn; } }; }
      }, 
    };
    const host = await import(pathToFileURL(path.join(packageRoot, 'lib/host.js')).href);
    host.apply(ctx, { dataDir: path.join(temp, 'synthetic-storage') });
    assert.equal(routes.size, 5);
    for (const [name, route] of routes) {
      const response = await route.fetch(new Request(`http://127.0.0.1${name}`));
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-security-policy'), /connect-src 'none'/);
      assert.ok((await response.arrayBuffer()).byteLength > 0);
    }
    const call = async (method, ...args) => {
      const result = await handler(method, { args }, new AbortController().signal, { principal: { kind: 'owner' } });
      assert.equal(result.ok, true, result.error?.message); return result.value;
    };
    assert.equal((await call('info')).version, packagedConfig.version);
    const hash = await call('run', 'hash', { algorithm: 'sha256', text: 'abc' });
    assert.match(JSON.stringify(hash), /ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad/);
    const snapshot = await call('loadNotes');
    assert.equal(snapshot.revision, 'missing');
    await call('saveNotes', { value: { entries: { '2026-11-23': 'synthetic packaged note' } }, expectedRevision: snapshot.revision });
    assert.equal((await call('loadNotes')).value.entries['2026-11-23'], 'synthetic packaged note');
    let registered;
    vm.runInNewContext(await fs.readFile(path.join(packageRoot, 'lib/client.js'), 'utf8'), { window: { __ModuleLoader__: { load(value) { registered = value; } } } });
    assert.equal(registered.id, 'dsh-devdesk');
    assert.equal(typeof registered.factory, 'function');
    const descriptor = registered.factory(name => { assert.equal(name, 'react'); return {}; });
    assert.deepEqual(Array.from(descriptor.inject), ['slots', 'connection']);
    await fs.writeFile(path.join(root, 'artifacts/package-result.json'), JSON.stringify({ ok: true, files: manifest.files, size: manifest.size, testedOutsideProject: true, noExternalRuntimePackages: true }, null, 2));
  } finally {
    for (const dispose of disposers.reverse()) await dispose?.();
    await fs.rm(temp, { recursive: true, force: true });
  }
});
