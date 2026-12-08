'use strict';

// Coordinates and styles are always expressed in source-image pixels, never CSS pixels.
// No DOM dependencies: the caller supplies the drawable and a 2D drawing context.
const LIMITS = Object.freeze({
  annotations: 200,
  history: 50,
  textLength: 2000,
  textLines: 40,
  minShapeSize: 3,
  minCropSize: 2,
  minLineWidth: 1,
  maxLineWidth: 24,
  minFontSize: 8,
  maxFontSize: 144,
});
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const pointIsValid = (point) => !!point && finite(point.x) && finite(point.y);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const validSize = (size) => !!size && Number.isSafeInteger(size.width) && Number.isSafeInteger(size.height) && size.width > 0 && size.height > 0;
const validColor = (color) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
const inRange = (value, min, max) => finite(value) && value >= min && value <= max;

function imagePoint(client, bounds, size) {
  if (!pointIsValid(client) || !validSize(size) || !bounds || !finite(bounds.left) || !finite(bounds.top)
    || !finite(bounds.width) || !finite(bounds.height) || bounds.width <= 0 || bounds.height <= 0) return null;
  return {
    x: clamp(Math.round((client.x - bounds.left) * size.width / bounds.width), 0, size.width),
    y: clamp(Math.round((client.y - bounds.top) * size.height / bounds.height), 0, size.height),
  };
}

function selectionRect(start, end) {
  if (!pointIsValid(start) || !pointIsValid(end)) return null;
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
}

function isValidSelection(area) {
  return !!area && finite(area.x) && finite(area.y) && finite(area.width) && finite(area.height)
    && area.width >= LIMITS.minCropSize && area.height >= LIMITS.minCropSize;
}

function normalizeText(text) {
  return typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : '';
}

function textError(text) {
  if (typeof text !== 'string') return '请输入文字后，再点击画面放置';
  if (text.length > LIMITS.textLength) return `文字最多 ${LIMITS.textLength} 个字符`;
  const normalized = normalizeText(text);
  if (!normalized.trim()) return '请输入非空文字后，再点击画面放置';
  if (normalized.split('\n').length > LIMITS.textLines) return `文字最多 ${LIMITS.textLines} 行`;
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized)) return '文字包含不支持的控制字符';
  return '';
}

function isValidAnnotation(annotation) {
  if (!annotation || !validColor(annotation.color)) return false;
  if (annotation.type === 'text') {
    return pointIsValid(annotation) && !textError(annotation.text)
      && inRange(annotation.fontSize, LIMITS.minFontSize, LIMITS.maxFontSize);
  }
  if (!inRange(annotation.lineWidth, LIMITS.minLineWidth, LIMITS.maxLineWidth)) return false;
  if (annotation.type === 'arrow') {
    return finite(annotation.x1) && finite(annotation.y1) && finite(annotation.x2) && finite(annotation.y2)
      && Math.hypot(annotation.x2 - annotation.x1, annotation.y2 - annotation.y1) >= LIMITS.minShapeSize;
  }
  return (annotation.type === 'rectangle' || annotation.type === 'ellipse') && pointIsValid(annotation)
    && finite(annotation.width) && finite(annotation.height)
    && annotation.width >= LIMITS.minShapeSize && annotation.height >= LIMITS.minShapeSize;
}

function createAnnotation(type, start, end, style = {}, text = '') {
  if (!pointIsValid(start) || !style) return null;
  let annotation;
  if (type === 'text') {
    if (textError(text)) return null;
    annotation = { type, x: start.x, y: start.y, color: style.color, fontSize: style.fontSize, text: normalizeText(text) };
  } else {
    if (!pointIsValid(end)) return null;
    const stroke = { color: style.color, lineWidth: style.lineWidth };
    annotation = type === 'arrow'
      ? { type, x1: start.x, y1: start.y, x2: end.x, y2: end.y, ...stroke }
      : { type, ...selectionRect(start, end), ...stroke };
  }
  return isValidAnnotation(annotation) ? Object.freeze(annotation) : null;
}

