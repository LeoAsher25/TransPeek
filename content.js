// Content script: hiện icon dưới vùng bôi đen, bấm icon hoặc nhấn Shift 2 lần để mở popup dịch.
// UI nằm trong Shadow DOM nên không bị CSS của trang web ảnh hưởng.
(() => {
  'use strict';

  const MAX_CHARS = 5000;
  const DOUBLE_SHIFT_MS = 400;
  const ICON_SIZE = 28;
  const POPUP_WIDTH = 440;
  const MARGIN = 8;
  const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);

  let targetLang = 'vi';
  let current = null; // { text, rect } của vùng đang chọn (toạ độ theo document)
  let reqId = 0;
  let lastShiftAt = 0;
  let lastResultText = '';

  let host = null;
  let root = null;
  const ui = {};

  chrome.storage.sync.get({ targetLang: 'vi' }, (v) => {
    targetLang = v.targetLang || 'vi';
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.targetLang) {
      targetLang = changes.targetLang.newValue || 'vi';
      if (ui.target) ui.target.value = targetLang;
    }
  });

  // ---------- UI ----------

  // Dùng chung nguồn với icon trên thanh Extension: icon-svg.js do make_icons.py sinh ra.
  const ICON_SVG = QT_ICON_SVG;

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
    [hidden] { display: none !important; }
    .icon {
      position: absolute; width: ${ICON_SIZE}px; height: ${ICON_SIZE}px; padding: 0; border: none; border-radius: 6px;
      background: transparent; cursor: pointer; display: block; box-shadow: 0 2px 8px rgba(0,0,0,.3);
    }
    .icon:hover { filter: brightness(1.12); }
    .icon svg { width: 100%; height: 100%; display: block; }
    .popup {
      position: absolute; width: ${POPUP_WIDTH}px; max-width: calc(100vw - ${MARGIN * 2}px);
      background: #fff; color: #1f2328; border: 1px solid #d0d7de; border-radius: 12px; overflow: hidden;
      box-shadow: 0 8px 30px rgba(0,0,0,.22); font-size: 14px; line-height: 1.5;
    }
    .head { display: flex; align-items: center; gap: 6px; padding: 8px 10px; background: #f6f8fa; border-bottom: 1px solid #d0d7de; font-size: 12px; color: #57606a; }
    .head .spacer { flex: 1; }
    .head select {
      font-size: 12px; padding: 2px 20px 2px 6px; border: 1px solid #d0d7de; border-radius: 6px;
      background-color: #fff; color: inherit; max-width: 130px; appearance: none; -webkit-appearance: none; cursor: pointer;
      background-image: url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="6" viewBox="0 0 10 6"><path d="M1 1l4 4 4-4" fill="none" stroke="%2357606a" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');
      background-repeat: no-repeat; background-position: right 6px center;
    }
    .head select:hover { border-color: #8c959f; }
    .head .btn.speak { display: flex; align-items: center; justify-content: center; padding: 3px; }
    .head .btn.speak svg { width: 15px; height: 15px; }
    .btn { border: none; background: transparent; color: inherit; cursor: pointer; font-size: 12px; padding: 3px 6px; border-radius: 6px; }
    .btn:hover { background: rgba(127,127,127,.2); }
    .body { padding: 10px 12px 12px; max-height: 480px; overflow: auto; }
    .orig { color: #6e7781; font-size: 12px; margin-bottom: 8px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
    .status { color: #6e7781; }
    .status.error { color: #cf222e; }
    .result { font-size: 15px; white-space: pre-wrap; word-break: break-word; user-select: text; }
    .dict { margin-top: 10px; padding-top: 8px; border-top: 1px solid #d0d7de; font-size: 13px; user-select: text; }
    .dict .row { margin-bottom: 4px; }
    .dict .pos { font-weight: 600; color: #4f7cff; margin-right: 6px; }
    .block-title { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .02em; color: #8c959f; margin-bottom: 6px; }
    .word-pron { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; color: #6e7781; }
    .word-ipa { font-size: 13px; }
    .meaning-row { margin-bottom: 8px; }
    .meaning-top { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .meaning-pos { font-weight: 600; color: #4f7cff; text-transform: capitalize; font-size: 12px; }
    .meaning-ipa { color: #6e7781; font-size: 12px; }
    .meaning-example { color: #6e7781; font-size: 12px; margin: 2px 0 0 0; }
    .speak-btn { border: none; background: transparent; color: #6e7781; cursor: pointer; padding: 2px; display: inline-flex; }
    .speak-btn svg { width: 14px; height: 14px; }
    .speak-btn:hover { color: #4f7cff; }
    @media (prefers-color-scheme: dark) {
      .popup { background: #1c1f26; color: #e6e8eb; border-color: #3a3f4b; }
      .head { background: #252932; border-color: #3a3f4b; color: #a0a7b4; }
      .head select {
        background-color: #1c1f26; border-color: #3a3f4b;
        background-image: url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="6" viewBox="0 0 10 6"><path d="M1 1l4 4 4-4" fill="none" stroke="%238b93a1" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');
        background-repeat: no-repeat; background-position: right 6px center;
      }
      .head select:hover { border-color: #5a6170; }
      .orig, .status { color: #8b93a1; }
      .dict { border-color: #3a3f4b; }
      .dict .pos { color: #7f9dff; }
      .block-title { color: #6b7280; }
      .word-pron, .meaning-ipa, .meaning-example, .speak-btn { color: #8b93a1; }
      .meaning-pos { color: #7f9dff; }
      .speak-btn:hover { color: #7f9dff; }
    }
  `;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function ensureUI() {
    if (host) return;

    host = document.createElement('div');
    host.id = 'quick-translate-host';
    host.style.cssText =
      'all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647;';
    root = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = CSS;

    // Icon
    ui.icon = el('button', 'icon');
    ui.icon.type = 'button';
    ui.icon.title = 'Dịch (hoặc nhấn Shift 2 lần)';
    ui.icon.innerHTML = ICON_SVG; // chuỗi tĩnh, không chứa dữ liệu từ trang
    ui.icon.hidden = true;
    // Giữ nguyên vùng bôi đen khi bấm icon
    ui.icon.addEventListener('mousedown', (e) => e.preventDefault());
    ui.icon.addEventListener('click', () => showPopup());

    // Popup
    ui.popup = el('div', 'popup');
    ui.popup.hidden = true;

    const head = el('div', 'head');
    ui.src = el('span', 'src');
    const arrow = el('span', null, '→');
    ui.target = el('select');
    for (const [code, name] of QT_LANGS) {
      const opt = el('option', null, name);
      opt.value = code;
      ui.target.appendChild(opt);
    }
    ui.target.value = targetLang;
    ui.target.addEventListener('change', () => {
      targetLang = ui.target.value;
      chrome.storage.sync.set({ targetLang });
      runTranslate();
    });
    const spacer = el('span', 'spacer');
    ui.speak = el('button', 'btn speak');
    ui.speak.type = 'button';
    ui.speak.title = 'Đọc văn bản gốc';
    ui.speak.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
    ui.speak.addEventListener('click', speakOriginal);
    ui.copy = el('button', 'btn', 'Copy');
    ui.copy.type = 'button';
    ui.copy.addEventListener('click', copyResult);
    const close = el('button', 'btn', '✕');
    close.type = 'button';
    close.title = 'Đóng (Esc)';
    close.addEventListener('click', hideAll);
    head.append(ui.src, arrow, ui.target, spacer, ui.speak, ui.copy, close);

    const body = el('div', 'body');
    ui.orig = el('div', 'orig');
    ui.status = el('div', 'status');
    ui.result = el('div', 'result');
    ui.dict = el('div', 'dict');
    body.append(ui.orig, ui.status, ui.result, ui.dict);

    ui.popup.append(head, body);
    root.append(style, ui.icon, ui.popup);
    document.documentElement.appendChild(host);
  }

  // ---------- Vị trí ----------

  function clamp(v, min, max) {
    return Math.max(min, Math.min(v, max));
  }

  function placeIcon(rect) {
    const vw = window.innerWidth;
    const left = clamp(rect.right - ICON_SIZE / 2, window.scrollX + 4, window.scrollX + vw - ICON_SIZE - 4);
    let top = rect.bottom + 6;
    // Không đủ chỗ phía dưới -> đưa lên trên vùng chọn
    if (top - window.scrollY + ICON_SIZE > window.innerHeight && rect.top - window.scrollY > ICON_SIZE + 8) {
      top = rect.top - ICON_SIZE - 6;
    }
    ui.icon.style.left = `${left}px`;
    ui.icon.style.top = `${top}px`;
  }

  function placePopup(rect) {
    const vw = window.innerWidth;
    const width = Math.min(POPUP_WIDTH, vw - MARGIN * 2);
    const left = clamp(rect.left, window.scrollX + MARGIN, window.scrollX + vw - width - MARGIN);
    const height = ui.popup.offsetHeight;
    let top = rect.bottom + MARGIN;
    const spaceBelow = window.innerHeight - (rect.bottom - window.scrollY) - MARGIN;
    const spaceAbove = rect.top - window.scrollY - MARGIN;
    if (height > spaceBelow && spaceAbove > spaceBelow) {
      top = Math.max(window.scrollY + MARGIN, rect.top - height - MARGIN);
    }
    ui.popup.style.left = `${left}px`;
    ui.popup.style.top = `${top}px`;
  }

  // ---------- Đọc vùng chọn ----------

  const MIRROR_PROPS = [
    'boxSizing', 'width', 'height', 'overflowX', 'overflowY',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'fontFamily',
    'lineHeight', 'letterSpacing', 'textTransform', 'wordSpacing', 'tabSize', 'whiteSpace', 'wordWrap'
  ];

  // Ước lượng vị trí điểm cuối vùng chọn trong input/textarea bằng div ẩn mô phỏng y hệt
  // style của ô (position:fixed cùng toạ độ ô), vì input/textarea không có API lấy toạ độ con trỏ.
  function fieldSelectionEndRect(ae) {
    const cs = getComputedStyle(ae);
    const fieldRect = ae.getBoundingClientRect();

    const mirror = document.createElement('div');
    const style = mirror.style;
    style.position = 'fixed';
    style.visibility = 'hidden';
    style.overflow = 'visible';
    style.top = `${fieldRect.top}px`;
    style.left = `${fieldRect.left}px`;
    style.whiteSpace = ae.tagName === 'TEXTAREA' ? 'pre-wrap' : 'pre';
    for (const prop of MIRROR_PROPS) style[prop] = cs[prop];

    mirror.textContent = ae.value.slice(0, ae.selectionEnd);
    const marker = document.createElement('span');
    marker.textContent = '.';
    mirror.appendChild(marker);

    document.body.appendChild(mirror);
    const mRect = marker.getBoundingClientRect();
    document.body.removeChild(mirror);

    const left = clamp(mRect.left - ae.scrollLeft, fieldRect.left, fieldRect.right);
    const top = clamp(mRect.top - ae.scrollTop, fieldRect.top, fieldRect.bottom);
    const bottom = clamp(mRect.bottom - ae.scrollTop, fieldRect.top, fieldRect.bottom);
    return { left, right: left, top, bottom };
  }

  function readSelection() {
    const ae = document.activeElement;
    const isField =
      ae &&
      (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT') &&
      typeof ae.selectionStart === 'number' &&
      ae.selectionStart !== ae.selectionEnd;

    let text = '';
    let rect = null;

    if (isField) {
      if (ae.type === 'password') return null; // không bao giờ đụng vào password
      text = ae.value.slice(ae.selectionStart, ae.selectionEnd).trim();
      rect = fieldSelectionEndRect(ae);
    } else {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      text = sel.toString().trim();
      const range = sel.getRangeAt(0);
      const rects = range.getClientRects();
      rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    }

    if (!text || !rect) return null;
    return {
      text,
      rect: {
        left: rect.left + window.scrollX,
        right: rect.right + window.scrollX,
        top: rect.top + window.scrollY,
        bottom: rect.bottom + window.scrollY
      }
    };
  }

  // ---------- Hiện / ẩn ----------

  function showIcon(sel) {
    ensureUI();
    current = sel;
    ui.popup.hidden = true;
    ui.icon.hidden = false;
    placeIcon(sel.rect);
  }

  function showPopup() {
    if (!current) return;
    ensureUI();
    ui.icon.hidden = true;
    ui.popup.hidden = false;
    ui.orig.textContent = current.text;
    ui.target.value = targetLang;
    placePopup(current.rect);
    runTranslate();
  }

  function hideAll() {
    reqId++; // huỷ phản hồi đang chờ
    if (!host) return;
    ui.icon.hidden = true;
    ui.popup.hidden = true;
  }

  function isOurs(event) {
    return !!host && event.composedPath().includes(host);
  }

  // ---------- Dịch ----------

  function setStatus(message, isError) {
    ui.status.textContent = message || '';
    ui.status.className = isError ? 'status error' : 'status';
    ui.status.hidden = !message;
  }

  async function runTranslate() {
    const id = ++reqId;
    lastResultText = '';
    ui.result.textContent = '';
    ui.dict.textContent = '';
    ui.src.textContent = '';
    setStatus('Đang dịch…');
    placePopup(current.rect);

    let res;
    try {
      res = await chrome.runtime.sendMessage({
        type: 'translate',
        text: current.text.slice(0, MAX_CHARS),
        target: targetLang
      });
    } catch (e) {
      res = { error: 'Extension vừa được cập nhật hoặc tải lại. Hãy reload trang này.' };
    }
    if (id !== reqId) return; // đã có yêu cầu mới hơn

    if (!res || res.error) {
      setStatus((res && res.error) || 'Không nhận được phản hồi.', true);
      placePopup(current.rect);
      return;
    }

    setStatus(res.notice || '', !!res.notice);
    lastResultText = res.mode === 'word' ? (res.meanings || []).map((m) => m.vi).join('; ') : res.translated;
    ui.src.textContent = qtLangName(res.detected) || 'Tự nhận diện';
    ui.dict.dataset.lang = res.detected || '';
    qtRenderResult(res, current.text, ui.result, ui.dict);
    placePopup(current.rect);
  }

  async function copyResult() {
    if (!lastResultText) return;
    try {
      await navigator.clipboard.writeText(lastResultText);
      ui.copy.textContent = 'Đã copy';
    } catch (e) {
      ui.copy.textContent = 'Lỗi copy';
    }
    setTimeout(() => (ui.copy.textContent = 'Copy'), 1200);
  }

  function speakOriginal() {
    if (!current || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(current.text.slice(0, 500));
    if (ui.dict.dataset.lang) utter.lang = ui.dict.dataset.lang;
    window.speechSynthesis.speak(utter);
  }

  // ---------- Sự kiện ----------

  // Thả chuột sau khi bôi đen -> hiện icon
  document.addEventListener(
    'mouseup',
    (e) => {
      if (isOurs(e)) return;
      setTimeout(() => {
        const sel = readSelection();
        if (sel) showIcon(sel);
        else hideAll();
      }, 10);
    },
    true
  );

  // Bấm ra ngoài -> ẩn
  document.addEventListener(
    'mousedown',
    (e) => {
      if (!isOurs(e)) hideAll();
    },
    true
  );

  document.addEventListener(
    'keydown',
    (e) => {
      if (isOurs(e)) return;

      if (e.key === 'Escape') {
        hideAll();
        lastShiftAt = 0;
        return;
      }

      // Shift 2 lần liên tiếp (không có phím nào chen giữa) -> mở popup
      if (e.key === 'Shift') {
        if (e.repeat) return;
        const now = Date.now();
        if (now - lastShiftAt < DOUBLE_SHIFT_MS) {
          lastShiftAt = 0;
          const sel = readSelection() || current;
          if (sel) {
            current = sel;
            showPopup();
          }
        } else {
          lastShiftAt = now;
        }
        return;
      }

      lastShiftAt = 0;
      // Gõ phím thường -> ẩn icon cũ (icon mới sẽ hiện lại ở keyup nếu còn vùng chọn bằng bàn phím)
      if (!MODIFIER_KEYS.has(e.key) && ui.icon && !ui.icon.hidden) ui.icon.hidden = true;
    },
    true
  );

  // Chọn bằng bàn phím: Shift+mũi tên, Ctrl/Cmd+A
  document.addEventListener(
    'keyup',
    (e) => {
      if (isOurs(e)) return;
      const navKey = /^(Arrow|Home$|End$|Page)/.test(e.key) && e.shiftKey;
      const selectAll = (e.key === 'a' || e.key === 'A') && (e.ctrlKey || e.metaKey);
      if (!navKey && !selectAll) return;
      setTimeout(() => {
        const sel = readSelection();
        if (sel) showIcon(sel);
      }, 10);
    },
    true
  );
})();
