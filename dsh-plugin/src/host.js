import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths';
import runtimeModule from './runtime.cjs';

export const name = 'devdesk';
export const inject = ['connection', 'webServer'];
const VERSION = '0.1.1';
const assets = Object.freeze({
  page: ['index.html', 'text/html; charset=utf-8'],
  'app.js': ['app.js', 'text/javascript; charset=utf-8'],
  'app.css': ['app.css', 'text/css; charset=utf-8'],
  'json-worker.js': ['json-worker.js', 'text/javascript; charset=utf-8'],
  'qr-reader-worker.js': ['qr-reader-worker.js', 'text/javascript; charset=utf-8'],
});
const argumentCounts = Object.freeze({ info: 0, run: 2, loadNotes: 0, saveNotes: 1, loadIdeas: 0, saveIdeas: 1 });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; font-src 'self'; worker-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

export function apply(ctx, config = {}) {
  // Fixed names and a separate directory: never read the desktop application's data.
  // All profiles under the same DSH_HOME share this directory and revision checks.
  if (config.dataDir != null && (typeof config.dataDir !== 'string' || !path.isAbsolute(config.dataDir))) throw new Error('DevDesk dataDir must be an absolute parent directory');
  const dataRoot = config.dataDir == null
    ? path.join(resolveDshHome(), 'plugin-data')
    : path.resolve(config.dataDir);
  const dataDir = path.join(dataRoot, 'devdesk');
  const runtime = runtimeModule.createRuntime({
    dataDir: dataRoot, version: VERSION,
    workerFile: fileURLToPath(new URL('./core-worker.cjs', import.meta.url)),
  });
  ctx.effect(() => () => runtime.dispose(), 'devdesk: workers and storage');
  const info = Object.freeze({
    version: VERSION, desktopVersion: '1.0.9', platform: process.platform,
    arch: process.arch, dataDir,
    storageId: createHash('sha256').update(dataDir).digest('hex').slice(0, 24),
  });
  for (const [route, [file, contentType]] of Object.entries(assets)) {
    // Connection applies Host/Origin validation and owner authentication. No
    // arbitrary path or unauthenticated static-server fallback is registered.
    ctx.connection.fetch.register({
      path: `/api/devdesk/${route}`, methods: ['GET', 'HEAD'], requestBody: 'buffered',
      async fetch(request) {
        return new Response(request.method === 'HEAD' ? null : await readFile(new URL(`../web/${file}`, import.meta.url)), {
          headers: { 'content-type': contentType, 'cache-control': 'no-store',
            'content-security-policy': CSP, 'x-content-type-options': 'nosniff',
            'referrer-policy': 'no-referrer', 'x-frame-options': 'SAMEORIGIN' },
        });
      },
    });
  }
  // Cordis 4.1.0 shadows nested getter results with the service definition's
  // injection scope. Connection 0.2.2-rc.1 resolves owner.webServer there (its
  // Host implementation is identical to rc.5),
  // although only this consuming plugin declares webServer. Invoke the public
  // getter with the caller-tracked service receiver so registration/disposal use
  // our already-declared injection scope. Do not alter the host configuration.
  const connection = ctx.connection;
  const rpc = Reflect.get(Object.getPrototypeOf(connection), 'rpc', connection);
  rpc.handle('/devdesk-rpc', async (method, payload, signal, peer) => {
    const fail = (code, message) => ({ ok: false, error: { code, message, details: {} } });
    if (peer?.principal?.kind !== 'owner') return fail('forbidden', 'Owner required');
    if (!Object.hasOwn(argumentCounts, method)) return fail('not-found', 'Unknown DevDesk method');
    if (!payload || !Array.isArray(payload.args) || payload.args.length !== argumentCounts[method]) return fail('invalid-argument', 'Invalid DevDesk arguments');
    try {
      // The carrier may impose a smaller cap. This is an additional plugin cap,
      // not permission to bypass or increase the host's transport limits.
      if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > 24 * 1024 * 1024) return fail('too-large', 'DevDesk RPC exceeds 24 MiB');
      signal?.throwIfAborted();
      let value;
      if (method === 'info') value = info;
      else if (method === 'run') value = await runtime.run(payload.args[0], payload.args[1], { signal });
      else value = await runtime[method](...payload.args);
      return { ok: true, value };
    } catch (error) {
      // Never attach tool payloads or tokens to logs/error details.
      return fail(error.code || 'devdesk-error', error.message || 'DevDesk operation failed');
    }
  });
}
