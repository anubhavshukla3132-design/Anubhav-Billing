const Medicine = require('../models/Medicine');
const { getOrCreateSettings } = require('./settings.controller');
const { escapeRegex, getExpiryStatus, parseExpiryDate, round2 } = require('../utils/billingMath');
const { logAudit } = require('../utils/auditLogger');
const { getSessionUser } = require('../utils/sessionToken');
const { invalidateAnalyticsCache } = require('../utils/appCache');

// Sort batches using FEFO (First Expiry, First Out):
// 1) In-stock & non-expired first, earliest expiry date first
// 2) Out-of-stock next
// 3) Expired last
function sortFefoMedicines(list) {
  const now = new Date();
  return [...list].sort((a, b) => {
    const aStatus = getExpiryStatus(a.exp, now);
    const bStatus = getExpiryStatus(b.exp, now);
    const aExpired = aStatus === 'expired' ? 1 : 0;
    const bExpired = bStatus === 'expired' ? 1 : 0;
    if (aExpired !== bExpired) return aExpired - bExpired;

    const aEmpty = (Number(a.stock) || 0) <= 0 ? 1 : 0;
    const bEmpty = (Number(b.stock) || 0) <= 0 ? 1 : 0;
    if (aEmpty !== bEmpty) return aEmpty - bEmpty;

    const aExp = parseExpiryDate(a.exp)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const bExp = parseExpiryDate(b.exp)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    if (aExp !== bExp) return aExp - bExp;

    return String(a.name).localeCompare(String(b.name));
  });
}

const SEARCH_PROJECTION = 'name price purchasePrice stock packing batchNo exp barcode hsn gstRate scheduleType';

let backfillDone = false;
let backfillPromise = null;

async function ensureLowerFieldsBackfilled() {
  if (backfillDone) return;
  if (!backfillPromise) {
    backfillPromise = (async () => {
      const missing = await Medicine.find({
        $or: [{ nameLower: { $exists: false } }, { batchNoLower: { $exists: false } }]
      })
        .select('_id name batchNo')
        .lean();

      if (missing.length > 0) {
        const ops = missing.map((m) => ({
          updateOne: {
            filter: { _id: m._id },
            update: {
              $set: {
                nameLower: String(m.name || '').trim().toLowerCase(),
                batchNoLower: String(m.batchNo || '').trim().toLowerCase()
              }
            }
          }
        }));
        await Medicine.bulkWrite(ops, { ordered: false });
      }
      backfillDone = true;
    })().catch((err) => {
      backfillPromise = null;
      console.error('Medicine lower-field backfill error:', err);
    });
  }
  await backfillPromise;
}

// @desc    Autocomplete search medicines by name, batchNo, or barcode with FEFO ranking
// @route   GET /api/medicines/search
// @access  Private
const searchMedicines = async (req, res) => {
  try {
    await ensureLowerFieldsBackfilled();

    const q = String(req.query.q || '').trim();
    const qLower = q.toLowerCase();
    let raw = [];

    if (!qLower) {
      raw = await Medicine.find({ stock: { $gt: 0 } })
        .select(SEARCH_PROJECTION)
        .sort({ nameLower: 1 })
        .limit(20)
        .lean();
      if (raw.length === 0) {
        raw = await Medicine.find().select(SEARCH_PROJECTION).sort({ nameLower: 1 }).limit(20).lean();
      }
    } else {
      const safeLower = escapeRegex(qLower);

      // 1) Fast exact barcode lookup (uses barcode index)
      const barcodeMatches = await Medicine.find({ barcode: q })
        .select(SEARCH_PROJECTION)
        .limit(10)
        .lean();

      // 2) Indexed prefix search on nameLower / batchNoLower (B-tree IXSCAN, O(log N))
      const prefixMatches = await Medicine.find({
        $or: [
          { nameLower: { $regex: `^${safeLower}` } },
          { batchNoLower: { $regex: `^${safeLower}` } }
        ]
      })
        .select(SEARCH_PROJECTION)
        .sort({ stock: -1, nameLower: 1 })
        .limit(30)
        .lean();

      const seenIds = new Set();
      for (const m of [...barcodeMatches, ...prefixMatches]) {
        const id = String(m._id);
        if (!seenIds.has(id)) {
          seenIds.add(id);
          raw.push(m);
        }
      }

      // 3) Substring fallback only when prefix matches are few (e.g. searching "650" for "Dolo 650")
      if (raw.length < 10 && qLower.length >= 2) {
        const fallbackMatches = await Medicine.find({
          _id: { $nin: Array.from(seenIds) },
          nameLower: { $regex: safeLower }
        })
          .select(SEARCH_PROJECTION)
          .sort({ stock: -1, nameLower: 1 })
          .limit(20 - raw.length)
          .lean();

        raw.push(...fallbackMatches);
      }
    }

    const sorted = sortFefoMedicines(raw).slice(0, 20);

    // Tag first valid non-expired, in-stock batch per medicine name as FEFO recommended
    const seenRecommended = new Set();
    const now = new Date();
    const enriched = sorted.map((m) => {
      const key = String(m.name || '').toLowerCase();
      const valid = (Number(m.stock) || 0) > 0 && getExpiryStatus(m.exp, now) !== 'expired';
      let fefoRecommended = false;
      if (valid && !seenRecommended.has(key)) {
        seenRecommended.add(key);
        fefoRecommended = true;
      }
      return { ...m, fefoRecommended };
    });

    res.status(200).json(enriched);
  } catch (error) {
    console.error('Error in searchMedicines:', error);
    res.status(500).json({ error: 'Server Error searching medicines' });
  }
};

