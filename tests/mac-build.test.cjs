'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  HELPERS, validateMachO, validateRuntime, resolveRuntime, readElectronVersion,
  stagingDirectory, prepareRuntime, encodeIcns
} = require('../scripts/mac-runtime.cjs');
const { parseArguments, checkDmgTool, inspectBuild, createBuilderOptions, run } = require('../scripts/build-mac.cjs');

const PROJECT = path.resolve(__dirname, '..');
const VERSION = '45.3.3';
const CONTENTS = 'Electron.app/Contents';
const FRAMEWORK = `${CONTENTS}/Frameworks/Electron Framework.framework`;
const BINARY = `${CONTENTS}/MacOS/Electron`;
const PNG = fs.readFileSync(path.join(PROJECT, 'assets', 'icon.png'));

function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devdesk-mac-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function put(root, relative, contents) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
  return file;
}

function macho(arch, bigEndian = false) {
  const result = Buffer.alloc(32);
  result.writeUInt32BE(bigEndian ? 0xfeedfacf : 0xcffaedfe, 0);
  result[bigEndian ? 'writeUInt32BE' : 'writeUInt32LE'](arch === 'arm64' ? 0x0100000c : 0x01000007, 4);
  result[bigEndian ? 'writeUInt32BE' : 'writeUInt32LE'](2, 12);
  return result;
}

function runtime(root, arch = 'arm64', name = `runtime-${arch}`) {
  const source = path.join(root, name);
  put(source, 'version', `${VERSION}\n`);
  put(source, 'LICENSE', 'Electron license fixture');
  put(source, 'LICENSES.chromium.html', '<html>Chromium license fixture</html>');
  const plist = '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Electron</string></dict></plist>';
  put(source, `${CONTENTS}/Info.plist`, plist);
  put(source, `${CONTENTS}/Resources/default_app.asar`, 'excluded development app');
  put(source, `${CONTENTS}/Resources/en.lproj/locale.pak`, 'preserved locale');
  put(source, `${FRAMEWORK}/Resources/Info.plist`, plist);
  put(source, `${FRAMEWORK}/Resources/icudtl.dat`, 'preserved framework data');
  put(source, `${FRAMEWORK}/Electron Framework`, macho(arch));
  fs.chmodSync(put(source, BINARY, macho(arch)), 0o755);
  // Synthetic fixtures exercise the validator's contract only; they do not
  // establish which Helper bundles (including Plugin) ship in Electron 45.
  for (const helper of HELPERS) {
    const bundle = `${CONTENTS}/Frameworks/${helper}.app/Contents`;
    put(source, `${bundle}/Info.plist`, plist);
    put(source, `${bundle}/MacOS/${helper}`, macho(arch));
  }
  return { source, arch, version: VERSION };
}

function projectFixture(root) {
  put(root, 'package.json', JSON.stringify({ devDependencies: { electron: VERSION } }));
  put(root, 'assets/icon.png', PNG);
  const dmgTool = put(root, 'tools/dmgbuild', 'local test tool, never executed');
  fs.chmodSync(dmgTool, 0o755);
  return { CUSTOM_DMGBUILD_PATH: dmgTool };
}

function symlink(t, target, file, type = 'file') {
  try {
    fs.symlinkSync(target, file, type);
    return true;
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) {
      t.skip(`当前系统不允许创建测试 symlink：${error.code}；不提升权限或使用 junction 替代。`);
      return false;
    }
    throw error;
  }
}

function frameworkLinks(t, source) {
  const framework = path.join(source, FRAMEWORK);
  const version = path.join(framework, 'Versions', 'A');
  fs.mkdirSync(version, { recursive: true });
  fs.renameSync(path.join(framework, 'Resources'), path.join(version, 'Resources'));
  fs.renameSync(path.join(framework, 'Electron Framework'), path.join(version, 'Electron Framework'));
  return symlink(t, 'A', path.join(framework, 'Versions', 'Current'), 'dir') &&
    symlink(t, 'Versions/Current/Resources', path.join(framework, 'Resources'), 'dir') &&
    symlink(t, 'Versions/Current/Electron Framework', path.join(framework, 'Electron Framework'));
}

