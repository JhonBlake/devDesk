import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Context } from '@deepseek-ai/cordis';
import WebServer from '@deepseek-ai/dsh-host-webserver';
import * as Connection from '@deepseek-ai/dsh-client-connection';
import { CredentialProvider } from '@deepseek-ai/dsh-credentials';

// Actual APIs: Cordis plugin/effect/fiber lifecycle, official WebServer listener,
// Connection route registry, BrowserAuth token/cookie exchange and HTTP RPC bridge.
// Synthetic services: only this memory-only credentials provider and an empty
// authenticated root document. No CLI, model, user credentials or desktop data.
class MemoryCredentials extends CredentialProvider {
  constructor(ctx) {
    super(ctx);
    const records = new Map();
    let queue = Promise.resolve();
    // The only credential operation BrowserAuth needs. Preserve its documented
    // serialized read/modify/write and undefined-means-unchanged semantics.
    this.modifyRecord = (key, mutate) => {
      if (key !== 'client-connection/browser-session') {
        return Promise.reject(new Error('Unexpected credential key in fixture'));
      }
      const operation = queue.then(async () => {
        const replacement = await mutate(structuredClone(records.get(key)));
        if (replacement !== undefined) records.set(key, structuredClone(replacement));
        return structuredClone(records.get(key));
      });
      queue = operation.then(() => undefined, () => undefined);
      return operation;
    };
    ctx.effect(() => async () => {
      await queue;
      records.clear();
    }, 'fixture: memory-only credentials');
  }
}

const requiredBuildFiles = [
  'lib/host.js', 'lib/core-worker.cjs',
  'web/index.html', 'web/app.js', 'web/app.css',
  'web/json-worker.js', 'web/qr-reader-worker.js',
];

/**
 * Start the built plugin, never the source fallback. `plugin` is its actual
 * Cordis Fiber; await plugin.dispose() to test unloading while the host stays up.
 * `dataDir` is the temporary root passed to the plugin (files live in devdesk/).
 * The caller owns stop(), which is idempotent and removes only this fixture.
 */
export async function startFixture() {
  const missing = [];
  for (const relative of requiredBuildFiles) {
    const file = new URL(`../${relative}`, import.meta.url);
    try { await access(file); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      missing.push(fileURLToPath(file));
    }
  }
  if (missing.length) {
    throw Object.assign(new Error(`Integration test not executed; build files missing: ${missing.join(', ')}`), {
      code: 'ERR_FIXTURE_BUILD_MISSING',
    });
  }
  const host = await import('../lib/host.js');
  const dataDir = await mkdtemp(path.join(tmpdir(), 'devdesk-official-host-'));
  const ctx = new Context();
  let stopping;
  const stop = () => stopping ??= (async () => {
    try { await ctx.fiber.dispose(); }
    finally { await rm(dataDir, { recursive: true, force: true }); }
  })();

  try {
    await ctx.plugin(MemoryCredentials);
    await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0, compression: 'none' });
    // Keep the standard unwrapped composition. This is a regression for the
    // plugin's Cordis nested-getter compatibility adapter, not a host workaround.
    await ctx.plugin(Connection, {});
    // Join Connection's injected webServer child, not a timing-based sleep.
    for (const runtime of ctx.registry.values()) {
      for (const fiber of runtime.fibers) await fiber.await();
    }
    await ctx.plugin({
      name: 'fixture-authenticated-index',
      inject: ['connection', 'webServer'],
      apply(indexCtx) {
        indexCtx.effect(() => indexCtx.webServer.register({
          kind: 'exact', path: '/',
          handler(req, res) {
            // authorizeIndex exchanges a token but does not itself apply the
            // Host/Origin fence. Use the actual Connection fence first; 401 is
            // delegated to authorizeIndex, never treated as authenticated.
            if (indexCtx.connection.requestRejection(req) === 403) {
              res.writeHead(403);
              res.end('forbidden');
              return;
            }
            if (!indexCtx.connection.authorizeIndex(req, res)) return;
            if (req.method !== 'GET' && req.method !== 'HEAD') {
              res.writeHead(405, { allow: 'GET, HEAD' });
              res.end();
              return;
            }
            res.writeHead(200, {
              'content-type': 'text/html; charset=utf-8',
              'cache-control': 'no-store',
              'referrer-policy': 'no-referrer',
            });
            res.end(req.method === 'HEAD' ? undefined : '<!doctype html><html><head><title>Host fixture</title></head><body></body></html>');
          },
        }), 'fixture: authenticated root only');
      },
    });
    const plugin = await ctx.plugin(host, { dataDir });
    const url = ctx.webServer.getOrigin();
    const loginUrl = ctx.connection.authenticatedUrl(url);
    return { url, loginUrl, dataDir, ctx, plugin, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
