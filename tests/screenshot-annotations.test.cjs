const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LIMITS, imagePoint, selectionRect, isValidSelection, normalizeText, textError,
  isValidAnnotation, createAnnotation, drawAnnotation, outputArea, renderScene,
  createHistory, annotationReducer,
} = require('../src/renderer/screenshot-annotations.cjs');

const style = { color: '#aB12ef', lineWidth: 3, fontSize: 24 };
const start = { x: 10, y: 20 };
const end = { x: 70, y: 60 };
const rectangle = () => createAnnotation('rectangle', start, end, style);

// A context spy, not a raster/DOM substitute: assertions exercise the production
// rendering functions, their coordinates, drawing commands, and state isolation.
function contextSpy() {
  const calls = [];
  const paints = [];
  const stack = [];
  const context = { calls, paints, tx: 0, ty: 0, strokeStyle: 'initial', fillStyle: 'initial', lineWidth: 9, font: 'initial', globalAlpha: 0.3, globalCompositeOperation: 'xor' };
  const properties = ['tx', 'ty', 'strokeStyle', 'fillStyle', 'lineWidth', 'font', 'textAlign', 'textBaseline', 'direction', 'lineCap', 'lineJoin', 'globalAlpha', 'globalCompositeOperation'];
  context.save = () => { calls.push(['save']); stack.push(Object.fromEntries(properties.map((name) => [name, context[name]]))); };
  context.restore = () => { calls.push(['restore']); assert.ok(stack.length, 'balanced context state'); Object.assign(context, stack.pop()); };
  context.setTransform = (...args) => { calls.push(['setTransform', ...args]); context.tx = args[4]; context.ty = args[5]; };
  context.translate = (x, y) => { calls.push(['translate', x, y]); context.tx += x; context.ty += y; };
  for (const name of ['setLineDash', 'clearRect', 'beginPath', 'rect', 'clip', 'strokeRect', 'ellipse', 'stroke', 'moveTo', 'lineTo', 'fillText', 'drawImage']) {
    context[name] = (...args) => {
      calls.push([name, ...args]);
      if (['strokeRect', 'ellipse', 'stroke', 'fillText', 'drawImage'].includes(name)) {
        paints.push({ name, args, ...Object.fromEntries(properties.map((key) => [key, context[key]])) });
      }
    };
  }
  context.assertBalanced = () => assert.equal(stack.length, 0);
  return context;
}
const commands = (context, name) => context.calls.filter((call) => call[0] === name);

test('CSS points map to original pixels, including fractional bounds and nonuniform scaling', () => {
  const bounds = { left: 10.5, top: 20.25, width: 960, height: 270 };
  const size = { width: 3840, height: 2160 };
  assert.deepEqual(imagePoint({ x: 250.5, y: 87.75 }, bounds, size), { x: 960, y: 540 });
  assert.deepEqual(imagePoint({ x: 10.64, y: 20.4 }, bounds, size), { x: 1, y: 1 });
  assert.deepEqual(imagePoint({ x: -100, y: 9999 }, bounds, size), { x: 0, y: 2160 });
  assert.deepEqual(imagePoint({ x: 9999, y: -100 }, bounds, size), { x: 3840, y: 0 });
  assert.deepEqual(imagePoint({ x: 970.5, y: 290.25 }, bounds, size), { x: 3840, y: 2160 });
});

test('coordinate mapping rejects hidden/invalid bounds and invalid image sizes', () => {
  const bounds = { left: 0, top: 0, width: 100, height: 100 };
  const size = { width: 1000, height: 1000 };
  for (const invalid of [null, { ...bounds, width: 0 }, { ...bounds, height: -1 }, { ...bounds, left: NaN }, { ...bounds, top: Infinity }]) {
    assert.equal(imagePoint(start, invalid, size), null);
  }
  for (const invalid of [null, { width: 0, height: 2 }, { width: 1.5, height: 2 }, { width: 2, height: Infinity }]) {
    assert.equal(imagePoint(start, bounds, invalid), null);
  }
  assert.equal(imagePoint({ x: NaN, y: 1 }, bounds, size), null);
});

