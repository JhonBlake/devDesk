'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  ARCHES, validateRuntime, resolveRuntime, readElectronVersion,
  stagingDirectory, prepareRuntime, encodeIcns
} = require('./mac-runtime.cjs');

const ROOT = path.resolve(__dirname, '..');
const HOST_ERROR = 'macOS 安装包必须在本机 Mac（process.platform === darwin）构建；Windows / Linux 不支持此入口的交叉打包。';

function parseArguments(argv, hostArch = process.arch) {
  const allowed = ['--check', '--arm64', '--x64', '--all', '--dmg'];
  for (const arg of argv) {
    if (!allowed.includes(arg)) throw new Error(`未知参数：${arg}。可用参数：${allowed.join(' ')}`);
  }
  const selectors = argv.filter(arg => ['--arm64', '--x64', '--all'].includes(arg));
  if (selectors.length > 1) throw new Error('--arm64、--x64、--all 只能选择一个。');
  const arches = selectors[0] === '--all' ? [...ARCHES] : [selectors[0]?.slice(2) || hostArch];
  for (const arch of arches) {
    if (!ARCHES.includes(arch)) throw new Error(`不支持本机架构 ${arch}；请明确指定 --arm64 或 --x64。`);
  }
  return { check: argv.includes('--check'), arches, targets: argv.includes('--dmg') ? ['zip', 'dmg'] : ['zip'] };
}

function checkDmgTool(env) {
  // Installed dmg-builder 26.18.0/out/dmgUtil.js supports this local executable
  // override. Without it the default path may DOWNLOAD dmg-builder@1.2.5.
  const configured = env.CUSTOM_DMGBUILD_PATH?.trim();
  if (!configured) {
    throw new Error('缺少本地 DMG 工具：请在 Mac 准备适合本机架构的完整 dmgbuild 工具目录，并将 CUSTOM_DMGBUILD_PATH 设为其中 dmgbuild 可执行文件的绝对路径。为避免 builder 自动下载，此入口不会继续。');
  }
  if (!path.isAbsolute(configured)) throw new Error('CUSTOM_DMGBUILD_PATH 必须是本地可执行文件的绝对路径。');
  if (!fs.statSync(configured).isFile()) throw new Error('CUSTOM_DMGBUILD_PATH 不是本地文件。');
  fs.accessSync(configured, fs.constants.R_OK | fs.constants.X_OK);
  return configured;
}

function signingIdentity(env) {
  const link = env.CSC_LINK?.trim();
  const name = env.CSC_NAME?.trim();
  // Check credentials independently of DMG tooling: ZIP must not download a
  // certificate either. Leave the environment and credential import to builder.
  if (/^https?:\/\//i.test(link || '')) {
    throw new Error('CSC_LINK 指向远程证书；本地入口不会下载证书。请由用户在 Mac 上准备本地签名凭据。');
  }
  // Installed builder-util-runtime deepAssign ignores undefined, so omitting or
  // setting identity to undefined cannot clear package.json's inherited "-".
  if (link && !name) {
    throw new Error('设置本地 CSC_LINK 时必须显式指定 CSC_NAME，避免继承 ad-hoc 身份或隐式选择/跳过签名。');
  }
  return name || '-';
}

