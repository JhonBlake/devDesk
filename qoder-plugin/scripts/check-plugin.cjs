// Static validation of the packaged plugin directory and its source workspace.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const plugin = path.join(root, 'devdesk');
const problems = [];
const check = (condition, message) => { if (!condition) problems.push(message); };
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
  ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);

const manifest = json(path.join(plugin, '.qoder-plugin', 'plugin.json'));
check(manifest.name === 'devdesk' && path.basename(plugin) === manifest.name, 'manifest name must match the plugin directory name "devdesk"');
check(manifest.version === json(path.join(root, 'package.json')).version, 'package.json and plugin.json versions differ');
check(fs.readFileSync(path.join(plugin, 'server.mjs'), 'utf8').includes(`const VERSION = "${manifest.version}";`), 'server.mjs VERSION differs from the manifest');

for (const component of ['skills', 'commands', 'agents', 'hooks', 'output-styles', 'bin']) {
  check(!fs.existsSync(path.join(plugin, component)), `unexpected component directory ${component}`);
}
const packaged = ['assets/icon.png', 'lib/core-worker.cjs', 'lib/runtime.cjs', 'web/app.js', 'web/app.css', 'web/shell.html', 'server.mjs', 'THIRD_PARTY_NOTICES.txt', 'README.md'];
for (const file of packaged) check(fs.existsSync(path.join(plugin, file)), `missing packaged file ${file}`);
for (const file of walk(plugin)) {
  const relative = path.relative(plugin, file).split(path.sep).join('/');
  check(packaged.includes(relative) || relative === '.mcp.json' || relative === '.qoder-plugin/plugin.json',
    `unexpected file in the package: ${relative}`);
  check(!/(^|\/)(node_modules|\.env[^/]*|data|\.DS_Store|__MACOSX)(\/|$)|\.(log|zip|tgz|pem|key)$/i.test(relative), `local state or credential-like file in the package: ${relative}`);
}

const servers = json(path.join(plugin, '.mcp.json')).mcpServers;
check(Object.keys(servers).join() === 'devdesk', '.mcp.json must declare exactly the devdesk server');
check(servers.devdesk?.command === '${QODER_NODE_RUNTIME}' && servers.devdesk?.args?.join() === '${QODER_PLUGIN_ROOT}/server.mjs',
  '.mcp.json must start server.mjs with the Qoder Node runtime');
for (const match of JSON.stringify(servers).matchAll(/\$\{([A-Z_]+)\}/g)) {
  check(['QODER_NODE_RUNTIME', 'QODER_PLUGIN_ROOT'].includes(match[1]), `unexpected variable \${${match[1]}} in .mcp.json`);
}
check(!/"url"\s*:/.test(JSON.stringify(servers)), '.mcp.json must not declare a remote server');

// The plugin server is stdio-only; a network or process module here would be a new capability.
for (const file of ['server.mjs', 'lib/runtime.cjs']) {
  const source = fs.readFileSync(path.join(plugin, file), 'utf8');
  check(!/require\(\s*['"](node:)?(http|https|net|dgram|child_process|dns)['"]\s*\)|from\s+['"](node:)?(http|https|net|dgram|child_process|dns)['"]|\bfetch\(/.test(source),
    `${file} must not import network or process modules`);
}
const page = fs.readFileSync(path.join(plugin, 'web', 'app.js'), 'utf8');
check(!/\beval\(|new Function\(/.test(page), 'the page bundle must not use eval or new Function (blocked by the host policy)');
check(!page.includes('</script'), 'the page bundle would end the inline script element early');

for (const file of walk(root).filter(file => !file.startsWith(path.join(root, 'node_modules')) && !file.startsWith(path.join(root, 'artifacts')) && !file.startsWith(path.join(root, 'devdesk')))) {
  const name = path.basename(file);
  check(!/^\.(env|npmrc)(\.|$)|^(credentials|id_rsa|id_ed25519)(\.|$)|\.(pem|pfx|key)$/i.test(name), `credential-like file in the source: ${path.relative(root, file)}`);
}

if (problems.length) {
  console.error(`Plugin check failed (${problems.length}):\n${problems.map(problem => `- ${problem}`).join('\n')}`);
  process.exit(1);
}
console.log(`Plugin check passed: ${manifest.name} ${manifest.version}, ${packaged.length + 2} packaged files, one stdio MCP server, no local state or credentials.`);