test('reverse drags normalize rectangles in all directions without mutating input', () => {
  const expected = { x: 10, y: 20, width: 60, height: 40 };
  for (const [a, b] of [[start, end], [end, start], [{ x: 70, y: 20 }, { x: 10, y: 60 }], [{ x: 10, y: 60 }, { x: 70, y: 20 }]]) {
    assert.deepEqual(selectionRect(a, b), expected);
  }
  assert.deepEqual(start, { x: 10, y: 20 });
  assert.equal(selectionRect(null, end), null);
  assert.equal(selectionRect({ x: Infinity, y: 0 }, end), null);
  assert.equal(isValidSelection(selectionRect(start, start)), false);
  assert.equal(isValidSelection({ x: 0, y: 0, width: 2, height: 2 }), true);
  assert.equal(isValidSelection({ x: 0, y: 0, width: 2, height: 1 }), false);
  assert.equal(isValidSelection({ x: 0, y: 0, width: Infinity, height: 2 }), false);
});

test('rectangle and ellipse store reverse-drag geometry in image pixels', () => {
  for (const type of ['rectangle', 'ellipse']) {
    assert.deepEqual(createAnnotation(type, end, start, style), { type, x: 10, y: 20, width: 60, height: 40, color: style.color, lineWidth: 3 });
  }
  const bounds = { left: 0, top: 0, width: 500, height: 250 };
  const size = { width: 2000, height: 1000 };
  const a = imagePoint({ x: 300, y: 200 }, bounds, size);
  const b = imagePoint({ x: 100, y: 50 }, bounds, size);
  const annotation = createAnnotation('rectangle', a, b, style);
  assert.deepEqual(annotation, { type: 'rectangle', x: 400, y: 200, width: 800, height: 600, color: style.color, lineWidth: 3 });
  assert.ok(Object.isFrozen(annotation));
});

test('arrows preserve direction and allow horizontal/vertical paths, not zero or tiny paths', () => {
  const arrow = createAnnotation('arrow', end, start, style);
  assert.deepEqual(arrow, { type: 'arrow', x1: 70, y1: 60, x2: 10, y2: 20, color: style.color, lineWidth: 3 });
  for (const point of [{ x: 13, y: 20 }, { x: 10, y: 23 }]) assert.ok(createAnnotation('arrow', start, point, style));
  assert.equal(createAnnotation('arrow', start, start, style), null);
  assert.equal(createAnnotation('arrow', start, { x: 12.99, y: 20 }, style), null);
  for (const type of ['rectangle', 'ellipse']) {
    assert.equal(createAnnotation(type, start, { x: 13, y: 22 }, style), null);
    assert.ok(createAnnotation(type, start, { x: 13, y: 23 }, style));
  }
});

test('annotation validation enforces supported types, finite geometry, colors and style limits', () => {
  for (const width of [LIMITS.minLineWidth, LIMITS.maxLineWidth]) assert.ok(createAnnotation('rectangle', start, end, { ...style, lineWidth: width }));
  for (const width of [0, LIMITS.maxLineWidth + 1, NaN, Infinity, '3']) assert.equal(createAnnotation('rectangle', start, end, { ...style, lineWidth: width }), null);
  for (const color of ['', '#fff', 'red', '#12345678', '#gg1122', null]) assert.equal(createAnnotation('ellipse', start, end, { ...style, color }), null);
  assert.equal(createAnnotation('polygon', start, end, style), null);
  assert.equal(createAnnotation('rectangle', start, end, null), null);
  assert.equal(createAnnotation('arrow', start, { x: NaN, y: 20 }, style), null);
  assert.equal(isValidAnnotation({ ...rectangle(), width: -3 }), false);
  assert.equal(isValidAnnotation({ ...rectangle(), height: Infinity }), false);
  assert.equal(isValidAnnotation({ ...rectangle(), x: NaN }), false);
  assert.equal(isValidAnnotation(null), false);
});

