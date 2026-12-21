// Study Deck — localStorage helpers & JSON backup (API key / interview data are excluded from backups)

export const KEY_API = 'sd_gemini_key';
export const KEY_MODEL = 'sd_gemini_model';
export const DEFAULT_MODEL = 'gemini-3.8-flash';
export const PREFIX = 'sd_';

const isInterviewKey = (k) => /^sd_(iv|interview)/i.test(k) || /interview/i.test(k);
const isExcludedFromBackup = (k) => (
  k === KEY_API || k === KEY_MODEL || isInterviewKey(k)
);

export const store = {
  get(key, def = '') {
    try {
      const v = localStorage.getItem(key);
      return v === null ? def : v;
    } catch (e) {
      return def;
    }
  },
  set(key, value) {
    try { localStorage.setItem(key, String(value)); return true; } catch (e) { return false; }
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
  },
  getJSON(key, def) {
    const raw = this.get(key, '');
    if (!raw) return def;
    try { return JSON.parse(raw); } catch (e) { return def; }
  },
  setJSON(key, value) {
    return this.set(key, JSON.stringify(value));
  },
  keys() {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) out.push(localStorage.key(i));
    } catch (e) { /* ignore */ }
    return out.filter((k) => typeof k === 'string');
  },
  listByPrefix(prefix) {
    return this.keys().filter((k) => k.indexOf(prefix) === 0);
  }
};

export function exportBackup() {
  const data = {};
  for (const k of store.keys()) {
    if (k.indexOf(PREFIX) !== 0) continue;
    if (isExcludedFromBackup(k)) continue;
    data[k] = store.get(k, '');
  }
  return {
    app: 'study-deck',
    version: 1,
    exportedAt: new Date().toISOString(),
    data
  };
}

export function importBackup(text) {
  let obj;
  try { obj = JSON.parse(text); } catch (e) { throw new Error('JSON 파일을 읽을 수 없습니다.'); }
  if (!obj || obj.app !== 'study-deck' || !obj.data || typeof obj.data !== 'object') {
    throw new Error('Study Deck 백업 파일 형식이 아닙니다.');
  }
  let count = 0;
  for (const k of Object.keys(obj.data)) {
    if (k.indexOf(PREFIX) !== 0) continue;
    if (isExcludedFromBackup(k)) continue;
    const v = obj.data[k];
    if (typeof v !== 'string') continue;
    if (store.set(k, v)) count++;
  }
  return count;
}
