const { parentPort, workerData } = require('node:worker_threads');
const { dispatch } = require('./core.cjs');
Promise.resolve().then(() => dispatch(workerData.action, workerData.payload)).then(
  result => parentPort.postMessage({ result }),
  error => parentPort.postMessage({ error: error.message || String(error) })
);
