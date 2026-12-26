const Purchase = require('../models/Purchase');
const Medicine = require('../models/Medicine');
const { escapeRegex, round2 } = require('../utils/billingMath');
const { logAudit } = require('../utils/auditLogger');
const { getSessionUser } = require('../utils/sessionToken');
const { invalidateAnalyticsCache } = require('../utils/appCache');

const listPurchases = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const search = String(req.query.search || '').trim();

    const query = search
      ? {
          $or: [
            { supplierName: { $regex: escapeRegex(search), $options: 'i' } },
            { supplierInvoiceNo: { $regex: escapeRegex(search), $options: 'i' } }
          ]
        }
      : {};

    const [total, data] = await Promise.all([
      Purchase.countDocuments(query),
      Purchase.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
    ]);

    res.json({
      data,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  } catch (err) {
    console.error('Error fetching purchases:', err);
    res.status(500).json({ error: 'Failed to load purchase entries' });
  }
};

const createPurchase = async (req, res) => {
  try {
    const supplierName = String(req.body.supplierName || '').trim();
    const supplierInvoiceNo = String(req.body.supplierInvoiceNo || '').trim();
    const supplierPhone = String(req.body.supplierPhone || '').trim();
    const purchaseDate = String(req.body.purchaseDate || '').trim();
    const paymentStatus = req.body.paymentStatus === 'Credit' ? 'Credit' : 'Paid';
    const notes = String(req.body.notes || '').trim();
    const rawItems = Array.isArray(req.body.items) ? req.body.items : [];

    if (!supplierName || !supplierInvoiceNo || rawItems.length === 0) {
      return res.status(400).json({ error: 'Supplier name, invoice number, and at least one item are required.' });
    }

    const validItems = [];
    let totalAmount = 0;

    for (const row of rawItems) {
      const name = String(row.name || '').trim().toUpperCase();
      const qty = Number(row.quantity) || 0;
      const freeQty = Math.max(0, Number(row.freeQty) || 0);
      const purchasePrice = Number(row.purchasePrice);
      const mrp = Number(row.mrp);

      if (!name || qty <= 0 || !Number.isFinite(purchasePrice) || purchasePrice < 0 || !Number.isFinite(mrp) || mrp < 0) {
        continue;
      }

      const batchNo = (String(row.batchNo || 'NA').trim() || 'NA').toUpperCase();
      const packing = (String(row.packing || '10 T').trim() || '10 T').toUpperCase();
      const exp = String(row.exp || '12/26').trim() || '12/26';
      const barcode = String(row.barcode || '').trim();
      const hsn = String(row.hsn || '').trim();
      const gstRate = Number.isFinite(Number(row.gstRate)) ? Math.min(100, Math.max(0, Number(row.gstRate))) : 0;

      // Stock added includes billed quantity + free units
      const stockToAdd = qty + freeQty;
      const lineTotalCost = round2(qty * purchasePrice);
      totalAmount += lineTotalCost;

      let med = await Medicine.findOne({
        name: new RegExp(`^${escapeRegex(name)}$`, 'i'),
        batchNo: new RegExp(`^${escapeRegex(batchNo)}$`, 'i')
      });

      if (med) {
        med.stock = (Number(med.stock) || 0) + stockToAdd;
        med.price = mrp;
        med.purchasePrice = purchasePrice;
        med.packing = packing;
        med.exp = exp;
        if (barcode) med.barcode = barcode;
        if (hsn) med.hsn = hsn;
        if (gstRate > 0) med.gstRate = gstRate;
        await med.save();
      } else {
        med = await Medicine.create({
          name,
          batchNo,
          packing,
          exp,
          barcode,
          hsn,
          gstRate,
          price: mrp,
          purchasePrice,
          stock: stockToAdd
        });
      }

      validItems.push({
        medicineId: med._id,
        name: med.name,
        batchNo: med.batchNo,
        packing: med.packing,
        exp: med.exp,
        barcode: med.barcode,
        hsn: med.hsn,
        gstRate: med.gstRate,
        quantity: qty,
        freeQty,
        purchasePrice,
        mrp,
        totalCost: lineTotalCost
      });
    }

    if (validItems.length === 0) {
      return res.status(400).json({ error: 'No valid medicine items in purchase entry.' });
    }

    const purchase = await Purchase.create({
      supplierName,
      supplierPhone,
      supplierInvoiceNo,
      purchaseDate,
      items: validItems,
      totalAmount: round2(totalAmount),
      paymentStatus,
      notes,
      createdBy: getSessionUser(req)?.username || 'Admin'
    });

    invalidateAnalyticsCache();

    await logAudit({
      req,
      action: 'PURCHASE_ADDED',
      target: `${supplierName} #${supplierInvoiceNo}`,
      details: `${validItems.length} items stocked, total ₹${round2(totalAmount).toFixed(2)}`
    });

    res.status(201).json(purchase);
  } catch (err) {
    console.error('Error creating purchase:', err);
    res.status(500).json({ error: 'Failed to save purchase entry' });
  }
};

const deletePurchase = async (req, res) => {
  try {
    const purchase = await Purchase.findByIdAndDelete(req.params.id);
    if (!purchase) return res.status(404).json({ error: 'Purchase entry not found' });

    // Rollback added stock if available
    for (const item of purchase.items || []) {
      const qtyToRevert = (Number(item.quantity) || 0) + (Number(item.freeQty) || 0);
      if (qtyToRevert > 0 && item.medicineId) {
        const med = await Medicine.findById(item.medicineId);
        if (med) {
          med.stock = Math.max(0, (Number(med.stock) || 0) - qtyToRevert);
          await med.save();
        }
      }
    }

    invalidateAnalyticsCache();

    await logAudit({
      req,
      action: 'PURCHASE_DELETED',
      target: `${purchase.supplierName} #${purchase.supplierInvoiceNo}`,
      details: `Reverted ₹${purchase.totalAmount}`
    });

    res.json({ message: 'Purchase deleted and stock adjusted' });
  } catch (err) {
    console.error('Error deleting purchase:', err);
    res.status(500).json({ error: 'Failed to delete purchase' });
  }
};

module.exports = {
  listPurchases,
  createPurchase,
  deletePurchase
};
