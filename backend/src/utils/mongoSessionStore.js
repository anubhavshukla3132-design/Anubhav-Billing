const session = require('express-session');
const mongoose = require('mongoose');
const SessionModel = require('../models/Session');

class MongoSessionStore extends session.Store {
  constructor(options = {}) {
    super();
    this.ttlMs = options.ttlMs || 24 * 60 * 60 * 1000;
  }

  _isDbReady() {
    return mongoose.connection.readyState === 1;
  }

  async get(sid, callback) {
    try {
      if (!this._isDbReady()) return callback(null, null);
      const doc = await SessionModel.findById(sid).lean();
      if (!doc || doc.expiresAt < new Date()) {
        if (doc) await SessionModel.deleteOne({ _id: sid }).catch(() => {});
        return callback(null, null);
      }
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
      await SessionModel.findByIdAndUpdate(
        sid,
        { _id: sid, session: JSON.stringify(sess), expiresAt },
        { upsert: true }
      );
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }

  async destroy(sid, callback) {
    try {
      if (!this._isDbReady()) return callback(null);
      await SessionModel.deleteOne({ _id: sid });
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }

  async touch(sid, sess, callback) {
    try {
      if (!this._isDbReady()) return callback(null);
      const maxAge = sess?.cookie?.maxAge || this.ttlMs;
      const expiresAt = new Date(Date.now() + maxAge);
      await SessionModel.updateOne({ _id: sid }, { $set: { expiresAt } });
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }
}

module.exports = MongoSessionStore;
