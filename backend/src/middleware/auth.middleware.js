const { getSessionUser } = require('../utils/sessionToken');

function requireAuth(req, res, next) {
  if (getSessionUser(req)) {
    return next();
  }
  return res.status(401).json({ error: 'Unauthorized' });
}

function requireRole(...roles) {
  return (req, res, next) => {
    const user = getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const userRole = user.role || 'owner';
    if (!roles.includes(userRole)) {
      return res.status(403).json({ error: 'Forbidden: Owner permission required for this action.' });
    }
    return next();
  };
}

module.exports = { requireAuth, requireRole };