// @desc    Add a new medicine (or batch) to inventory
// @route   POST /api/medicines
// @access  Private
const addMedicine = async (req, res) => {
  try {
    const name = String(req.body.name || '').trim().toUpperCase();
    const price = Number(req.body.price);
    const purchasePrice = req.body.purchasePrice !== undefined && req.body.purchasePrice !== '' ? Number(req.body.purchasePrice) : 0;
    const stock = req.body.stock !== undefined && req.body.stock !== '' ? Number(req.body.stock) : 0;
    const packing = String(req.body.packing || '10 T').trim().toUpperCase();
    const batchNo = (String(req.body.batchNo || 'NA').trim() || 'NA').toUpperCase();
    const exp = String(req.body.exp || '12/26').trim();
    const barcode = String(req.body.barcode || '').trim();
    const hsn = String(req.body.hsn || '').trim();
    const gstRate = req.body.gstRate !== undefined && req.body.gstRate !== '' ? Number(req.body.gstRate) : 0;
    const scheduleType = ['OTC', 'H', 'H1', 'X'].includes(req.body.scheduleType) ? req.body.scheduleType : 'OTC';
    const description = String(req.body.description || '').trim().toUpperCase();

    if (!name || !Number.isFinite(price) || price < 0) {
      return res.status(400).json({ error: 'Valid medicine name and non-negative price are required.' });
    }
    if (!Number.isFinite(stock) || stock < 0) {
      return res.status(400).json({ error: 'Stock must be a non-negative number.' });
    }

    const existing = await Medicine.findOne({
      name: new RegExp(`^${escapeRegex(name)}$`, 'i'),
      batchNo: new RegExp(`^${escapeRegex(batchNo)}$`, 'i')
    });
    if (existing) {
      return res.status(400).json({ error: `Medicine "${name}" with batch "${batchNo}" already exists.` });
    }

    const newMedicine = await Medicine.create({
      name,
      price,
      purchasePrice: Number.isFinite(purchasePrice) && purchasePrice >= 0 ? purchasePrice : 0,
      description,
      stock,
      packing,
      batchNo,
      exp,
      barcode,
      hsn,
      scheduleType,
      gstRate: Number.isFinite(gstRate) ? Math.min(100, Math.max(0, gstRate)) : 0
    });
    invalidateAnalyticsCache();
    res.status(201).json(newMedicine);
  } catch (error) {
    console.error('Error in addMedicine:', error);
    res.status(500).json({ error: 'Server Error adding medicine' });
  }
};