test('text normalizes newlines, preserves spacing, and rejects blank or control-only text', () => {
  assert.equal(normalizeText('一\r\n二\r三\n四'), '一\n二\n三\n四');
  assert.equal(normalizeText(null), '');
  const a = createAnnotation('text', start, null, style, '  标记\r\n\r\n第二行\t内容  ');
  assert.equal(a.text, '  标记\n\n第二行\t内容  ');
  assert.equal(a.x, 10);
  assert.equal(a.y, 20);
  for (const text of ['', '   ', '\r\n\t ', null, 42, 'bad\u0000text', 'bad\u007ftext']) {
    assert.ok(textError(text));
    assert.equal(createAnnotation('text', start, null, style, text), null);
  }
});

test('text/font validation covers length, line-count and font-size boundaries', () => {
  const longest = '字'.repeat(LIMITS.textLength);
  assert.equal(textError(longest), '');
  assert.ok(textError(`${longest}字`));
  assert.equal(textError(Array(LIMITS.textLines).fill('行').join('\r\n')), '');
  assert.ok(textError(Array(LIMITS.textLines + 1).fill('行').join('\n')));
  assert.ok(createAnnotation('text', start, null, style, longest));
  assert.equal(createAnnotation('text', start, null, style, `${longest}x`), null);
  for (const fontSize of [LIMITS.minFontSize, LIMITS.maxFontSize]) assert.ok(createAnnotation('text', start, null, { ...style, fontSize }, '文本'));
  for (const fontSize of [LIMITS.minFontSize - 1, LIMITS.maxFontSize + 1, NaN, Infinity, '24']) assert.equal(createAnnotation('text', start, null, { ...style, fontSize }, '文本'), null);
});

test('rectangle renderer strokes the original-pixel box with isolated styles', () => {
  const context = contextSpy();
  assert.equal(drawAnnotation(context, rectangle()), true);
  assert.deepEqual(commands(context, 'strokeRect'), [['strokeRect', 10, 20, 60, 40]]);
  const paint = context.paints[0];
  assert.equal(paint.strokeStyle, style.color);
  assert.equal(paint.lineWidth, 3);
  assert.equal(paint.lineJoin, 'round');
  assert.deepEqual(commands(context, 'setLineDash'), [['setLineDash', []]]);
  assert.equal(context.strokeStyle, 'initial');
  assert.equal(context.lineWidth, 9);
  context.assertBalanced();
});

test('ellipse renderer uses normalized center/radii and a full closed curve', () => {
  const context = contextSpy();
  drawAnnotation(context, createAnnotation('ellipse', end, start, style));
  assert.deepEqual(commands(context, 'ellipse'), [['ellipse', 40, 40, 30, 20, 0, 0, Math.PI * 2]]);
  assert.equal(commands(context, 'beginPath').length, 1);
  assert.equal(commands(context, 'stroke').length, 1);
  context.assertBalanced();
});

test('arrow renderer points to the release point and bounds its head on short arrows', () => {
  const context = contextSpy();
  drawAnnotation(context, createAnnotation('arrow', { x: 100, y: 30 }, { x: 0, y: 30 }, style));
  assert.deepEqual(commands(context, 'moveTo')[0], ['moveTo', 100, 30]);
  assert.deepEqual(commands(context, 'lineTo').slice(0, 2), [['lineTo', 0, 30], ['lineTo', 0, 30]]);
  const head = commands(context, 'moveTo')[1];
  assert.ok(Math.abs(head[1] - 12 * Math.cos(Math.PI / 6)) < 1e-10);
  assert.ok(Math.abs(Math.abs(head[2] - 30) - 6) < 1e-10);
  assert.equal(commands(context, 'stroke').length, 1);
  const short = contextSpy();
  drawAnnotation(short, createAnnotation('arrow', { x: 0, y: 0 }, { x: 3, y: 0 }, style));
  const arm = commands(short, 'moveTo')[1];
  assert.ok(Math.abs(Math.hypot(arm[1] - 3, arm[2]) - 1.35) < 1e-10);
  context.assertBalanced();
  short.assertBalanced();
});

