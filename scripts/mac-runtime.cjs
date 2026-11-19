'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ARCHES = Object.freeze(['arm64', 'x64']);
const CPU_TYPES = { arm64: 0x0100000c, x64: 0x01000007 };
const APP = 'Electron.app';
const CONTENTS = `${APP}/Contents`;
const HELPERS = ['Electron Helper', 'Electron Helper (GPU)', 'Electron Helper (Plugin)', 'Electron Helper (Renderer)'];

function assertArch(arch) {
  if (!ARCHES.includes(arch)) throw new Error(`不支持的 macOS 架构：${arch}；仅支持 arm64 / x64。`);
}

function isWithin(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function isExcluded(file) {
  return file.split(/[\\/]/).includes('default_app.asar');
}

function readHeader(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const header = Buffer.alloc(32);
    return header.subarray(0, fs.readSync(fd, header, 0, header.length, 0));
  } finally {
    fs.closeSync(fd);
  }
}

// Official per-arch Electron zips contain thin, 64-bit Mach-O images. Do not
// silently accept a universal/32-bit image or a PE renamed to "Electron".
function validateMachO(header, arch, label = 'Electron') {
  assertArch(arch);
  if (header.subarray(0, 2).toString('ascii') === 'MZ') {
    throw new Error(`${label}：发现 Windows PE 文件，不能用作 macOS 运行时。`);
  }
  const magic = header.length >= 4 ? header.readUInt32BE(0) : 0;
  if (![0xcffaedfe, 0xfeedfacf].includes(magic) || header.length < 32) {
    throw new Error(`${label}：需要完整的单架构 64-bit Mach-O 文件（不接受 PE、32-bit 或 universal）。`);
  }
  const cpu = magic === 0xcffaedfe ? header.readUInt32LE(4) : header.readUInt32BE(4);
  if (cpu !== CPU_TYPES[arch]) {
    throw new Error(`${label}：Mach-O CPU 架构不匹配，需要 ${arch}，实际 CPU 0x${cpu.toString(16)}。`);
  }
}

function looksLikeMachO(header) {
  return header.length >= 4 && [
    0xcffaedfe, 0xfeedfacf, 0xcefaedfe, 0xfeedface,
    0xcafebabe, 0xbebafeca, 0xcafebabf, 0xbfbafeca
  ].includes(header.readUInt32BE(0));
}

function requireEntry(root, relative, directory = false) {
  const file = path.join(root, relative);
  const stat = fs.statSync(file);
  if (directory ? !stat.isDirectory() : !stat.isFile() || stat.size === 0) {
    throw new Error(`运行时结构不完整：${file} 不是${directory ? '目录' : '非空文件'}。`);
  }
  return file;
}

function validateTree(root, arch) {
  const appRoot = path.join(root, APP);
  function visit(directory) {
    for (const name of fs.readdirSync(directory)) {
      const file = path.join(directory, name);
      if (isExcluded(path.relative(root, file))) continue;
      const stat = fs.lstatSync(file);
      if (stat.isSymbolicLink()) {
        const link = fs.readlinkSync(file);
        // Keep the literal relative link: fs.cpSync's default rewriting would
        // otherwise leave absolute references to the user's Electron directory.
        if (path.isAbsolute(link) || path.win32.isAbsolute(link) || link.includes('\\')) {
          throw new Error(`运行时 symlink 必须是合法相对链接：${file} -> ${link}`);
        }
        const boundary = isWithin(appRoot, file) ? appRoot : root;
        const target = path.resolve(path.dirname(file), link);
        if (!isWithin(boundary, target) || isExcluded(path.relative(root, target))) {
          throw new Error(`运行时 symlink 越界或指向被排除的资源：${file} -> ${link}`);
        }
        let actual;
        try {
          actual = fs.realpathSync(file);
        } catch (error) {
          throw new Error(`运行时 symlink 已损坏或存在循环：${file} -> ${link} (${error.code})`);
        }
        if (!isWithin(boundary, actual) || isExcluded(path.relative(root, actual))) {
          throw new Error(`运行时 symlink 实际引用目标越界：${file} -> ${actual}`);
        }
        if (fs.statSync(actual).isDirectory() && isWithin(actual, path.dirname(file))) {
          throw new Error(`运行时 symlink 不能引用祖先目录：${file}`);
        }
      } else if (stat.isDirectory()) {
        visit(file);
      } else if (stat.isFile()) {
        const header = readHeader(file);
        if (header.subarray(0, 2).toString('ascii') === 'MZ' || /\.(exe|dll)$/i.test(name)) {
          throw new Error(`运行时混入 Windows PE 文件：${file}`);
        }
        if (looksLikeMachO(header) || /\.(dylib|node)$/i.test(name)) validateMachO(header, arch, file);
      } else {
        throw new Error(`运行时不支持特殊文件：${file}`);
      }
    }
  }
  visit(root);
}

function runtimeHelp(arch, version) {
  return `请在 Mac 上准备 Electron ${version} / ${arch} 的完整已解压发行目录（包含 Electron.app、version、LICENSE、LICENSES.chromium.html），并设置 DEVDESK_ELECTRON_${arch.toUpperCase()}_DIR；也可使用 node_modules/electron/dist。不会自动安装或下载。`;
}

