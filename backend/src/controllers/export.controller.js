const Bill = require('../models/Bill');
const Medicine = require('../models/Medicine');
const { Parser } = require('json2csv');
const { round2 } = require('../utils/billingMath');

// Prevent CSV formula injection when opened in Excel / Google Sheets
function csvSafe(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return val;
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) return `'${str}`;
  return str;
}

function sanitizeRowsForCsv(rows) {
  return rows.map((row) => {
    const out = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = csvSafe(v);
    }
    return out;
  });
}

exports.exportBills = async (_req, res) => {
  try {
    const bills = await Bill.find().populate('patient').sort({ createdAt: -1 }).lean();
    const formattedBills = bills.map((bill) => ({
      'Invoice No': bill.invoiceNumber,
      Date: bill.createdAt ? new Date(bill.createdAt).toLocaleDateString('en-GB') : '',
      'Patient Name': bill.patient?.name || bill.patientSnapshot?.name || 'Walk-in',
      'Patient Mobile': bill.patient?.phone || bill.patientSnapshot?.phone || 'N/A',
      'Doctor Name': bill.doctorName || 'N/A',
      'Payment Mode': bill.paymentMode || 'Cash',
      'Payment Status': bill.paymentStatus || 'Paid',
      'Total Amount': Number(bill.finalTotal || 0).toFixed(2),
      'Returned Amount': Number(bill.returnedTotal || 0).toFixed(2),
      'Created By': bill.createdBy || 'Admin'
    }));

    const fields = [
      'Invoice No',
      'Date',
      'Patient Name',
      'Patient Mobile',
      'Doctor Name',
      'Payment Mode',
      'Payment Status',
      'Total Amount',
      'Returned Amount',
      'Created By'
    ];
    const json2csv = new Parser({ fields });
    const csv = json2csv.parse(sanitizeRowsForCsv(formattedBills));

    res.header('Content-Type', 'text/csv; charset=utf-8');
    res.attachment('MedBill_Pro_Invoices.csv');
    return res.send(csv);
  } catch (error) {
    console.error('Export Bills Error:', error);
    res.status(500).json({ error: 'Failed to export bills' });
  }
};

exports.exportMedicines = async (_req, res) => {
  try {
    const medicines = await Medicine.find().sort({ name: 1, batchNo: 1 }).lean();
    const formattedMeds = medicines.map((med) => ({
      'Medicine Name': med.name,
      'Batch No': med.batchNo || '',
      Packing: med.packing || '',
      Expiry: med.exp || '',
      Barcode: med.barcode || '',
      'Purchase Rate (INR)': Number(med.purchasePrice || 0).toFixed(2),
      'MRP (INR)': Number(med.price || 0).toFixed(2),
      'Stock Remaining': med.stock ?? 0,
      HSN: med.hsn || '',
      'GST %': med.gstRate ?? 0,
      'Updated On': med.updatedAt
        ? new Date(med.updatedAt).toLocaleDateString('en-GB')
        : med.createdAt
          ? new Date(med.createdAt).toLocaleDateString('en-GB')
          : 'N/A'
    }));

    const fields = [
      'Medicine Name',
      'Batch No',
      'Packing',
      'Expiry',
      'Barcode',
      'Purchase Rate (INR)',
      'MRP (INR)',
      'Stock Remaining',
      'HSN',
      'GST %',
      'Updated On'
    ];
    const json2csv = new Parser({ fields });
    const csv = json2csv.parse(sanitizeRowsForCsv(formattedMeds));

    res.header('Content-Type', 'text/csv; charset=utf-8');
    res.attachment('MedBill_Pro_Inventory.csv');
    return res.send(csv);
  } catch (error) {
    console.error('Export Medicines Error:', error);
    res.status(500).json({ error: 'Failed to export medicines' });
  }
};

function buildDateQuery(from, to) {
  const query = {};
  if (from || to) {
    query.createdAt = {};
    if (from) query.createdAt.$gte = new Date(`${from}T00:00:00.000+05:30`);
    if (to) query.createdAt.$lte = new Date(`${to}T23:59:59.999+05:30`);
  }
  return query;
}

const GSTR1_FIELDS = [
  'HSN',
  'GST Rate (%)',
  'Total Quantity',
  'Total Invoice Value',
  'Taxable Value',
  'CGST Amount',
  'SGST Amount',
  'Total Tax'
];

