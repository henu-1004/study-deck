// Study Deck — entry point: data loading, views, tabs, settings, interview lock UI
import { store, KEY_API, KEY_MODEL, DEFAULT_MODEL, exportBackup, importBackup } from './store.js';
import * as vault from './vault.js';
import { initChat, setChatItem, refreshChat, isChatStreaming } from './chat.js';
import { initSheet, openPanel, closePanel, togglePanel, isPanelOpen } from './sheet.js';
import { parseHash, navigate, onRoute, startRouter } from './router.js';
import { resolveSkillLinks } from './skill-links.js';
import { parseSkillQuery, filterStudyData } from './skill-filter.js';
import { MODELS, testConnection } from './gemini.js';

// GoatCounter: replace 'goatcounter' with your site code (e.g. 'myhub') to start counting.
// While it is the placeholder, no external analytics script is loaded.
const GOATCOUNTER_CODE = 'goatcounter';

const THEMES = {
  home: { accent: '#111827', bg: 'rgb(17 24 39 / .10)' },
  ct: { accent: '#059669', bg: 'rgb(5 150 105 / .12)' },
  jg: { accent: '#D97706', bg: 'rgb(217 119 6 / .12)' },
  sq: { accent: '#2563EB', bg: 'rgb(37 99 235 / .12)' },
  cs: { accent: '#7C3AED', bg: 'rgb(124 58 237 / .12)' },
  iv: { accent: '#E11D48', bg: 'rgb(225 29 72 / .12)' }
};

const SUBJECT_NAME = { ct: '코테', jg: 'Java', sq: 'SQL', cs: 'CS', iv: '면접' };

const state = {
  data: null,
  mods: null,
  loading: true,
  view: 'home',
  mod: 'home',
  id: '',
  filter: 'all',
  ivFilter: 'all',
  pendingRoute: null
};

/* ---------- small helpers ---------- */
function esc(v) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return map[c]; });
}

function uniqueBy(arr, keyFn) {
  const seen = {};
  const out = [];
  for (const x of arr) {
    const k = String(keyFn(x));
    if (!seen[k]) { seen[k] = true; out.push(x); }
  }
  return out;
}

function pad2(n) { return n < 10 ? '0' + n : String(n); }

let toastTimer = null;
function toast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
}

function applyTheme(mod) {
  const t = THEMES[mod] || THEMES.home;
  document.documentElement.style.setProperty('--accent', t.accent);
  document.documentElement.style.setProperty('--accent-bg', t.bg);
}

function getStatus(id) { return store.get('sd_status_' + id, 'none'); }

function findItem(mod, id) {
  if (!state.mods || !state.mods[mod]) return null;
  const items = state.mods[mod].items;
  for (const x of items) if (x.id === id) return x;
  return null;
}

function initAnalytics() {
  if (!GOATCOUNTER_CODE || GOATCOUNTER_CODE === 'goatcounter') return;
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(GOATCOUNTER_CODE)) return;
  const s = document.createElement('script');
  s.async = true;
  s.setAttribute('data-goatcounter', 'https://' + GOATCOUNTER_CODE + '.goatcounter.com/count');
  s.src = 'https://gc.zgo.at/count.js';
  document.head.appendChild(s);
}

/* ---------- data → MODS ---------- */
function buildMods(data) {
  const coding = data.coding;
  const java = data.java;
  const sql = data.sql;
  const cs = data.cs;

  const csCats = [];
  for (const cat of ['os', 'net', 'db', 'spring']) {
    const found = cs.find(function (x) { return x.cat === cat; });
    if (found) csCats.push([cat, found.catName]);
  }

  state.mods = {
    ct: {
      key: 'ct',
      name: '코테',
      listTitle: 'Java 코테',
      sub: '완전 기초부터 · Java 코테',
      unit: '완료',
      color: '#059669',
      bg: 'rgb(5 150 105 / .12)',
      todayLabel: '지금 바로 풀 문제',
      kind: 'trainer',
      items: coding,
      filters: [['all', '전체 ' + coding.length]].concat(
        uniqueBy(coding, function (x) { return x.stage; }).map(function (x) { return [String(x.stage), x.stageName]; })
      ),
      filterMatch: function (x, f) { return String(x.stage) === f; },
      meta: function (x) { return x.stageName + ' · ' + x.level; }
    },
    jg: {
      key: 'jg',
      name: 'Java',
      listTitle: 'Java 문법 A-Z',
      sub: '기초부터 심화까지 · 코테 연결',
      unit: '이해 완료',
      color: '#D97706',
      bg: 'rgb(217 119 6 / .12)',
      todayLabel: '다음 볼 문법',
      kind: 'java',
      items: java,
      filters: [['all', '전체 ' + java.length]].concat(
        uniqueBy(java, function (x) { return x.stage; }).map(function (x) { return [String(x.stage), x.stageName]; })
      ),
      filterMatch: function (x, f) { return String(x.stage) === f; },
      meta: function (x) { return x.stageName + ' · ' + x.sub; }
    },
    sq: {
      key: 'sq',
      name: 'SQL',
      listTitle: 'SQL 실전',
      sub: 'PostgreSQL · MySQL 공통 실전',
      unit: '완료',
      color: '#2563EB',
      bg: 'rgb(37 99 235 / .12)',
      todayLabel: '오늘 풀 SQL 문제',
      kind: 'trainer',
      items: sql,
      filters: [['all', '전체 ' + sql.length]].concat(
        uniqueBy(sql, function (x) { return x.stage; }).map(function (x) { return [String(x.stage), x.stageName]; })
      ),
      filterMatch: function (x, f) { return String(x.stage) === f; },
      meta: function (x) { return x.stageName + ' · ' + x.level; }
    },
    cs: {
      key: 'cs',
      name: 'CS',
      listTitle: 'CS 면접',
      sub: '백엔드 신입 면접 대비 · 1일 1주제',
      unit: '설명 가능',
      color: '#7C3AED',
      bg: 'rgb(124 58 237 / .12)',
      todayLabel: '오늘의 CS 주제',
      kind: 'cs',
      items: cs,
      filters: [['all', '전체 ' + cs.length]].concat(csCats),
      filterMatch: function (x, f) { return x.cat === f; },
      meta: function (x) { return x.catName + ' · ' + x.sub; }
    }
  };
}

