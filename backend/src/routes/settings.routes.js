const express = require('express');
const router = express.Router();
const {
  getSettings,
  updateSettings,
  exportBackup,
  restoreBackup
} = require('../controllers/settings.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');

router.use(requireAuth);
router.get('/', getSettings);
router.put('/', requireRole('owner'), updateSettings);
router.get('/backup', requireRole('owner'), exportBackup);
router.post('/restore', requireRole('owner'), restoreBackup);

module.exports = router;