async function getGstr1Data(from, to) {
  const bills = await Bill.find(buildDateQuery(from, to)).lean();
  const buckets = new Map();

  for (const bill of bills) {
    for (const item of bill.items || []) {
      const netQty = Math.max(0, (item.quantity || 0) - (item.returnedQty || 0));
      if (netQty <= 0) continue;
      const unitNet = (item.total || 0) / Math.max(1, item.quantity || 1);
      const grossValue = round2(unitNet * netQty);
      const gstRate = Number(item.gstRate) || 0;
      const hsn = String(item.hsn || '3004').trim() || '3004';
      const key = `${hsn}::${gstRate}`;

      const taxable = gstRate > 0 ? round2((grossValue * 100) / (100 + gstRate)) : grossValue;
      const totalTax = round2(grossValue - taxable);

      const prev = buckets.get(key) || {
        HSN: hsn,
        'GST Rate (%)': gstRate,
        'Total Quantity': 0,
        'Total Invoice Value': 0,
        'Taxable Value': 0,
        'CGST Amount': 0,
        'SGST Amount': 0,
        'Total Tax': 0
      };

      prev['Total Quantity'] += netQty;
      prev['Total Invoice Value'] = round2(prev['Total Invoice Value'] + grossValue);
      prev['Taxable Value'] = round2(prev['Taxable Value'] + taxable);
      prev['Total Tax'] = round2(prev['Total Tax'] + totalTax);
      prev['CGST Amount'] = round2(prev['Total Tax'] / 2);
      prev['SGST Amount'] = round2(prev['Total Tax'] / 2);
      buckets.set(key, prev);
    }
  }

  const rows = Array.from(buckets.values()).sort((a, b) => a.HSN.localeCompare(b.HSN));
  const summary = rows.reduce(
    (acc, r) => {
      acc.totalQuantity += r['Total Quantity'];
      acc.totalInvoiceValue = round2(acc.totalInvoiceValue + r['Total Invoice Value']);
      acc.totalTaxableValue = round2(acc.totalTaxableValue + r['Taxable Value']);
      acc.totalTax = round2(acc.totalTax + r['Total Tax']);
      acc.totalCgst = round2(acc.totalCgst + r['CGST Amount']);
      acc.totalSgst = round2(acc.totalSgst + r['SGST Amount']);
      return acc;
    },
    { totalQuantity: 0, totalInvoiceValue: 0, totalTaxableValue: 0, totalTax: 0, totalCgst: 0, totalSgst: 0 }
  );

  return { rows, fields: GSTR1_FIELDS, summary };
}

// CA-ready GSTR-1 HSN + GST slab summary CSV (or JSON preview with ?format=json)
exports.exportGstr1 = async (req, res) => {
  try {
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const { rows, fields, summary } = await getGstr1Data(from, to);

    if (req.query.format === 'json') {
      return res.json({ from, to, fields, rows, summary });
    }

    const csv = new Parser({ fields }).parse(sanitizeRowsForCsv(rows));
    res.header('Content-Type', 'text/csv; charset=utf-8');
    res.attachment(`MedBill_Pro_GSTR1_HSN_Summary_${from || 'all'}.csv`);
    return res.send(csv);
  } catch (error) {
    console.error('Export GSTR1 Error:', error);
    res.status(500).json({ error: 'Failed to export GSTR-1 summary' });
  }
};

const SCHEDULE_H1_FIELDS = [
  'Date',
  'Invoice No',
  'Schedule',
  'Medicine Name',
  'Batch No',
  'Expiry',
  'Qty Sold',
  'Prescribing Doctor',
  'Patient Name',
  'Patient Phone',
  'Patient Address'
];

async function getScheduleH1Data(from, to) {
  const [bills, scheduledMeds] = await Promise.all([
    Bill.find(buildDateQuery(from, to)).populate('patient').sort({ createdAt: -1 }).lean(),
    Medicine.find({ scheduleType: { $in: ['H', 'H1', 'X'] } }).select('name scheduleType').lean()
  ]);

  const scheduleByName = new Map(scheduledMeds.map((m) => [m.name.toLowerCase(), m.scheduleType]));
  const rows = [];

  for (const b of bills) {
    for (const item of b.items || []) {
      const sched =
        item.scheduleType && item.scheduleType !== 'OTC'
          ? item.scheduleType
          : scheduleByName.get(String(item.name || '').toLowerCase());
      if (!sched || sched === 'OTC') continue;

      rows.push({
        Date: b.billDate || new Date(b.createdAt).toLocaleDateString('en-GB'),
        'Invoice No': b.invoiceNumber,
        Schedule: sched,
        'Medicine Name': item.name,
        'Batch No': item.batchNo || '',
        Expiry: item.exp || '',
        'Qty Sold': Math.max(0, (item.quantity || 0) - (item.returnedQty || 0)),
        'Prescribing Doctor': b.doctorName || 'Not Specified',
        'Patient Name': b.patient?.name || b.patientSnapshot?.name || 'Walk-in',
        'Patient Phone': b.patient?.phone || b.patientSnapshot?.phone || '',
        'Patient Address': b.patient?.address || b.patientSnapshot?.address || ''
      });
    }
  }

  const summary = {
    totalEntries: rows.length,
    totalQtySold: rows.reduce((sum, r) => sum + (Number(r['Qty Sold']) || 0), 0)
  };

  return { rows, fields: SCHEDULE_H1_FIELDS, summary };
}

// Govt-compliance Schedule H / H1 / X Narcotic Register CSV (or JSON preview with ?format=json)
exports.exportScheduleH1 = async (req, res) => {
  try {
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const { rows, fields, summary } = await getScheduleH1Data(from, to);

    if (req.query.format === 'json') {
      return res.json({ from, to, fields, rows, summary });
    }

    const csv = new Parser({ fields }).parse(sanitizeRowsForCsv(rows));
    res.header('Content-Type', 'text/csv; charset=utf-8');
    res.attachment(`Schedule_H1_Register_${from || 'all'}.csv`);
    return res.send(csv);
  } catch (error) {
    console.error('Export Schedule H1 Error:', error);
    res.status(500).json({ error: 'Failed to export Schedule H1 register' });
  }
};
