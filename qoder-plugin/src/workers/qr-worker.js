import jsQR from 'jsqr';
import { QrReaderError, validatePixels } from '../devdesk/renderer/qr-reader.cjs';

// Loaded as a plain worker script; it starts listening as soon as it runs.
self.onmessage = event => {
  const request = event.data;
  const id = request?.id;
  try {
    if (request?.type !== 'decode' || !Number.isSafeInteger(id) || id <= 0) {
      throw new QrReaderError('二维码识别请求无效。');
    }
    const { width, height, pixels } = request;
    validatePixels(width, height, pixels);
    // jsQR returns one code only. Both normal and inverted codes are attempted offline.
    const result = jsQR(pixels, width, height, { inversionAttempts: 'attemptBoth' });
    self.postMessage({ type: 'result', id, found: result !== null, text: result?.data ?? '' });
  } catch (error) {
    self.postMessage({
      type: 'error', id,
      error: error instanceof QrReaderError ? error.message : '二维码识别失败，请使用清晰完整的图片重试。',
    });
  }
};