async function loadData() {
  const names = ['coding', 'java', 'sql', 'cs'];
  const results = await Promise.all(names.map(function (n) {
    return fetch('./data/' + n + '.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(n + ' 데이터를 불러오지 못했습니다 (' + r.status + ')');
      return r.json();
    });
  }));
  const data = { coding: results[0], java: results[1], sql: results[2], cs: results[3] };
  state.data = data;
  buildMods(data);
}

/* ---------- badges ---------- */
function badgeInfo(mod, x) {
  const st = getStatus(x.id);
  if (mod === 'ct' || mod === 'sq') {
    return {
      lbl: st === 'done' ? '혼자 품' : st === 'hint' ? '힌트보고 품' : '아직 안 품',
      cls: st === 'done' ? 'done' : st === 'hint' ? 'hint' : ''
    };
  }
  if (mod === 'jg') {
    return {
      lbl: st === 'done' ? '이해 완료' : st === 'review' ? '복습 필요' : '아직 안 봄',
      cls: st === 'done' ? 'done' : st === 'review' ? 'hint' : ''
    };
  }
  return {
    lbl: st === 'done' ? '설명 가능' : st === 'review' ? '복습 필요' : '아직 안 봄',
    cls: st === 'done' ? 'done' : st === 'review' ? 'hint' : ''
  };
}

/* ---------- HOME ---------- */
function clearSkillFilter() {
  const params = new URLSearchParams(location.search);
  params.delete('skills');
  params.delete('q');
  const qs = params.toString();
  history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
}

function filterHeroHtml(result) {
  const chips = result.requested.map(function (t) {
    const label = t.label && t.label !== t.value
      ? esc(t.label) + ' <span class="skill-chip-key">' + esc(t.value) + '</span>'
      : esc(t.value);
    return '<span class="skill-chip' + (t.matched ? '' : ' none') + '">' + label +
      ' <span class="skill-chip-n">' + t.matched + '</span></span>';
  }).join('');

  const hasMatch = result.total > 0;
  const title = hasMatch
    ? (result.requested.length === 1
        ? '‘' + esc(result.requested[0].value) + '’ 관련 학습'
        : '요청 기술 관련 학습')
    : '연결된 학습 자료를 찾지 못했어요';

  let note;
  if (!hasMatch) {
    note = '<p class="caption">위 기술에 해당하는 주제는 아직 Study Deck에 없습니다. 전체 홈에서 다른 과목을 둘러보세요.</p>';
  } else if (result.unmatched.length) {
    note = '<p class="caption">제목·요약·태그가 맞는 과목과 주제를 모았습니다. 아직 자료가 없는 기술: <b>' + esc(result.unmatched.join(', ')) + '</b></p>';
  } else {
    note = '<p class="caption">제목·요약·태그가 맞는 과목과 주제를 모았습니다. 항목을 누르면 바로 열립니다.</p>';
  }

  return '<section class="card skill-hero" aria-label="기술 스택 학습 결과">' +
    '<div class="caption">공고 스택으로 찾은 학습</div>' +
    '<h1 class="skill-hero-title">' + title +
      (hasMatch ? ' <span class="skill-count">' + result.total + '개</span>' : '') + '</h1>' +
    '<div class="skill-chip-row">' + chips + '</div>' +
    note +
    '<div class="skill-actions">' +
      '<button class="btn btn-key btn-sm" id="filter-clear-btn" type="button">전체 보기 · 필터 해제</button>' +
    '</div>' +
  '</section>';
}

function filterCuratedHtml(result) {
  const ids = result.requested
    .filter(function (t) { return t.matched && /^[a-z0-9][a-z0-9-]{0,39}$/.test(t.id); })
    .map(function (t) { return t.id; });
  if (!ids.length) return '';
  const curated = resolveSkillLinks('?skills=' + encodeURIComponent(ids.join(',')));
  if (!curated.links.length) return '';
  const links = curated.links.map(function (link) {
    return '<a class="btn btn-fill btn-sm" href="' + esc(link.hash) + '">' + esc(link.label) +
      ' <span class="caption">· ' + esc(link.skills.join(', ')) + '</span></a>';
  }).join('');
  return '<section class="card" aria-label="추천 바로가기">' +
    '<div class="today-title" style="margin-bottom:6px;">추천 바로가기</div>' +
    '<div class="skill-links">' + links + '</div>' +
  '</section>';
}

function filterGroupsHtml(result) {
  const LIMIT = 5;
  return result.groups.map(function (g) {
    const m = state.mods[g.mod];
    if (!m) return '';
    const rows = g.items.map(function (entry, idx) {
      const x = entry.item;
      const b = badgeInfo(g.mod, x);
      const extra = idx >= LIMIT ? ' extra hidden' : '';
      const meta = m.meta(x) + ' · ' + entry.matched.join(', ');
      return '<button class="row' + extra + '" type="button" data-mod="' + esc(g.mod) + '" data-id="' + esc(x.id) + '">' +
        '<div class="row-left"><span class="dot ' + b.cls + '"></span>' +
          '<div style="min-width:0"><div class="row-title">' + esc(x.title) + '</div>' +
          '<div class="row-meta">' + esc(meta) + '</div></div></div>' +
        '<span class="tag ' + b.cls + '">' + esc(b.lbl) + '</span>' +
      '</button>';
    }).join('');
    const more = g.total > LIMIT
      ? '<button class="btn btn-fill btn-sm group-more" type="button">더 보기 (+' + (g.total - LIMIT) + ')</button>'
      : '';
    return '<section class="card" aria-label="' + esc(m.name) + ' 학습 결과">' +
      '<div class="group-head">' +
        '<div class="group-head-left">' +
          '<span class="sub-pill" style="background:' + m.bg + ';color:' + m.color + ';">' + esc(m.name) + '</span>' +
          '<span class="group-title">' + esc(m.listTitle) + '</span>' +
          '<span class="caption">' + g.total + '개</span>' +
        '</div>' +
        '<button class="btn btn-fill btn-xs" type="button" data-list="' + esc(g.mod) + '">과목 전체 보기 →</button>' +
      '</div>' +
      '<div class="list">' + rows + '</div>' + more +
    '</section>';
  }).join('');
}

