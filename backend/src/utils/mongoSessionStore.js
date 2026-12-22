const session = require('express-session');
const mongoose = require('mongoose');
const SessionModel = require('../models/Session');

const SESSION_CACHE_TTL_MS = 30 * 1000;
const SESSION_WRITE_THROTTLE_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

class MongoSessionStore extends session.Store {
  constructor(options = {}) {
    super();
    this.ttlMs = options.ttlMs || 24 * 60 * 60 * 1000;
    this.cache = new Map();
  }

  _isDbReady() {
    return mongoose.connection.readyState === 1;
  }

  _setCache(sid, raw, expiresAtMs, lastDbWriteMs) {
    if (this.cache.size >= MAX_CACHE_ENTRIES && !this.cache.has(sid)) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(sid, {
      raw,
      expiresAtMs,
      cachedAtMs: Date.now(),
      lastDbWriteMs
    });
  }

  async get(sid, callback) {
    try {
      const now = Date.now();
      const cached = this.cache.get(sid);
      if (cached && now - cached.cachedAtMs < SESSION_CACHE_TTL_MS) {
        if (cached.expiresAtMs <= now) {
          this.cache.delete(sid);
          return callback(null, null);
        }
        return callback(null, JSON.parse(cached.raw));
      }

      if (!this._isDbReady()) return callback(null, null);
      const doc = await SessionModel.findById(sid).lean();
      if (!doc || doc.expiresAt < new Date()) {
        this.cache.delete(sid);
        if (doc) await SessionModel.deleteOne({ _id: sid }).catch(() => {});
        return callback(null, null);
      }
      this._setCache(sid, doc.session, new Date(doc.expiresAt).getTime(), cached?.lastDbWriteMs || now);
      return callback(null, JSON.parse(doc.session));
    } catch (err) {
      return callback(err);
    }
  }

  async set(sid, sess, callback) {
    try {
      if (!this._isDbReady()) return callback(null);
      const maxAge = sess?.cookie?.maxAge || this.ttlMs;
      const expiresAt = sess?.cookie?.expires
        ? new Date(sess.cookie.expires)
        : new Date(Date.now() + maxAge);
      const raw = JSON.stringify(sess);
      const now = Date.now();

      // Skip redundant MongoDB write when session content is unchanged & was persisted recently
      const cached = this.cache.get(sid);
      if (cached && cached.raw === raw && now - (cached.lastDbWriteMs || 0) < SESSION_WRITE_THROTTLE_MS) {
        this._setCache(sid, raw, expiresAt.getTime(), cached.lastDbWriteMs);
        return callback(null);
      }

      await SessionModel.findByIdAndUpdate(
        sid,
        { _id: sid, session: raw, expiresAt },
        { upsert: true }
      );
      this._setCache(sid, raw, expiresAt.getTime(), now);
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }

  async destroy(sid, callback) {
    try {
      this.cache.delete(sid);
      if (!this._isDbReady()) return callback(null);
      await SessionModel.deleteOne({ _id: sid });
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }

  async touch(sid, sess, callback) {
    try {
      const now = Date.now();
      const maxAge = sess?.cookie?.maxAge || this.ttlMs;
      const expiresAt = new Date(now + maxAge);
      const cached = this.cache.get(sid);
      if (cached && now - (cached.lastDbWriteMs || 0) < SESSION_WRITE_THROTTLE_MS) {
        cached.expiresAtMs = expiresAt.getTime();
        return callback(null);
      }
      if (!this._isDbReady()) return callback(null);
      await SessionModel.updateOne({ _id: sid }, { $set: { expiresAt } });
      if (cached) {
        cached.expiresAtMs = expiresAt.getTime();
        cached.lastDbWriteMs = now;
      }
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }
}

module.exports = MongoSessionStore;