test('CLI defaults to ZIP and process architecture; --dmg is not an architecture selector', () => {
  assert.deepEqual(parseArguments([], 'arm64'), { check: false, arches: ['arm64'], targets: ['zip'] });
  assert.deepEqual(parseArguments(['--dmg'], 'x64'), { check: false, arches: ['x64'], targets: ['zip', 'dmg'] });
  for (const selector of ['--arm64', '--x64', '--all']) {
    const options = parseArguments(['--check', '--dmg', selector]);
    assert.equal(options.check, true);
    assert.deepEqual(options.targets, ['zip', 'dmg']);
    assert.deepEqual(options.arches, selector === '--all' ? ['arm64', 'x64'] : [selector.slice(2)]);
  }
  assert.deepEqual(parseArguments([], 'x64').arches, ['x64']);
  assert.deepEqual(parseArguments(['--check', '--all']).arches, ['arm64', 'x64']);
  assert.deepEqual(parseArguments(['--x64'], 'arm64').arches, ['x64']);
  assert.deepEqual(parseArguments(['--arm64'], 'x64').arches, ['arm64']);
  for (const args of [['--arm64', '--x64'], ['--all', '--arm64'], ['--all', '--all'], ['--dmg', '--arm64', '--x64'], ['--universal'], ['--publish=always']]) {
    assert.throws(() => parseArguments(args));
  }
  assert.throws(() => parseArguments([], 'ia32'), /不支持本机架构/);
});

test('Mach-O headers validate cpu and reject PE, invalid magic, truncation, 32-bit and universal', () => {
  for (const arch of ['arm64', 'x64']) {
    validateMachO(macho(arch), arch);
    validateMachO(macho(arch, true), arch);
    assert.throws(() => validateMachO(macho(arch === 'arm64' ? 'x64' : 'arm64'), arch), /架构不匹配/);
  }
  assert.throws(() => validateMachO(Buffer.from('MZ fake executable'), 'arm64'), /Windows PE/);
  assert.throws(() => validateMachO(Buffer.from('not a Mach-O file'), 'arm64'), /Mach-O/);
  assert.throws(() => validateMachO(macho('arm64').subarray(0, 8), 'arm64'), /Mach-O/);
  for (const magic of [0xcafebabe, 0xcafebabf, 0xfeedface]) {
    const binary = macho('arm64');
    binary.writeUInt32BE(magic, 0);
    assert.throws(() => validateMachO(binary, 'arm64'), /universal/);
  }
});

test('runtime override takes precedence and default is node_modules/electron/dist', t => {
  const root = temporary(t);
  assert.equal(resolveRuntime(root, 'arm64', {}), path.join(root, 'node_modules', 'electron', 'dist'));
  assert.equal(resolveRuntime(root, 'arm64', { DEVDESK_ELECTRON_ARM64_DIR: 'local arm' }), path.join(root, 'local arm'));
  const x64 = path.join(root, 'local x64');
  assert.equal(resolveRuntime(root, 'x64', { DEVDESK_ELECTRON_X64_DIR: x64 }), x64);
  assert.throws(() => resolveRuntime(root, '../outside', {}), /不支持/);
});

test('full directory validates both architectures and exact package/runtime versions', t => {
  const root = temporary(t);
  projectFixture(root);
  assert.equal(readElectronVersion(root), VERSION);
  for (const arch of ['arm64', 'x64']) {
    const fixture = runtime(root, arch);
    assert.equal(validateRuntime(fixture).source, fs.realpathSync(fixture.source));
    put(fixture.source, 'version', '45.3.2');
    assert.throws(() => validateRuntime(fixture), /version 不匹配/);
    fs.unlinkSync(path.join(fixture.source, 'version'));
    assert.throws(() => validateRuntime(fixture), /完整已解压发行目录/);
  }
  put(root, 'package.json', JSON.stringify({ devDependencies: { electron: '^45.3.3' } }));
  assert.throws(() => readElectronVersion(root), /精确版本/);
});

test('missing runtime, mac bundle structure and framework/helper files fail with actionable guidance', t => {
  const root = temporary(t);
  assert.throws(() => validateRuntime({ source: path.join(root, 'missing'), arch: 'x64', version: VERSION }), /DEVDESK_ELECTRON_X64_DIR/);
  for (const relative of [BINARY, `${CONTENTS}/Info.plist`, `${CONTENTS}/Resources`,
    `${FRAMEWORK}/Electron Framework`, `${FRAMEWORK}/Resources/Info.plist`,
    `${CONTENTS}/Frameworks/Electron Helper.app/Contents/MacOS/Electron Helper`, 'LICENSE']) {
    const fixture = runtime(root, 'arm64', `case-${Math.random().toString(36).slice(2)}`);
    fs.rmSync(path.join(fixture.source, relative), { force: true, recursive: true });
    assert.throws(() => validateRuntime(fixture), /运行时检查失败.*|完整已解压发行目录/s);
  }
});

