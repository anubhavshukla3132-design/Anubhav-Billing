const rawApiBase =
  (typeof window !== 'undefined' && window.__API_BASE__) ||
  import.meta.env.VITE_API_BASE ||
  'http://localhost:3000';

export const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname === '127.0.0.1' &&
  rawApiBase.includes('localhost')
    ? rawApiBase.replace('localhost', '127.0.0.1')
    : rawApiBase;

const AUTH_TOKEN_KEY = 'medbill_auth_token';
let memoryAuthToken = '';

export function getAuthToken() {
  if (memoryAuthToken) return memoryAuthToken;
  try {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(AUTH_TOKEN_KEY) : '';
    if (stored) {
      memoryAuthToken = stored;
      return stored;
    }
  } catch (_e) {}
  return '';
}

export function setAuthToken(token) {
  const clean = token ? String(token).trim() : '';
  memoryAuthToken = clean;
  try {
    if (typeof localStorage !== 'undefined') {
      if (clean) localStorage.setItem(AUTH_TOKEN_KEY, clean);
      else localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch (_e) {}
}

export function clearAuthToken() {
  setAuthToken('');
}

export async function apiFetch(url, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = getAuthToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers
  });
  if (res.status === 401 && !String(url).includes('/auth/login')) {
    clearAuthToken();
  }
  return res;
}
