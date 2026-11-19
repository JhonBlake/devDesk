const test = require('node:test');
const assert = require('node:assert/strict');
const { deflateSync, crc32 } = require('node:zlib');
const { getScreenSources, decodeSinglePixelPNG } = require('../src/screen-platform.cjs');

const options = { types: ['screen', 'window'], thumbnailSize: { width: 360, height: 220 }, fetchWindowIcons: false };
function preferences(status) {
  return {
    getMediaAccessStatus(type) { assert.equal(type, 'screen'); return status; },
    askForMediaAccess() { assert.fail('screen permission cannot be requested with askForMediaAccess'); }
  };
}
function assertPermissionHelp(error) {
  assert.match(error.message, /系统设置.*隐私与安全.*屏幕录制.*屏幕与系统音频录制/);
  assert.match(error.message, /DevDesk.*完全退出.*重新打开/);
  return true;
}

for (const status of ['denied', 'restricted']) {
  test(`macOS ${status} fails before capture with actionable permission instructions`, async () => {
    await assert.rejects(getScreenSources({ getSources() { assert.fail('must not capture'); } }, preferences(status), options, 'darwin'), assertPermissionHelp);
  });
}
for (const status of ['not-determined', 'granted', 'unknown']) {
  test(`macOS ${status} permits getSources and preserves options and results`, async () => {
    const sources = [{ id: 'screen:1:0', display_id: '1' }];
    let calls = 0;
    const capturer = { async getSources(actual) { calls++; assert.equal(actual, options); return sources; } };
    assert.equal(await getScreenSources(capturer, preferences(status), options, 'darwin'), sources);
    assert.equal(calls, 1);
  });
  test(`macOS ${status} capture failure retains the original error and permission instructions`, async () => {
    const failure = new Error('ScreenCaptureKit unavailable');
    await assert.rejects(getScreenSources({ async getSources() { throw failure; } }, preferences(status), options, 'darwin'), error => {
      assertPermissionHelp(error);
      assert.match(error.message, /ScreenCaptureKit unavailable/);
      assert.equal(error.cause, failure);
      return true;
    });
  });
  test(`macOS ${status} empty sources include permission instructions`, async () => {
    await assert.rejects(getScreenSources({ async getSources() { return []; } }, preferences(status), options, 'darwin'), assertPermissionHelp);
  });
}
test('macOS permission status failures and synchronous capture failures include their cause', async () => {
  const failure = new Error('API unavailable');
  for (const [capturer, prefs] of [
    [{ getSources() { assert.fail('must not capture'); } }, { getMediaAccessStatus() { throw failure; } }],
    [{ getSources() { throw failure; } }, preferences('granted')]
  ]) {
    await assert.rejects(getScreenSources(capturer, prefs, options, 'darwin'), error => {
      assertPermissionHelp(error);
      assert.equal(error.cause, failure);
      assert.match(error.message, /API unavailable/);
      return true;
    });
  }
});
test('macOS preserves non-Error capture rejection details', async () => {
  for (const failure of ['Capture rejected', null, 0]) {
    await assert.rejects(getScreenSources({ async getSources() { throw failure; } }, preferences('granted'), options, 'darwin'), error => {
      assertPermissionHelp(error);
      assert.equal(error.cause, failure);
      assert.ok(error.message.includes(`原始错误：${String(failure)}`));
      return true;
    });
  }
});
test('Windows does not inspect Mac permissions or alter results, empty sources or errors', async () => {
  const prefs = { getMediaAccessStatus() { assert.fail('Windows must not query screen permission'); } };
  for (const sources of [[], [{ id: 'screen:2:0' }]]) {
    assert.equal(await getScreenSources({ getSources(actual) { assert.equal(actual, options); return Promise.resolve(sources); } }, prefs, options, 'win32'), sources);
  }
  const failure = new Error('Original Windows error');
  for (const getSources of [() => { throw failure; }, async () => { throw failure; }]) {
    await assert.rejects(getScreenSources({ getSources }, prefs, options, 'win32'), error => error === failure);
  }
});

