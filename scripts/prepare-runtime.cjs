const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
if (process.platform !== 'win32') throw new Error('此入口仅准备 Windows 运行时；在 Mac 上请使用 npm run dist:mac。');
const source = path.join(root, 'node_modules/electron/dist');
const destination = path.join(root, '.build/electron');
if (!fs.existsSync(path.join(source, 'electron.exe'))) {
  throw new Error('Electron 运行时尚未下载，请先运行 node node_modules/electron/install.js');
}
fs.mkdirSync(destination, { recursive: true });
// The development default_app.asar is not needed by a packaged app. Exclude it
// before copying, avoiding Windows scanner locks when builder removes it later.
fs.cpSync(source, destination, {
  recursive: true,
  filter: file => path.basename(file) !== 'default_app.asar'
});
console.log('Prepared local offline runtime:', destination);
