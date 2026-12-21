function requireAuth(req, res, next) {
  if (req.session && req.session.user) {
    return next();
  }
  return res.status(401).json({ error: 'Unauthorized' });
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session || !req.session.user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const userRole = req.session.user.role || 'owner';
    if (!roles.includes(userRole)) {
      return res.status(403).json({ error: 'Forbidden: Owner permission required for this action.' });
    }
    return next();
  };
}

module.exports = { requireAuth, requireRole };
