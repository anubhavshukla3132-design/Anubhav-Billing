const Bill = require('../models/Bill');
const Patient = require('../models/Patient');
const Medicine = require('../models/Medicine');
const { escapeRegex, round2, unitsPerPack } = require('../utils/billingMath');
const { logAudit } = require('../utils/auditLogger');
const { invalidateAnalyticsCache } = require('../utils/appCache');

// Get unique doctor names from past bills for autocomplete (deduped case-insensitively)
const doctorSearchCache = new Map();
const DOCTOR_CACHE_TTL_MS = 30 * 1000;

exports.searchDoctors = async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const cacheKey = q.toLowerCase();
    const cached = doctorSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < DOCTOR_CACHE_TTL_MS) {
      return res.json(cached.data);
    }

    const match = {
      doctorName: { $exists: true, $type: 'string', $ne: '' }
    };
    if (q) {
      match.doctorName = { $regex: escapeRegex(q), $options: 'i' };
    }

    const results = await Bill.aggregate([
      { $match: match },
      { $project: { _id: 0, raw: { $trim: { input: '$doctorName' } } } },
      { $match: { raw: { $nin: ['', '-', 'N/A', 'n/a', 'Dr', 'dr', 'DR', 'Dr.', 'dr.'] } } },
      {
        $group: {
          _id: { $toLower: '$raw' },
          name: { $first: '$raw' },
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1, name: 1 } },
      { $limit: 10 },
      { $project: { _id: 0, name: 1, count: 1 } }
    ]);

    if (doctorSearchCache.size >= 50) {
      const oldestKey = doctorSearchCache.keys().next().value;
      doctorSearchCache.delete(oldestKey);
    }
    doctorSearchCache.set(cacheKey, { data: results, ts: Date.now() });
    return res.json(results);
  } catch (error) {
    console.error('Error searching doctors:', error);
    return res.status(500).json({ error: 'Failed to search doctors' });
  }
};

// Get all bills with search, Khata filter, date & status filtering, and DB pagination
exports.getBills = async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const paymentStatus = String(req.query.paymentStatus || '').trim();
    const khataOnly = req.query.khataOnly === 'true';
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));

    const query = {};

    if (search) {
      const safe = escapeRegex(search);
      const matchingPatients = await Patient.find({
        $or: [
          { name: { $regex: safe, $options: 'i' } },
          { phone: { $regex: safe, $options: 'i' } }
        ]
      })
        .select('_id')
        .lean();

      const patientIds = matchingPatients.map((p) => p._id);
      query.$or = [
        { invoiceNumber: { $regex: safe, $options: 'i' } },
        { 'patientSnapshot.name': { $regex: safe, $options: 'i' } },
        { 'patientSnapshot.phone': { $regex: safe, $options: 'i' } },
        ...(patientIds.length ? [{ patient: { $in: patientIds } }] : [])
      ];
    }

    const andFilters = [];
    if (query.$or) {
      andFilters.push({ $or: query.$or });
      delete query.$or;
    }

    if (khataOnly) {
      query.paymentStatus = { $in: ['Pending', 'Partial'] };
    } else if (paymentStatus === 'Paid') {
      andFilters.push({ $or: [{ paymentStatus: 'Paid' }, { paymentStatus: { $exists: false } }] });
    } else if (paymentStatus && ['Pending', 'Partial'].includes(paymentStatus)) {
      query.paymentStatus = paymentStatus;
    }

    if (andFilters.length === 1) {
      Object.assign(query, andFilters[0]);
    } else if (andFilters.length > 1) {
      query.$and = andFilters;
    }

    if (from || to) {
      query.createdAt = {};
      if (from) query.createdAt.$gte = new Date(`${from}T00:00:00.000+05:30`);
      if (to) query.createdAt.$lte = new Date(`${to}T23:59:59.999+05:30`);
    }

    const [total, bills] = await Promise.all([
      Bill.countDocuments(query),
      Bill.find(query)
        .populate('patient')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
    ]);

    res.json({
      data: bills,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  } catch (error) {
    console.error('Error fetching bills:', error);
    res.status(500).json({ error: 'Failed to fetch bills' });
  }
};