function inspectBuild(root, arches, env = process.env, { targets = ['zip'] } = {}) {
  const errors = [];
  const runtimes = [];
  let version;
  let icon;
  try {
    version = readElectronVersion(root);
  } catch (error) {
    errors.push(error.message);
  }
  if (version) {
    // Validate ALL requested architectures before the renderer or builder runs.
    for (const arch of arches) {
      try {
        const runtime = validateRuntime({ source: resolveRuntime(root, arch, env), arch, version });
        stagingDirectory(root, arch);
        runtimes.push(runtime);
      } catch (error) {
        errors.push(error.message);
      }
    }
  }
  try {
    icon = encodeIcns(fs.readFileSync(path.join(root, 'assets', 'icon.png')));
    if (fs.lstatSync(path.join(root, 'assets', 'icon.icns'), { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error('拒绝写入 symlink assets/icon.icns。');
    }
  } catch (error) {
    errors.push(error.message);
  }
  if (targets.includes('dmg')) {
    try {
      checkDmgTool(env);
    } catch (error) {
      errors.push(error.message);
    }
  }
  try {
    signingIdentity(env);
  } catch (error) {
    errors.push(error.message);
  }
  return { root, version, runtimes, icon, errors };
}

function createBuilderOptions(builder, root, arch, electronDist, version, { targets = ['zip'], env = process.env } = {}) {
  if (!ARCHES.includes(arch)) throw new Error(`不支持的架构：${arch}`);
  const identity = signingIdentity(env);
  // Verified against installed electron-builder/out/builder.d.ts and
  // app-builder-lib/out/{core,packagerApi}.d.ts: Map<Platform, Map<Arch, string[]>>.
  return {
    projectDir: root,
    targets: builder.Platform.MAC.createTarget(targets, builder.Arch[arch]),
    publish: 'never',
    config: {
      electronVersion: version,
      electronDist,
      directories: { output: path.join(root, 'release', 'mac') },
      npmRebuild: false,
      nodeGypRebuild: false,
      downloadAlternateFFmpeg: false,
      publish: null,
      forceCodeSigning: true,
      mac: {
        // Match package.json's string targets so deepAssign deduplicates them;
        // the explicit targets Map above selects this invocation's architecture.
        target: [...targets],
        icon: path.join(root, 'assets', 'icon.icns'),
        hardenedRuntime: true,
        minimumSystemVersion: '13.0.0',
        notarize: false,
        // "-" is local ad-hoc signing, not disabled signing. Keep builder's
        // installed default entitlements; do not add system permissions.
        identity
      }
    }
  };
}

function buildRenderer(root) {
  // package.json's npm build is exactly `node scripts/build.cjs`. Use the same
  // script without npm install, a shell, or the Windows prepare-runtime script.
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', 'build.cjs')], {
    cwd: root,
    stdio: 'inherit'
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`前端构建失败：${result.signal || `exit ${result.status}`}`);
}

async function run(argv = process.argv.slice(2), { root = ROOT, log = console.log } = {}) {
  const nativeMac = process.platform === 'darwin';
  // Fail before loading builder, reading runtimes, building or writing anything.
  if (!nativeMac && !argv.includes('--check')) throw new Error(HOST_ERROR);
  const { check, arches, targets } = parseArguments(argv);
  const formats = targets.map(target => target.toUpperCase()).join(' + ');
  if (check) {
    log(`只读检查：${process.platform}/${process.arch}，目标 ${arches.join(', ')} / ${formats}。不会构建、复制、生成图标或下载。`);
    if (!nativeMac) log(HOST_ERROR);
  }
  log('默认 ZIP 解压即可使用（免安装）；--dmg 可额外生成 DMG，需本地 CUSTOM_DMGBUILD_PATH。');
  log('默认 ad-hoc 仅本地签名，不等于 Developer ID 签名或公证，不保证 Gatekeeper 免提示；指定 CSC_NAME 时使用该身份，不自动公证。');
  const plan = inspectBuild(root, arches, process.env, { targets });
  let builder;
  try {
    builder = require('electron-builder');
    if (typeof builder.build !== 'function' || typeof builder.Platform?.MAC?.createTarget !== 'function' ||
        arches.some(arch => typeof builder.Arch?.[arch] !== 'number')) {
      throw new Error('已安装 electron-builder 不提供所需 build / Platform.MAC.createTarget / Arch API。');
    }
  } catch (error) {
    plan.errors.push(error.message);
  }
  if (check) {
    for (const runtime of plan.runtimes) log(`运行时静态检查通过：Electron ${runtime.version} / ${runtime.arch} — ${runtime.source}`);
    for (const error of plan.errors) log(`检查失败：${error}`);
    log('检查范围不包含真实 DMG/ZIP 打包、签名、证书可用性及 Mac 系统工具执行；实际构建错误将原样报出。');
    if (!nativeMac) log('结论：当前系统不可 build；请在 Mac 上重新检查并构建。');
    else if (!plan.errors.length) log('本地静态检查通过；可以开始本机 Mac 构建。');
    return nativeMac && plan.errors.length === 0 ? 0 : 1;
  }
  if (plan.errors.length) throw new Error(plan.errors.join('\n\n'));
  buildRenderer(root);
  // Prepare both runtimes before starting either builder invocation.
  const prepared = plan.runtimes.map(runtime => ({
    ...runtime, electronDist: prepareRuntime(root, runtime)
  }));
  fs.writeFileSync(path.join(root, 'assets', 'icon.icns'), plan.icon);
  for (const runtime of prepared) {
    log(`开始本机 macOS ${runtime.arch} 打包（${formats}，无发布/公证）。`);
    const artifacts = await builder.build(createBuilderOptions(builder, root, runtime.arch, runtime.electronDist, plan.version, { targets }));
    for (const artifact of artifacts) log(`已生成：${artifact}`);
  }
  log('产物生成后仍需在目标架构的 macOS 13+ 实机验证启动、签名及 Gatekeeper 行为；此入口不进行实机验证。');
  return 0;
}

if (require.main === module) {
  run().then(code => { process.exitCode = code; }).catch(error => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = { parseArguments, checkDmgTool, inspectBuild, createBuilderOptions, run };