test('rejects wrong-arch framework/helper and PE contamination anywhere in retained resources', t => {
  const root = temporary(t);
  for (const relative of [BINARY, `${FRAMEWORK}/Electron Framework`, `${CONTENTS}/Frameworks/Electron Helper.app/Contents/MacOS/Electron Helper`]) {
    const fixture = runtime(root);
    put(fixture.source, relative, macho('x64'));
    assert.throws(() => validateRuntime(fixture), /架构不匹配/);
  }
  const fixture = runtime(root);
  const file = put(fixture.source, `${CONTENTS}/Resources/unexpected.dat`, Buffer.from('MZ Windows binary'));
  assert.throws(() => validateRuntime(fixture), /混入 Windows PE/);
  fs.unlinkSync(file);
  put(fixture.source, 'electron.exe', 'renamed or truncated Windows runtime');
  assert.throws(() => validateRuntime(fixture), /混入 Windows PE/);
});

test('a root zip cannot override the validated unpacked app in electron-builder', t => {
  const root = temporary(t);
  const fixture = runtime(root);
  put(fixture.source, `electron-v${VERSION}-darwin-arm64.zip`, 'must not be selected by builder');
  assert.throws(() => validateRuntime(fixture), /优先使用 zip/);
});

test('prepare replaces stale staging only, excludes default_app.asar and preserves resources/licenses/modes', t => {
  const root = temporary(t);
  const fixture = runtime(root);
  const stage = path.join(root, '.build', 'mac-electron-arm64');
  put(stage, 'stale-x64-resource', 'stale');
  put(stage, BINARY, macho('x64'));
  const windowsMarker = put(root, '.build/electron/windows-marker', 'keep Windows');
  const x64Marker = put(root, '.build/mac-electron-x64/marker', 'keep other arch');
  const prepared = prepareRuntime(root, fixture);
  assert.equal(prepared, stagingDirectory(root, 'arm64'));
  assert.equal(fs.existsSync(path.join(prepared, 'stale-x64-resource')), false);
  assert.equal(fs.existsSync(path.join(prepared, CONTENTS, 'Resources', 'default_app.asar')), false);
  assert.equal(fs.readFileSync(path.join(prepared, CONTENTS, 'Resources', 'en.lproj', 'locale.pak'), 'utf8'), 'preserved locale');
  assert.equal(fs.readFileSync(path.join(prepared, FRAMEWORK, 'Resources', 'icudtl.dat'), 'utf8'), 'preserved framework data');
  assert.equal(fs.readFileSync(path.join(prepared, CONTENTS, 'Resources', 'LICENSE.electron.txt'), 'utf8'), 'Electron license fixture');
  assert.match(fs.readFileSync(path.join(prepared, CONTENTS, 'Resources', 'LICENSES.chromium.html'), 'utf8'), /Chromium/);
  assert.equal(fs.readFileSync(windowsMarker, 'utf8'), 'keep Windows');
  assert.equal(fs.readFileSync(x64Marker, 'utf8'), 'keep other arch');
  assert.equal(fs.existsSync(path.join(fixture.source, CONTENTS, 'Resources', 'default_app.asar')), true);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(prepared, BINARY)).mode & 0o111, 0o111);
  fs.rmSync(fixture.source, { recursive: true });
  validateRuntime({ ...fixture, source: prepared });
});

test('copy retains framework relative symlinks and resolves them entirely within the new app', t => {
  const root = temporary(t);
  const fixture = runtime(root);
  if (!frameworkLinks(t, fixture.source)) return;
  validateRuntime(fixture);
  const prepared = prepareRuntime(root, fixture);
  const framework = path.join(prepared, FRAMEWORK);
  assert.equal(fs.readlinkSync(path.join(framework, 'Versions', 'Current')), 'A');
  assert.equal(fs.readlinkSync(path.join(framework, 'Resources')), 'Versions/Current/Resources');
  assert.equal(fs.readlinkSync(path.join(framework, 'Electron Framework')), 'Versions/Current/Electron Framework');
  fs.rmSync(fixture.source, { recursive: true });
  validateRuntime({ ...fixture, source: prepared });
  assert.equal(fs.realpathSync(path.join(framework, 'Electron Framework')), path.join(framework, 'Versions', 'A', 'Electron Framework'));
  assert.equal(fs.readFileSync(path.join(framework, 'Resources', 'icudtl.dat'), 'utf8'), 'preserved framework data');
});