test('text renderer draws separate lines with blank-line spacing and explicit tab expansion', () => {
  const context = contextSpy();
  drawAnnotation(context, createAnnotation('text', start, null, style, '第一行\r\n\r\n第二\t行'));
  assert.deepEqual(commands(context, 'fillText'), [['fillText', '第一行', 10, 20], ['fillText', '第二    行', 10, 80]]);
  assert.equal(context.paints[0].font, '24px sans-serif');
  assert.equal(context.paints[0].textBaseline, 'top');
  assert.equal(context.paints[0].textAlign, 'left');
  assert.equal(context.paints[0].fillStyle, style.color);
  assert.equal(context.font, 'initial');
  context.assertBalanced();
});

test('invalid annotations never draw or change the context', () => {
  const context = contextSpy();
  assert.equal(drawAnnotation(context, { ...rectangle(), width: 0 }), false);
  assert.equal(drawAnnotation(context, null), false);
  assert.deepEqual(context.calls, []);
});

test('crop area clips to image bounds and uses integer source-pixel edges', () => {
  const size = { width: 100, height: 80 };
  assert.deepEqual(outputArea(size), { x: 0, y: 0, width: 100, height: 80 });
  assert.deepEqual(outputArea(size, { x: -10, y: -5, width: 40, height: 30 }), { x: 0, y: 0, width: 30, height: 25 });
  assert.deepEqual(outputArea(size, { x: 90, y: 70, width: 30, height: 30 }), { x: 90, y: 70, width: 10, height: 10 });
  assert.deepEqual(outputArea(size, { x: 10.4, y: 20.6, width: 20.2, height: 30.1 }), { x: 10, y: 21, width: 21, height: 30 });
  for (const area of [{ x: 100, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 0, height: 2 }, { x: 0, y: 0, width: -2, height: 2 }, { x: NaN, y: 0, width: 2, height: 2 }]) assert.throws(() => outputArea(size, area));
  assert.throws(() => outputArea({ width: 0, height: 80 }));
});

test('shared scene renderer composes each mark in order and restores context state', () => {
  const drawable = {};
  const capture = { drawable, width: 400, height: 200 };
  const marks = [rectangle(), createAnnotation('ellipse', start, end, style), createAnnotation('arrow', start, end, style), createAnnotation('text', start, null, style, '文字')];
  const context = contextSpy();
  assert.deepEqual(renderScene(context, capture, marks), { x: 0, y: 0, width: 400, height: 200 });
  assert.deepEqual(commands(context, 'drawImage'), [['drawImage', drawable, 0, 0, 400, 200]]);
  assert.deepEqual(context.paints.map((paint) => paint.name), ['drawImage', 'strokeRect', 'ellipse', 'stroke', 'stroke', 'fillText']);
  assert.equal(context.paints[0].globalAlpha, 1);
  assert.equal(context.paints[0].globalCompositeOperation, 'source-over');
  assert.equal(context.globalAlpha, 0.3);
  assert.equal(context.globalCompositeOperation, 'xor');
  context.assertBalanced();
});

test('crop rendering translates every shape and text by the same source-pixel offset', () => {
  const capture = { drawable: {}, width: 400, height: 200 };
  const crop = { x: 30, y: 15, width: 100, height: 60 };
  const marks = ['rectangle', 'ellipse', 'arrow', 'text'].map((type) => createAnnotation(type, start, end, style, '第一行\n第二行'));
  const before = JSON.stringify(marks);
  const context = contextSpy();
  assert.deepEqual(renderScene(context, capture, marks, crop), crop);
  assert.deepEqual(commands(context, 'clearRect'), [['clearRect', 0, 0, 100, 60]]);
  assert.deepEqual(commands(context, 'rect'), [['rect', 0, 0, 100, 60]]);
  assert.equal(commands(context, 'clip').length, 1);
  assert.deepEqual(commands(context, 'translate'), [['translate', -30, -15]]);
  for (const paint of context.paints) { assert.equal(paint.tx, -30); assert.equal(paint.ty, -15); }
  const box = context.paints.find((paint) => paint.name === 'strokeRect');
  assert.equal(box.args[0] + box.tx, -20, 'partially cropped marks retain geometry instead of being shifted to the edge');
  assert.equal(box.args[1] + box.ty, 5);
  const text = context.paints.filter((paint) => paint.name === 'fillText');
  assert.deepEqual(text.map((paint) => [paint.args[1] + paint.tx, paint.args[2] + paint.ty]), [[-20, 5], [-20, 35]]);
  assert.equal(JSON.stringify(marks), before);
  context.assertBalanced();
});

