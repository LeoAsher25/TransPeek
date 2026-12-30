// Service worker: gọi Groq (OpenAI-compatible chat completions) thay cho content script
// để tránh vướng CORS/CSP của trang web. API key do người dùng tự tạo (free, console.groq.com),
// lưu trong chrome.storage.sync.

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "openai/gpt-oss-20b";
const FREE_DICT_ENDPOINT = "https://api.dictionaryapi.dev/api/v2/entries/en/";
const MAX_CHARS = 5000;
const MAX_WORD_LEN = 40;

// Dự phòng khi không gọi được Groq (vd: VPN chặn api.groq.com gây lỗi 503,
// hoặc lỗi mạng). Chỉ áp dụng cho mode "word" vì Free Dictionary API chỉ tra
// được từ tiếng Anh và không dịch sang ngôn ngữ đích.
async function fetchFreeDictFallback(word) {
  try {
    const res = await fetch(
      FREE_DICT_ENDPOINT + encodeURIComponent(word.trim().toLowerCase()),
    );
    if (!res.ok) return null;
    const data = await res.json();
    const entry = Array.isArray(data) ? data[0] : null;
    if (!entry) return null;

    const ipa =
      entry.phonetic ||
      (entry.phonetics || []).map((p) => p.text).find(Boolean) ||
      "";
    const meanings = [];
    for (const m of entry.meanings || []) {
      for (const d of m.definitions || []) {
        if (meanings.length >= 5) break;
        meanings.push({
          ipa,
          partOfSpeech: m.partOfSpeech || "",
          vi: d.definition || "",
          example: d.example || "",
        });
      }
      if (meanings.length >= 5) break;
    }
    if (!meanings.length) return null;
    return { meanings, phrases: [], detected: "en" };
  } catch (e) {
    return null;
  }
}

function groqFailureNotice(isNetworkBlocked, hasFallback) {
  const base = isNetworkBlocked
    ? "Không gọi được AI (mạng đang chặn AI)."
    : "AI đang lỗi tạm thời.";
  const tail = hasFallback
    ? " Đang hiển thị kết quả dự phòng từ Free Dictionary API."
    : "";
  const tip = isNetworkBlocked ? " Hãy thử đổi mạng/VPN khác rồi thử lại." : "";
  return base + tail + tip;
}

function isSingleWord(text) {
  const t = text.trim();
  return t.length > 0 && t.length <= MAX_WORD_LEN && !/\s/.test(t);
}

const SENTENCE_PROMPT = `Bạn là công cụ dịch. Luôn trả về đúng 1 object JSON, không thêm chữ nào khác, theo schema:
{"translated": string, "alternatives": [string], "detected": string}

Quy tắc:
- "translated": bản dịch sát nghĩa nhất và phổ biến nhất trong giao tiếp hàng ngày, không dịch word-by-word máy móc.
- "alternatives": nếu câu/cụm gốc có thể hiểu theo nhiều nghĩa khác nhau thật sự (đa nghĩa, mơ hồ), liệt kê các bản dịch đầy đủ khác ứng với từng cách hiểu đó. Nếu chỉ có 1 nghĩa hợp lý thì để [].
- "detected": mã ngôn ngữ nguồn, ví dụ "en".
- Không giải thích, không markdown, không code block, chỉ JSON thuần.`;

const WORD_PROMPT = `Bạn là từ điển dịch. Luôn trả về đúng 1 object JSON, không thêm chữ nào khác, theo schema:
{"meanings": [{"ipa": string, "partOfSpeech": string, "vi": string, "example": string}], "phrases": [{"phrase": string, "meaning": string}], "detected": string}

Quy tắc:
- "meanings": tối đa 5 nghĩa phổ biến nhất của từ, sắp xếp theo độ phổ biến giảm dần.
  - "ipa": phiên âm quốc tế dạng /…/ của từ ứng với nghĩa đó; để chuỗi rỗng "" nếu không áp dụng hoặc không đổi so với cách đọc thông thường của từ.
  - "partOfSpeech": từ loại viết tắt (n., v., adj., adv.…), để rỗng nếu không rõ.
  - "vi": nghĩa dịch sang ngôn ngữ đích.
  - "example": một câu ví dụ ngắn bằng ngôn ngữ gốc của từ, minh hoạ đúng nghĩa đó.
- "phrases": tối đa 5 cụm từ/collocation phổ biến đi kèm từ này (vd phrasal verb, thành ngữ). Để [] nếu không có cụm nào đáng kể.
- "detected": mã ngôn ngữ nguồn, ví dụ "en".
- Không giải thích, không markdown, không code block, chỉ JSON thuần.`;