// @desc    Get all medicines (paginated + optional filter)
// @route   GET /api/medicines
// @access  Private
const getMedicines = async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const filter = String(req.query.filter || 'all').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const isOwner = (getSessionUser(req)?.role || 'owner') === 'owner';

    const settings = await getOrCreateSettings().catch(() => ({ lowStockThreshold: 20 }));
    const lowStockThreshold = Number(settings?.lowStockThreshold) > 0 ? Number(settings.lowStockThreshold) : 20;

    const query = {};
    const andClauses = [];
    if (search) {
      const safe = escapeRegex(search);
      andClauses.push({
        $or: [
          { name: { $regex: safe, $options: 'i' } },
          { batchNo: { $regex: safe, $options: 'i' } },
          { barcode: { $regex: safe, $options: 'i' } },
          { hsn: { $regex: safe, $options: 'i' } }
        ]
      });
    }

    if (filter === 'schedule_h1') {
      query.scheduleType = { $in: ['H', 'H1', 'X'] };
    } else if (filter === 'missing_cost') {
      andClauses.push({
        $or: [{ purchasePrice: { $exists: false } }, { purchasePrice: { $lte: 0 } }]
      });
    }

    if (andClauses.length === 1) {
      Object.assign(query, andClauses[0]);
    } else if (andClauses.length > 1) {
      query.$and = andClauses;
    }

    const summaryPromise = isOwner
      ? Medicine.aggregate([
          {
            $group: {
              _id: null,
              totalSkus: { $sum: 1 },
              missingCostCount: {
                $sum: {
                  $cond: [{ $lte: [{ $ifNull: ['$purchasePrice', 0] }, 0] }, 1, 0]
                }
              },
              totalCostValue: {
                $sum: {
                  $multiply: [
                    { $max: [0, { $ifNull: ['$stock', 0] }] },
                    { $max: [0, { $ifNull: ['$purchasePrice', 0] }] }
                  ]
                }
              },
              totalMrpValue: {
                $sum: {
                  $multiply: [
                    { $max: [0, { $ifNull: ['$stock', 0] }] },
                    { $max: [0, { $ifNull: ['$price', 0] }] }
                  ]
                }
              }
            }
          }
        ])
      : Promise.resolve([]);

    const formatSummary = (agg) => {
      const s = agg?.[0];
      if (!isOwner || !s) return undefined;
      return {
        totalSkus: s.totalSkus || 0,
        missingCostCount: s.missingCostCount || 0,
        totalCostValue: round2(s.totalCostValue || 0),
        totalMrpValue: round2(s.totalMrpValue || 0)
      };
    };

    if (filter === 'low_stock') {
      query.stock = { $lt: lowStockThreshold };
      const [total, medicines, summaryAgg] = await Promise.all([
        Medicine.countDocuments(query),
        Medicine.find(query)
          .sort({ stock: 1, name: 1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        summaryPromise
      ]);
      return res.status(200).json({
        data: medicines,
        total,
        page,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        lowStockThreshold,
        summary: formatSummary(summaryAgg)
      });
    }

    if (filter === 'expiring' || filter === 'expired') {
      const [all, summaryAgg] = await Promise.all([
        Medicine.find(query).sort({ name: 1 }).lean(),
        summaryPromise
      ]);
      const targetStatus = filter === 'expired' ? 'expired' : 'expiring_soon';
      const filtered = all.filter((m) => getExpiryStatus(m.exp) === targetStatus);
      const total = filtered.length;
      const paged = filtered.slice((page - 1) * limit, page * limit);
      return res.status(200).json({
        data: paged,
        total,
        page,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        lowStockThreshold,
        summary: formatSummary(summaryAgg)
      });
    }

    const [total, medicines, summaryAgg] = await Promise.all([
      Medicine.countDocuments(query),
      Medicine.find(query)
        .sort({ name: 1, batchNo: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      summaryPromise
    ]);

    return res.status(200).json({
      data: medicines,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      lowStockThreshold,
      summary: formatSummary(summaryAgg)
    });
  } catch (error) {
    console.error('Error fetching medicines:', error);
    return res.status(500).json({ error: 'Failed to fetch medicines' });
  }
};

// @desc    Update a medicine
// @route   PUT /api/medicines/:id
// @access  Private
const updateMedicine = async (req, res) => {
  try {
    const allowed = ['name', 'price', 'purchasePrice', 'description', 'stock', 'packing', 'batchNo', 'exp', 'barcode', 'hsn', 'gstRate', 'scheduleType'];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        if (['price', 'purchasePrice', 'stock', 'gstRate'].includes(key)) {
          const val = Number(req.body[key] === '' ? 0 : req.body[key]);
          if (!Number.isFinite(val) || val < 0) {
            return res.status(400).json({ error: `Invalid numeric value for ${key}.` });
          }
          updates[key] = val;
        } else if (['name', 'packing', 'batchNo', 'description'].includes(key)) {
          updates[key] = String(req.body[key]).trim().toUpperCase();
        } else {
          updates[key] = String(req.body[key]).trim();
        }
      }
    }

    const updated = await Medicine.findByIdAndUpdate(req.params.id, { $set: updates }, { new: true, runValidators: true });
    if (!updated) return res.status(404).json({ error: 'Medicine not found' });
    invalidateAnalyticsCache();
    res.status(200).json(updated);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ error: 'Another medicine entry already uses this Name + Batch No.' });
    }
    console.error('Error updating medicine:', error);
    res.status(500).json({ error: 'Failed to update medicine' });
  }
};