test('scene with no committed marks contains only source pixels, with no draft or selection decorations', () => {
  const context = contextSpy();
  renderScene(context, { drawable: {}, width: 100, height: 80 }, [], { x: 10, y: 10, width: 30, height: 20 });
  assert.deepEqual(context.paints.map((paint) => paint.name), ['drawImage']);
  assert.equal(commands(context, 'strokeRect').length, 0);
  assert.equal(commands(context, 'fillText').length, 0);
  context.assertBalanced();
});

test('scene validates inputs and restores context even when drawing fails', () => {
  const capture = { drawable: {}, width: 100, height: 80 };
  assert.throws(() => renderScene(contextSpy(), null));
  assert.throws(() => renderScene(contextSpy(), capture, null));
  assert.throws(() => renderScene(contextSpy(), capture, Array(LIMITS.annotations + 1).fill(rectangle())));
  const context = contextSpy();
  context.drawImage = () => { throw new Error('drawing failed'); };
  assert.throws(() => renderScene(context, capture), /drawing failed/);
  context.assertBalanced();
  const textContext = contextSpy();
  textContext.fillText = () => { throw new Error('text failed'); };
  assert.throws(() => drawAnnotation(textContext, createAnnotation('text', start, null, style, 'text')), /text failed/);
  textContext.assertBalanced();
});

test('history supports undo, redo and undoable clearing without mutation', () => {
  const initial = createHistory();
  const added = annotationReducer(initial, { type: 'add', annotation: rectangle() });
  assert.deepEqual(initial, { past: [], present: [], future: [] });
  assert.equal(added.present.length, 1);
  const cleared = annotationReducer(added, { type: 'clear' });
  assert.equal(cleared.present.length, 0);
  assert.deepEqual(annotationReducer(cleared, { type: 'undo' }).present, added.present);
  const undone = annotationReducer(added, { type: 'undo' });
  assert.equal(undone.present.length, 0);
  assert.deepEqual(annotationReducer(undone, { type: 'redo' }).present, added.present);
  const clearUndone = annotationReducer(cleared, { type: 'undo' });
  assert.equal(annotationReducer(clearUndone, { type: 'redo' }).present.length, 0);
  assert.deepEqual(annotationReducer(clearUndone, { type: 'reset' }), createHistory());
});

test('history is bounded, rejects excess/invalid marks, and replaces redo on a new edit', () => {
  let state = createHistory();
  for (let index = 0; index < LIMITS.annotations; index += 1) state = annotationReducer(state, { type: 'add', annotation: rectangle() });
  assert.equal(state.present.length, LIMITS.annotations);
  assert.equal(state.past.length, LIMITS.history);
  assert.strictEqual(annotationReducer(state, { type: 'add', annotation: rectangle() }), state);
  for (let index = 0; index < LIMITS.history; index += 1) state = annotationReducer(state, { type: 'undo' });
  assert.equal(state.future.length, LIMITS.history);
  assert.equal(state.past.length, 0);
  assert.strictEqual(annotationReducer(state, { type: 'undo' }), state);
  for (let index = 0; index < LIMITS.history; index += 1) state = annotationReducer(state, { type: 'redo' });
  assert.equal(state.present.length, LIMITS.annotations);
  state = annotationReducer(state, { type: 'undo' });
  state = annotationReducer(state, { type: 'add', annotation: rectangle() });
  assert.equal(state.future.length, 0);
  assert.strictEqual(annotationReducer(state, { type: 'redo' }), state);
  const empty = createHistory();
  for (const action of [{ type: 'clear' }, { type: 'undo' }, { type: 'redo' }, { type: 'add', annotation: { type: 'invalid' } }]) assert.strictEqual(annotationReducer(empty, action), empty);
});
