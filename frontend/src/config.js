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
