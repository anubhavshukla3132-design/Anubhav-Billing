const QRCode = require('qrcode');
const mongoose = require('mongoose');
const Bill = require('../models/Bill');
const Patient = require('../models/Patient');
const Medicine = require('../models/Medicine');
const Counter = require('../models/Counter');
const { getOrCreateSettings } = require('./settings.controller');
const { generateMedicalBillPdf, generateThermalBillPdf } = require('../utils/pdfGenerator');
const {
  MAX_BILL_ITEMS,
  ITEMS_PER_PAGE,
  MAX_PAGES_PER_BILL,
  computeBillTotals,
  lineValues,
  escapeRegex,
  getExpiryStatus,
  unitsPerPack,
  round2
} = require('../utils/billingMath');
const { logAudit } = require('../utils/auditLogger');
const { getSessionUser } = require('../utils/sessionToken');
const { invalidateAnalyticsCache, invalidateDoctorCache } = require('../utils/appCache');

async function generateUpiQr(upiId, storeName, amount) {
  try {
    const upiString = `upi://pay?pa=${upiId}&pn=${encodeURIComponent(storeName)}&am=${Number(amount).toFixed(2)}&cu=INR`;
    return await QRCode.toDataURL(upiString);
  } catch (err) {
    console.error('QR Code generation failed:', err);
    return '';
  }
}

async function resolveMedicineForBillItem(item) {
  if (item.medicineId && mongoose.isValidObjectId(item.medicineId)) {
    const byId = await Medicine.findById(item.medicineId);
    if (byId) return byId;
  }
  const safeName = escapeRegex(String(item.productName || item.name || '').trim());
  if (!safeName) return null;
  if (item.batchNo && String(item.batchNo).trim()) {
    const byNameBatch = await Medicine.findOne({
      name: new RegExp(`^${safeName}$`, 'i'),
      batchNo: new RegExp(`^${escapeRegex(String(item.batchNo).trim())}$`, 'i')
    });
    if (byNameBatch) return byNameBatch;
  }
  return Medicine.findOne({ name: new RegExp(`^${safeName}$`, 'i') });
}