function bindFilterActions(view) {
  const clearBtn = view.querySelector('#filter-clear-btn');
  if (clearBtn) clearBtn.addEventListener('click', function () {
    clearSkillFilter();
    toast('필터를 해제하고 전체 홈을 표시합니다.');
    renderHome();
    document.title = 'Study Deck — 백엔드 신입 학습 허브';
  });
  view.querySelectorAll('[data-list]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.filter = 'all';
      navigate({ view: 'list', mod: btn.getAttribute('data-list') });
    });
  });
  view.querySelectorAll('.row[data-id]').forEach(function (row) {
    row.addEventListener('click', function () {
      navigate({ view: 'detail', mod: row.getAttribute('data-mod'), id: row.getAttribute('data-id') });
    });
  });
  view.querySelectorAll('.group-more').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const card = btn.closest('section');
      if (card) card.querySelectorAll('.row.extra.hidden').forEach(function (r) { r.classList.remove('hidden'); });
      btn.remove();
    });
  });
}

function renderFilteredHome(view, result) {
  const hero = filterHeroHtml(result);
  if (!result.total) {
    renderDefaultHome(view, hero);
  } else {
    view.innerHTML = hero + filterCuratedHtml(result) + filterGroupsHtml(result);
  }
  bindFilterActions(view);
}

function renderHome() {
  const view = document.getElementById('view-home');
  const parsed = parseSkillQuery(location.search);
  if (parsed.active) {
    renderFilteredHome(view, filterStudyData(state.mods, parsed));
    return;
  }
  renderDefaultHome(view);
}

function renderDefaultHome(view, topHtml) {
  const keys = ['ct', 'jg', 'sq', 'cs'];
  let totalDone = 0;
  let totalItems = 0;
  const cards = [];

  for (const key of keys) {
    const m = state.mods[key];
    let done = 0;
    for (const x of m.items) if (getStatus(x.id) === 'done') done++;
    totalDone += done;
    totalItems += m.items.length;
    const pct = m.items.length ? Math.round((done / m.items.length) * 100) : 0;
    cards.push(
      '<button class="sub-card" type="button" data-mod="' + key + '">' +
        '<div>' +
          '<div class="sub-top"><span class="sub-pill" style="background:' + m.bg + ';color:' + m.color + ';">' + m.items.length + (key === 'ct' || key === 'sq' ? '문제' : '주제') + '</span></div>' +
          '<div class="sub-title">' + esc(m.listTitle) + '</div>' +
        '</div>' +
        '<div>' +
          '<div class="sub-stat">' + done + '<span class="sub-unit">/ ' + m.items.length + '</span></div>' +
          '<div class="bar-track" style="margin-top:8px;"><div class="bar-fill" style="width:' + pct + '%;background:' + m.color + ';"></div></div>' +
        '</div>' +
      '</button>'
    );
  }
  cards.push(
    '<button class="sub-card locked" type="button" data-mod="iv">' +
      '<div>' +
        '<div class="sub-top"><span class="sub-pill" style="background:rgb(225 29 72 / .12);color:#E11D48;">🔒 잠금</span></div>' +
        '<div class="sub-title">면접 · 프로젝트 기반 예상 질문</div>' +
      '</div>' +
      '<div class="caption">비밀번호로 보호된 개인 면접 대비 자료입니다. 면접 탭에서 잠금을 해제하세요.</div>' +
    '</button>'
  );

  const pct = totalItems ? Math.round((totalDone / totalItems) * 100) : 0;

  let resume = null;
  const lastRaw = store.get('sd_last_item', '');
  if (lastRaw) {
    const parts = lastRaw.split(':');
    if (parts.length === 2 && state.mods[parts[0]]) {
      const it = findItem(parts[0], parts[1]);
      if (it) resume = { mod: parts[0], item: it };
    }
  }
  if (!resume) resume = { mod: 'ct', item: state.mods.ct.items[0] };

  view.innerHTML = (topHtml || '') +
    '<section class="card hero">' +
      '<div class="header-top">' +
        '<div>' +
          '<div class="caption">백엔드 신입 대비 · 전체 학습 현황</div>' +
          '<div class="stat-big" style="margin-top:4px;"><span>' + totalDone + '</span><span class="stat-unit" style="color:#94A3B8;">/ ' + totalItems + ' 완료</span></div>' +
        '</div>' +
        '<div class="caption" style="font-size:18px;font-weight:800;color:#34D399;">' + pct + '%</div>' +
      '</div>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;"></div></div>' +
    '</section>' +
    '<div class="grid-2" id="home-grid">' + cards.join('') + '</div>' +
    '<section class="card">' +
      '<div class="today-title" style="margin-bottom:6px;">빠른 이어하기</div>' +
      '<p class="caption" id="home-resume-desc" style="margin-bottom:12px;"></p>' +
      '<button class="btn btn-dark" id="home-resume-btn" type="button" style="width:100%;">이어서 학습하기</button>' +
    '</section>';

  view.querySelector('#home-resume-desc').textContent = '최근 보던 ' + SUBJECT_NAME[resume.mod] + ': ' + resume.item.title;
  view.querySelector('#home-resume-btn').addEventListener('click', function () {
    navigate({ view: 'detail', mod: resume.mod, id: resume.item.id });
  });
  view.querySelectorAll('.sub-card').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const mod = btn.getAttribute('data-mod');
      if (mod === 'iv') navigate({ view: 'interview' });
      else { state.filter = 'all'; navigate({ view: 'list', mod: mod }); }
    });
  });
}

