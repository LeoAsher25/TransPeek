// Popup khi bấm icon trên thanh Extension: tự điền chữ đang bôi đen trên tab hiện tại,
// hoặc cho nhập tay rồi dịch.
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const input = $('input');
  const target = $('target');
  const srcLabel = $('src');
  const statusEl = $('status');
  const resultEl = $('result');
  const dictEl = $('dict');
  const copyBtn = $('copy');
  const apiKeyBar = $('apiKeyBar');
  const apiKeyInput = $('apiKey');
  const saveApiKeyBtn = $('saveApiKey');
  const toggleApiKeyBtn = $('toggleApiKey');

  let targetLang = 'vi';
  let reqId = 0;
  let timer = null;
  let lastResult = '';
  let lastInputText = '';
  let hasApiKey = false;

  for (const [code, name] of QT_LANGS) {
    const opt = document.createElement('option');
    opt.value = code;
    opt.textContent = name;
    target.appendChild(opt);
  }

  function setStatus(message, isError) {
    statusEl.textContent = message || '';
    statusEl.className = isError ? 'status error' : 'status';
    statusEl.hidden = !message;
  }

  async function run() {
    const text = input.value.trim();
    const id = ++reqId;
    lastResult = '';
    lastInputText = text;
    if (!text) {
      resultEl.textContent = '';
      dictEl.textContent = '';
      dictEl.hidden = true;
      setStatus('');
      return;
    }
    setStatus('Đang dịch…');

    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'translate', text, target: targetLang });
    } catch (e) {
      res = { error: String((e && e.message) || e) };
    }
    if (id !== reqId) return;

    if (!res || res.error) {
      resultEl.textContent = '';
      dictEl.textContent = '';
      dictEl.hidden = true;
      setStatus((res && res.error) || 'Không nhận được phản hồi.', true);
      return;
    }

    setStatus(res.notice || '', !!res.notice);
    lastResult = res.mode === 'word' ? (res.meanings || []).map((m) => m.vi).join('; ') : res.translated;
    srcLabel.textContent = qtLangName(res.detected) || 'Tự nhận diện';
    qtRenderResult(res, lastInputText, resultEl, dictEl);
  }

  async function getPageSelection() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || tab.id == null) return '';
      const [out] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          const a = document.activeElement;
          if (
            a &&
            (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && a.type !== 'password')) &&
            typeof a.selectionStart === 'number' &&
            a.selectionStart !== a.selectionEnd
          ) {
            return a.value.slice(a.selectionStart, a.selectionEnd);
          }
          return String(window.getSelection());
        }
      });
      return ((out && out.result) || '').trim();
    } catch (e) {
      return ''; // trang chrome://, Web Store, PDF viewer… không cho chèn script
    }
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(run, 500);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      clearTimeout(timer);
      run();
    }
  });
  target.addEventListener('change', () => {
    targetLang = target.value;
    chrome.storage.sync.set({ targetLang });
    run();
  });
  copyBtn.addEventListener('click', async () => {
    if (!lastResult) return;
    try {
      await navigator.clipboard.writeText(lastResult);
      copyBtn.textContent = 'Đã copy';
    } catch (e) {
      copyBtn.textContent = 'Lỗi copy';
    }
    setTimeout(() => (copyBtn.textContent = 'Copy'), 1200);
  });

  toggleApiKeyBtn.addEventListener('click', () => {
    apiKeyBar.hidden = !apiKeyBar.hidden;
    if (!apiKeyBar.hidden) apiKeyInput.focus();
  });
  saveApiKeyBtn.addEventListener('click', async () => {
    const key = apiKeyInput.value.trim();
    await chrome.storage.sync.set({ groqApiKey: key });
    hasApiKey = !!key;
    apiKeyInput.value = '';
    apiKeyInput.placeholder = hasApiKey ? 'Đã lưu key (ẩn)' : 'Dán Groq API key (gsk_...) — console.groq.com';
    apiKeyBar.hidden = true;
    if (input.value.trim()) run();
  });

  (async () => {
    const stored = await chrome.storage.sync.get({ targetLang: 'vi', groqApiKey: '' });
    targetLang = stored.targetLang || 'vi';
    target.value = targetLang;
    hasApiKey = !!stored.groqApiKey;
    if (!hasApiKey) {
      apiKeyBar.hidden = false;
      setStatus('Cần Groq API key (free, console.groq.com) để dịch.');
    }

    const selected = await getPageSelection();
    if (selected) {
      input.value = selected.slice(0, 5000);
      if (hasApiKey) run();
    }
    input.focus();
  })();
})();
