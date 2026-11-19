import { translate } from '../src/i18n.cjs';

(() => {
  let locale = 'zh-CN';
  const t = source => translate(locale, source);
  const canvas = document.getElementById('screen');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const zoom = document.getElementById('zoom').getContext('2d');
  const lens = document.getElementById('lens');
  const hexLabel = document.getElementById('hex');
  const swatch = document.getElementById('swatch');
  const selection = document.getElementById('region-selection');
  const sizeLabel = document.getElementById('region-size');
  const instruction = document.getElementById('instruction');
  const hint = document.getElementById('hint');
  const errorLabel = document.getElementById('error');
  const regionHint = '桌面快照 · 每次仅选择一个显示器';
  const recordingHint = '固定录屏区域 · 每次仅选择一个显示器';
  let mode = 'color', drag = null;
  const isRectangleMode = () => mode === 'region' || mode === 'recording-region';
  let ready = false, finishing = false, cancelled = false;
  const cancel = () => {
    if (cancelled || (finishing && !isRectangleMode())) return;
    cancelled = true;
    finishing = true;
    endDrag();
    void window.screenPicker.cancel().catch(() => {});
  };
  function normalized(event, maximum = 1 - Number.EPSILON) {
    const rect = canvas.getBoundingClientRect();
    return {
      u: Math.max(0, Math.min(maximum, (event.clientX - rect.left) / rect.width)),
      v: Math.max(0, Math.min(maximum, (event.clientY - rect.top) / rect.height))
    };
  }
  function regionRect(start, end) {
    return {
      x1: Math.min(start.u, end.u), y1: Math.min(start.v, end.v),
      x2: Math.max(start.u, end.u), y2: Math.max(start.v, end.v)
    };
  }
  function regionSize(rect) {
    return {
      width: Math.round(rect.x2 * canvas.width) - Math.round(rect.x1 * canvas.width),
      height: Math.round(rect.y2 * canvas.height) - Math.round(rect.y1 * canvas.height)
    };
  }
  function showError(message = '') {
    errorLabel.textContent = t(message);
    errorLabel.hidden = !message;
  }
  function drawRegion(rect) {
    // Separate DOM overlays keep the captured source pixels untouched.
    const bounds = canvas.getBoundingClientRect();
    const left = bounds.left + rect.x1 * bounds.width;
    const top = bounds.top + rect.y1 * bounds.height;
    selection.style.left = `${left}px`;
    selection.style.top = `${top}px`;
    selection.style.width = `${(rect.x2 - rect.x1) * bounds.width}px`;
    selection.style.height = `${(rect.y2 - rect.y1) * bounds.height}px`;
    selection.hidden = false;
    const size = regionSize(rect);
    sizeLabel.textContent = `${Math.round(size.width)} × ${Math.round(size.height)} px`;
    sizeLabel.hidden = false;
    sizeLabel.style.left = `${Math.max(0, Math.min(left, innerWidth - sizeLabel.offsetWidth))}px`;
    const labelTop = top >= sizeLabel.offsetHeight + 8 ? top - sizeLabel.offsetHeight - 8 : top + 8;
    sizeLabel.style.top = `${Math.max(0, Math.min(labelTop, innerHeight - sizeLabel.offsetHeight))}px`;
  }
  function endDrag(hideSelection = true) {
    const active = drag;
    // Clear first: releasing capture may dispatch lostpointercapture.
    drag = null;
    if (active && canvas.hasPointerCapture(active.pointerId)) {
      canvas.releasePointerCapture(active.pointerId);
    }
    if (hideSelection) {
      selection.hidden = true;
      sizeLabel.hidden = true;
    }
  }
  async function submitRegion(rect) {
    finishing = true;
    const recording = mode === 'recording-region';
    hint.textContent = t(recording ? '正在确认录屏区域…' : '正在复制选区…');
    try {
      await window.screenPicker.selectRegion(rect);
      // The main process returns the recording region or copies the screenshot, then closes the overlays.
    } catch (error) {
      if (cancelled) return;
      finishing = false;
      hint.textContent = t(recording ? recordingHint : regionHint);
      if (recording) {
        showError('录屏区域未能确认。请重新拖拽重试，或按 Esc 取消。');
        return;
      }
      const message = String(error?.message || error || '');
      showError(/clipboard|剪贴板|busy|occupied/i.test(message)
        ? '无法写入剪贴板，可能被其他程序占用。请稍后重新拖拽重试。'
        : '截图未能复制。请重新拖拽重试，或按 Esc 取消。');
    }
  }
  document.addEventListener('pointermove', event => {
    if (!ready || finishing) return;
    if (isRectangleMode()) {
      if (!drag || event.pointerId !== drag.pointerId || !event.isPrimary) return;
      if (!(event.buttons & 1)) { endDrag(); return; }
      event.preventDefault();
      drawRegion(regionRect(drag.start, normalized(event, 1)));
      return;
    }
    const { u, v } = normalized(event);
    const x = Math.floor(u * canvas.width), y = Math.floor(v * canvas.height);
    const [r, g, b] = context.getImageData(x, y, 1, 1).data;
    const hex = `#${[r, g, b].map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    hexLabel.textContent = hex;
    swatch.style.backgroundColor = hex;
    zoom.imageSmoothingEnabled = false;
    zoom.fillStyle = '#555';
    zoom.fillRect(0, 0, 143, 143);
    // Keep the center square on the exact pixel, including at screen edges.
    const sx = Math.max(0, x - 6), sy = Math.max(0, y - 6);
    const width = Math.min(canvas.width - sx, x + 7 - sx);
    const height = Math.min(canvas.height - sy, y + 7 - sy);
    zoom.drawImage(canvas, sx, sy, width, height, (sx - x + 6) * 11, (sy - y + 6) * 11, width * 11, height * 11);
    lens.hidden = false;
    lens.style.left = `${Math.max(0, event.clientX + 185 < innerWidth ? event.clientX + 22 : event.clientX - 185)}px`;
    lens.style.top = `${Math.max(0, event.clientY + 218 < innerHeight ? event.clientY + 22 : event.clientY - 218)}px`;
  });
  document.addEventListener('pointerdown', event => {
    if (event.button === 2) { event.preventDefault(); cancel(); return; }
    if (event.button !== 0 || !event.isPrimary || !ready || finishing) return;
    if (isRectangleMode()) {
      if (drag) return;
      event.preventDefault();
      showError();
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch (_) {
        showError('无法开始选区，请重新拖拽。');
        return;
      }
      drag = { pointerId: event.pointerId, start: normalized(event, 1) };
      drawRegion(regionRect(drag.start, drag.start));
      return;
    }
    finishing = true;
    void window.screenPicker.select(normalized(event)).catch(() => {
      finishing = false;
      cancel();
    });
  });
  document.addEventListener('pointerup', event => {
    if (!isRectangleMode() || !drag || finishing || event.button !== 0 ||
        !event.isPrimary || event.pointerId !== drag.pointerId) return;
    event.preventDefault();
    const rect = regionRect(drag.start, normalized(event, 1));
    const size = regionSize(rect);
    endDrag(false);
    // Use native pixels; tolerate only normalization's floating-point error.
    const tolerance = Number.EPSILON * Math.max(canvas.width, canvas.height) * 4;
    if (size.width + tolerance < 2 || size.height + tolerance < 2) {
      endDrag();
      showError('选区太小，请重新拖拽（至少 2 × 2 像素）。');
      return;
    }
    drawRegion(rect);
    void submitRegion(rect);
  });
  const cancelDrag = event => {
    if (drag && event.pointerId === drag.pointerId) endDrag();
  };
  document.addEventListener('pointercancel', cancelDrag);
  canvas.addEventListener('lostpointercapture', cancelDrag);
  document.addEventListener('contextmenu', event => { event.preventDefault(); cancel(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') cancel(); });
  void (async () => {
    try {
      const frame = await window.screenPicker.frame();
      mode = ['region', 'recording-region'].includes(frame.mode) ? frame.mode : 'color';
      locale = frame.locale === 'en' ? 'en' : 'zh-CN';
      document.documentElement.lang = locale;
      document.title = t('DevDesk 屏幕取色');
      canvas.setAttribute('aria-label', t('桌面取色画面'));
      instruction.textContent = t('点击取色 · Esc / 右键取消');
      hint.textContent = t('桌面快照 · 支持应用外与多显示器');
      document.body.dataset.mode = mode;
      if (isRectangleMode()) {
        const recording = mode === 'recording-region';
        document.title = t(recording ? 'DevDesk 录屏选区' : 'DevDesk 截图选区');
        canvas.setAttribute('aria-label', t(recording ? '桌面录屏选区画面' : '桌面截图画面'));
        lens.hidden = true;
        instruction.textContent = t(recording
          ? '拖拽选择录屏区域，松开确认 · Esc / 右键取消'
          : '拖拽选区，松开自动复制 · Esc / 右键取消');
        hint.textContent = t(recording ? recordingHint : regionHint);
      }
      const image = new Image();
      image.src = frame.dataUrl;
      await image.decode();
      canvas.width = frame.width;
      canvas.height = frame.height;
      context.drawImage(image, 0, 0, frame.width, frame.height);
      ready = true;
      document.body.dataset.ready = 'true';
      await window.screenPicker.ready();
    } catch (_) { void window.screenPicker.failed().catch(() => {}); }
  })();
})();