/* ---------- LIST ---------- */
function renderList(mod) {
  const view = document.getElementById('view-list');
  const m = state.mods[mod];
  if (state.filter !== 'all' && !m.filters.some(function (f) { return f[0] === state.filter; })) state.filter = 'all';

  let done = 0;
  let mid = 0;
  let nextPick = m.items[0];
  let foundNext = false;
  for (const x of m.items) {
    const st = getStatus(x.id);
    if (st === 'done') done++;
    else if (st === 'hint' || st === 'review') mid++;
    if (!foundNext && st === 'none') { nextPick = x; foundNext = true; }
  }
  const pct = m.items.length ? Math.round((done / m.items.length) * 100) : 0;
  const subCount = (mod === 'ct' || mod === 'sq')
    ? '힌트 포함 ' + (done + mid) + '개 진행'
    : '복습 필요 ' + mid + '개';

  const chips = m.filters.map(function (f) {
    return '<button class="chip' + (state.filter === f[0] ? ' active' : '') + '" type="button" data-val="' + esc(f[0]) + '">' + esc(f[1]) + '</button>';
  }).join('');

  const filtered = state.filter === 'all' ? m.items : m.items.filter(function (x) { return m.filterMatch(x, state.filter); });
  const rows = filtered.map(function (x) {
    const b = badgeInfo(mod, x);
    return '<button class="row" type="button" data-id="' + esc(x.id) + '">' +
      '<div class="row-left"><span class="dot ' + b.cls + '"></span>' +
        '<div style="min-width:0"><div class="row-title">' + esc(x.title) + '</div>' +
        '<div class="row-meta">' + esc(m.meta(x)) + '</div></div></div>' +
      '<span class="tag ' + b.cls + '">' + esc(b.lbl) + '</span>' +
    '</button>';
  }).join('');

  view.innerHTML =
    '<section class="card">' +
      '<div class="detail-head" style="margin-bottom:10px;">' +
        '<button class="btn btn-fill btn-sm" id="list-home-btn" type="button">← 홈으로</button>' +
        '<span class="tag" style="background:' + m.bg + ';color:' + m.color + ';">' + esc(m.listTitle) + '</span>' +
      '</div>' +
      '<div class="header-top">' +
        '<div>' +
          '<div class="caption">' + esc(m.sub) + '</div>' +
          '<div class="stat-big"><span>' + done + '</span><span class="stat-unit">/ ' + m.items.length + ' ' + esc(m.unit) + '</span></div>' +
        '</div>' +
        '<div class="caption">' + esc(subCount) + '</div>' +
      '</div>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;"></div></div>' +
      '<button class="today-box" id="today-pick" type="button">' +
        '<span><span class="today-label" style="display:block;">' + esc(m.todayLabel) + '</span><span class="today-title">' + esc(nextPick.title) + '</span></span>' +
        '<span class="btn btn-key btn-sm" style="pointer-events:none;">열기</span>' +
      '</button>' +
    '</section>' +
    '<div class="chips" id="filter-chips" aria-label="필터">' + chips + '</div>' +
    '<section class="card" style="padding:8px;"><div class="list" id="item-list">' + rows + '</div></section>';

  view.querySelector('#list-home-btn').addEventListener('click', function () { navigate({ view: 'home' }); });
  view.querySelector('#today-pick').addEventListener('click', function () { navigate({ view: 'detail', mod: mod, id: nextPick.id }); });
  view.querySelectorAll('#filter-chips .chip').forEach(function (b) {
    b.addEventListener('click', function () { state.filter = b.getAttribute('data-val'); renderList(mod); });
  });
  view.querySelectorAll('#item-list .row').forEach(function (row) {
    row.addEventListener('click', function () { navigate({ view: 'detail', mod: mod, id: row.getAttribute('data-id') }); });
  });
}

/* ---------- DETAIL ---------- */
function bindStatus(root, id) {
  const key = 'sd_status_' + id;
  const update = function () {
    const cur = getStatus(id);
    root.querySelectorAll('.status-btn').forEach(function (btn) {
      const val = btn.getAttribute('data-val');
      btn.className = 'status-btn';
      if (val === cur) btn.classList.add('sel-' + val);
    });
  };
  root.querySelectorAll('.status-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      store.set(key, btn.getAttribute('data-val'));
      update();
    });
  });
  update();
}

function bindToggles(root) {
  root.querySelectorAll('.toggle-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const bodyEl = btn.nextElementSibling;
      const open = bodyEl.classList.toggle('open');
      const cap = btn.querySelector('.caption');
      if (cap) cap.textContent = open ? '접기' : '열기';
    });
  });
}

function bindTextEditor(textarea, key, delay) {
  let timer = null;
  textarea.addEventListener('input', function () {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { store.set(key, textarea.value); }, delay);
  });
}

function renderTrainerDetail(body, mod, item) {
  const statusLabels = mod === 'ct'
    ? [['none', '아직 안 품'], ['hint', '힌트보고 품'], ['done', '혼자 품']]
    : [['none', '아직 안 품'], ['hint', '힌트보고 품'], ['done', '혼자 품']];
  const pills = statusLabels.map(function (p) {
    return '<button class="status-btn" type="button" data-val="' + p[0] + '">' + p[1] + '</button>';
  }).join('');

  body.innerHTML =
    '<div class="section-title">문제</div>' +
    '<p class="body-text">' + esc(item.summary) + '</p>' +
    '<div class="mono-box">' + esc(mod === 'ct' ? item.example : item.schema) + '</div>' +
    '<div class="section-head">' +
      '<div class="section-title">' + (mod === 'ct' ? '코드 작성' : 'SQL 작성') + '</div>' +
      '<div style="display:flex;gap:6px;">' +
        '<button class="btn btn-fill btn-xs" id="tab-btn" type="button">들여쓰기</button>' +
        '<button class="btn btn-fill btn-xs" id="reset-btn" type="button">초기화</button>' +
      '</div>' +
    '</div>' +
    '<textarea id="code-ed" class="code-editor" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="' + (mod === 'ct' ? 'Java 코드 작성' : 'SQL 작성') + '"></textarea>' +
    '<div class="section-title">내 메모</div>' +
    '<textarea id="note-ed" class="memo-editor" placeholder="헷갈린 포인트를 적어 두세요. (AI 튜터가 함께 참고합니다)"></textarea>' +
    '<div class="section-title">진행 상태</div>' +
    '<div class="pill-group">' + pills + '</div>' +
    '<div class="toggle-box">' +
      '<button class="toggle-btn" type="button"><span>연관 문법 (스포 없음)</span><span class="caption">열기</span></button>' +
      '<div class="toggle-body">' + esc(item.syntax || '') + '</div>' +
    '</div>' +
    '<div class="toggle-box">' +
      '<button class="toggle-btn" type="button"><span>1줄 힌트</span><span class="caption">열기</span></button>' +
      '<div class="toggle-body">' + esc(item.hint || '') + '</div>' +
    '</div>' +
    '<div class="toggle-box">' +
      '<button class="toggle-btn" type="button"><span>모범 답안</span><span class="caption">열기</span></button>' +
      '<div class="toggle-body"><div class="caption" style="margin-bottom:6px;">' + esc(item.why || '') + '</div><pre><code id="ans-code"></code></pre></div>' +
    '</div>' +
    '<p class="detail-note">AI 튜터는 실행 엔진 없이 정적 리뷰로만 답합니다. 모범 답안은 AI에게 전송되지 않습니다.</p>';

  body.querySelector('#ans-code').textContent = item.code || '';

  const codeEd = body.querySelector('#code-ed');
  codeEd.value = store.get('sd_code_' + item.id, item.starter || '');
  bindTextEditor(codeEd, 'sd_code_' + item.id, 250);
  codeEd.addEventListener('keydown', function (e) {
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const s = codeEd.selectionStart;
      const end = codeEd.selectionEnd;
      codeEd.value = codeEd.value.substring(0, s) + '    ' + codeEd.value.substring(end);
      codeEd.selectionStart = codeEd.selectionEnd = s + 4;
      store.set('sd_code_' + item.id, codeEd.value);
    }
  });
  body.querySelector('#tab-btn').addEventListener('click', function () {
    const s = codeEd.selectionStart;
    const end = codeEd.selectionEnd;
    codeEd.value = codeEd.value.substring(0, s) + '    ' + codeEd.value.substring(end);
    codeEd.selectionStart = codeEd.selectionEnd = s + 4;
    codeEd.focus();
    store.set('sd_code_' + item.id, codeEd.value);
  });
  body.querySelector('#reset-btn').addEventListener('click', function () {
    codeEd.value = item.starter || '';
    store.set('sd_code_' + item.id, codeEd.value);
  });

  const noteEd = body.querySelector('#note-ed');
  noteEd.value = store.get('sd_note_' + item.id, '');
  bindTextEditor(noteEd, 'sd_note_' + item.id, 250);

  bindStatus(body, item.id);
  bindToggles(body);
}

