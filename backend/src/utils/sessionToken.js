const crypto = require('crypto');

const DEV_FALLBACK_SECRET = 'dev-ephemeral-secret-change-me';

function getSessionSecret() {
  return process.env.SESSION_SECRET || DEV_FALLBACK_SECRET;
}

function signSessionToken(sid, secret = getSessionSecret()) {
  if (!sid || !secret) return '';
  const sidStr = String(sid);
  const sig = crypto.createHmac('sha256', secret).update(sidStr).digest('base64url');
  return `${sidStr}.${sig}`;
}

function verifySessionToken(token, secret = getSessionSecret()) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const dotIdx = token.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;

  const sid = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac('sha256', secret).update(sid).digest('base64url');

  const bufA = Buffer.from(providedSig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length) return null;
  if (!crypto.timingSafeEqual(bufA, bufB)) return null;
  return sid;
}

function getSessionUser(req) {
  return req?.session?.user || req?.authUser || null;
}

module.exports = {
  getSessionSecret,
  signSessionToken,
  verifySessionToken,
  getSessionUser
};
