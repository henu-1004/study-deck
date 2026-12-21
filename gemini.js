// Study Deck — Gemini REST client (BYOK, SSE streaming, x-goog-api-key header)
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export const MODELS = [
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite' }
];

function modelUrl(model, action) {
  return API_BASE + '/models/' + encodeURIComponent(model) + ':' + action;
}

// Cheapest possible call: 1 output token "ping" checks key + model availability together.
export async function testConnection(apiKey, model) {
  const res = await fetch(modelUrl(model, 'generateContent'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
      generationConfig: { maxOutputTokens: 1, temperature: 0 }
    })
  });
  if (!res.ok) {
    let detail = '';
    try {
      const data = await res.json();
      if (data && data.error && data.error.message) detail = data.error.message;
    } catch (e) { /* ignore */ }
    const err = new Error(detail || ('HTTP ' + res.status));
    err.status = res.status;
    throw err;
  }
  return true;
}

function extractText(chunk) {
  const cand = chunk && chunk.candidates && chunk.candidates[0];
  const parts = (cand && cand.content && cand.content.parts) || [];
  let out = '';
  for (const p of parts) {
    if (p && typeof p.text === 'string') out += p.text;
  }
  return out;
}

// SSE stream with idle timeout, user abort and partial-text preservation on failure.
export async function streamGemini(options) {
  const apiKey = options.apiKey;
  const model = options.model;
  const payload = options.payload;
  const onDelta = options.onDelta || function () {};
  const signal = options.signal || null;
  const idleTimeoutMs = options.idleTimeoutMs || 30000;

  const controller = new AbortController();
  let userAborted = false;
  const onUserAbort = function () { userAborted = true; controller.abort(); };
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onUserAbort);
  }

  let timer = null;
  const resetTimer = function () {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { controller.abort(); }, idleTimeoutMs);
  };
  resetTimer();

  let acc = '';

  const handleData = function (jsonStr) {
    if (!jsonStr || jsonStr === '[DONE]') return;
    let chunk;
    try { chunk = JSON.parse(jsonStr); } catch (e) { return; }
    if (chunk && chunk.error) {
      const err = new Error(chunk.error.message || 'Gemini API 오류');
      err.status = chunk.error.code || 500;
      throw err;
    }
    const delta = extractText(chunk);
    if (delta) {
      acc += delta;
      onDelta(delta, acc);
    }
  };

  try {
    const res = await fetch(modelUrl(model, 'streamGenerateContent') + '?alt=sse', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    if (!res.ok) {
      let detail = '';
      try {
        const data = await res.json();
        if (data && data.error && data.error.message) detail = data.error.message;
      } catch (e) { /* ignore */ }
      const err = new Error(detail || ('HTTP ' + res.status));
      err.status = res.status;
      err.retryAfter = res.headers.get('Retry-After');
      err.detail = detail;
      throw err;
    }
    if (!res.body) throw new Error('스트림 응답을 받을 수 없습니다.');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';

    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buf += decoder.decode(chunk.value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, '');
        if (line.indexOf('data:') !== 0) continue;
        handleData(line.slice(5).trim());
      }
      resetTimer();
    }
    buf += decoder.decode();
    const tail = buf.split('\n');
    for (const rawLine of tail) {
      const line = rawLine.replace(/\r$/, '').trim();
      if (line.indexOf('data:') !== 0) continue;
      handleData(line.slice(5).trim());
    }
    return acc;
  } catch (err) {
    err.partialText = acc;
    if (userAborted) {
      const e = new Error('생성 중지됨');
      e.aborted = true;
      e.partialText = acc;
      throw e;
    }
    if (err && err.name === 'AbortError') {
      const e = new Error('응답 시간이 초과되었습니다.');
      e.timeout = true;
      e.partialText = acc;
      throw e;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onUserAbort);
  }
}
