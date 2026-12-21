const express = require('express');
const router = express.Router();
const {
  listUsers,
  createUser,
  toggleUserStatus,
  deleteUser,
  listAuditLogs
} = require('../controllers/user.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');

router.use(requireAuth);
router.use(requireRole('owner'));

router.get('/', listUsers);
router.post('/', createUser);
router.patch('/:id', toggleUserStatus);
router.delete('/:id', deleteUser);
router.get('/audit-logs', listAuditLogs);

module.exports = router;
