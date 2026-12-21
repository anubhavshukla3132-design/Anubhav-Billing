const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const { hashPassword } = require('./auth.controller');
const { logAudit } = require('../utils/auditLogger');

const listUsers = async (_req, res) => {
  try {
    const users = await User.find().select('-passwordHash').sort({ createdAt: -1 }).lean();
    res.json(users);
  } catch (err) {
    console.error('Error listing users:', err);
    res.status(500).json({ error: 'Failed to load staff accounts' });
  }
};

const createUser = async (req, res) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const name = String(req.body.name || '').trim();
    const password = String(req.body.password || '');
    const role = ['owner', 'staff'].includes(req.body.role) ? req.body.role : 'staff';

    if (!username || !name || password.length < 4) {
      return res.status(400).json({ error: 'Username, name, and password (min 4 chars) are required.' });
    }

    if (process.env.ADMIN_USERNAME && username === process.env.ADMIN_USERNAME.toLowerCase()) {
      return res.status(400).json({ error: 'Username reserved for primary admin.' });
    }

    const exists = await User.findOne({ username });
    if (exists) {
      return res.status(400).json({ error: `Username "${username}" already exists.` });
    }

    const user = await User.create({
      username,
      name,
      role,
      passwordHash: hashPassword(password),
      active: true
    });

    await logAudit({
      req,
      action: 'STAFF_CREATED',
      target: username,
      details: `Created ${role} account for ${name}`
    });

    const out = user.toObject();
    delete out.passwordHash;
    res.status(201).json(out);
  } catch (err) {
    console.error('Error creating user:', err);
    res.status(500).json({ error: 'Failed to create staff account' });
  }
};

const toggleUserStatus = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (req.body.active !== undefined) user.active = Boolean(req.body.active);
    if (req.body.role && ['owner', 'staff'].includes(req.body.role)) user.role = req.body.role;
    if (req.body.password && String(req.body.password).length >= 4) {
      user.passwordHash = hashPassword(req.body.password);
    }

    await user.save();
    await logAudit({
      req,
      action: 'STAFF_UPDATED',
      target: user.username,
      details: `role=${user.role}, active=${user.active}`
    });

    const out = user.toObject();
    delete out.passwordHash;
    res.json(out);
  } catch (err) {
    console.error('Error updating user:', err);
    res.status(500).json({ error: 'Failed to update staff account' });
  }
};

const deleteUser = async (req, res) => {
  try {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    await logAudit({
      req,
      action: 'STAFF_DELETED',
      target: user.username,
      details: `Deleted staff account (${user.name})`
    });

    res.json({ message: 'Staff account deleted' });
  } catch (err) {
    console.error('Error deleting user:', err);
    res.status(500).json({ error: 'Failed to delete staff account' });
  }
};

const listAuditLogs = async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(10, parseInt(req.query.limit, 10) || 60));
    const logs = await AuditLog.find().sort({ createdAt: -1 }).limit(limit).lean();
    res.json(logs);
  } catch (err) {
    console.error('Error fetching audit logs:', err);
    res.status(500).json({ error: 'Failed to load audit logs' });
  }
};

module.exports = {
  listUsers,
  createUser,
  toggleUserStatus,
  deleteUser,
  listAuditLogs
};
