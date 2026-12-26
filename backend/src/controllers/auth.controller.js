const crypto = require('crypto');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
const User = require('../models/User');
const { logAudit } = require('../utils/auditLogger');
const { getSessionUser, signSessionToken } = require('../utils/sessionToken');

function getAdminConfig() {
  return {
    username: process.env.ADMIN_USERNAME,
    password: process.env.ADMIN_PASSWORD,
    passwordHash: process.env.ADMIN_PASSWORD_HASH,
    name: process.env.ADMIN_NAME || 'Administrator'
  };
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyScryptHash(inputPassword, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, storedHex] = storedHash.split(':');
  const derived = crypto.scryptSync(String(inputPassword), salt, 64);
  const stored = Buffer.from(storedHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function timingSafeStringEqual(a, b) {
  const bufA = Buffer.from(String(a ?? ''), 'utf8');
  const bufB = Buffer.from(String(b ?? ''), 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyEnvPassword(inputPassword, admin) {
  if (admin.passwordHash && admin.passwordHash.includes(':')) {
    return verifyScryptHash(inputPassword, admin.passwordHash);
  }
  return timingSafeStringEqual(inputPassword, admin.password);
}

async function login(req, res) {
  const admin = getAdminConfig();
  const adminConfigured = Boolean(admin.username && (admin.password || admin.passwordHash));

  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Please enter both username and password.' });
  }

  const trimmedUsername = String(username).trim();
  let matchedUser = null;

  // 1. Check primary env Owner account
  if (adminConfigured && timingSafeStringEqual(trimmedUsername, admin.username) && verifyEnvPassword(password, admin)) {
    matchedUser = {
      username: admin.username,
      name: admin.name,
      role: 'owner'
    };
  }

  // 2. Fallback to MongoDB staff/owner accounts
  if (!matchedUser && mongoose.connection.readyState === 1) {
    const dbUser = await User.findOne({ username: trimmedUsername.toLowerCase(), active: true });
    if (dbUser && verifyScryptHash(password, dbUser.passwordHash)) {
      matchedUser = {
        id: String(dbUser._id),
        username: dbUser.username,
        name: dbUser.name,
        role: dbUser.role || 'staff'
      };
    }
  }

  if (!matchedUser) {
    return res.status(401).json({ error: 'Invalid username or password. Please try again.' });
  }

  await logAudit({
    actor: matchedUser.username,
    role: matchedUser.role,
    action: 'LOGIN',
    target: matchedUser.username,
    details: `${matchedUser.name} signed in`
  });

  const sendLoginResponse = () => {
    req.session.user = matchedUser;
    return req.session.save((saveErr) => {
      if (saveErr) {
        console.error('Session save error:', saveErr);
        return res.status(500).json({ error: 'Unable to create session. Please try again.' });
      }
      const token = req.sessionID ? signSessionToken(req.sessionID) : undefined;
      return res.json({ success: true, user: matchedUser, token });
    });
  };

  req.session.regenerate(() => {
    sendLoginResponse();
  });
}

function logout(req, res) {
  const isProd = process.env.NODE_ENV === 'production';
  const bearerSid = req.authSessionId;
  const finish = () => {
    res.clearCookie('adarsh.sid', {
      httpOnly: true,
      sameSite: isProd ? 'none' : 'lax',
      secure: isProd
    });
    return res.json({ success: true });
  };

  const destroyBearer = () => {
    if (bearerSid && req.sessionStore) {
      return req.sessionStore.destroy(bearerSid, () => finish());
    }
    return finish();
  };

  if (req.session && req.session.user) {
    return req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({ error: 'Unable to sign out. Please try again.' });
      }
      return destroyBearer();
    });
  }
  return destroyBearer();
}

function getMe(req, res) {
  const user = getSessionUser(req);
  if (user) {
    return res.json({ user });
  }
  return res.status(401).json({ error: 'Session expired. Please sign in again.' });
}

async function getPublicBrand(_req, res) {
  try {
    if (mongoose.connection.readyState !== 1) {
      return res.json({ appBrandName: 'MedBill Pro', storeName: 'KRISHNA MEDICAL STORE', storeLogo: '', planName: 'PRO COMMERCIAL' });
    }
    const Settings = require('../models/Settings');
    const s = await Settings.findOne({ key: 'default' })
      .select('appBrandName storeName storeLogo planName')
      .lean();
    return res.json({
      appBrandName: s?.appBrandName || 'MedBill Pro',
      storeName: s?.storeName || 'KRISHNA MEDICAL STORE',
      storeLogo: s?.storeLogo || '',
      planName: s?.planName || 'PRO COMMERCIAL'
    });
  } catch (_e) {
    return res.json({ appBrandName: 'MedBill Pro', storeName: 'Medical Billing', storeLogo: '', planName: 'PRO COMMERCIAL' });
  }
}

module.exports = { login, logout, getMe, getPublicBrand, hashPassword, verifyScryptHash };
