import { JSON_WORKER_SOURCE, QR_WORKER_SOURCE } from './generated/worker-sources.js';

// The app page has no URL a relative script could resolve to, so workers are
// built as inline text and started from a Blob URL.
function inlineWorker(source) {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url);
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return worker;
}

export const createJsonWorker = () => inlineWorker(JSON_WORKER_SOURCE);
export const createQrWorker = () => inlineWorker(QR_WORKER_SOURCE);
