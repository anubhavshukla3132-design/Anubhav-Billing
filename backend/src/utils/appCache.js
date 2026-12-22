const ANALYTICS_TTL_MS = 30 * 1000;
const SETTINGS_TTL_MS = 60 * 1000;
const DOCTOR_CACHE_TTL_MS = 30 * 1000;

const analyticsCache = new Map();
const analyticsInFlight = new Map();
const doctorSearchCache = new Map();

let settingsCache = null;

async function getCachedAnalytics(key, computeFn, ttlMs = ANALYTICS_TTL_MS) {
  const now = Date.now();
  const cached = analyticsCache.get(key);
  if (cached && now - cached.ts < ttlMs) {
    return cached.data;
  }

  // Singleflight: coalesce concurrent requests during traffic spikes so MongoDB runs once
  if (analyticsInFlight.has(key)) {
    return analyticsInFlight.get(key);
  }

  const promise = Promise.resolve()
    .then(computeFn)
    .then((data) => {
      analyticsCache.set(key, { data, ts: Date.now() });
      return data;
    })
    .finally(() => {
      analyticsInFlight.delete(key);
    });

  analyticsInFlight.set(key, promise);
  return promise;
}

function invalidateAnalyticsCache() {
  analyticsCache.clear();
}

function getCachedDoctors(key, ttlMs = DOCTOR_CACHE_TTL_MS) {
  const cached = doctorSearchCache.get(key);
  if (cached && Date.now() - cached.ts < ttlMs) {
    return cached.data;
  }
  return null;
}

function setCachedDoctors(key, data) {
  if (doctorSearchCache.size >= 50) {
    const oldestKey = doctorSearchCache.keys().next().value;
    doctorSearchCache.delete(oldestKey);
  }
  doctorSearchCache.set(key, { data, ts: Date.now() });
}

function invalidateDoctorCache() {
  doctorSearchCache.clear();
}

function getCachedSettings(ttlMs = SETTINGS_TTL_MS) {
  if (settingsCache && Date.now() - settingsCache.ts < ttlMs) {
    return settingsCache.data;
  }
  return null;
}

function setCachedSettings(data) {
  if (data) {
    settingsCache = { data, ts: Date.now() };
  }
}

function invalidateSettingsCache() {
  settingsCache = null;
}

module.exports = {
  getCachedAnalytics,
  invalidateAnalyticsCache,
  getCachedDoctors,
  setCachedDoctors,
  invalidateDoctorCache,
  getCachedSettings,
  setCachedSettings,
  invalidateSettingsCache
};
