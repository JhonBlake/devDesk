const test = require('node:test');
const assert = require('node:assert/strict');
const { getRecordingFormat, validateRecordingHeader } = require('../src/recording-format.cjs');

test('MP4 explicitly uses H.264 and does not fall back to VP9 in an MP4 container', () => {
  assert.deepEqual(getRecordingFormat('mp4').mimeTypes, ['video/mp4;codecs=avc1']);
  assert.equal(getRecordingFormat('mp4').extension, 'mp4');
  assert.equal(getRecordingFormat().extension, 'webm');
});
test('unknown recording formats are rejected', () => {
  for (const format of ['avi', '__proto__', 'constructor', 'MP4', {}, null, 42]) assert.throws(() => getRecordingFormat(format), /不支持/);
});
test('file signatures must match the chosen recording container', () => {
  const mp4 = Buffer.from('000000246674797069736f6d000000020069736f6d', 'hex');
  const webm = Buffer.from('1a45dfa39f4286810142f78101', 'hex');
  validateRecordingHeader('mp4', mp4); validateRecordingHeader('webm', webm);
  assert.throws(() => validateRecordingHeader('mp4', webm), /不一致/);
  assert.throws(() => validateRecordingHeader('webm', mp4), /不一致/);
  assert.throws(() => validateRecordingHeader('mp4', Buffer.alloc(4)), /无效/);
});