test('rejects absolute, external, broken, excluded-target and app-to-dist symlinks', t => {
  const root = temporary(t);
  const fixture = runtime(root);
  const location = path.join(fixture.source, CONTENTS, 'Resources', 'bad-link');
  const external = put(root, 'outside', 'must not copy or alter');
  const targets = [external, '../../../../outside', 'missing-target', 'default_app.asar', '../../../version'];
  for (const target of targets) {
    if (!symlink(t, target, location)) return;
    assert.throws(() => validateRuntime(fixture), /symlink/);
    fs.unlinkSync(location);
  }
  assert.equal(fs.readFileSync(external, 'utf8'), 'must not copy or alter');
});

test('controlled staging refuses .build and destination symlinks without touching targets', t => {
  const root = temporary(t);
  const outside = path.join(root, 'outside');
  const marker = put(outside, 'marker', 'untouched');
  if (!symlink(t, 'outside', path.join(root, '.build'), 'dir')) return;
  assert.throws(() => stagingDirectory(root, 'arm64'), /非受控目录或 symlink/);
  fs.unlinkSync(path.join(root, '.build'));
  fs.mkdirSync(path.join(root, '.build'));
  if (!symlink(t, '../outside', path.join(root, '.build', 'mac-electron-arm64'), 'dir')) return;
  assert.throws(() => stagingDirectory(root, 'arm64'), /非受控目录或 symlink/);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'untouched');
});

test('source staging overlap and invalid arch cannot delete any runtime', t => {
  const root = temporary(t);
  const fixture = runtime(root, 'arm64', '.build/mac-electron-arm64');
  assert.throws(() => prepareRuntime(root, fixture), /不能重叠/);
  assert.equal(fs.existsSync(path.join(fixture.source, BINARY)), true);
  assert.throws(() => stagingDirectory(root, '../../outside'), /不支持/);
});

test('--all preflight validates both runtime sets without writing any files', t => {
  const root = temporary(t);
  const env = projectFixture(root);
  const arm = runtime(root);
  env.DEVDESK_ELECTRON_ARM64_DIR = arm.source;
  env.DEVDESK_ELECTRON_X64_DIR = path.join(root, 'missing-x64');
  let plan = inspectBuild(root, ['arm64', 'x64'], env);
  assert.equal(plan.runtimes.length, 1);
  assert.match(plan.errors.join('\n'), /macOS x64 运行时检查失败/);
  assert.equal(fs.existsSync(path.join(root, '.build')), false);
  assert.equal(fs.existsSync(path.join(root, 'assets', 'icon.icns')), false);
  const x64 = runtime(root, 'x64');
  env.DEVDESK_ELECTRON_X64_DIR = x64.source;
  plan = inspectBuild(root, ['arm64', 'x64'], env);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.runtimes.map(item => item.arch), ['arm64', 'x64']);
  assert.equal(fs.existsSync(path.join(root, '.build')), false);
});

test('local DMG prerequisite reports missing tool instead of enabling a download, preserving env', t => {
  const root = temporary(t);
  const env = projectFixture(root);
  const before = { ...process.env };
  assert.equal(checkDmgTool(env), env.CUSTOM_DMGBUILD_PATH);
  assert.throws(() => checkDmgTool({}), /不会继续/);
  assert.throws(() => checkDmgTool({ CUSTOM_DMGBUILD_PATH: 'relative/tool' }), /绝对路径/);
  assert.throws(() => checkDmgTool({ CUSTOM_DMGBUILD_PATH: path.join(root, 'missing') }), /ENOENT/);
  assert.ok(require('node:util').isDeepStrictEqual({ ...process.env }, before), 'must not alter process.env');
});

