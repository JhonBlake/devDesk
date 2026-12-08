// Test stand-in for Qoder's app host: serves the real plugin page under Qoder's
// content security policy in a sandboxed iframe and relays the MCP App protocol
// to a real plugin server process.
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const plugin = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'devdesk');
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'none'; frame-src 'none'; base-uri 'self'; object-src 'none'";
const SHELL = `<!doctype html><html><head><meta charset="utf-8"><title>DevDesk harness</title>
<style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style></head>
<body><iframe id="app" title="DevDesk" sandbox="allow-scripts allow-same-origin allow-forms" src="/app.html"></iframe>
<script>
(() => {
  const hostContext = window.HOST_CONTEXT;
  const frame = document.getElementById('app');
  const post = message => frame.contentWindow.postMessage(message, '*');
  const reply = (id, result) => post({ jsonrpc: '2.0', id, result });
  window.setHostContext = patch => { Object.assign(hostContext, patch); post({ jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: hostContext }); };
  window.releaseApp = () => post({ jsonrpc: '2.0', id: 'teardown-1', method: 'ui/resource-teardown', params: {} });
  window.addEventListener('message', async event => {
    const message = event.data;
    if (event.source !== frame.contentWindow || message?.jsonrpc !== '2.0') return;
    try {
      if (message.method === 'ui/initialize') {
        reply(message.id, { protocolVersion: '2026-01-26', hostContext, hostCapabilities: { serverTools: true, downloadFile: true } });
      } else if (message.method === 'ui/download-file') {
        for (const item of message.params.contents) {
          const resource = item.resource;
          const name = decodeURIComponent(new URL(resource.uri).pathname.split('/').pop());
          const bytes = resource.blob != null ? Uint8Array.from(atob(resource.blob), char => char.charCodeAt(0)) : resource.text;
          await window.recordDownload({ name, mimeType: resource.mimeType, size: bytes.length });
          const url = URL.createObjectURL(new Blob([bytes], { type: resource.mimeType }));
          const link = document.createElement('a');
          link.href = url; link.download = name; link.click();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
        reply(message.id, {});
      } else if (message.id !== undefined && message.method) {
        reply(message.id, await window.hostCall(message.method, message.params ?? {}));
      }
    } catch (error) {
      post({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: String(error?.message || error) } });
    }
  });
})();
</script></body></html>`;

export async function startHarness({ dataDir }) {
  const child = spawn(process.execPath, [path.join(plugin, 'server.mjs')], {
    env: { ...process.env, DEVDESK_DATA_DIR: dataDir, QODER_CONFIG_DIR: path.join(dataDir, 'unused-config') }, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buffer = '', stderr = '';
  const waiting = new Map();
  let nextId = 0;
  const exit = new Promise(resolve => child.once('exit', code => {
    for (const item of waiting.values()) item.reject(new Error(`plugin server exited (${code})`));
    waiting.clear();
    resolve();
  }));
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdout.on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const item = waiting.get(message.id);
      if (item) { waiting.delete(message.id); item.resolve(message); }
    }
  });
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId;
    waiting.set(id, { resolve, reject });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const initialized = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }, clientInfo: { name: 'harness', version: '1' } });
  const page = (await rpc('resources/read', { uri: 'ui://devdesk/index.html' })).result.contents[0].text;
  const requestLog = [];
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://harness');
    requestLog.push(url.pathname + url.search);
    if (url.pathname === '/') {
      const hostContext = { theme: url.searchParams.get('theme') || 'light', locale: url.searchParams.get('locale') || 'zh-CN', displayMode: 'fullscreen' };
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      response.end(SHELL.replace('window.HOST_CONTEXT', JSON.stringify(hostContext)));
    } else if (url.pathname === '/app.html') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-store' });
      response.end(page);
    } else { response.writeHead(404); response.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/`, serverInfo: initialized.result.serverInfo, pageBytes: Buffer.byteLength(page), requestLog,
    hostCall: async (method, params) => {
      const message = await rpc(method, params);
      if (message.error) throw Object.assign(new Error(message.error.message), { code: message.error.code });
      return message.result;
    },
    stderr: () => stderr,
    async close() {
      for (const item of waiting.values()) item.reject(new Error('harness closed'));
      waiting.clear();
      child.stdin.end();
      await Promise.race([exit, new Promise(resolve => setTimeout(() => { child.kill(); resolve(); }, 5000))]);
      await new Promise(resolve => server.close(resolve));
    },
  };
}
