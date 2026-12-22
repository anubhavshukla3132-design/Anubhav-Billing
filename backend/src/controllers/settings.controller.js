const Settings = require('../models/Settings');
const Medicine = require('../models/Medicine');
const Patient = require('../models/Patient');
const Bill = require('../models/Bill');
const Purchase = require('../models/Purchase');
const { logAudit } = require('../utils/auditLogger');
const {
  getCachedSettings,
  setCachedSettings,
  invalidateSettingsCache,
  invalidateAnalyticsCache
} = require('../utils/appCache');

async function getOrCreateSettings() {
  const cached = getCachedSettings();
  if (cached) return cached;
  let doc = await Settings.findOne({ key: 'default' }).lean();
  if (!doc) {
    const created = await Settings.create({ key: 'default' });
    doc = created.toObject();
  }
  setCachedSettings(doc);
  return doc;
}

const getSettings = async (_req, res) => {
  try {
    const settings = await getOrCreateSettings();
    res.json(settings);
  } catch (err) {
    console.error('Error fetching settings:', err);
    res.status(500).json({ error: 'Failed to fetch store settings' });
  }
};

const updateSettings = async (req, res) => {
  try {
    const allowedFields = [
      'appBrandName',
      'storeName',
      'storeTagline',
      'storeAddress',
      'storePhone',
      'storeEmail',
      'gstin',
      'drugLicense1',
      'drugLicense2',
      'upiId',
      'signatoryName',
      'invoicePrefix',
      'lowStockThreshold',
      'blockExpiredBilling',
      'maxStaffDiscountPct',
      'showLogoOnBill',
      'showPaidStamp',
      'storeLogo',
      'jurisdictionCity',
      'termsLine1',
      'termsLine2',
      'invoiceThemeColor',
      'planName',
      'licenseKey'
    ];

    const updates = {};
    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        if (field === 'lowStockThreshold' || field === 'maxStaffDiscountPct') {
          const val = Number(req.body[field]);
          if (Number.isFinite(val) && val >= 0) updates[field] = val;
        } else if (['blockExpiredBilling', 'showLogoOnBill', 'showPaidStamp'].includes(field)) {
          updates[field] = Boolean(req.body[field]);
        } else if (field === 'storeLogo') {
          const logoVal = String(req.body[field] || '').trim();
          if (logoVal === '' || (logoVal.startsWith('data:image/') && logoVal.length <= 750000)) {
            updates[field] = logoVal;
          } else {
            return res.status(400).json({ error: 'Store logo must be an image under 500 KB.' });
          }
        } else if (field === 'invoiceThemeColor') {
          const color = String(req.body[field] || '').trim();
          if (/^#[0-9a-fA-F]{6}$/.test(color)) updates[field] = color;
        } else {
          updates[field] = String(req.body[field]).trim();
        }
      }
    }

    const updated = await Settings.findOneAndUpdate(
      { key: 'default' },
      { $set: updates, $setOnInsert: { key: 'default' } },
      { upsert: true, new: true }
    );
    setCachedSettings(updated.toObject());
    invalidateAnalyticsCache();

    await logAudit({
      req,
      action: 'SETTINGS_UPDATED',
      target: updated.storeName,
      details: 'Updated white-label branding & billing settings'
    });

    res.json(updated);
  } catch (err) {
    console.error('Error updating settings:', err);
    res.status(500).json({ error: 'Failed to update store settings' });
  }
};

const exportBackup = async (req, res) => {
  try {
    const [settings, medicines, patients, bills, purchases] = await Promise.all([
      Settings.findOne({ key: 'default' }).lean(),
      Medicine.find().lean(),
      Patient.find().lean(),
      Bill.find().lean(),
      Purchase.find().lean()
    ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      version: 2,
      settings,
      medicines,
      patients,
      bills,
      purchases
    };

    await logAudit({
      req,
      action: 'BACKUP_EXPORTED',
      target: settings?.storeName || 'Store',
      details: `${bills.length} bills, ${medicines.length} medicines, ${patients.length} patients`
    });

    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename=MedBill-Backup-${new Date().toISOString().slice(0, 10)}.json`
    );
    return res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    console.error('Backup export error:', err);
    return res.status(500).json({ error: 'Failed to export store backup' });
  }
};

const restoreBackup = async (req, res) => {
  try {
    const data = req.body || {};
    if (!data || typeof data !== 'object' || (!Array.isArray(data.medicines) && !Array.isArray(data.bills))) {
      return res.status(400).json({ error: 'Invalid backup JSON structure.' });
    }

    let restoredCounts = { medicines: 0, patients: 0, bills: 0, purchases: 0 };

    if (data.settings && typeof data.settings === 'object') {
      const { _id, __v, createdAt, updatedAt, ...restSettings } = data.settings;
      await Settings.findOneAndUpdate(
        { key: 'default' },
        { $set: { ...restSettings, key: 'default' } },
        { upsert: true }
      );
    }

    if (Array.isArray(data.medicines)) {
      for (const m of data.medicines) {
        if (!m.name) continue;
        await Medicine.findOneAndUpdate(
          { name: m.name, batchNo: m.batchNo || 'NA' },
          { $setOnInsert: m },
          { upsert: true }
        );
        restoredCounts.medicines += 1;
      }
    }

    if (Array.isArray(data.patients)) {
      for (const p of data.patients) {
        if (!p._id || !p.name) continue;
        await Patient.findOneAndUpdate({ _id: p._id }, { $setOnInsert: p }, { upsert: true });
        restoredCounts.patients += 1;
      }
    }

    if (Array.isArray(data.bills)) {
      for (const b of data.bills) {
        if (!b.invoiceNumber) continue;
        await Bill.findOneAndUpdate({ invoiceNumber: b.invoiceNumber }, { $setOnInsert: b }, { upsert: true });
        restoredCounts.bills += 1;
      }
    }

    if (Array.isArray(data.purchases)) {
      for (const pur of data.purchases) {
        if (!pur._id) continue;
        await Purchase.findOneAndUpdate({ _id: pur._id }, { $setOnInsert: pur }, { upsert: true });
        restoredCounts.purchases += 1;
      }
    }

    invalidateSettingsCache();
    invalidateAnalyticsCache();

    await logAudit({
      req,
      action: 'BACKUP_RESTORED',
      target: 'Store Database',
      details: `Merged ${restoredCounts.bills} bills, ${restoredCounts.medicines} medicines`
    });

    return res.json({ message: 'Backup merged successfully!', restoredCounts });
  } catch (err) {
    console.error('Backup restore error:', err);
    return res.status(500).json({ error: 'Failed to restore backup' });
  }
};

module.exports = {
  getOrCreateSettings,
  getSettings,
  updateSettings,
  exportBackup,
  restoreBackup
};
