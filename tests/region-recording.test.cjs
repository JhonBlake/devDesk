'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { recordingCrop } = require('../src/renderer/region-recording.cjs');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/region-recording.cjs'), 'utf8');
const region = { screenWidth: 1920, screenHeight: 1080, rect: { x: 81, y: 65, width: 321, height: 181 } };

test('region recording retains native coordinates and pads odd output without expanding source crop', () => {
  assert.deepEqual(recordingCrop(region, 1920, 1080), { x: 81, y: 65, width: 321, height: 181, outputWidth: 322, outputHeight: 182 });
  const even = { ...region, rect: { x: 0, y: 0, width: 1920, height: 1080 } };
  assert.equal(recordingCrop(even, 1920, 1080).outputWidth, 1920);
});
for (const [label, changed] of [
  ['missing', null], ['negative', { ...region, rect: { ...region.rect, x: -1 } }],
  ['outside', { ...region, rect: { ...region.rect, x: 1910 } }],
  ['tiny', { ...region, rect: { ...region.rect, width: 1 } }],
  ['float', { ...region, rect: { ...region.rect, y: 1.5 } }],
  ['infinite', { ...region, screenWidth: Infinity }],
  ['huge', { screenWidth: 9000, screenHeight: 9000, rect: { x: 0, y: 0, width: 9000, height: 9000 } }],
]) test(`region recording rejects ${label} geometry`, () => {
  assert.throws(() => recordingCrop(changed, changed?.screenWidth || 1920, changed?.screenHeight || 1080));
});
test('region recording rejects scaled or changed video resolution rather than capturing the wrong pixels', () => {
  assert.throws(() => recordingCrop(region, 1536, 864), /分辨率/);
  assert.throws(() => recordingCrop(region, 1080, 1920), /分辨率/);
});

function harness({ playFails = false, contextMissing = false, noFrames = false } = {}) {
  const listeners = new Map(), intervals = new Map(), timeouts = new Map(), calls = [];
  let counter = 0;
  const track = { stopped: false, stop() { this.stopped = true; }, ...(noFrames ? {} : { requestFrame() { calls.push(['frame']); } }) };
  const output = { getTracks: () => [track], getVideoTracks: () => [track] };
  const video = {
    style: {}, videoWidth: 1920, videoHeight: 1080, readyState: 2,
    setAttribute() {}, addEventListener(event, fn) { listeners.set(event, fn); }, removeEventListener(event) { listeners.delete(event); },
    async play() { if (playFails) throw new Error('play failure'); listeners.get('loadeddata')?.(); },
    pause() { calls.push(['pause']); }, remove() { calls.push(['remove']); },
  };
  const context = { fillRect(...args) { calls.push(['fill', ...args]); }, drawImage(...args) { calls.push(['draw', ...args.slice(1)]); } };
  const canvas = { width: 0, height: 0, getContext(type, options) { assert.equal(type, '2d'); assert.equal(options.alpha, true, 'alpha-capable canvas avoids Chromium capture edge-column loss'); return contextMissing ? null : context; }, captureStream(rate) { calls.push(['captureStream', rate]); return output; } };
  const sandbox = {
    module: { exports: {} }, document: { createElement: tag => tag === 'video' ? video : canvas, body: { appendChild() {} } },
    setInterval(fn) { const id = ++counter; intervals.set(id, fn); return id; }, clearInterval: id => intervals.delete(id),
    setTimeout(fn) { const id = ++counter; timeouts.set(id, fn); return id; }, clearTimeout: id => timeouts.delete(id),
  };
  vm.runInNewContext(source, sandbox);
  return { create: sandbox.module.exports.createRegionStream, calls, video, canvas, track, intervals, timeouts, listeners };
}
test('region video draws only the crop, emits frames by timer and releases every owned resource', async () => {
  const h = harness();
  const crop = await h.create({}, region, assert.fail);
  assert.equal(crop.width, 322);
  assert.equal(crop.height, 182);
  assert.deepEqual(h.calls.find(call => call[0] === 'draw'), ['draw', 81, 65, 321, 181, 0, 0, 321, 181]);
  assert.deepEqual(h.calls.find(call => call[0] === 'captureStream'), ['captureStream', 0]);
  assert.equal(h.intervals.size, 1);
  const frames = h.calls.filter(call => call[0] === 'frame').length;
  [...h.intervals.values()][0]();
  assert.equal(h.calls.filter(call => call[0] === 'frame').length, frames + 1);
  crop.dispose(); crop.dispose();
  assert.equal(h.intervals.size, 0);
  assert.equal(h.timeouts.size, 0);
  assert.equal(h.listeners.size, 0);
  assert.equal(h.track.stopped, true);
  assert.equal(h.video.srcObject, null);
  assert.equal(h.canvas.width, 0);
  assert.equal(h.calls.filter(call => call[0] === 'remove').length, 1);
});
test('region video stops drawing immediately when source resolution changes', async () => {
  const h = harness(), errors = [];
  const crop = await h.create({}, region, error => errors.push(error));
  const frames = h.calls.length;
  h.video.videoWidth = 1280;
  [...h.intervals.values()][0]();
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /分辨率/);
  assert.equal(h.calls.length, frames);
  assert.equal(h.intervals.size, 0);
  crop.dispose();
});
test('region video does not emit new frames during cancellation', async () => {
  const h = harness();
  let stopped = false;
  const crop = await h.create({}, region, assert.fail, () => stopped);
  const count = h.calls.length;
  stopped = true;
  [...h.intervals.values()][0]();
  assert.equal(h.calls.length, count);
  crop.dispose();
});
for (const [label, options] of [['play', { playFails: true }], ['context', { contextMissing: true }], ['requestFrame', { noFrames: true }]]) {
  test(`region video cleans up after ${label} startup failure`, async () => {
    const h = harness(options);
    await assert.rejects(h.create({}, region, assert.fail));
    assert.equal(h.intervals.size, 0);
    assert.equal(h.timeouts.size, 0);
    assert.equal(h.listeners.size, 0);
    assert.equal(h.video.srcObject, null);
    assert.equal(h.canvas.width, 0);
    if (options.noFrames) assert.equal(h.track.stopped, true);
  });
}
test('region video cancels before encoder construction and cleans startup resources', async () => {
  const h = harness();
  await assert.rejects(h.create({}, region, assert.fail, () => true), /取消/);
  assert.equal(h.intervals.size, 0);
  assert.equal(h.timeouts.size, 0);
  assert.equal(h.video.srcObject, null);
});