// Get single bill details
exports.getBillById = async (req, res) => {
  try {
    const bill = await Bill.findById(req.params.id).populate('patient').lean();
    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }
    res.json(bill);
  } catch (error) {
    console.error('Error fetching bill:', error);
    res.status(500).json({ error: 'Failed to fetch bill' });
  }
};

// Update bill payment status or record partial Khata installment
exports.updateBillPayment = async (req, res) => {
  try {
    const bill = await Bill.findById(req.params.id);
    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }

    const { paymentMode, paymentStatus, paidAmount, addAmount, note } = req.body || {};
    const effectiveTotal = Math.max(0, round2((bill.finalTotal || 0) - (bill.returnedTotal || 0)));
    const actor = req.session?.user?.username || 'Admin';
    const mode = ['Cash', 'UPI', 'Card', 'Credit'].includes(paymentMode) ? paymentMode : bill.paymentMode || 'Cash';

    if (addAmount !== undefined && Number(addAmount) > 0) {
      const increment = round2(Number(addAmount));
      const newPaid = Math.min(effectiveTotal, round2((bill.paidAmount || 0) + increment));
      bill.paidAmount = newPaid;
      bill.paymentMode = mode === 'Credit' ? 'Cash' : mode;
      bill.paymentStatus = newPaid >= effectiveTotal ? 'Paid' : 'Partial';
      bill.paymentHistory.push({
        amount: increment,
        mode: bill.paymentMode,
        date: new Date(),
        note: String(note || 'Khata payment collected').trim(),
        recordedBy: actor
      });
    } else {
      if (paymentMode && ['Cash', 'UPI', 'Card', 'Credit'].includes(paymentMode)) {
        bill.paymentMode = paymentMode;
      }
      if (paymentStatus && ['Paid', 'Pending', 'Partial'].includes(paymentStatus)) {
        bill.paymentStatus = paymentStatus;
        if (paymentStatus === 'Paid') {
          const collectedNow = Math.max(0, round2(effectiveTotal - (bill.paidAmount || 0)));
          bill.paidAmount = effectiveTotal;
          if (collectedNow > 0) {
            bill.paymentHistory.push({
              amount: collectedNow,
              mode: bill.paymentMode === 'Credit' ? 'Cash' : bill.paymentMode,
              date: new Date(),
              note: String(note || 'Marked full paid').trim(),
              recordedBy: actor
            });
          }
        } else if (paymentStatus === 'Pending') {
          bill.paidAmount = 0;
        } else if (paidAmount !== undefined) {
          bill.paidAmount = Math.min(effectiveTotal, Math.max(0, round2(Number(paidAmount) || 0)));
        }
      }
    }

    await bill.save();
    invalidateAnalyticsCache();
    await logAudit({
      req,
      action: 'PAYMENT_COLLECTED',
      target: bill.invoiceNumber,
      details: `Status=${bill.paymentStatus}, Paid=₹${bill.paidAmount}/${effectiveTotal}`
    });

    res.json(bill);
  } catch (error) {
    console.error('Error updating bill payment:', error);
    res.status(500).json({ error: 'Failed to update payment status' });
  }
};