test('default ZIP preflight ignores DMG tooling; --dmg requires the local tool', t => {
  const root = temporary(t);
  const toolEnv = projectFixture(root);
  const fixture = runtime(root);
  const env = Object.freeze({ DEVDESK_ELECTRON_ARM64_DIR: fixture.source });
  assert.deepEqual(inspectBuild(root, ['arm64'], env).errors, []);
  assert.deepEqual(inspectBuild(root, ['arm64'], { ...env, CUSTOM_DMGBUILD_PATH: 'invalid/ignored' }).errors, []);
  const opts = parseArguments(['--dmg', '--arm64']);
  assert.match(inspectBuild(root, opts.arches, env, opts).errors.join('\n'), /CUSTOM_DMGBUILD_PATH/);
  assert.deepEqual(inspectBuild(root, opts.arches, { ...env, ...toolEnv }, opts).errors, []);
  assert.equal(fs.existsSync(path.join(root, '.build')), false);
  assert.equal(fs.existsSync(path.join(root, 'assets', 'icon.icns')), false);
});

test('ZIP and DMG reject remote certificates before builder can download them, preserving env', t => {
  const root = temporary(t);
  const toolEnv = projectFixture(root);
  const fixture = runtime(root);
  const before = { ...process.env };
  for (const targets of [['zip'], ['zip', 'dmg']]) {
    for (const link of ['https://example.invalid/cert', 'http://example.invalid/cert', '  HTTPS://example.invalid/cert  ']) {
      const env = Object.freeze({
        ...toolEnv, DEVDESK_ELECTRON_ARM64_DIR: fixture.source,
        CSC_LINK: link, CSC_NAME: 'Explicit local identity'
      });
      assert.match(inspectBuild(root, ['arm64'], env, { targets }).errors.join('\n'), /不会下载证书/);
      // No builder API is even needed: reject credentials before target creation.
      assert.throws(() => createBuilderOptions({}, root, 'arm64', fixture.source, VERSION, { targets, env }), /不会下载证书/);
      const { CUSTOM_DMGBUILD_PATH, ...noToolEnv } = env;
      assert.match(inspectBuild(root, ['arm64'], noToolEnv, { targets }).errors.join('\n'), /不会下载证书/);
    }
  }
  assert.ok(require('node:util').isDeepStrictEqual({ ...process.env }, before), 'must not alter process.env');
});

test('local CSC_LINK requires explicit CSC_NAME instead of inherited ad-hoc or implicit selection', t => {
  const root = temporary(t);
  const toolEnv = projectFixture(root);
  const fixture = runtime(root);
  const cert = put(root, 'credentials/test.p12', 'fixture only, not a real certificate');
  const builder = require('electron-builder');
  const before = { ...process.env };
  for (const targets of [['zip'], ['zip', 'dmg']]) {
    for (const link of [cert, Buffer.from('fixture certificate').toString('base64')]) {
      const env = Object.freeze({ ...toolEnv, DEVDESK_ELECTRON_ARM64_DIR: fixture.source, CSC_LINK: link });
      assert.match(inspectBuild(root, ['arm64'], env, { targets }).errors.join('\n'), /必须显式指定 CSC_NAME/);
      for (const name of [undefined, '', '   ']) {
        assert.throws(() => createBuilderOptions({}, root, 'arm64', fixture.source, VERSION, {
          targets, env: { ...env, CSC_NAME: name }
        }), /必须显式指定 CSC_NAME/);
      }
      const explicitEnv = Object.freeze({ ...env, CSC_NAME: 'Local Signing Identity' });
      assert.deepEqual(inspectBuild(root, ['arm64'], explicitEnv, { targets }).errors, []);
      const options = createBuilderOptions(builder, root, 'arm64', fixture.source, VERSION, { targets, env: explicitEnv });
      assert.equal(options.config.mac.identity, explicitEnv.CSC_NAME);
      assert.equal(options.config.forceCodeSigning, true);
    }
  }
  assert.ok(require('node:util').isDeepStrictEqual({ ...process.env }, before), 'must not alter process.env');
});

