// Packs the built plugin into a ZIP whose root directly holds .qoder-plugin/plugin.json.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.resolve(__dirname, '..');
const source = path.join(root, 'devdesk');
const pkg = require('../package.json');
const outDir = path.join(root, 'dist');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `devdesk-${pkg.version}.zip`);

function walk(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry => {
    const name = prefix + entry.name;
    return entry.isDirectory() ? walk(path.join(dir, entry.name), `${name}/`) : [name];
  });
}

const local = [], central = [];
let offset = 0;
const now = new Date();
const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
for (const name of walk(source)) {
  const data = fs.readFileSync(path.join(source, name));
  const compressed = zlib.deflateRawSync(data, { level: 9 });
  const useDeflate = compressed.length < data.length;
  const size = useDeflate ? compressed.length : data.length;
  const method = useDeflate ? 8 : 0;
  const nameBuf = Buffer.from(name, 'utf8');
  const crc = zlib.crc32(data);
  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0); localHeader.writeUInt16LE(20, 4); localHeader.writeUInt16LE(0x800, 6);
  localHeader.writeUInt16LE(method, 8); localHeader.writeUInt16LE(time, 10); localHeader.writeUInt16LE(date, 12);
  localHeader.writeUInt32LE(crc, 14); localHeader.writeUInt32LE(size, 18); localHeader.writeUInt32LE(data.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  local.push(localHeader, nameBuf, useDeflate ? compressed : data);

  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x800, 8);
  entry.writeUInt16LE(method, 10); entry.writeUInt16LE(time, 12); entry.writeUInt16LE(date, 14);
  entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(size, 20); entry.writeUInt32LE(data.length, 24);
  entry.writeUInt16LE(nameBuf.length, 28); entry.writeUInt32LE(offset, 42);
  central.push(entry, nameBuf);
  offset += localHeader.length + nameBuf.length + size;
}

const centralStart = offset;
const centralSize = central.reduce((sum, part) => sum + part.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(centralStart, 16);
fs.writeFileSync(outFile, Buffer.concat([...local, ...central, end]));
console.log(`Packed ${central.length / 2} files into ${outFile}`);