// Partial item return / credit note (restores stock + calculates refund)
exports.returnBillItems = async (req, res) => {
  try {
    const bill = await Bill.findById(req.params.id);
    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }

    const returnList = Array.isArray(req.body?.items) ? req.body.items : [];
    const reason = String(req.body?.reason || 'Customer return').trim();

    if (!returnList.length) {
      return res.status(400).json({ error: 'Specify at least one item quantity to return.' });
    }

    const processedItems = [];
    let refundTotal = 0;
    let revertedCostTotal = 0;

    for (const rItem of returnList) {
      const returnQty = Math.floor(Number(rItem.quantity) || 0);
      if (returnQty <= 0) continue;

      const billItem = bill.items.id(rItem.itemId) || bill.items[Number(rItem.index)];
      if (!billItem) continue;

      const maxReturnable = Math.max(0, (billItem.quantity || 0) - (billItem.returnedQty || 0));
      if (returnQty > maxReturnable) {
        return res.status(400).json({
          error: `Cannot return ${returnQty} of ${billItem.name}; only ${maxReturnable} remaining.`
        });
      }

      const unitSellingPrice = (billItem.total || 0) / Math.max(1, billItem.quantity || 1);
      const itemRefund = round2(unitSellingPrice * returnQty);
      refundTotal += itemRefund;

      const unitCost = (billItem.costPrice || 0) / Math.max(1, unitsPerPack(billItem.packing));
      revertedCostTotal += round2(unitCost * returnQty);

      billItem.returnedQty = (billItem.returnedQty || 0) + returnQty;

      // Restore medicine stock
      if (billItem.medicineId) {
        await Medicine.updateOne({ _id: billItem.medicineId }, { $inc: { stock: returnQty } });
      } else if (billItem.name) {
        await Medicine.updateOne(
          { name: new RegExp(`^${escapeRegex(billItem.name)}$`, 'i') },
          { $inc: { stock: returnQty } }
        );
      }

      processedItems.push({
        name: billItem.name,
        batchNo: billItem.batchNo || '',
        quantity: returnQty,
        refundAmount: itemRefund
      });
    }

    if (!processedItems.length) {
      return res.status(400).json({ error: 'No valid return quantities provided.' });
    }

    refundTotal = round2(refundTotal);
    bill.returnedTotal = round2((bill.returnedTotal || 0) + refundTotal);
    bill.totalCost = Math.max(0, round2((bill.totalCost || 0) - revertedCostTotal));
    const netSales = Math.max(0, round2((bill.finalTotal || 0) - bill.returnedTotal));
    bill.estimatedProfit = round2(netSales - bill.totalCost);

    bill.returns.push({
      returnedAt: new Date(),
      processedBy: req.session?.user?.username || 'Admin',
      reason,
      refundAmount: refundTotal,
      items: processedItems
    });

    await bill.save();
    invalidateAnalyticsCache();

    await logAudit({
      req,
      action: 'BILL_RETURN',
      target: bill.invoiceNumber,
      details: `Returned ${processedItems.map((p) => `${p.name} x${p.quantity}`).join(', ')} (Refund ₹${refundTotal.toFixed(2)})`
    });

    res.json(bill);
  } catch (error) {
    console.error('Error processing bill return:', error);
    res.status(500).json({ error: 'Failed to process item return' });
  }
};

// Delete a bill AND restore its remaining unreturned medicine stock
exports.deleteBill = async (req, res) => {
  try {
    const bill = await Bill.findByIdAndDelete(req.params.id);
    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }

    if (Array.isArray(bill.items)) {
      for (const item of bill.items) {
        const remainingQty = Math.max(0, (Number(item.quantity) || 0) - (Number(item.returnedQty) || 0));
        if (remainingQty <= 0) continue;
        if (item.medicineId) {
          await Medicine.updateOne({ _id: item.medicineId }, { $inc: { stock: remainingQty } });
        } else if (item.name) {
          await Medicine.updateOne(
            { name: new RegExp(`^${escapeRegex(item.name)}$`, 'i') },
            { $inc: { stock: remainingQty } }
          );
        }
      }
    }

    invalidateAnalyticsCache();
    doctorSearchCache.clear();

    await logAudit({
      req,
      action: 'BILL_DELETED',
      target: bill.invoiceNumber,
      details: `Deleted bill of ₹${Number(bill.finalTotal || 0).toFixed(2)} and restored stock`
    });

    res.json({ message: 'Bill deleted and medicine stock restored successfully' });
  } catch (error) {
    console.error('Error deleting bill:', error);
    res.status(500).json({ error: 'Failed to delete bill' });
  }
};
