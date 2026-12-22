const express = require('express');
const router = express.Router();
const { login, logout, getMe, getPublicBrand } = require('../controllers/auth.controller');
const { createRateLimiter } = require('../middleware/security.middleware');

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many login attempts. Please wait 15 minutes and try again.'
});

router.get('/brand', getPublicBrand);
router.post('/login', loginLimiter, login);
router.post('/logout', logout);
router.get('/me', getMe);

module.exports = router;
