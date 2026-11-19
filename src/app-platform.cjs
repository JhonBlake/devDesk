'use strict';
const path = require('node:path');

function getDataDirectory({ platform = process.platform, isPackaged, executable, projectRoot, env = process.env }) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  // Test runs use isolated profiles; production never silently relocates user data.
  if (env.DEVDESK_TEST_DATA) return paths.resolve(env.DEVDESK_TEST_DATA);
  if (!isPackaged) return paths.join(projectRoot, 'data');
  if (platform === 'darwin') {
    // Gatekeeper can launch a quarantined app from a random, read-only mount.
    // Never create an apparently successful, temporary profile at that location.
    if (executable.split('/').includes('AppTranslocation')) {
      throw new Error('macOS 正在从临时隔离位置运行 DevDesk。请退出程序，在 Finder 中把 DevDesk.app 移到你拥有写入权限的固定文件夹（例如个人目录下的 DevDesk 文件夹），再从该位置打开；不要直接从 DMG 内运行。');
    }
    const macOS = paths.dirname(executable), contents = paths.dirname(macOS), bundle = paths.dirname(contents);
    if (paths.basename(macOS) !== 'MacOS' || paths.basename(contents) !== 'Contents' || !paths.basename(bundle).endsWith('.app')) {
      throw new Error('无法定位 DevDesk.app：请保留完整的应用包，不要单独运行包内的可执行文件。');
    }
    return paths.join(paths.dirname(bundle), 'data');
  }
  const portableRoot = env.PORTABLE_EXECUTABLE_DIR || paths.dirname(executable);
  return paths.join(portableRoot, 'data');
}

function dataDirectoryError(platform, directory, error) {
  const hint = platform === 'darwin'
    ? '请把完整的 DevDesk.app 移到你拥有写入权限的文件夹，不要从只读 DMG 内启动。数据保存在应用包旁的 data，不写入 .app 内；迁移时一起移动同级 data 文件夹。'
    : '请把 DevDesk 移到具有写入权限的目录，再重新打开。';
  return `${hint}\n${directory || ''}\n${error.message}`;
}

function macMenuTemplate(app, t = label => label) {
  const template = [
    { label: 'DevDesk', submenu: [
      { role: 'about', label: '关于 DevDesk' }, { type: 'separator' },
      { role: 'services', label: '服务' }, { type: 'separator' },
      { role: 'hide', label: '隐藏 DevDesk' }, { role: 'hideOthers', label: '隐藏其他' },
      { role: 'unhide', label: '显示全部' }, { type: 'separator' },
      // Route Cmd+Q through before-quit and the existing save/recording guards.
      { label: '退出 DevDesk', accelerator: 'Command+Q', click: () => app.quit() }
    ] },
    { label: '编辑', submenu: [
      { role: 'undo', label: '撤销' }, { role: 'redo', label: '重做' }, { type: 'separator' },
      { role: 'cut', label: '剪切' }, { role: 'copy', label: '复制' },
      { role: 'paste', label: '粘贴' }, { role: 'selectAll', label: '全选' }
    ] },
    { label: '窗口', submenu: [
      { role: 'minimize', label: '最小化' }, { role: 'zoom', label: '缩放' },
      { role: 'close', label: '关闭窗口' }
    ] }
  ];
  const localize = items => items.map(item => ({ ...item,
    ...(item.label ? { label: t(item.label) } : {}),
    ...(item.submenu ? { submenu: localize(item.submenu) } : {})
  }));
  return localize(template);
}
module.exports = { getDataDirectory, dataDirectoryError, macMenuTemplate };
