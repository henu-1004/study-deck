// Study Deck — inline Gemini AI tutor chat UI (markdown-safe, streaming, per-item history)
import { streamGemini } from './gemini.js';
import { buildSystemInstruction, buildContextBlock, buildContents } from './context-builder.js';
import { store } from './store.js';
import { closePanel } from './sheet.js';

const QUICK_CHIPS = {
  ct: ['힌트만 줘', '반례 찾아줘', '복잡도 분석', '코드 리뷰'],
  jg: ['쉽게 설명해줘', '실무 사용 예시', '흔한 실수', '면접 질문'],
  sq: ['쿼리 검토', '결과 예측', '다른 풀이', '성능 개선'],
  cs: ['비유로 설명', '꼬리질문', '내 답변 검토', '관련 개념']
};

const CONTEXT_STORAGE_KEY = 'sd_ai_ctx';
const CHAT_MAX = 50;

let deps = null;
let els = null;
let current = null; // { mod, item }
let messages = []; // current item chat [{role, text}]
let mode = 'concept';
let ctxPrefs = { problem: true, code: true, memo: true, status: true };
let streaming = false;
let controller = null;
let activeHistoryArr = null;
let discardPartial = false;
let lastFailedText = '';
let lastFailedItemId = '';

function chatKey(id) { return 'sd_chat_' + id; }

function loadHistory(id) {
  const raw = store.getJSON(chatKey(id), []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(function (m) { return m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string'; });
}

function saveHistory(id, arr) {
  store.setJSON(chatKey(id), arr.slice(-CHAT_MAX));
}

function escHtml(v) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return map[c]; });
}

/* ---------- safe markdown → DOM (no innerHTML for AI output) ---------- */
function appendInline(el, text) {
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
    const tok = m[0];
    if (tok.charAt(0) === '`') {
      const c = document.createElement('code');
      c.textContent = tok.slice(1, -1);
      el.appendChild(c);
    } else if (tok.indexOf('**') === 0) {
      const s = document.createElement('strong');
      appendInline(s, tok.slice(2, -2));
      el.appendChild(s);
    } else {
      const mm = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (mm) {
        const a = document.createElement('a');
        a.textContent = mm[1];
        a.href = mm[2];
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        el.appendChild(a);
      }
    }
    last = m.index + tok.length;
  }
  if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
}