test('installed builder API produces Mac-only ZIP or opt-in ZIP+DMG with mandatory signing', () => {
  const builder = require('electron-builder');
  assert.equal(typeof builder.build, 'function');
  const before = { ...process.env };
  for (const arch of ['arm64', 'x64']) {
    for (const selected of [undefined, ['zip', 'dmg']]) {
      const targets = selected || ['zip'];
      const dist = path.join(PROJECT, '.build', `mac-electron-${arch}`);
      const options = createBuilderOptions(builder, PROJECT, arch, dist, VERSION, { targets: selected, env: Object.freeze({}) });
      assert.deepEqual([...options.targets.keys()], [builder.Platform.MAC]);
      assert.deepEqual([...options.targets.get(builder.Platform.MAC)], [[builder.Arch[arch], targets]]);
      assert.equal(options.publish, 'never');
      assert.equal(options.config.publish, null);
      assert.equal(options.config.electronDist, dist);
      assert.equal(options.config.electronVersion, VERSION);
      assert.equal(options.config.directories.output, path.join(PROJECT, 'release', 'mac'));
      assert.equal(options.config.mac.icon, path.join(PROJECT, 'assets', 'icon.icns'));
      assert.equal(options.config.mac.hardenedRuntime, true);
      assert.equal(options.config.mac.minimumSystemVersion, '13.0.0');
      assert.equal(options.config.mac.notarize, false);
      assert.equal(options.config.mac.identity, '-');
      assert.equal(options.config.forceCodeSigning, true);
      assert.equal(options.config.npmRebuild, false);
      assert.equal(options.config.nodeGypRebuild, false);
      assert.equal(options.config.downloadAlternateFFmpeg, false);
      assert.deepEqual(options.config.mac.target, targets);
      for (const key of ['entitlements', 'entitlementsInherit', 'extendInfo', 'sign', 'signIgnore']) {
        assert.equal(Object.hasOwn(options.config.mac, key), false);
      }
      assert.equal(Object.hasOwn(options.config, 'win'), false);
    }
  }
  assert.ok(require('node:util').isDeepStrictEqual({ ...process.env }, before), 'must not alter process.env');
});

test('installed schema and real config merge retain package defaults and override identity explicitly', async () => {
  const builder = require('electron-builder');
  const { getConfig, validateConfiguration } = require('app-builder-lib/out/util/config/config');
  const { deepAssign } = require('builder-util-runtime');
  const schema = require('app-builder-lib/scheme.json');
  const packagePath = path.join(PROJECT, 'package.json');
  const before = fs.readFileSync(packagePath);
  const pkg = JSON.parse(before);
  assert.equal(schema.properties.forceCodeSigning.type, 'boolean');
  assert.equal(deepAssign({}, { mac: { identity: '-' } }, { mac: { identity: undefined } }).mac.identity, '-');
  assert.equal(pkg.version, require('../package-lock.json').version);
  assert.deepEqual(pkg.build.mac.target, ['zip']);
  assert.equal(pkg.build.mac.identity, '-');
  for (const targets of [pkg.build.mac.target, ['zip', 'dmg']]) {
    for (const env of [{}, { CSC_NAME: 'Explicit Keychain Identity' }, { CSC_LINK: '/local/test.p12', CSC_NAME: 'Explicit Certificate Identity' }]) {
      const options = createBuilderOptions(builder, PROJECT, 'arm64', path.join(PROJECT, '.build', 'mac-electron-arm64'), VERSION, { targets, env });
      const config = await getConfig(PROJECT, null, options.config);
      await validateConfiguration(config, { isEnabled: false });
      assert.deepEqual(config.mac.target, targets);
      assert.equal(config.mac.identity, env.CSC_NAME || pkg.build.mac.identity);
      assert.equal(config.forceCodeSigning, true);
      for (const key of ['minimumSystemVersion', 'hardenedRuntime', 'notarize', 'artifactName', 'category']) {
        assert.equal(config.mac[key], pkg.build.mac[key]);
      }
      assert.equal(config.mac.artifactName, 'DevDesk-${version}-macOS-${arch}.${ext}');
      assert.equal(config.dmg.artifactName, config.mac.artifactName);
      assert.deepEqual(config.win, pkg.build.win);
    }
  }
  assert.deepEqual(fs.readFileSync(packagePath), before, 'package must stay unchanged');
});