function renderJavaDetail(body, item) {
  body.innerHTML =
    '<div class="section-title">핵심 정리</div>' +
    '<p class="body-text">' + esc(item.summary) + '</p>' +
    '<pre><code id="jg-code"></code></pre>' +
    '<div class="section-title">자주 틀리는 함정</div>' +
    '<div class="box box-amber">' + esc(item.trap) + '</div>' +
    '<div class="section-title">연관 코테 유형 · 문제</div>' +
    '<div class="box box-green">' + esc(item.cote) + '</div>' +
    '<div class="section-title">이해도 체크</div>' +
    '<div class="pill-group">' +
      '<button class="status-btn" type="button" data-val="none">아직 안 봄</button>' +
      '<button class="status-btn" type="button" data-val="review">복습 필요</button>' +
      '<button class="status-btn" type="button" data-val="done">이해 완료</button>' +
    '</div>' +
    '<div class="section-title">내 메모 · 직접 써본 예문</div>' +
    '<textarea id="note-ed" class="memo-editor" placeholder="헷갈린 문법이나 응용 예문을 적어 두세요. (AI 튜터가 함께 참고합니다)"></textarea>';

  body.querySelector('#jg-code').textContent = item.code || '';
  const noteEd = body.querySelector('#note-ed');
  noteEd.value = store.get('sd_note_' + item.id, '');
  bindTextEditor(noteEd, 'sd_note_' + item.id, 250);
  bindStatus(body, item.id);
}

function renderCsDetail(body, item) {
  body.innerHTML =
    '<div class="section-title">핵심 요약</div>' +
    '<p class="body-text">' + esc(item.summary) + '</p>' +
    '<div class="section-title">예시 · 비유</div>' +
    '<div class="box">' + esc(item.analogy) + '</div>' +
    '<div class="section-title">1분 확인 퀴즈</div>' +
    '<div class="body-text" style="font-weight:700;">' + esc(item.quizQ) + '</div>' +
    '<div class="quiz-opts" id="q-opts"></div>' +
    '<div class="quiz-exp" id="q-exp">' + esc(item.quizExp) + '</div>' +
    '<div class="section-title">면접 꼬리질문</div>' +
    '<div class="box">' + esc(item.follow) + '</div>' +
    '<div class="section-title">내 한 줄 답변 · 메모</div>' +
    '<textarea id="note-ed" class="memo-editor" placeholder="내 생각을 한두 줄로 적어 두세요. AI 튜터의 \'내 코드·답변 채점\' 모드로 검토받을 수 있어요."></textarea>' +
    '<div class="section-title">이해도 체크</div>' +
    '<div class="pill-group">' +
      '<button class="status-btn" type="button" data-val="none">아직 안 봄</button>' +
      '<button class="status-btn" type="button" data-val="review">복습 필요</button>' +
      '<button class="status-btn" type="button" data-val="done">설명 가능</button>' +
    '</div>';

  const optsEl = body.querySelector('#q-opts');
  const expEl = body.querySelector('#q-exp');
  (item.quizOpts || []).forEach(function (opt, idx) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quiz-opt';
    btn.textContent = (idx + 1) + '. ' + opt;
    btn.addEventListener('click', function () {
      optsEl.querySelectorAll('.quiz-opt').forEach(function (b, i) {
        b.classList.remove('ok', 'bad');
        if (i === item.quizAns) b.classList.add('ok');
        else if (i === idx) b.classList.add('bad');
      });
      expEl.classList.add('open');
    });
    optsEl.appendChild(btn);
  });

  const noteEd = body.querySelector('#note-ed');
  noteEd.value = store.get('sd_note_' + item.id, '');
  bindTextEditor(noteEd, 'sd_note_' + item.id, 250);
  bindStatus(body, item.id);
}

function renderDetail(mod, id) {
  const view = document.getElementById('view-detail');
  const item = findItem(mod, id);
  if (!item) return;
  store.set('sd_last_item', mod + ':' + id);

  const tagText = mod === 'cs' ? item.catName : item.stageName;
  const metaText = (mod === 'ct' || mod === 'sq') ? item.platform : item.sub;

  view.innerHTML =
    '<article class="card">' +
      '<div class="detail-head">' +
        '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">' +
          '<button class="btn btn-fill btn-sm" id="back-btn" type="button">← 목록</button>' +
          '<button class="btn btn-fill btn-sm" id="detail-home-btn" type="button">홈</button>' +
        '</div>' +
        '<div style="display:flex;gap:6px;align-items:center;">' +
          '<button class="btn btn-ai btn-sm" id="detail-ai-btn" type="button">💬 AI 튜터</button>' +
          '<span class="tag" style="background:var(--accent-bg);color:var(--accent);">' + esc(tagText || '') + '</span>' +
        '</div>' +
      '</div>' +
      '<h1 class="detail-title">' + esc(item.title) + '</h1>' +
      '<p class="detail-meta">' + esc(metaText || '') + '</p>' +
      '<div id="d-body"></div>' +
    '</article>';

  const body = view.querySelector('#d-body');
  if (mod === 'ct' || mod === 'sq') renderTrainerDetail(body, mod, item);
  else if (mod === 'jg') renderJavaDetail(body, item);
  else renderCsDetail(body, item);

  view.querySelector('#back-btn').addEventListener('click', function () { navigate({ view: 'list', mod: mod }); });
  view.querySelector('#detail-home-btn').addEventListener('click', function () { navigate({ view: 'home' }); });
  view.querySelector('#detail-ai-btn').addEventListener('click', openAIPanel);

  setChatItem(mod, item);
  refreshChat();
}

