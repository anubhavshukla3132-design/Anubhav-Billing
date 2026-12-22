const express = require('express');
const router = express.Router();
const billController = require('../controllers/bill.controller');
const { downloadSavedBillPdf } = require('../controllers/pdf.controller');
const { requireRole } = require('../middleware/auth.middleware');

router.get('/', billController.getBills);
router.get('/doctors', billController.searchDoctors);
router.get('/:id', billController.getBillById);
router.get('/:id/pdf', downloadSavedBillPdf);
router.patch('/:id/payment', billController.updateBillPayment);
router.post('/:id/return', billController.returnBillItems);
router.delete('/:id', requireRole('owner'), billController.deleteBill);

module.exports = router;
