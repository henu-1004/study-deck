// Study Deck — interview vault: Web Crypto PBKDF2-SHA256 (600,000) + AES-256-GCM
// Decrypted content lives ONLY in this module's memory. Nothing is written to localStorage/sessionStorage.
const AAD_TEXT = 'study-deck:iv:v1';
const ITER_LIMIT = 2000000;
const IDLE_MS = 15 * 60 * 1000; // 15 minutes of inactivity → auto lock

let encCache = null;
let decrypted = null;
let idleTimer = null;
let handlers = { onUnlock: null, onLock: null };

function b64ToBytes(b64) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

async function loadEncrypted() {
  if (encCache) return encCache;
  const res = await fetch('./data/interview.enc.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('암호문을 불러오지 못했습니다 (' + res.status + ')');
  encCache = await res.json();
  return encCache;
}

export function initVault(h) {
  handlers = h || { onUnlock: null, onLock: null };
  const touch = function () { resetIdle(); };
  document.addEventListener('pointerdown', touch, { passive: true });
  document.addEventListener('keydown', touch);
  document.addEventListener('touchstart', touch, { passive: true });
  document.addEventListener('input', touch);
}

export async function unlock(password) {
  if (!window.crypto || !crypto.subtle) {
    throw new Error('보안 컨텍스트(HTTPS)에서만 복호화할 수 있습니다.');
  }
  const p = await loadEncrypted();
  if (!p || p.v !== 1 || p.kdf !== 'PBKDF2-SHA256' || p.cipher !== 'AES-256-GCM') {
    throw new Error('암호문 형식이 올바르지 않습니다.');
  }
  const iter = Number(p.iter);
  if (!Number.isFinite(iter) || iter < 1 || iter > ITER_LIMIT) {
    throw new Error('암호문 파라미터가 올바르지 않습니다.');
  }
  const salt = b64ToBytes(p.salt);
  const iv = b64ToBytes(p.iv);
  const ct = b64ToBytes(p.ct);
  if (salt.length < 16 || iv.length !== 12) throw new Error('암호문 파라미터가 올바르지 않습니다.');

  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iter },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  let plainBuf;
  try {
    plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv, additionalData: enc.encode(AAD_TEXT) },
      key,
      ct
    );
  } catch (e) {
    throw new Error('비밀번호가 틀렸습니다');
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(plainBuf));
  } catch (e) {
    throw new Error('암호문을 해석하지 못했습니다.');
  }
  if (!Array.isArray(data)) throw new Error('암호문을 해석하지 못했습니다.');

  decrypted = data;
  resetIdle();
  if (handlers.onUnlock) handlers.onUnlock(decrypted);
  return decrypted;
}

export function getDecrypted() {
  return decrypted;
}

export function isUnlocked() {
  return decrypted !== null;
}

export function resetIdle() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  if (decrypted === null) return;
  idleTimer = setTimeout(function () {
    lock('idle');
  }, IDLE_MS);
}

export function lock(reason) {
  const had = decrypted !== null;
  decrypted = null;
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  if (had && handlers.onLock) handlers.onLock(reason || 'manual');
}