/* ---------- INTERVIEW (locked / unlocked) ---------- */
function updateIvLockIcon() {
  const ico = document.getElementById('iv-lock-ico');
  if (ico) ico.textContent = vault.isUnlocked() ? '🔓' : '🔒';
}

function renderInterview() {
  const view = document.getElementById('view-interview');
  updateIvLockIcon();
  if (vault.isUnlocked()) renderInterviewUnlocked(view);
  else renderInterviewLocked(view);
}

function renderInterviewLocked(view) {
  view.innerHTML =
    '<section class="card lock-card">' +
      '<div class="lock-emoji" aria-hidden="true">🔒</div>' +
      '<h1 class="lock-title">면접</h1>' +
      '<p class="lock-desc">개인 면접 준비 자료입니다.<br>비밀번호를 입력해 주세요.</p>' +
      '<div class="lock-form">' +
        '<div class="lock-input-row">' +
          '<input type="password" id="iv-pw" placeholder="비밀번호" autocomplete="off" spellcheck="false" aria-label="면접 자료 비밀번호" />' +
          '<button class="btn btn-fill btn-sm" id="iv-pw-toggle" type="button">보기</button>' +
        '</div>' +
        '<div class="lock-error" id="iv-error" role="alert"></div>' +
        '<button class="btn btn-key" id="iv-unlock-btn" type="button">잠금 해제</button>' +
      '</div>' +
      '<p class="lock-note" style="margin-top:14px;">이 브라우저에서만 복호화되며, 비밀번호와 내용은 어디에도 저장되지 않습니다. 새로고침하거나 15분 동안 사용이 없으면 자동으로 잠깁니다.</p>' +
    '</section>';

  const pw = view.querySelector('#iv-pw');
  const toggle = view.querySelector('#iv-pw-toggle');
  const errEl = view.querySelector('#iv-error');
  const btn = view.querySelector('#iv-unlock-btn');

  toggle.addEventListener('click', function () {
    const show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    toggle.textContent = show ? '숨기기' : '보기';
  });

  const tryUnlock = async function () {
    if (btn.disabled) return;
    const val = pw.value;
    if (!val) { errEl.textContent = '비밀번호를 입력해 주세요.'; pw.focus(); return; }
    errEl.textContent = '';
    btn.disabled = true;
    btn.textContent = '복호화 중…';
    try {
      await vault.unlock(val);
      pw.value = '';
    } catch (e) {
      errEl.textContent = (e && e.message) ? e.message : '비밀번호가 틀렸습니다';
      btn.disabled = false;
      btn.textContent = '잠금 해제';
      pw.select();
    }
  };

  btn.addEventListener('click', tryUnlock);
  pw.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); tryUnlock(); }
  });
}

function renderInterviewUnlocked(view) {
  const items = vault.getDecrypted() || [];
  if (!items.length) { renderInterviewLocked(view); return; }

  const cats = uniqueBy(items, function (x) { return x.cat; }).map(function (x) { return [x.cat, x.catName || x.cat]; });
  if (state.ivFilter !== 'all' && !cats.some(function (c) { return c[0] === state.ivFilter; })) state.ivFilter = 'all';

  const chips = '<button class="chip' + (state.ivFilter === 'all' ? ' active' : '') + '" type="button" data-val="all">전체 ' + items.length + '</button>' +
    cats.map(function (c) {
      return '<button class="chip' + (state.ivFilter === c[0] ? ' active' : '') + '" type="button" data-val="' + esc(c[0]) + '">' + esc(c[1]) + '</button>';
    }).join('');

  view.innerHTML =
    '<section class="card">' +
      '<div class="detail-head" style="margin-bottom:6px;">' +
        '<div>' +
          '<div class="caption">면접 · 프로젝트 기반 예상 질문</div>' +
          '<h1 class="detail-title" style="margin:4px 0 0;">면접 방어</h1>' +
        '</div>' +
        '<button class="btn btn-fill btn-sm" id="iv-lock-btn" type="button">🔒 잠금</button>' +
      '</div>' +
      '<p class="caption">총 ' + items.length + '개 질문 · 카드를 눌러 질문 의도·답변 뼈대·함정·꼬리질문을 확인하세요. 복호화 내용은 메모리에만 유지되며 15분 미사용 시 자동 잠깁니다.</p>' +
    '</section>' +
    '<div class="chips" id="iv-chips" aria-label="면접 질문 분류">' + chips + '</div>' +
    '<div id="iv-list" class="view" style="gap:10px;"></div>';

  const listEl = view.querySelector('#iv-list');

  const drawCards = function () {
    const filtered = state.ivFilter === 'all' ? items : items.filter(function (x) { return x.cat === state.ivFilter; });
    listEl.innerHTML = filtered.map(function (item) {
      const num = items.indexOf(item) + 1;
      return '<article class="card iv-card">' +
        '<div class="iv-head"><div>' +
          '<div class="iv-qnum">Q' + pad2(num) + '</div>' +
          '<h2 class="iv-title">' + esc(item.title) + '</h2>' +
          '<div class="iv-tags"><span class="tag" style="background:var(--accent-bg);color:var(--accent);">' + esc(item.catName || '') + '</span><span class="tag">' + esc(item.sub || '') + '</span></div>' +
        '</div></div>' +
        '<div class="toggle-box"><button class="toggle-btn" type="button"><span>면접관의 질문 의도</span><span class="caption">열기</span></button><div class="toggle-body">' + esc(item.intent || '') + '</div></div>' +
        '<div class="toggle-box"><button class="toggle-btn" type="button"><span>답변 뼈대</span><span class="caption">열기</span></button><div class="toggle-body">' + esc(item.guide || '') + '</div></div>' +
        '<div class="toggle-box"><button class="toggle-btn" type="button"><span>주의할 함정</span><span class="caption">열기</span></button><div class="toggle-body box-amber" style="margin-top:0;padding:0 14px 14px;">' + esc(item.trap || '') + '</div></div>' +
        '<div class="toggle-box"><button class="toggle-btn" type="button"><span>예상 꼬리질문 · 대응</span><span class="caption">열기</span></button><div class="toggle-body">' + esc(item.follow || '') + '</div></div>' +
      '</article>';
    }).join('');
    bindToggles(listEl);
  };

  drawCards();

  view.querySelector('#iv-lock-btn').addEventListener('click', function () { vault.lock('manual'); });
  view.querySelectorAll('#iv-chips .chip').forEach(function (b) {
    b.addEventListener('click', function () {
      state.ivFilter = b.getAttribute('data-val');
      view.querySelectorAll('#iv-chips .chip').forEach(function (c) {
        c.classList.toggle('active', c.getAttribute('data-val') === state.ivFilter);
      });
      drawCards();
    });
  });
}

