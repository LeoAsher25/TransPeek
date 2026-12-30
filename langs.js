// Danh sách ngôn ngữ dùng chung cho content script và popup toolbar.
const QT_LANGS = [
  ['vi', 'Tiếng Việt'],
  ['en', 'English'],
  ['ja', '日本語'],
  ['ko', '한국어'],
  ['zh-CN', '中文 (简体)'],
  ['zh-TW', '中文 (繁體)'],
  ['fr', 'Français'],
  ['de', 'Deutsch'],
  ['es', 'Español'],
  ['pt', 'Português'],
  ['ru', 'Русский'],
  ['it', 'Italiano'],
  ['th', 'ไทย'],
  ['id', 'Bahasa Indonesia'],
  ['hi', 'हिन्दी'],
  ['ar', 'العربية'],
  ['tr', 'Türkçe'],
  ['nl', 'Nederlands'],
  ['pl', 'Polski'],
  ['uk', 'Українська']
];

function qtLangName(code) {
  if (!code) return '';
  const hit = QT_LANGS.find((l) => l[0].toLowerCase() === String(code).toLowerCase());
  return hit ? hit[1] : String(code).toUpperCase();
}

const QT_SPEAK_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg>';

function qtSpeak(text, lang) {
  if (!text || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  if (lang) utter.lang = lang;
  window.speechSynthesis.speak(utter);
}

function qtSpeakBtn(text, lang) {
  const btn = el('button', 'speak-btn');
  btn.type = 'button';
  btn.title = 'Phát âm';
  btn.innerHTML = QT_SPEAK_SVG;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    qtSpeak(text, lang);
  });
  return btn;
}

// Dựng UI kết quả dịch, dùng chung cho content script (Shadow DOM) và popup toolbar.
// res: kết quả trả về từ background.js/translate():
//  - mode "sentence": { translated, alternatives: [string], detected }
//  - mode "word":      { meanings: [{ipa, partOfSpeech, vi, example}], phrases: [{phrase, meaning}], detected }
// resultEl: khối hiển thị chính. dictEl: khối phụ (nghĩa khác / cụm từ phổ biến).
function qtRenderResult(res, sourceText, resultEl, dictEl) {
  resultEl.textContent = '';
  dictEl.textContent = '';
  dictEl.hidden = true;

  if (res.mode === 'word') {
    const meanings = res.meanings || [];
    const distinctIpas = new Set(meanings.map((m) => m.ipa).filter(Boolean));
    const sharedIpa = distinctIpas.size === 1 ? [...distinctIpas][0] : '';

    // Web Speech API chỉ đọc được text, không đọc theo IPA -> dù IPA khác nhau giữa
    // các nghĩa, trình duyệt vẫn phát âm y hệt. Vì vậy chỉ đặt đúng 1 nút loa đọc từ
    // gốc ở đầu, không gắn loa riêng cho từng nghĩa (sẽ gây hiểu lầm là đọc đúng IPA đó).
    const head = el('div', 'word-pron');
    if (sharedIpa) head.appendChild(el('span', 'word-ipa', sharedIpa));
    head.appendChild(qtSpeakBtn(sourceText, res.detected));
    resultEl.appendChild(head);

    meanings.forEach((m, i) => {
      const row = el('div', 'meaning-row');
      const top = el('div', 'meaning-top');
      if (m.partOfSpeech) top.appendChild(el('span', 'meaning-pos', m.partOfSpeech));
      top.appendChild(document.createTextNode(`${i + 1}. ${m.vi}`));
      if (distinctIpas.size > 1 && m.ipa) {
        top.appendChild(el('span', 'meaning-ipa', m.ipa));
      }
      row.appendChild(top);
      if (m.example) row.appendChild(el('div', 'meaning-example', `“${m.example}”`));
      resultEl.appendChild(row);
    });

    if ((res.phrases || []).length) {
      dictEl.appendChild(el('div', 'block-title', 'Cụm từ phổ biến'));
      for (const p of res.phrases) {
        const row = el('div', 'row');
        row.append(el('span', 'pos', p.phrase), document.createTextNode(` — ${p.meaning}`));
        dictEl.appendChild(row);
      }
      dictEl.hidden = false;
    }
    return;
  }

  resultEl.textContent = res.translated;
  if ((res.alternatives || []).length) {
    dictEl.appendChild(el('div', 'block-title', 'Nghĩa khác'));
    res.alternatives.forEach((a, i) => {
      dictEl.appendChild(el('div', 'row', `${i + 1}. ${a}`));
    });
    dictEl.hidden = false;
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
