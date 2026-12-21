const express = require('express');
const router = express.Router();
const exportController = require('../controllers/export.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');

router.use(requireAuth);
router.get('/bills', exportController.exportBills);
router.get('/medicines', exportController.exportMedicines);
router.get('/gstr1', requireRole('owner'), exportController.exportGstr1);
router.get('/schedule-h1', exportController.exportScheduleH1);

module.exports = router;