function handleVaultUnlock() {
  updateIvLockIcon();
  if (state.view === 'interview') renderInterview();
  resetIdleSoon();
}

function handleVaultLock(reason) {
  updateIvLockIcon();
  const view = document.getElementById('view-interview');
  if (view) view.textContent = ''; // remove decrypted content from the DOM
  if (state.view === 'interview') renderInterviewLocked(view);
  toast(reason === 'idle' ? '15분 동안 사용이 없어 면접 자료가 자동 잠금되었습니다.' : '면접 자료를 잠갔습니다.');
}

function resetIdleSoon() {
  if (vault.isUnlocked()) vault.resetIdle();
}

/* ---------- AI panel ---------- */
function openAIPanel() {
  if (state.view !== 'detail') return;
  refreshChat();
  openPanel();
  const input = document.getElementById('ai-input');
  if (input && !input.disabled && window.matchMedia('(min-width: 1100px)').matches) {
    // keep focus on content by default; user can click the input
  }
}

function toggleAIPanel() {
  if (isPanelOpen()) closePanel();
  else openAIPanel();
}

function getContextData(mod, item) {
  const codeEl = document.getElementById('code-ed');
  const noteEl = document.getElementById('note-ed');
  let code = '';
  let memo = '';
  if (mod === 'ct' || mod === 'sq') {
    code = codeEl ? codeEl.value : store.get('sd_code_' + item.id, '');
    memo = noteEl ? noteEl.value : store.get('sd_note_' + item.id, '');
  } else if (mod === 'jg') {
    memo = noteEl ? noteEl.value : store.get('sd_note_' + item.id, '');
  } else if (mod === 'cs') {
    code = noteEl ? noteEl.value : store.get('sd_note_' + item.id, '');
  }
  return { code: code, memo: memo, status: getStatus(item.id) };
}

/* ---------- Settings modal ---------- */
let settingsOpen = false;

function setKeyStatus(text, cls) {
  const el = document.getElementById('key-status');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'field-status' + (cls ? ' ' + cls : '');
}

function openSettings() {
  const modal = document.getElementById('settings-modal');
  if (!modal) return;
  document.getElementById('key-input').value = store.get(KEY_API, '');
  const sel = document.getElementById('model-select');
  const curModel = store.get(KEY_MODEL, DEFAULT_MODEL);
  sel.value = curModel;
  if (sel.value !== curModel) sel.value = DEFAULT_MODEL;
  const keyInput = document.getElementById('key-input');
  keyInput.type = 'password';
  document.getElementById('key-toggle').textContent = '보기';
  setKeyStatus('', '');
  modal.classList.remove('hidden');
  settingsOpen = true;
}

function closeSettings() {
  const modal = document.getElementById('settings-modal');
  if (modal) modal.classList.add('hidden');
  settingsOpen = false;
}

function describeTestError(err) {
  const s = err && err.status;
  const detail = (err && err.message) ? String(err.message).slice(0, 160) : '';
  if (s === 401 || s === 403) return '키가 유효하지 않거나 권한이 없습니다 (' + s + '). 발급한 API 키를 다시 확인해 주세요.';
  if (s === 429) return '요청 한도를 초과했습니다 (429). 잠시 후 다시 시도해 주세요.';
  if (s === 400) {
    if (/api key/i.test(detail)) return 'API 키가 유효하지 않습니다 (400). 발급한 키를 다시 확인해 주세요.';
    return '요청이 거부되었습니다 (400)' + (detail ? ': ' + detail : '') + '. 모델을 확인해 주세요.';
  }
  if (s === 404) return '이 모델을 사용할 수 없습니다 (404). 다른 모델을 선택해 보세요.';
  if (s >= 500) return 'Gemini 서버 오류(' + s + ')입니다. 잠시 후 다시 시도해 주세요.';
  return '연결 실패: ' + (detail || '네트워크 오류');
}

function wireSettings() {
  const modal = document.getElementById('settings-modal');
  const keyInput = document.getElementById('key-input');
  const keyToggle = document.getElementById('key-toggle');
  const modelSel = document.getElementById('model-select');
  const saveBtn = document.getElementById('key-save');
  const testBtn = document.getElementById('key-test');
  const delBtn = document.getElementById('key-delete');

  document.getElementById('settings-btn').addEventListener('click', openSettings);
  document.getElementById('settings-close').addEventListener('click', closeSettings);
  modal.addEventListener('click', function (e) { if (e.target === modal) closeSettings(); });

  keyToggle.addEventListener('click', function () {
    const show = keyInput.type === 'password';
    keyInput.type = show ? 'text' : 'password';
    keyToggle.textContent = show ? '숨기기' : '보기';
  });

  saveBtn.addEventListener('click', function () {
    const key = keyInput.value.trim();
    if (!key) { setKeyStatus('API 키를 입력해 주세요.', 'err'); keyInput.focus(); return; }
    store.set(KEY_API, key);
    store.set(KEY_MODEL, modelSel.value || DEFAULT_MODEL);
    setKeyStatus('저장되었습니다. 이 브라우저(localStorage)에만 보관됩니다.', 'ok');
    refreshChat();
    toast('API 키와 모델을 저장했습니다.');
  });

  testBtn.addEventListener('click', async function () {
    const key = keyInput.value.trim() || store.get(KEY_API, '');
    const model = modelSel.value || DEFAULT_MODEL;
    if (!key) { setKeyStatus('테스트할 API 키를 입력해 주세요.', 'err'); return; }
    testBtn.disabled = true;
    setKeyStatus('연결 테스트 중…', '');
    try {
      await testConnection(key, model);
      setKeyStatus('연결 성공! ' + model + ' 모델을 사용할 수 있습니다.', 'ok');
    } catch (e) {
      setKeyStatus(describeTestError(e), 'err');
    } finally {
      testBtn.disabled = false;
    }
  });

  delBtn.addEventListener('click', function () {
    store.remove(KEY_API);
    keyInput.value = '';
    setKeyStatus('저장된 API 키를 삭제했습니다.', '');
    refreshChat();
    toast('API 키를 삭제했습니다.');
  });

  document.getElementById('backup-export').addEventListener('click', function () {
    const obj = exportBackup();
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date();
    const stamp = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    a.href = url;
    a.download = 'study-deck-backup-' + stamp + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast('진도 백업 파일을 내보냈습니다.');
  });

  const importInput = document.getElementById('backup-import-input');
  document.getElementById('backup-import-btn').addEventListener('click', function () { importInput.click(); });
  importInput.addEventListener('change', function () {
    const file = importInput.files && importInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const count = importBackup(String(reader.result || ''));
        toast(count + '개 항목을 불러왔습니다.');
        refreshChat();
        if (!state.loading) applyRoute(parseHash());
      } catch (e) {
        toast((e && e.message) || '백업 파일을 불러오지 못했습니다.');
      }
      importInput.value = '';
    };
    reader.onerror = function () {
      toast('파일을 읽지 못했습니다.');
      importInput.value = '';
    };
    reader.readAsText(file);
  });
}

