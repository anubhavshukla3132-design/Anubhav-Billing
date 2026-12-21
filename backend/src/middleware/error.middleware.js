function notFoundHandler(_req, res) {
  res.status(404).json({ error: 'Not found' });
}

function errorHandler(err, _req, res, _next) {
  const status = err.status || err.statusCode || 500;
  if (err.message === 'Not allowed by CORS') {
    return res.status(403).json({ error: 'CORS origin not allowed' });
  }

  console.error('Unhandled API error:', err);
  if (res.headersSent) return;

  const isProd = process.env.NODE_ENV === 'production';
  return res.status(status).json({
    error: status >= 500 && isProd ? 'Internal server error' : (err.message || 'Internal server error')
  });
}

module.exports = {
  notFoundHandler,
  errorHandler
};
