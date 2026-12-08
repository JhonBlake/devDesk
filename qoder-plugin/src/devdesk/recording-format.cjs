const FORMATS = Object.freeze({
  mp4: Object.freeze({ extension: 'mp4', label: 'MP4（H.264）', mimeTypes: ['video/mp4;codecs=avc1'] }),
  webm: Object.freeze({ extension: 'webm', label: 'WebM', mimeTypes: ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'] })
});
function getRecordingFormat(format = 'webm') {
  if (typeof format !== 'string' || !Object.hasOwn(FORMATS, format)) throw new Error('不支持的录屏格式');
  return FORMATS[format];
}
function validateRecordingHeader(format, chunk) {
  getRecordingFormat(format);
  if (!Buffer.isBuffer(chunk) || chunk.length < 12) throw new Error('录屏数据头无效');
  const valid = format === 'mp4' ? chunk.subarray(4, 8).toString() === 'ftyp' : chunk.subarray(0, 4).toString('hex') === '1a45dfa3';
  if (!valid) throw new Error('录屏数据与所选格式不一致，已停止写入');
}
module.exports = { FORMATS, getRecordingFormat, validateRecordingHeader };