// @desc    Delete a medicine
// @route   DELETE /api/medicines/:id
// @access  Private
const deleteMedicine = async (req, res) => {
  try {
    const deleted = await Medicine.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Medicine not found' });
    invalidateAnalyticsCache();
    await logAudit({ req, action: 'MEDICINE_DELETED', target: deleted.name, details: `Batch ${deleted.batchNo}` });
    res.status(200).json({ message: 'Medicine deleted successfully' });
  } catch (error) {
    console.error('Error deleting medicine:', error);
    res.status(500).json({ error: 'Failed to delete medicine' });
  }
};

// @desc    Bulk import/upsert medicines from parsed CSV rows
// @route   POST /api/medicines/import
// @access  Private
const importMedicines = async (req, res) => {
  try {
    const rows = Array.isArray(req.body.medicines) ? req.body.medicines : [];
    if (!rows.length) {
      return res.status(400).json({ error: 'No medicine rows provided for import.' });
    }
    if (rows.length > 2000) {
      return res.status(400).json({ error: 'Maximum 2000 rows allowed per import.' });
    }

    let inserted = 0;
    let updated = 0;
    const skipped = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const name = String(row.name || '').trim().toUpperCase();
      const price = Number(row.price);
      if (!name || !Number.isFinite(price) || price < 0) {
        skipped.push({ row: i + 1, reason: 'Missing valid name or price' });
        continue;
      }

      const batchNo = (String(row.batchNo || 'NA').trim() || 'NA').toUpperCase();
      const stock = Number.isFinite(Number(row.stock)) && Number(row.stock) >= 0 ? Number(row.stock) : 0;
      const purchasePrice = Number.isFinite(Number(row.purchasePrice)) && Number(row.purchasePrice) >= 0 ? Number(row.purchasePrice) : 0;
      const packing = (String(row.packing || '10 T').trim() || '10 T').toUpperCase();
      const exp = String(row.exp || '12/26').trim() || '12/26';
      const barcode = String(row.barcode || '').trim();
      const hsn = String(row.hsn || '').trim();
      const gstRate = Number.isFinite(Number(row.gstRate)) ? Math.min(100, Math.max(0, Number(row.gstRate))) : 0;

      const existing = await Medicine.findOne({
        name: new RegExp(`^${escapeRegex(name)}$`, 'i'),
        batchNo: new RegExp(`^${escapeRegex(batchNo)}$`, 'i')
      });

      if (existing) {
        existing.price = price;
        if (purchasePrice > 0) existing.purchasePrice = purchasePrice;
        existing.stock = stock;
        existing.packing = packing;
        existing.exp = exp;
        if (barcode) existing.barcode = barcode;
        existing.hsn = hsn;
        existing.gstRate = gstRate;
        await existing.save();
        updated += 1;
      } else {
        await Medicine.create({ name, batchNo, price, purchasePrice, stock, packing, exp, barcode, hsn, gstRate });
        inserted += 1;
      }
    }

    invalidateAnalyticsCache();

    await logAudit({
      req,
      action: 'INVENTORY_IMPORTED',
      target: `${inserted + updated} medicines`,
      details: `Inserted ${inserted}, updated ${updated}`
    });

    res.status(200).json({
      message: `Imported ${inserted} new, updated ${updated} existing medicines.`,
      inserted,
      updated,
      skipped
    });
  } catch (error) {
    console.error('Error importing medicines:', error);
    res.status(500).json({ error: 'Failed to import medicines' });
  }
};

module.exports = {
  searchMedicines,
  addMedicine,
  getMedicines,
  updateMedicine,
  deleteMedicine,
  importMedicines
};
