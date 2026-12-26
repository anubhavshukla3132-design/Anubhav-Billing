const mongoose = require('mongoose');
const AuditLog = require('../models/AuditLog');
const { getSessionUser } = require('./sessionToken');

async function logAudit({ req, actor, role, action, target = '', details = '' }) {
  try {
    if (mongoose.connection.readyState !== 1) return;
    const sessionUser = getSessionUser(req);
    const resolvedActor = actor || sessionUser?.username || 'System';
    const resolvedRole = role || sessionUser?.role || 'owner';
    await AuditLog.create({
      actor: resolvedActor,
      role: resolvedRole,
      action,
      target: String(target || ''),
      details: String(details || '')
    });
  } catch (err) {
    console.warn('Audit log write skipped:', err.message);
  }
}

module.exports = { logAudit };
