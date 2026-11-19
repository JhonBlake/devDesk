const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const size = 256;
const raw = Buffer.alloc((size * 4 + 1) * size);
const lines = [[96,83,63,128],[63,128,96,173],[160,83,193,128],[193,128,160,173],[141,72,115,184]];
function distance(x,y,x1,y1,x2,y2) { const t = Math.max(0,Math.min(1,((x-x1)*(x2-x1)+(y-y1)*(y2-y1))/((x2-x1)**2+(y2-y1)**2))); return Math.hypot(x-x1-t*(x2-x1),y-y1-t*(y2-y1)); }
for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
  const offset=y*(size*4+1)+1+x*4;
  const dx=Math.max(0,45-x,x-210),dy=Math.max(0,45-y,y-210);
  const alpha=Math.max(0,Math.min(1,45-Math.hypot(dx,dy)));
  const white=lines.some(l=>distance(x,y,...l)<8);
  raw[offset]=white?255:Math.round(125-27*y/256);raw[offset+1]=white?255:Math.round(111-29*y/256);raw[offset+2]=white?255:Math.round(249-29*y/256);raw[offset+3]=Math.round(alpha*255);
}
function crc32(buf){let c=0xffffffff;for(const b of buf){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function chunk(type,data){const t=Buffer.from(type);const out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);t.copy(out,4);data.copy(out,8);out.writeUInt32BE(crc32(Buffer.concat([t,data])),8+data.length);return out;}
const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(size);ihdr.writeUInt32BE(size,4);ihdr[8]=8;ihdr[9]=6;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
const ico=Buffer.alloc(22);ico.writeUInt16LE(1,2);ico.writeUInt16LE(1,4);ico.writeUInt16LE(1,10);ico.writeUInt16LE(32,12);ico.writeUInt32LE(png.length,14);ico.writeUInt32LE(22,18);
fs.writeFileSync(path.resolve(__dirname,'../assets/icon.ico'),Buffer.concat([ico,png]));
fs.writeFileSync(path.resolve(__dirname,'../assets/icon.png'),png);
