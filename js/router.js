// Study Deck — light hash router (#/home, #/list/ct, #/detail/ct/p01, #/interview)
const listeners = [];
let started = false;

export function parseHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean).map(function (p) {
    try { return decodeURIComponent(p); } catch (e) { return p; }
  });
  if (!parts.length) return { view: 'home' };
  if (parts[0] === 'list' && parts[1]) return { view: 'list', mod: parts[1] };
  if (parts[0] === 'detail' && parts[1] && parts[2]) return { view: 'detail', mod: parts[1], id: parts[2] };
  if (parts[0] === 'interview') return { view: 'interview' };
  return { view: 'home' };
}

export function toHash(state) {
  if (state.view === 'list' && state.mod) return '#/list/' + encodeURIComponent(state.mod);
  if (state.view === 'detail' && state.mod && state.id) {
    return '#/detail/' + encodeURIComponent(state.mod) + '/' + encodeURIComponent(state.id);
  }
  if (state.view === 'interview') return '#/interview';
  return '#/home';
}

function emit() {
  const state = parseHash();
  for (const fn of listeners) {
    try { fn(state); } catch (e) { console.error(e); }
  }
}

export function navigate(state, replace) {
  const hash = toHash(state);
  if (location.hash === hash) {
    emit();
    return;
  }
  if (replace && history.replaceState) {
    history.replaceState(null, '', hash);
    emit();
  } else {
    location.hash = hash;
  }
}

export function onRoute(fn) {
  listeners.push(fn);
}

export function startRouter() {
  if (started) return;
  started = true;
  window.addEventListener('hashchange', emit);
  emit();
}
