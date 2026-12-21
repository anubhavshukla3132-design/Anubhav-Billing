const express = require('express');
const router = express.Router();
const { listPurchases, createPurchase, deletePurchase } = require('../controllers/purchase.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');

router.use(requireAuth);
router.get('/', listPurchases);
router.post('/', createPurchase);
router.delete('/:id', requireRole('owner'), deletePurchase);

module.exports = router;