// Gọi Groq. Lỗi mạng/403/503 được đánh dấu retryable để translate() biết có nên
// dùng kết quả Free Dictionary (gọi song song) làm fallback hay không.
async function callGroq(body, targetName, mode, systemPrompt, apiKey) {
  let res;
  try {
    res = await fetch(GROQ_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `Ngôn ngữ đích: ${targetName}\nVăn bản:\n${body}`,
          },
        ],
      }),
    });
  } catch (e) {
    const err = new Error(groqFailureNotice(true, false));
    err.retryable = true;
    throw err;
  }

  if (!res.ok) {
    if (res.status === 401)
      throw new Error(
        "Groq API key không hợp lệ. Kiểm tra lại trong popup TransPeek.",
      );
    if (res.status === 429)
      throw new Error(
        "Groq đã hết quota free trong khoảng thời gian này. Thử lại sau.",
      );
    if (res.status === 503 || res.status === 403) {
      const err = new Error(groqFailureNotice(true, false));
      err.retryable = true;
      throw err;
    }
    throw new Error(`Dịch lỗi (HTTP ${res.status})`);
  }

  const data = await res.json();
  let parsed;
  try {
    parsed = JSON.parse(data.choices[0].message.content);
  } catch (e) {
    throw new Error("Groq trả về dữ liệu không đúng định dạng.");
  }

  if (mode === "word") {
    const meanings = (Array.isArray(parsed.meanings) ? parsed.meanings : [])
      .filter((m) => m && m.vi)
      .slice(0, 5)
      .map((m) => ({
        ipa: String(m.ipa || ""),
        partOfSpeech: String(m.partOfSpeech || ""),
        vi: String(m.vi || ""),
        example: String(m.example || ""),
      }));
    const phrases = (Array.isArray(parsed.phrases) ? parsed.phrases : [])
      .filter((p) => p && p.phrase && p.meaning)
      .slice(0, 5);
    return { mode, meanings, phrases, detected: parsed.detected || "" };
  }

  const translated = String(parsed.translated || "");
  const alternatives = (
    Array.isArray(parsed.alternatives) ? parsed.alternatives : []
  ).filter((a) => typeof a === "string" && a.trim());
  return { mode, translated, alternatives, detected: parsed.detected || "" };
}

async function translate(text, target, apiKey) {
  if (!apiKey)
    throw new Error(
      "Chưa có Groq API key. Mở popup TransPeek để nhập key (console.groq.com).",
    );

  const body = String(text).slice(0, MAX_CHARS);
  const targetName = target || "vi";
  const mode = isSingleWord(body) ? "word" : "sentence";
  const systemPrompt = mode === "word" ? WORD_PROMPT : SENTENCE_PROMPT;

  // Chạy song song Groq + Free Dictionary (chỉ mode "word") để nếu Groq lỗi
  // thì fallback đã sẵn sàng ngay, không phải đợi thêm 1 round-trip nữa.
  const dictPromise =
    mode === "word" ? fetchFreeDictFallback(body) : Promise.resolve(null);
  const [groqResult, dictResult] = await Promise.allSettled([
    callGroq(body, targetName, mode, systemPrompt, apiKey),
    dictPromise,
  ]);

  if (groqResult.status === "fulfilled") return groqResult.value;

  const groqErr = groqResult.reason;
  const fallback = dictResult.status === "fulfilled" ? dictResult.value : null;
  if (groqErr && groqErr.retryable && fallback) {
    return { ...fallback, mode, notice: groqFailureNotice(true, true) };
  }
  throw groqErr;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "translate") return false;
  chrome.storage.sync.get({ groqApiKey: "" }, ({ groqApiKey }) => {
    translate(msg.text, msg.target, groqApiKey)
      .then(sendResponse)
      .catch((err) =>
        sendResponse({ error: String((err && err.message) || err) }),
      );
  });
  return true; // giữ kênh mở cho phản hồi bất đồng bộ
});