function chunk(type, bytes = Buffer.alloc(0)) {
  const result = Buffer.alloc(bytes.length + 12);
  result.writeUInt32BE(bytes.length, 0);
  result.write(type, 4, 4, 'ascii');
  bytes.copy(result, 8);
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4);
  return result;
}
function png({ colorType = 6, depth = 8, samples = [0x2a, 0x7b, 0xc3, 0x80], filter = 0, width = 1, height = 1, interlace = 0, compression = 0, filtering = 0, raw, compressed, split = false, metadata = false } = {}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = depth; header[9] = colorType; header[10] = compression; header[11] = filtering; header[12] = interlace;
  const row = Buffer.alloc(1 + samples.length * (depth === 16 ? 2 : 1));
  row[0] = filter;
  samples.forEach((value, index) => depth === 16 ? row.writeUInt16BE(value, 1 + index * 2) : row.writeUInt8(value, 1 + index));
  const data = compressed || deflateSync(raw || row);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    ...(metadata ? [chunk('tEXt', Buffer.from('test\0single pixel'))] : []),
    ...(split ? [chunk('IDAT', data.subarray(0, 3)), chunk('IDAT', data.subarray(3))] : [chunk('IDAT', data)]), chunk('IEND')
  ]);
}

for (const [name, colorType, depth, samples, expected] of [
  ['RGB8', 2, 8, [0x2a, 0x7b, 0xc3], [0x2a, 0x7b, 0xc3]],
  ['RGBA8', 6, 8, [0xc3, 0x7b, 0x2a, 0x40], [0xc3, 0x7b, 0x2a]],
  ['gray8', 0, 8, [0x7b], [0x7b, 0x7b, 0x7b]],
  ['gray alpha8', 4, 8, [0x2a, 0x80], [0x2a, 0x2a, 0x2a]],
  ['RGB16', 2, 16, [0x2aff, 0x7b12, 0xc300], [0x2a, 0x7b, 0xc3]],
  ['RGBA16', 6, 16, [0xc3ff, 0x7b12, 0x2a00, 0x4000], [0xc3, 0x7b, 0x2a]],
  ['gray16', 0, 16, [0x7bff], [0x7b, 0x7b, 0x7b]],
  ['gray alpha16', 4, 16, [0x2aff, 0x8000], [0x2a, 0x2a, 0x2a]]
]) {
  test(`single-pixel PNG decodes ${name} channel order with every PNG filter`, () => {
    for (const filter of [0, 1, 2, 3, 4]) {
      assert.deepEqual(decodeSinglePixelPNG(png({ colorType, depth, samples, filter, metadata: true, split: true })), expected);
    }
  });
}
test('single-pixel PNG rejects malformed, unsupported or oversized images instead of guessing', () => {
  const valid = png();
  const badSignature = Buffer.from(valid); badSignature[0] = 0;
  const badLength = Buffer.from(valid); badLength.writeUInt32BE(0xffffffff, 8);
  for (const input of [
    null, 'PNG', Buffer.alloc(0), Buffer.alloc(1024 * 1024 + 1), badSignature, badLength,
    valid.subarray(0, -1), valid.subarray(0, -12), Buffer.concat([valid, Buffer.from([0])]),
    png({ width: 2 }), png({ height: 2 }), png({ colorType: 3, samples: [0] }),
    png({ depth: 4 }), png({ colorType: 1 }), png({ interlace: 1 }), png({ compression: 1 }), png({ filtering: 1 }),
    png({ filter: 5 }), png({ raw: Buffer.from([0, 1]) }), png({ compressed: Buffer.from('invalid zlib') }),
    png({ raw: Buffer.alloc(100000) })
  ]) assert.throws(() => decodeSinglePixelPNG(input), /单像素 PNG/);
});