/* ---------- tabs, routing ---------- */
function updateTabs(activeKey) {
  document.querySelectorAll('#main-tabs .nav-tab').forEach(function (tab) {
    const on = tab.getAttribute('data-mod') === activeKey;
    tab.classList.toggle('active', on);
    if (on && tab.scrollIntoView) {
      try { tab.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ }
    }
  });
}

function wireChrome() {
  document.querySelectorAll('#main-tabs .nav-tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      const mod = tab.getAttribute('data-mod');
      if (mod === 'home') navigate({ view: 'home' });
      else if (mod === 'iv') navigate({ view: 'interview' });
      else { state.filter = 'all'; navigate({ view: 'list', mod: mod }); }
    });
  });
  const brand = document.getElementById('brand-btn');
  brand.addEventListener('click', function () { navigate({ view: 'home' }); });
  brand.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate({ view: 'home' }); }
  });
  document.getElementById('ai-fab').addEventListener('click', openAIPanel);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (settingsOpen) { closeSettings(); return; }
      if (isPanelOpen()) { closePanel(); return; }
    }
    if (e.altKey && (e.key === 'j' || e.key === 'J')) {
      e.preventDefault();
      toggleAIPanel();
      return;
    }
    if (state.view === 'detail' && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      e.preventDefault();
      stepItem(e.key === 'ArrowRight' ? 1 : -1);
    }
  });
}

function stepItem(dir) {
  const m = state.mods && state.mods[state.mod];
  if (!m) return;
  let idx = -1;
  for (let i = 0; i < m.items.length; i++) if (m.items[i].id === state.id) { idx = i; break; }
  if (idx < 0) return;
  const next = m.items[idx + dir];
  if (next) navigate({ view: 'detail', mod: state.mod, id: next.id });
}

function applyRoute(route) {
  let view = route.view;
  let mod = route.mod || 'home';
  let id = route.id || '';

  if (view === 'list' && !state.mods[mod]) { navigate({ view: 'home' }, true); return; }
  if (view === 'detail' && (!state.mods[mod] || !findItem(mod, id))) { navigate({ view: 'home' }, true); return; }

  const prevMod = state.mod;
  state.view = view;
  state.mod = mod;
  state.id = id;
  if (view === 'list' && prevMod !== mod) state.filter = 'all';

  document.documentElement.setAttribute('data-view', view);
  document.documentElement.setAttribute('data-mod', mod);
  document.body.setAttribute('data-view', view);
  document.body.setAttribute('data-mod', mod);

  ['home', 'list', 'detail', 'interview'].forEach(function (v) {
    const el = document.getElementById('view-' + v);
    if (el) el.classList.toggle('hidden', v !== view);
  });

  applyTheme(view === 'interview' ? 'iv' : (view === 'home' ? 'home' : mod));
  updateTabs(view === 'interview' ? 'iv' : (view === 'home' ? 'home' : mod));

  if (view !== 'detail') closePanel();
  window.scrollTo(0, 0);

  if (view === 'home') {
    renderHome();
    document.title = parseSkillQuery(location.search).active
      ? '관련 학습 찾기 · Study Deck'
      : 'Study Deck — 백엔드 신입 학습 허브';
  } else if (view === 'list') {
    renderList(mod);
    document.title = SUBJECT_NAME[mod] + ' 목록 · Study Deck';
  } else if (view === 'detail') {
    renderDetail(mod, id);
    const item = findItem(mod, id);
    document.title = (item ? item.title : '학습') + ' · Study Deck';
  } else {
    renderInterview();
    if (vault.isUnlocked()) vault.resetIdle();
    document.title = '면접 · Study Deck';
  }
}

function handleRoute(route) {
  if (state.loading) { state.pendingRoute = route; return; }
  applyRoute(route);
}

/* ---------- boot ---------- */
function renderFatal(err) {
  const view = document.getElementById('view-home');
  view.classList.remove('hidden');
  view.innerHTML = '<div class="error-box">학습 데이터를 불러오지 못했습니다.<br>' + esc((err && err.message) || '') +
    '<div style="margin-top:12px;"><button class="btn btn-fill btn-sm" id="fatal-retry" type="button">다시 불러오기</button></div></div>';
  const btn = view.querySelector('#fatal-retry');
  if (btn) btn.addEventListener('click', function () { location.reload(); });
}

async function boot() {
  document.body.setAttribute('data-view', 'home');
  document.getElementById('view-home').innerHTML = '<div class="loading-box">불러오는 중…</div>';

  initAnalytics();
  wireChrome();
  wireSettings();
  initSheet();
  vault.initVault({ onUnlock: handleVaultUnlock, onLock: handleVaultLock });
  initChat({
    getKey: function () { return store.get(KEY_API, ''); },
    getModel: function () { return store.get(KEY_MODEL, DEFAULT_MODEL); },
    openSettings: openSettings,
    getContextData: getContextData,
    toast: toast
  });
  onRoute(handleRoute);

  try {
    await loadData();
  } catch (err) {
    state.loading = false;
    renderFatal(err);
    return;
  }
  state.loading = false;
  applyTheme('home');
  startRouter();
  if (state.pendingRoute) {
    const r = state.pendingRoute;
    state.pendingRoute = null;
    applyRoute(r);
  }
}

boot();