function drawAnnotation(context, annotation) {
  if (!isValidAnnotation(annotation)) return false;
  const a = annotation;
  context.save();
  try {
    context.strokeStyle = a.color;
    context.fillStyle = a.color;
    context.lineWidth = a.lineWidth || 1;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.setLineDash([]);
    if (a.type === 'rectangle') {
      context.strokeRect(a.x, a.y, a.width, a.height);
    } else if (a.type === 'ellipse') {
      context.beginPath();
      context.ellipse(a.x + a.width / 2, a.y + a.height / 2, a.width / 2, a.height / 2, 0, 0, Math.PI * 2);
      context.stroke();
    } else if (a.type === 'arrow') {
      const angle = Math.atan2(a.y2 - a.y1, a.x2 - a.x1);
      const length = Math.hypot(a.x2 - a.x1, a.y2 - a.y1);
      const head = Math.min(length * 0.45, Math.max(10, a.lineWidth * 4));
      context.beginPath();
      context.moveTo(a.x1, a.y1);
      context.lineTo(a.x2, a.y2);
      context.moveTo(a.x2 - head * Math.cos(angle - Math.PI / 6), a.y2 - head * Math.sin(angle - Math.PI / 6));
      context.lineTo(a.x2, a.y2);
      context.lineTo(a.x2 - head * Math.cos(angle + Math.PI / 6), a.y2 - head * Math.sin(angle + Math.PI / 6));
      context.stroke();
    } else {
      context.font = `${a.fontSize}px sans-serif`;
      context.textAlign = 'left';
      context.textBaseline = 'top';
      context.direction = 'ltr';
      normalizeText(a.text).split('\n').forEach((line, index) => {
        // Tabs have a deterministic width; explicit empty lines still consume a line.
        if (line) context.fillText(line.replace(/\t/g, '    '), a.x, a.y + index * a.fontSize * 1.25);
      });
    }
  } finally {
    context.restore();
  }
  return true;
}

function outputArea(size, area = null) {
  if (!validSize(size)) throw new TypeError('截图尺寸无效');
  if (area === null) return { x: 0, y: 0, width: size.width, height: size.height };
  if (!area || !finite(area.x) || !finite(area.y) || !finite(area.width) || !finite(area.height) || area.width <= 0 || area.height <= 0) {
    throw new TypeError('裁剪区域无效');
  }
  const x = clamp(Math.round(area.x), 0, size.width);
  const y = clamp(Math.round(area.y), 0, size.height);
  const right = clamp(Math.round(area.x + area.width), 0, size.width);
  const bottom = clamp(Math.round(area.y + area.height), 0, size.height);
  if (right <= x || bottom <= y) throw new RangeError('裁剪区域不在截图内');
  return { x, y, width: right - x, height: bottom - y };
}

// Used by preview, clipboard, PNG export, and destructive crop alike.
// Selection decorations and uncommitted drafts deliberately are not inputs here.
function renderScene(context, capture, annotations = [], area = null) {
  if (!capture?.drawable) throw new TypeError('截图内容不可用');
  if (!Array.isArray(annotations) || annotations.length > LIMITS.annotations) throw new RangeError('标记数量无效');
  const region = outputArea(capture, area);
  context.save();
  try {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
    context.clearRect(0, 0, region.width, region.height);
    context.beginPath();
    context.rect(0, 0, region.width, region.height);
    context.clip();
    context.translate(-region.x, -region.y);
    context.drawImage(capture.drawable, 0, 0, capture.width, capture.height);
    annotations.forEach((annotation) => drawAnnotation(context, annotation));
  } finally {
    context.restore();
  }
  return region;
}

function createHistory() {
  return { past: [], present: [], future: [] };
}

// Only vector snapshots are retained: cropped canvases never enter undo history.
function annotationReducer(state, action) {
  switch (action.type) {
    case 'reset': return createHistory();
    case 'undo':
      if (!state.past.length) return state;
      return { past: state.past.slice(0, -1), present: state.past[state.past.length - 1], future: [state.present, ...state.future].slice(0, LIMITS.history) };
    case 'redo':
      if (!state.future.length) return state;
      return { past: [...state.past, state.present].slice(-LIMITS.history), present: state.future[0], future: state.future.slice(1) };
    case 'add':
    case 'clear': {
      if (action.type === 'clear' && !state.present.length) return state;
      if (action.type === 'add' && (state.present.length >= LIMITS.annotations || !isValidAnnotation(action.annotation))) return state;
      const present = action.type === 'clear' ? [] : [...state.present, Object.freeze({ ...action.annotation })];
      return { past: [...state.past, state.present].slice(-LIMITS.history), present, future: [] };
    }
    default: return state;
  }
}

module.exports = {
  LIMITS, imagePoint, selectionRect, isValidSelection, normalizeText, textError,
  isValidAnnotation, createAnnotation, drawAnnotation, outputArea, renderScene,
  createHistory, annotationReducer,
};
