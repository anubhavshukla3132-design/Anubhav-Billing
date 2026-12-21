const express = require('express');
const router = express.Router();
const { getAnalytics, getZReport, downloadZReportPdf } = require('../controllers/analytics.controller');
const { requireAuth } = require('../middleware/auth.middleware');

router.use(requireAuth);
router.get('/', getAnalytics);
router.get('/z-report', getZReport);
router.get('/z-report/pdf', downloadZReportPdf);

module.exports = router;
