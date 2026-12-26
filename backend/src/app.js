const express = require('express');
const session = require('express-session');
const cors = require('cors');
const pdfRoutes = require('./routes/pdf.routes');
const authRoutes = require('./routes/auth.routes');
const medicineRoutes = require('./routes/medicine.routes');
const billRoutes = require('./routes/bill.routes');
const analyticsRoutes = require('./routes/analytics.routes');
const patientRoutes = require('./routes/patient.routes');
const exportRoutes = require('./routes/export.routes');
const settingsRoutes = require('./routes/settings.routes');
const purchaseRoutes = require('./routes/purchase.routes');
const userRoutes = require('./routes/user.routes');
const { requireAuth } = require('./middleware/auth.middleware');
const { securityHeaders, sanitizeRequest, createRateLimiter } = require('./middleware/security.middleware');
const { notFoundHandler, errorHandler } = require('./middleware/error.middleware');
const MongoSessionStore = require('./utils/mongoSessionStore');
const { getSessionSecret, verifySessionToken } = require('./utils/sessionToken');

const app = express();
app.set('trust proxy', 1);

const isProd = process.env.NODE_ENV === 'production';
const FRONTEND_ORIGIN =
  process.env.FRONTEND_ORIGIN ||
  process.env.CLIENT_ORIGIN ||
  'https://anubhav-billing.onrender.com,http://localhost:5173,http://127.0.0.1:5173';

const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
  if (isProd) {
    throw new Error('SESSION_SECRET must be configured in production.');
  }
  console.warn('⚠️ SESSION_SECRET is not set; using temporary development secret.');
}

app.use(securityHeaders);

const allowlist = FRONTEND_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
app.use(
  cors({
    origin(origin, cb) {
      if (!origin) return cb(null, true);
      if (allowlist.includes(origin)) return cb(null, true);
      console.warn('CORS blocked for origin:', origin);
      return cb(new Error('Not allowed by CORS'));
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
  })
);

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(sanitizeRequest);

const apiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 200,
  message: 'Too many requests. Please slow down and try again.'
});
const pdfLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many PDF requests. Please wait a minute and try again.'
});
app.use('/api', apiLimiter);
app.use('/api/generate-pdf', pdfLimiter);

const sessionTtlMs = 24 * 60 * 60 * 1000;
const sessionStore = new MongoSessionStore({ ttlMs: sessionTtlMs });
const effectiveSessionSecret = getSessionSecret();
app.use(
  session({
    store: sessionStore,
    secret: effectiveSessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    name: 'adarsh.sid',
    cookie: {
      maxAge: sessionTtlMs,
      httpOnly: true,
      sameSite: isProd ? 'none' : 'lax',
      secure: isProd
    }
  })
);

// Fallback for browsers that block cross-site cookies (Chrome Incognito, Safari ITP, Brave).
// Validates the HMAC-signed session ID against the same MongoSessionStore so logout/expiry apply identically.
app.use((req, _res, next) => {
  if (req.session && req.session.user) return next();
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return next();
  const token = authHeader.slice(7).trim();
  const sid = verifySessionToken(token, effectiveSessionSecret);
  if (!sid) return next();
  sessionStore.get(sid, (err, sess) => {
    if (err || !sess || !sess.user) return next();
    req.authUser = sess.user;
    req.authSessionId = sid;
    sessionStore.touch(sid, sess, () => {});
    return next();
  });
});

app.use('/auth', authRoutes);

app.use('/api/medicines', medicineRoutes);
app.use('/api/bills', requireAuth, billRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/export', exportRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/purchases', purchaseRoutes);
app.use('/api/users', userRoutes);
app.use('/api', requireAuth, pdfRoutes);

app.get('/', (_req, res) => {
  res.json({ ok: true, service: 'MedBill Pro API' });
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, uptime: process.uptime() });
});

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