function renderMarkdown(container, text) {
  container.textContent = '';
  const lines = String(text || '').split('\n');
  let i = 0;
  let listEl = null;
  let listType = '';
  const flushList = function () { listEl = null; listType = ''; };

  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      flushList();
      const buf = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
      i++;
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = buf.join('\n');
      pre.appendChild(code);
      container.appendChild(pre);
      continue;
    }
    if (/^\s*$/.test(line)) { flushList(); i++; continue; }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushList();
      const level = Math.min(5, Math.max(3, h[1].length + 2));
      const el = document.createElement('h' + level);
      appendInline(el, h[2]);
      container.appendChild(el);
      i++;
      continue;
    }
    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    if (ul) {
      if (!listEl || listType !== 'ul') {
        listEl = document.createElement('ul');
        listType = 'ul';
        container.appendChild(listEl);
      }
      const li = document.createElement('li');
      appendInline(li, ul[1]);
      listEl.appendChild(li);
      i++;
      continue;
    }
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ol) {
      if (!listEl || listType !== 'ol') {
        listEl = document.createElement('ol');
        listType = 'ol';
        container.appendChild(listEl);
      }
      const li = document.createElement('li');
      appendInline(li, ol[1]);
      listEl.appendChild(li);
      i++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      flushList();
      const bq = document.createElement('blockquote');
      appendInline(bq, line.replace(/^>\s?/, ''));
      container.appendChild(bq);
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      flushList();
      container.appendChild(document.createElement('hr'));
      i++;
      continue;
    }

    // paragraph: gather consecutive plain lines
    flushList();
    const buf = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^```/.test(lines[i]) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i])
    ) { buf.push(lines[i]); i++; }
    const p = document.createElement('p');
    appendInline(p, buf.join('\n'));
    container.appendChild(p);
  }
}

/* ---------- rendering helpers ---------- */
function isNearBottom() {
  if (!els.messages) return true;
  return els.messages.scrollHeight - els.messages.scrollTop - els.messages.clientHeight < 90;
}

function scrollToBottom(force) {
  if (!els.messages) return;
  if (force || isNearBottom()) els.messages.scrollTop = els.messages.scrollHeight;
}

function showEmptyState() {
  if (!els.messages) return;
  els.messages.textContent = '';
  const box = document.createElement('div');
  box.className = 'ai-empty';
  const strong = document.createElement('strong');
  strong.textContent = '현재 항목에 대해 질문하거나 코드·답변 검토를 요청하세요.';
  box.appendChild(strong);
  const p = document.createElement('span');
  p.textContent = '현재 보고 있는 문제·코드·메모가 자동으로 함께 전달됩니다. 아래 빠른 질문을 눌러도 됩니다.';
  box.appendChild(p);
  els.messages.appendChild(box);
}

function removeEmptyState() {
  if (!els.messages) return;
  const empty = els.messages.querySelector('.ai-empty');
  if (empty) empty.remove();
}

function buildMessageEl(msg) {
  const div = document.createElement('div');
  if (msg.role === 'user') {
    div.className = 'ai-msg user';
    div.textContent = msg.text;
  } else {
    div.className = 'ai-msg assistant';
    const md = document.createElement('div');
    md.className = 'md';
    renderMarkdown(md, msg.text);
    div.appendChild(md);
  }
  return div;
}

function appendMessageEl(msg) {
  removeEmptyState();
  const el = buildMessageEl(msg);
  els.messages.appendChild(el);
  return el;
}

function appendSystemNote(text) {
  removeEmptyState();
  const div = document.createElement('div');
  div.className = 'ai-msg system-note';
  div.textContent = text;
  els.messages.appendChild(div);
  scrollToBottom(false);
}

function describeError(err) {
  const status = err && err.status;
  if (status === 401 || status === 403) {
    return { text: 'API 키 인증에 실패했습니다 (' + status + '). 설정에서 Gemini API 키를 다시 확인해 주세요.', needSettings: true, retry: true };
  }
  if (status === 429) {
    let extra = '';
    if (err.retryAfter) extra = ' (권장 대기: ' + err.retryAfter + '초)';
    return { text: '요청 한도를 초과했습니다 (429). 무료 티어 한도일 수 있으니 잠시 후 다시 시도해 주세요.' + extra, needSettings: false, retry: true };
  }
  if (status === 404) {
    return { text: '선택한 모델을 찾을 수 없습니다 (404). 설정에서 다른 모델을 선택해 주세요.', needSettings: true, retry: true };
  }
  if (status === 400) {
    const d = String((err && err.message) || '').slice(0, 140);
    if (/api key/i.test(d)) {
      return { text: 'API 키가 유효하지 않습니다 (400). 설정에서 Gemini API 키를 확인해 주세요.', needSettings: true, retry: true };
    }
    return { text: '요청이 거부되었습니다 (400). 모델 이름이나 입력 길이를 확인해 주세요.' + (d ? ' (' + d + ')' : ''), needSettings: false, retry: true };
  }
  if (status && status >= 500) {
    return { text: 'Gemini 서버 오류(' + status + ')가 발생했습니다. 잠시 후 다시 시도해 주세요.', needSettings: false, retry: true };
  }
  if (err && err.timeout) {
    return { text: '응답 시간이 초과되었습니다. 다시 시도해 주세요.', needSettings: false, retry: true };
  }
  return { text: '네트워크 오류 또는 요청 실패: ' + ((err && err.message) || '알 수 없는 오류'), needSettings: false, retry: true };
}

function appendErrorBubble(info, retryText) {
  const div = document.createElement('div');
  div.className = 'ai-msg error';
  const p = document.createElement('div');
  p.textContent = info.text;
  div.appendChild(p);
  const actions = document.createElement('div');
  actions.className = 'ai-msg-actions';
  if (info.retry && retryText) {
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.textContent = '다시 시도';
    retryBtn.addEventListener('click', function () { retryLast(); });
    actions.appendChild(retryBtn);
  }
  if (info.needSettings) {
    const setBtn = document.createElement('button');
    setBtn.type = 'button';
    setBtn.textContent = 'API 키 설정';
    setBtn.addEventListener('click', function () { deps.openSettings(); });
    actions.appendChild(setBtn);
  }
  if (actions.children.length) div.appendChild(actions);
  els.messages.appendChild(div);
  scrollToBottom(false);
}

function retryLast() {
  if (streaming) return;
  if (!current || current.item.id !== lastFailedItemId || !lastFailedText) return;
  const text = lastFailedText;
  // drop the failed turn (user message + optional partial assistant) before re-sending
  while (messages.length && messages[messages.length - 1].role === 'assistant') messages.pop();
  if (messages.length && messages[messages.length - 1].role === 'user' && messages[messages.length - 1].text === text) messages.pop();
  saveHistory(current.item.id, messages);
  renderHistory();
  sendMessage(text);
}

/* ---------- UI state ---------- */
function updateKeyState() {
  if (!els || !els.nokey) return;
  const hasKey = !!(deps.getKey() || '').trim();
  els.nokey.classList.toggle('hidden', hasKey);
  els.input.disabled = !hasKey;
  els.sendBtn.disabled = !hasKey;
  if (hasKey) {
    els.input.placeholder = '현재 문제에 대해 질문하거나 코드 검토를 요청하세요.';
  } else {
    els.input.placeholder = 'Gemini API 키를 설정하면 질문할 수 있습니다.';
  }
}

function updateModelBadge() {
  if (!els || !els.modelBadge) return;
  els.modelBadge.textContent = deps.getModel();
}

function updateContextSummary() {
  if (!els || !els.ctxSummary) return;
  const labels = [];
  if (ctxPrefs.problem) labels.push('문제');
  if (ctxPrefs.code) labels.push('코드·답변');
  if (ctxPrefs.memo) labels.push('메모');
  if (ctxPrefs.status) labels.push('학습 상태');
  els.ctxSummary.textContent = labels.length ? labels.join(' · ') + ' 연결됨' : '컨텍스트 없음 (질문만 전송)';
  if (els.ctxPanel) {
    els.ctxPanel.querySelectorAll('input[data-ctx]').forEach(function (cb) {
      cb.checked = !!ctxPrefs[cb.getAttribute('data-ctx')];
    });
  }
}

function updateChips() {
  if (!els || !els.quick) return;
  els.quick.textContent = '';
  if (!current) return;
  const chips = QUICK_CHIPS[current.mod] || [];
  for (const label of chips) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ai-chip';
    b.textContent = label;
    b.addEventListener('click', function () { sendMessage(label); });
    els.quick.appendChild(b);
  }
}

function updateModeButtons() {
  if (!els || !els.modes) return;
  els.modes.querySelectorAll('.ai-mode').forEach(function (b) {
    const on = b.getAttribute('data-mode') === mode;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function setBusy(busy) {
  streaming = busy;
  if (!els) return;
  els.stopBtn.classList.toggle('hidden', !busy);
  els.sendBtn.classList.toggle('hidden', busy);
  els.sendBtn.disabled = busy || !(deps.getKey() || '').trim();
}

function renderHistory() {
  if (!els) return;
  els.messages.textContent = '';
  if (!messages.length) {
    showEmptyState();
    return;
  }
  for (const msg of messages) appendMessageEl(msg);
  scrollToBottom(true);
}

/* ---------- sending ---------- */
function sendMessage(rawText) {
  const text = String(rawText == null ? '' : rawText).trim();
  if (!text || !current || streaming) return;
  if (!(deps.getKey() || '').trim()) {
    deps.openSettings();
    return;
  }
  const itemKey = current.item.id;
  const mod = current.mod;
  const item = current.item;
  const historyArr = messages;
  activeHistoryArr = historyArr;
  discardPartial = false;
  const historyBefore = historyArr.slice();

  const userMsg = { role: 'user', text: text };
  historyArr.push(userMsg);
  lastFailedItemId = '';
  lastFailedText = '';
  saveHistory(itemKey, historyArr);

  const sameItem = function () { return !!(current && current.item.id === itemKey); };
  if (sameItem()) {
    removeEmptyState();
    appendMessageEl(userMsg);
    scrollToBottom(true);
  }

  let bubble = null;
  let mdEl = null;
  if (sameItem()) {
    bubble = document.createElement('div');
    bubble.className = 'ai-msg assistant streaming';
    mdEl = document.createElement('div');
    mdEl.className = 'md';
    bubble.appendChild(mdEl);
    els.messages.appendChild(bubble);
    scrollToBottom(true);
  }

  const fresh = deps.getContextData(mod, item) || {};
  const ctxBlock = buildContextBlock(mod, item, {
    include: ctxPrefs,
    code: fresh.code,
    memo: fresh.memo,
    status: fresh.status
  });
  const payload = {
    systemInstruction: { parts: [{ text: buildSystemInstruction(mod, mode) }] },
    contents: buildContents(historyBefore, text, ctxBlock),
    generationConfig: { temperature: 0.4, maxOutputTokens: 2048 }
  };

  setBusy(true);
  controller = new AbortController();
  lastFailedText = text;
  lastFailedItemId = itemKey;

  streamGemini({
    apiKey: deps.getKey(),
    model: deps.getModel(),
    payload: payload,
    signal: controller.signal,
    onDelta: function (delta, acc) {
      if (sameItem() && mdEl) {
        renderMarkdown(mdEl, acc);
        scrollToBottom(false);
      }
    }
  }).then(function (fullText) {
    setBusy(false);
    controller = null;
    if (bubble) bubble.classList.remove('streaming');
    if (fullText && fullText.trim()) {
      historyArr.push({ role: 'assistant', text: fullText });
      saveHistory(itemKey, historyArr);
      lastFailedItemId = '';
      lastFailedText = '';
      if (sameItem() && mdEl) renderMarkdown(mdEl, fullText);
    } else {
      if (bubble) bubble.remove();
      if (sameItem()) {
        if (!historyArr.some(function (m) { return m.role === 'assistant'; }) && historyArr.length <= 1) showEmptyState();
        appendSystemNote('응답이 비어 있습니다. 다시 질문해 보세요.');
      }
    }
  }).catch(function (err) {
    setBusy(false);
    controller = null;
    if (bubble) bubble.classList.remove('streaming');
    const partial = err && err.partialText ? err.partialText : '';
    if (err && err.aborted) {
      if (discardPartial) {
        discardPartial = false;
        if (bubble) bubble.remove();
        return;
      }
      if (partial.trim()) {
        historyArr.push({ role: 'assistant', text: partial });
        saveHistory(itemKey, historyArr);
        if (sameItem() && mdEl) renderMarkdown(mdEl, partial);
        if (sameItem()) appendSystemNote('생성이 중지되었습니다. 부분 응답은 저장되었습니다.');
      } else {
        if (bubble) bubble.remove();
        if (sameItem()) appendSystemNote('생성이 중지되었습니다.');
      }
      lastFailedItemId = '';
      lastFailedText = '';
      return;
    }
    if (partial.trim()) {
      historyArr.push({ role: 'assistant', text: partial });
      saveHistory(itemKey, historyArr);
      if (sameItem() && mdEl) renderMarkdown(mdEl, partial);
    } else if (bubble) {
      bubble.remove();
    }
    if (sameItem()) appendErrorBubble(describeError(err), text);
  });
}

function stopStreaming() {
  if (controller) controller.abort();
}

function clearCurrentChat() {
  if (!current) return;
  if (streaming && controller) {
    discardPartial = true;
    if (activeHistoryArr) activeHistoryArr.length = 0;
    controller.abort();
  }
  saveHistory(current.item.id, []);
  messages = [];
  renderHistory();
  deps.toast('이 항목의 AI 대화 기록을 지웠습니다.');
}

/* ---------- public API ---------- */
export function initChat(dependencies) {
  deps = dependencies;
  els = {
    panel: document.getElementById('ai-panel'),
    messages: document.getElementById('ai-messages'),
    nokey: document.getElementById('ai-nokey'),
    quick: document.getElementById('ai-quick'),
    input: document.getElementById('ai-input'),
    sendBtn: document.getElementById('ai-send-btn'),
    stopBtn: document.getElementById('ai-stop-btn'),
    openSettings: document.getElementById('ai-open-settings'),
    closeBtn: document.getElementById('ai-close-btn'),
    clearBtn: document.getElementById('ai-clear-btn'),
    modelBadge: document.getElementById('ai-model-badge'),
    modes: document.getElementById('ai-modes'),
    ctxSummary: document.getElementById('ai-ctx-summary'),
    ctxToggle: document.getElementById('ai-ctx-toggle'),
    ctxPanel: document.getElementById('ai-ctx-panel'),
    fab: document.getElementById('ai-fab')
  };

  const savedCtx = store.getJSON(CONTEXT_STORAGE_KEY, null);
  if (savedCtx && typeof savedCtx === 'object') {
    ctxPrefs = {
      problem: savedCtx.problem !== false,
      code: savedCtx.code !== false,
      memo: savedCtx.memo !== false,
      status: savedCtx.status !== false
    };
  }

  if (els.sendBtn) els.sendBtn.addEventListener('click', function () { sendMessage(els.input.value); els.input.value = ''; });
  if (els.stopBtn) els.stopBtn.addEventListener('click', stopStreaming);
  if (els.closeBtn) els.closeBtn.addEventListener('click', function () { closePanel(); });
  if (els.clearBtn) els.clearBtn.addEventListener('click', clearCurrentChat);
  if (els.openSettings) els.openSettings.addEventListener('click', function () { deps.openSettings(); });
  if (els.input) {
    els.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
        e.preventDefault();
        const v = els.input.value;
        if (v.trim() && !streaming) { els.input.value = ''; sendMessage(v); }
      }
    });
  }
  if (els.modes) {
    els.modes.querySelectorAll('.ai-mode').forEach(function (b) {
      b.addEventListener('click', function () {
        mode = b.getAttribute('data-mode') || 'concept';
        updateModeButtons();
      });
    });
  }
  if (els.ctxToggle && els.ctxPanel) {
    els.ctxToggle.addEventListener('click', function () {
      const hidden = els.ctxPanel.classList.toggle('hidden');
      els.ctxToggle.setAttribute('aria-expanded', hidden ? 'false' : 'true');
    });
    els.ctxPanel.querySelectorAll('input[data-ctx]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        ctxPrefs[cb.getAttribute('data-ctx')] = cb.checked;
        store.setJSON(CONTEXT_STORAGE_KEY, ctxPrefs);
        updateContextSummary();
      });
    });
  }

  updateModeButtons();
  updateContextSummary();
  updateKeyState();
  updateModelBadge();
}

export function setChatItem(mod, item) {
  if (!els) return;
  if (streaming && controller) controller.abort();
  current = { mod: mod, item: item };
  messages = loadHistory(item.id);
  lastFailedItemId = '';
  lastFailedText = '';
  renderHistory();
  updateChips();
  updateContextSummary();
  updateKeyState();
  updateModelBadge();
}

export function refreshChat() {
  if (!els) return;
  updateKeyState();
  updateModelBadge();
  updateContextSummary();
}

export function isChatStreaming() {
  return streaming;
}
