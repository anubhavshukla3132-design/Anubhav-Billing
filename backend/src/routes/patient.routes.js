const express = require('express');
const router = express.Router();
const {
  searchPatients,
  getPatients,
  getPatientHistory,
  deletePatient
} = require('../controllers/patient.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');

router.use(requireAuth);

router.get('/', getPatients);
router.get('/search', searchPatients);
router.get('/:id/history', getPatientHistory);
router.delete('/:id', requireRole('owner'), deletePatient);

module.exports = router;