function validateRuntime({ source, arch, version }) {
  assertArch(arch);
  try {
    const root = fs.realpathSync(source);
    if (!fs.statSync(root).isDirectory()) throw new Error(`不是已解压运行时目录：${source}`);
    if (fs.existsSync(path.join(root, `electron-v${version}-darwin-${arch}.zip`))) {
      throw new Error('发行目录中不能混放同名 Electron zip；builder 会优先使用 zip 而绕过已验证的 Electron.app。');
    }
    requireEntry(root, APP, true);
    if (fs.lstatSync(path.join(root, APP)).isSymbolicLink()) {
      throw new Error('Electron.app 必须是发行目录内的真实 bundle 目录；其内部可保留相对 symlink。');
    }
    validateTree(root, arch);
    const versionFile = requireEntry(root, 'version');
    const actualVersion = fs.readFileSync(versionFile, 'utf8').trim();
    if (actualVersion !== version) {
      throw new Error(`Electron version 不匹配：需要 ${version}，实际 ${actualVersion}。`);
    }
    requireEntry(root, 'LICENSE');
    requireEntry(root, 'LICENSES.chromium.html');
    requireEntry(root, `${CONTENTS}/Info.plist`);
    requireEntry(root, `${CONTENTS}/Resources`, true);
    const binaries = [`${CONTENTS}/MacOS/Electron`];
    const framework = `${CONTENTS}/Frameworks/Electron Framework.framework`;
    requireEntry(root, `${framework}/Resources`, true);
    requireEntry(root, `${framework}/Resources/Info.plist`);
    binaries.push(`${framework}/Electron Framework`);
    for (const helper of HELPERS) {
      const bundle = `${CONTENTS}/Frameworks/${helper}.app/Contents`;
      requireEntry(root, `${bundle}/Info.plist`);
      binaries.push(`${bundle}/MacOS/${helper}`);
    }
    for (const relative of binaries) {
      const file = requireEntry(root, relative);
      validateMachO(readHeader(file), arch, file);
    }
    return { source: root, arch, version };
  } catch (error) {
    throw new Error(`macOS ${arch} 运行时检查失败（${source}）：${error.message}\n${runtimeHelp(arch, version)}`, { cause: error });
  }
}

function resolveRuntime(root, arch, env = process.env) {
  assertArch(arch);
  const override = env[`DEVDESK_ELECTRON_${arch.toUpperCase()}_DIR`];
  return path.resolve(root, override?.trim() || 'node_modules/electron/dist');
}

function readElectronVersion(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const version = pkg.devDependencies?.electron;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error('package.json 的 devDependencies.electron 必须固定为精确版本（当前为 45.3.3）。');
  }
  return version;
}

function stagingDirectory(root, arch) {
  assertArch(arch);
  const project = fs.realpathSync(root);
  const build = path.join(project, '.build');
  const destination = path.join(build, `mac-electron-${arch}`);
  for (const directory of [build, destination]) {
    const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) {
      throw new Error(`拒绝覆盖非受控目录或 symlink：${directory}`);
    }
  }
  return destination;
}

function prepareRuntime(root, runtime) {
  // Revalidate after the renderer build, before touching an existing staging dir.
  const validated = validateRuntime(runtime);
  const destination = stagingDirectory(root, validated.arch);
  if (isWithin(destination, validated.source) || isWithin(validated.source, destination)) {
    throw new Error('源运行时与受控 .build/mac-electron-* 暂存目录不能重叠。');
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  // Only this derived, architecture-allowlisted path may be removed. Never accept
  // a destination from arguments/environment or remove the shared .build folder.
  fs.rmSync(destination, { recursive: true, force: true });
  fs.cpSync(validated.source, destination, {
    recursive: true,
    dereference: false,
    verbatimSymlinks: true,
    filter: file => !isExcluded(path.relative(validated.source, file))
  });
  // MacPackager copies Electron.app only. Retain the zip's top-level licenses in
  // the bundle as well, without links back to the original distribution.
  const resources = path.join(destination, CONTENTS, 'Resources');
  for (const [source, name] of [['LICENSE', 'LICENSE.electron.txt'], ['LICENSES.chromium.html', 'LICENSES.chromium.html']]) {
    const target = path.join(resources, name);
    if (fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(target);
    fs.copyFileSync(path.join(destination, source), target);
  }
  validateRuntime({ ...validated, source: destination });
  return destination;
}

// ic08 is the ICNS 256x256 PNG representation. Preserve the PNG verbatim.
function encodeIcns(png) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (png.length < 33 || !png.subarray(0, 8).equals(signature) ||
      png.readUInt32BE(8) !== 13 || png.toString('ascii', 12, 16) !== 'IHDR' ||
      png.readUInt32BE(16) !== 256 || png.readUInt32BE(20) !== 256 || png[24] !== 8 || png[25] !== 6) {
    throw new Error('assets/icon.png 必须是 256x256、8-bit RGBA PNG，才能编码为 ICNS ic08。');
  }
  const header = Buffer.alloc(16);
  header.write('icns', 0, 'ascii');
  header.writeUInt32BE(png.length + 16, 4);
  header.write('ic08', 8, 'ascii');
  header.writeUInt32BE(png.length + 8, 12);
  return Buffer.concat([header, png]);
}

module.exports = {
  ARCHES, HELPERS, validateMachO, validateRuntime, resolveRuntime, readElectronVersion,
  stagingDirectory, prepareRuntime, encodeIcns
};