test('simulated Mac flow awaits ZIP/DMG builder then requests real-machine validation', async () => {
  const vm = require('node:vm');
  const filename = path.join(PROJECT, 'scripts', 'build-mac.cjs');
  const source = fs.readFileSync(filename, 'utf8');
  const installedBuilder = require('electron-builder');
  const runtimeModule = require('../scripts/mac-runtime.cjs');
  const before = { ...process.env };
  for (const dmg of [false, true]) {
    const events = [];
    const tool = path.join(PROJECT, 'mock-dmgbuild');
    const env = Object.freeze(dmg ? { CUSTOM_DMGBUILD_PATH: tool } : {});
    const builder = {
      ...installedBuilder,
      build: async options => {
        const targets = [...options.targets.get(installedBuilder.Platform.MAC).get(installedBuilder.Arch.arm64)];
        assert.deepEqual(targets, dmg ? ['zip', 'dmg'] : ['zip']);
        assert.equal(options.config.forceCodeSigning, true);
        assert.equal(options.config.mac.identity, '-');
        await Promise.resolve();
        events.push('builder completed');
        return targets.map(target => `mock-arm64.${target}`);
      }
    };
    // Stub all native build/IO effects. This is orchestration coverage, not a
    // Darwin runtime, signing, DMG-tool or Gatekeeper verification.
    const mocks = {
      'electron-builder': builder,
      'node:child_process': { spawnSync: () => ({ status: 0 }) },
      'node:fs': {
        constants: fs.constants,
        readFileSync: () => PNG,
        lstatSync: () => undefined,
        statSync: () => ({ isFile: () => true }),
        accessSync: () => {},
        writeFileSync: () => events.push('icon prepared')
      },
      './mac-runtime.cjs': {
        ...runtimeModule,
        readElectronVersion: () => VERSION,
        resolveRuntime: () => path.join(PROJECT, 'mock-runtime'),
        validateRuntime: value => value,
        stagingDirectory: () => path.join(PROJECT, 'mock-stage'),
        prepareRuntime: () => path.join(PROJECT, 'mock-stage')
      }
    };
    const module = { exports: {} };
    vm.runInNewContext(source, {
      module,
      require: name => Object.hasOwn(mocks, name) ? mocks[name] : require(name),
      __dirname: path.dirname(filename),
      process: { platform: 'darwin', arch: 'arm64', env, execPath: process.execPath }
    }, { filename });
    assert.equal(await module.exports.run(dmg ? ['--dmg'] : [], { root: PROJECT, log: message => events.push(message) }), 0);
    assert.match(events.join('\n'), /默认 ad-hoc 仅本地签名.*不等于 Developer ID.*不保证 Gatekeeper 免提示/);
    const reminder = events.findIndex(message => message.includes('仍需在目标架构的 macOS 13+ 实机验证'));
    assert.ok(reminder > events.indexOf('builder completed'));
    assert.ok(reminder > events.findLastIndex(message => message.startsWith('已生成：')));
    assert.doesNotMatch(events.join('\n'), /实机验证通过/);
  }
  assert.ok(require('node:util').isDeepStrictEqual({ ...process.env }, before), 'must not alter process.env');
});

test('ICNS is a pure ic08 wrapper around the unchanged 256 RGBA PNG', () => {
  const icns = encodeIcns(PNG);
  assert.equal(icns.toString('ascii', 0, 4), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  assert.equal(icns.toString('ascii', 8, 12), 'ic08');
  assert.equal(icns.readUInt32BE(12), PNG.length + 8);
  assert.deepEqual(icns.subarray(16), PNG);
  const wrongSize = Buffer.from(PNG);
  wrongSize.writeUInt32BE(128, 16);
  assert.throws(() => encodeIcns(wrongSize), /256x256/);
  const rgb = Buffer.from(PNG);
  rgb[25] = 2;
  assert.throws(() => encodeIcns(rgb), /RGBA/);
  assert.throws(() => encodeIcns(Buffer.alloc(4)), /PNG/);
});

test('non-Mac build fails before inspecting the root; --check stays read-only and says not buildable', async t => {
  if (process.platform === 'darwin') return t.skip('此保护分支仅适用于非 Mac 主机。');
  const root = temporary(t);
  await assert.rejects(run(['--all'], { root }), /本机 Mac/);
  assert.deepEqual(fs.readdirSync(root), []);
  const messages = [];
  assert.equal(await run(['--check', '--all'], { root, log: message => messages.push(message) }), 1);
  assert.match(messages.join('\n'), /只读检查/);
  assert.match(messages.join('\n'), /当前系统不可 build/);
  assert.deepEqual(fs.readdirSync(root), []);
  const child = spawnSync(process.execPath, [path.join(PROJECT, 'scripts', 'build-mac.cjs'), '--all'], { cwd: root, encoding: 'utf8' });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /本机 Mac/);
  assert.deepEqual(fs.readdirSync(root), []);
});