async function generatePDF(req, res) {
  try {
    const data = { ...(req.body || {}) };
    const format = String(data.format || req.query.format || 'a4').toLowerCase() === 'thermal' ? 'thermal' : 'a4';
    const userRole = getSessionUser(req)?.role || 'owner';

    const settings =
      mongoose.connection.readyState === 1
        ? await getOrCreateSettings().catch(() => ({}))
        : {};

    const storeName = data.storeName || settings.storeName || 'KRISHNA MEDICAL STORE';
    const upiId = data.upiId || settings.upiId || process.env.UPI_ID || '7398188195@paytm';
    const signatoryName = data.signatoryName || settings.signatoryName || 'Anubhav Shukla';

    const rawItems = Array.isArray(data.items) ? data.items : [];
    const validItems = rawItems
      .filter((i) => i && String(i.productName || i.name || '').trim() !== '')
      .map((i) => ({
        ...i,
        productName: String(i.productName || i.name || '').trim().toUpperCase(),
        ...(i.name !== undefined ? { name: String(i.name).trim().toUpperCase() } : {}),
        packing: String(i.packing || '').trim().toUpperCase(),
        batchNo: String(i.batchNo || '').trim().toUpperCase()
      }));
    const prescription = String(data.prescription || '').toUpperCase();

    if (validItems.length === 0) {
      return res.status(400).json({ error: 'At least one medicine item is required to generate a bill.' });
    }

    if (validItems.length > MAX_BILL_ITEMS) {
      return res.status(400).json({
        error: `Maximum ${MAX_BILL_ITEMS} medicines allowed per bill (${MAX_PAGES_PER_BILL} A4 pages × ${ITEMS_PER_PAGE}/page). Please split into a new bill.`
      });
    }

    // Enforce staff discount ceiling if configured
    const maxStaffDiscount = Number(settings.maxStaffDiscountPct ?? 20);
    if (userRole === 'staff' && Number.isFinite(maxStaffDiscount)) {
      const overDiscount = validItems.find((i) => (Number(i.discount) || 0) > maxStaffDiscount);
      if (overDiscount) {
        return res.status(403).json({
          error: `Staff discount cannot exceed ${maxStaffDiscount}% (found ${overDiscount.discount}% on ${overDiscount.productName}).`
        });
      }
    }

    const totals = computeBillTotals(validItems);
    const upiQrCodeUrl = await generateUpiQr(upiId, storeName, totals.finalTotal);

    const paymentMode = ['Cash', 'UPI', 'Card', 'Credit'].includes(data.paymentMode) ? data.paymentMode : 'Cash';
    const paymentStatus = ['Paid', 'Pending', 'Partial'].includes(data.paymentStatus)
      ? data.paymentStatus
      : paymentMode === 'Credit'
        ? 'Pending'
        : 'Paid';

    const templateData = {
      ...data,
      storeName,
      storeTagline: data.storeTagline || settings.storeTagline,
      storeAddress: data.storeAddress || settings.storeAddress,
      storePhone: data.storePhone || settings.storePhone,
      storeEmail: data.storeEmail || settings.storeEmail,
      gstin: data.gstin || settings.gstin,
      drugLicense1: data.drugLicense1 || settings.drugLicense1,
      drugLicense2: data.drugLicense2 || settings.drugLicense2,
      signatoryName,
      upiQrCodeUrl,
      paymentMode,
      paymentStatus,
      prescription,
      items: validItems,
      storeLogo: settings.storeLogo || '',
      jurisdictionCity: data.jurisdictionCity || settings.jurisdictionCity || 'Lucknow',
      termsLine1: data.termsLine1 || settings.termsLine1 || '',
      termsLine2: data.termsLine2 || settings.termsLine2 || '',
      invoiceThemeColor: data.invoiceThemeColor || settings.invoiceThemeColor || '#60dde5',
      showLogoOnBill: settings.showLogoOnBill !== false,
      showPaidStamp: settings.showPaidStamp !== false,
      grandTotal: totals.finalTotal.toFixed(2)
    };

    if (mongoose.connection.readyState === 1) {
      const pName = String(data.patientName || '').trim() || 'Walk-in';
      const pMobile = String(data.patientMobile || '').trim();
      const pAddress = String(data.patientAddress || '').trim();

      let patient = null;
      if (pName !== 'Walk-in' || pMobile) {
        if (pMobile) patient = await Patient.findOne({ phone: pMobile });
        if (!patient) {
          patient = await Patient.create({ name: pName, phone: pMobile, address: pAddress });
        } else {
          let updated = false;
          if (pName && pName !== 'Walk-in' && patient.name !== pName) {
            patient.name = pName;
            updated = true;
          }
          if (pAddress && patient.address !== pAddress) {
            patient.address = pAddress;
            updated = true;
          }
          if (updated) await patient.save();
        }
      }

      const invoiceNumber = String(data.billNo || '').trim() || `INV-${Date.now()}`;
      const existingBill = await Bill.findOne({ invoiceNumber });

      const oldQtyByMedId = new Map();
      const oldQtyByKey = new Map();

      if (existingBill && existingBill.items) {
        for (const item of existingBill.items) {
          if (item.medicineId) {
            const idStr = String(item.medicineId);
            oldQtyByMedId.set(idStr, (oldQtyByMedId.get(idStr) || 0) + (Number(item.quantity) || 0));
          } else {
            const key = `${String(item.name || '').toLowerCase()}::${String(item.batchNo || '').toLowerCase()}`;
            oldQtyByKey.set(key, (oldQtyByKey.get(key) || 0) + (Number(item.quantity) || 0));
          }
        }
      }

      const resolvedMeds = [];
      const requestedQtyByMedId = new Map();
      const expiredWarnings = [];

      for (const item of validItems) {
        const med = await resolveMedicineForBillItem(item);
        const qty = Math.max(1, Number(item.quantity) || 1);
        resolvedMeds.push({ item, med, qty });

        if (med) {
          const idStr = String(med._id);
          requestedQtyByMedId.set(idStr, (requestedQtyByMedId.get(idStr) || 0) + qty);

          if (settings.blockExpiredBilling && getExpiryStatus(med.exp) === 'expired') {
            expiredWarnings.push(`${med.name} (Batch ${med.batchNo}, Exp ${med.exp})`);
          }
        }
      }

      if (expiredWarnings.length > 0) {
        return res.status(400).json({
          error: `Expired medicines blocked by store policy: ${expiredWarnings.join(', ')}`
        });
      }

      const insufficientStock = [];
      for (const [medId, newQ] of requestedQtyByMedId.entries()) {
        const med = resolvedMeds.find((r) => r.med && String(r.med._id) === medId)?.med;
        if (!med || typeof med.stock !== 'number') continue;

        const key = `${med.name.toLowerCase()}::${String(med.batchNo || '').toLowerCase()}`;
        const oldQ = (oldQtyByMedId.get(medId) || 0) + (oldQtyByKey.get(key) || 0);
        const diff = newQ - oldQ;

        if (diff > 0 && med.stock < diff) {
          insufficientStock.push({ name: `${med.name} (${med.batchNo})`, available: med.stock, requested: newQ });
        }
      }

      if (insufficientStock.length > 0) {
        return res.status(400).json({
          error: `Stock insufficient for: ${insufficientStock
            .map((i) => `${i.name} (Available: ${i.available}, Requested: ${i.requested})`)
            .join(', ')}`
        });
      }

      const allAffectedIds = new Set([...oldQtyByMedId.keys(), ...requestedQtyByMedId.keys()]);
      for (const medId of allAffectedIds) {
        const med = await Medicine.findById(medId);
        if (!med) continue;
        const key = `${med.name.toLowerCase()}::${String(med.batchNo || '').toLowerCase()}`;
        const oldQ = (oldQtyByMedId.get(medId) || 0) + (oldQtyByKey.get(key) || 0);
        const newQ = requestedQtyByMedId.get(medId) || 0;
        const diff = newQ - oldQ;
        if (diff !== 0) {
          await Medicine.updateOne({ _id: med._id }, { $inc: { stock: -diff } });
        }
      }

      for (const [key, oldQ] of oldQtyByKey.entries()) {
        const [nameLower, batchLower] = key.split('::');
        const stillMatched = resolvedMeds.some(
          (r) => r.med && r.med.name.toLowerCase() === nameLower && String(r.med.batchNo || '').toLowerCase() === batchLower
        );
        if (!stillMatched && oldQ > 0) {
          await Medicine.updateOne(
            { name: new RegExp(`^${escapeRegex(nameLower)}$`, 'i') },
            { $inc: { stock: oldQ } }
          );
        }
      }

      const paidAmount =
        paymentStatus === 'Paid'
          ? totals.finalTotal
          : paymentStatus === 'Pending'
            ? 0
            : Math.min(totals.finalTotal, Math.max(0, Number(data.paidAmount) || 0));

      let totalCost = 0;
      const billItems = resolvedMeds.map(({ item, med, qty }) => {
        const lv = lineValues(item);
        const packCost = Number(med?.purchasePrice) || 0;
        const packUnits = unitsPerPack(item.packing || med?.packing);
        const lineCost = packCost > 0 ? round2((qty / packUnits) * packCost) : 0;
        totalCost += lineCost;

        return {
          medicineId: med ? med._id : undefined,
          name: item.productName || item.name,
          packing: item.packing || '',
          batchNo: item.batchNo || '',
          exp: item.exp || '',
          hsn: item.hsn || med?.hsn || '',
          scheduleType: item.scheduleType || med?.scheduleType || 'OTC',
          gstRate: lv.gstRate,
          gstAmount: lv.gstAmount,
          quantity: qty,
          mrp: Number(item.mrp) || 0,
          discount: Number(item.discount) || 0,
          price: Number(item.mrp) || 0,
          costPrice: packCost,
          total: lv.net
        };
      });

      totalCost = round2(totalCost);
      const estimatedProfit = totalCost > 0 ? round2(totals.finalTotal - totalCost) : 0;

      await Bill.findOneAndUpdate(
        { invoiceNumber },
        {
          invoiceNumber,
          patient: patient ? patient._id : undefined,
          patientSnapshot: { name: pName, phone: pMobile, address: pAddress },
          storeSnapshot: {
            storeName: templateData.storeName,
            storeTagline: templateData.storeTagline,
            storeAddress: templateData.storeAddress,
            storePhone: templateData.storePhone,
            storeEmail: templateData.storeEmail,
            gstin: templateData.gstin,
            drugLicense1: templateData.drugLicense1,
            drugLicense2: templateData.drugLicense2,
            signatoryName,
            jurisdictionCity: templateData.jurisdictionCity,
            termsLine1: templateData.termsLine1,
            termsLine2: templateData.termsLine2,
            invoiceThemeColor: templateData.invoiceThemeColor
          },
          billDate: data.billDate || '',
          doctorName: data.doctorName || '',
          prescription,
          footerNote: data.footerNote || '',
          items: billItems,
          subtotal: totals.subtotal,
          discount: totals.discount,
          tax: totals.gstTotal,
          cgst: totals.cgst,
          sgst: totals.sgst,
          finalTotal: totals.finalTotal,
          totalCost,
          estimatedProfit,
          paymentMode,
          paymentStatus,
          paidAmount,
          upiQrCodeUrl,
          createdBy: getSessionUser(req)?.username || 'Admin'
        },
        { upsert: true, new: true }
      );

      invalidateAnalyticsCache();
      invalidateDoctorCache();

      await logAudit({
        req,
        action: existingBill ? 'BILL_UPDATED' : 'BILL_CREATED',
        target: invoiceNumber,
        details: `${pName} • ₹${totals.finalTotal.toFixed(2)} (${paymentMode}/${paymentStatus})`
      });
    }

    const pdfBuffer =
      format === 'thermal'
        ? await generateThermalBillPdf(templateData)
        : await generateMedicalBillPdf(templateData);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename=medical-bill-${encodeURIComponent(data.billNo || Date.now())}.pdf`
    );
    return res.send(pdfBuffer);
  } catch (error) {
    console.error('PDF generation error:', error);
    return res.status(500).json({
      error: 'PDF generation failed',
      message: error.message
    });
  }
}

async function getNextBillNumber(_req, res) {
  try {
    const settings = await getOrCreateSettings().catch(() => ({ invoicePrefix: 'KMS' }));
    const prefix = (settings.invoicePrefix || 'KMS').toUpperCase();

    let counter = await Counter.findById('invoice_seq');
    if (!counter) {
      const bills = await Bill.find({}, { invoiceNumber: 1 }).sort({ createdAt: -1 }).limit(50).lean();
      let maxNum = 0;
      for (const b of bills) {
        const match = String(b.invoiceNumber || '').match(/\d+$/);
        if (match) {
          const val = parseInt(match[0], 10);
          if (val > maxNum) maxNum = val;
        }
      }
      counter = await Counter.findOneAndUpdate(
        { _id: 'invoice_seq' },
        { $setOnInsert: { seq: maxNum } },
        { upsert: true, new: true }
      );
    }

    const next = await Counter.findByIdAndUpdate('invoice_seq', { $inc: { seq: 1 } }, { new: true });
    const nextInvoice = `${prefix}${String(next.seq).padStart(5, '0')}`;
    return res.json({ nextBillNo: nextInvoice });
  } catch (error) {
    return res.json({ nextBillNo: `KMS${Date.now().toString().slice(-5)}` });
  }
}

async function downloadSavedBillPdf(req, res) {
  try {
    const bill = await Bill.findById(req.params.id).populate('patient').lean();
    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }

    const settings = await getOrCreateSettings().catch(() => ({}));
    const format = String(req.query.format || 'a4').toLowerCase() === 'thermal' ? 'thermal' : 'a4';

    const store = bill.storeSnapshot || {};
    const storeName = store.storeName || settings.storeName || 'KRISHNA MEDICAL STORE';
    const upiId = settings.upiId || process.env.UPI_ID || '7398188195@paytm';
    const upiQrCodeUrl = bill.upiQrCodeUrl || (await generateUpiQr(upiId, storeName, bill.finalTotal));

    const templateData = {
      storeName,
      storeTagline: store.storeTagline || settings.storeTagline,
      storeAddress: store.storeAddress || settings.storeAddress,
      storePhone: store.storePhone || settings.storePhone,
      storeEmail: store.storeEmail || settings.storeEmail,
      gstin: store.gstin || settings.gstin,
      drugLicense1: store.drugLicense1 || settings.drugLicense1,
      drugLicense2: store.drugLicense2 || settings.drugLicense2,
      signatoryName: store.signatoryName || settings.signatoryName || 'Anubhav Shukla',
      billNo: bill.invoiceNumber,
      billDate: bill.billDate,
      patientName: bill.patient?.name || bill.patientSnapshot?.name || 'Walk-in',
      patientMobile: bill.patient?.phone || bill.patientSnapshot?.phone || '',
      patientAddress: bill.patient?.address || bill.patientSnapshot?.address || '',
      doctorName: bill.doctorName || '',
      prescription: bill.prescription || '',
      footerNote: bill.footerNote || '',
      paymentMode: bill.paymentMode || 'Cash',
      paymentStatus: bill.paymentStatus || 'Paid',
      storeLogo: settings.storeLogo || '',
      jurisdictionCity: store.jurisdictionCity || settings.jurisdictionCity || 'Lucknow',
      termsLine1: store.termsLine1 || settings.termsLine1 || '',
      termsLine2: store.termsLine2 || settings.termsLine2 || '',
      invoiceThemeColor: store.invoiceThemeColor || settings.invoiceThemeColor || '#60dde5',
      showLogoOnBill: settings.showLogoOnBill !== false,
      showPaidStamp: settings.showPaidStamp !== false,
      upiQrCodeUrl,
      items: (bill.items || []).map((i) => ({
        productName: i.name,
        packing: i.packing,
        batchNo: i.batchNo,
        exp: i.exp,
        hsn: i.hsn,
        gstRate: i.gstRate,
        quantity: i.quantity,
        mrp: i.mrp || i.price,
        discount: i.discount,
        amount: i.total
      }))
    };

    const pdfBuffer =
      format === 'thermal'
        ? await generateThermalBillPdf(templateData)
        : await generateMedicalBillPdf(templateData);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename=medical-bill-${encodeURIComponent(bill.invoiceNumber)}.pdf`
    );
    return res.send(pdfBuffer);
  } catch (error) {
    console.error('Error downloading saved bill PDF:', error);
    return res.status(500).json({ error: 'Failed to generate saved bill PDF' });
  }
}

module.exports = { generatePDF, getNextBillNumber, downloadSavedBillPdf };
