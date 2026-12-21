const mongoose = require('mongoose');
const AuditLog = require('../models/AuditLog');

async function logAudit({ req, actor, role, action, target = '', details = '' }) {
  try {
    if (mongoose.connection.readyState !== 1) return;
    const resolvedActor = actor || req?.session?.user?.username || 'System';
    const resolvedRole = role || req?.session?.user?.role || 'owner';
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
