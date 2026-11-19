const { _electron: electron } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profile = fs.mkdtempSync(path.join(root, 'tests/artifacts/codec-profile-'));
(async () => {
  let app;
  try {
    app = await electron.launch({ executablePath: require('electron'), args: [root], env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, DEVDESK_TEST_DATA: profile } });
    const page = await app.firstWindow();
    await page.waitForSelector('.app-shell');
    const result = await page.evaluate(async () => {
      const types = ['video/mp4;codecs=avc1.42001E', 'video/mp4;codecs=avc1', 'video/mp4;codecs=vp9', 'video/mp4', 'video/webm;codecs=vp9'];
      const output = [];
      for (const mimeType of types) {
        const item = { mimeType, supported: MediaRecorder.isTypeSupported(mimeType) };
        output.push(item);
        if (!item.supported) continue;
        const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
        const ctx = canvas.getContext('2d');
        let frame = 0;
        const draw = () => { ctx.fillStyle = frame++ % 2 ? '#123456' : '#abcdef'; ctx.fillRect(0, 0, 320, 180); };
        draw(); const stream = canvas.captureStream(10); let timer, recorder;
        try {
          const chunks = []; recorder = new MediaRecorder(stream, { mimeType });
          const done = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = e => reject(e.error || new Error('encoding failed')); });
          recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
          recorder.start(250); timer = setInterval(draw, 100);
          await new Promise(resolve => setTimeout(resolve, 1200));
          recorder.stop(); await done;
          const blob = new Blob(chunks, { type: mimeType });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          item.actualMime = recorder.mimeType; item.bytes = bytes.length; item.header = String.fromCharCode(...bytes.slice(0, 48));
          const video = document.createElement('video'); const url = URL.createObjectURL(blob); video.muted = true;
          try {
            await new Promise((resolve, reject) => { const deadline = setTimeout(() => reject(new Error('decode timeout')), 5000); video.onloadeddata = () => { clearTimeout(deadline); resolve(); }; video.onerror = () => { clearTimeout(deadline); reject(new Error('video decode error '+video.error?.code)); }; video.src = url; });
            item.decoded = { width: video.videoWidth, height: video.videoHeight, duration: video.duration };
          } finally { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); }
        } catch (error) { item.error = error.message; }
        finally { clearInterval(timer); if (recorder?.state === 'recording') recorder.stop(); stream.getTracks().forEach(track => track.stop()); }
      }
      return output;
    });
    console.log(JSON.stringify(result, null, 2));
  } finally { await app?.close(); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
