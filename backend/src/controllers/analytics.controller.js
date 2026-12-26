const Bill = require('../models/Bill');
const Medicine = require('../models/Medicine');
const { getOrCreateSettings } = require('./settings.controller');
const { getExpiryStatus, getISTBoundaries, round2 } = require('../utils/billingMath');
const { generateZReportPdf } = require('../utils/pdfGenerator');
const { getCachedAnalytics } = require('../utils/appCache');
const { getSessionUser } = require('../utils/sessionToken');

async function computeAnalytics(isOwner) {
  const now = new Date();
  const { startOfToday, startOfMonth, startOf7DaysAgo } = getISTBoundaries(now);
  const settings = await getOrCreateSettings().catch(() => ({ lowStockThreshold: 20 }));
  const lowStockThreshold = Number(settings?.lowStockThreshold) > 0 ? Number(settings.lowStockThreshold) : 20;

  const revenuePromise = Bill.aggregate([
    {
      $facet: {
        today: [
          { $match: { createdAt: { $gte: startOfToday } } },
          {
            $group: {
              _id: null,
              total: { $sum: { $subtract: ['$finalTotal', { $ifNull: ['$returnedTotal', 0] }] } },
              profit: { $sum: { $ifNull: ['$estimatedProfit', 0] } },
              count: { $sum: 1 }
            }
          }
        ],
        month: [
          { $match: { createdAt: { $gte: startOfMonth } } },
          {
            $group: {
              _id: null,
              total: { $sum: { $subtract: ['$finalTotal', { $ifNull: ['$returnedTotal', 0] }] } },
              profit: { $sum: { $ifNull: ['$estimatedProfit', 0] } },
              count: { $sum: 1 }
            }
          }
        ],
        total: [
          {
            $group: {
              _id: null,
              total: { $sum: { $subtract: ['$finalTotal', { $ifNull: ['$returnedTotal', 0] }] } },
              profit: { $sum: { $ifNull: ['$estimatedProfit', 0] } },
              count: { $sum: 1 }
            }
          }
        ],
        pendingCredit: [
          { $match: { paymentStatus: { $in: ['Pending', 'Partial'] } } },
          {
            $group: {
              _id: null,
              totalDue: {
                $sum: {
                  $max: [
                    0,
                    {
                      $subtract: [
                        { $subtract: ['$finalTotal', { $ifNull: ['$returnedTotal', 0] }] },
                        { $ifNull: ['$paidAmount', 0] }
                      ]
                    }
                  ]
                }
              },
              count: { $sum: 1 }
            }
          }
        ],
        paymentBreakdown: [
          { $match: { createdAt: { $gte: startOfMonth } } },
          {
            $group: {
              _id: { $ifNull: ['$paymentMode', 'Cash'] },
              total: { $sum: { $subtract: ['$finalTotal', { $ifNull: ['$returnedTotal', 0] }] } },
              count: { $sum: 1 }
            }
          },
          { $sort: { total: -1 } }
        ],
        dailyTrend: [
          { $match: { createdAt: { $gte: startOf7DaysAgo } } },
          {
            $group: {
              _id: {
                $dateToString: {
                  format: '%Y-%m-%d',
                  date: '$createdAt',
                  timezone: 'Asia/Kolkata'
                }
              },
              total: { $sum: { $subtract: ['$finalTotal', { $ifNull: ['$returnedTotal', 0] }] } },
              count: { $sum: 1 }
            }
          },
          { $sort: { _id: 1 } }
        ]
      }
    }
  ]);

  const lowStockPromise = Medicine.find({ stock: { $lt: lowStockThreshold } })
    .select('name batchNo stock price exp')
    .sort({ stock: 1 })
    .limit(12)
    .lean();

  const allMedsForExpiryPromise = Medicine.find({ stock: { $gt: 0 }, exp: { $exists: true, $ne: '' } })
    .select('name batchNo stock exp price')
    .lean();

  const recentBillsPromise = Bill.find()
    .select('invoiceNumber patient patientSnapshot finalTotal returnedTotal paymentMode paymentStatus createdAt')
    .sort({ createdAt: -1 })
    .limit(6)
    .populate('patient', 'name phone')
    .lean();

  // Project only item fields needed before $unwind to sharply cut memory & CPU on large databases
  const topMedicinesPromise = Bill.aggregate([
    { $project: { _id: 0, items: { name: 1, quantity: 1, returnedQty: 1, total: 1 } } },
    { $unwind: '$items' },
    {
      $group: {
        _id: '$items.name',
        totalSold: {
          $sum: {
            $max: [
              0,
              {
                $subtract: [
                  { $toDouble: { $ifNull: ['$items.quantity', 0] } },
                  { $toDouble: { $ifNull: ['$items.returnedQty', 0] } }
                ]
              }
            ]
          }
        },
        revenue: { $sum: { $toDouble: { $ifNull: ['$items.total', 0] } } }
      }
    },
    { $sort: { totalSold: -1 } },
    { $limit: 5 }
  ]);

  const topDoctorsPromise = Bill.aggregate([
    { $match: { doctorName: { $exists: true, $type: 'string', $ne: '' } } },
    {
      $project: {
        _id: 0,
        raw: { $trim: { input: '$doctorName' } },
        finalTotal: 1,
        returnedTotal: 1
      }
    },
    { $match: { raw: { $nin: ['', '-', 'N/A', 'n/a', 'Dr', 'dr', 'DR', 'Dr.', 'dr.'] } } },
    {
      $group: {
        _id: { $toLower: '$raw' },
        name: { $first: '$raw' },
        prescriptions: { $sum: 1 },
        revenue: { $sum: { $subtract: ['$finalTotal', { $ifNull: ['$returnedTotal', 0] }] } }
      }
    },
    { $sort: { revenue: -1 } },
    { $limit: 5 },
    { $project: { _id: '$name', prescriptions: 1, revenue: 1 } }
  ]);

  const [revenueData, lowStock, allMedsForExpiry, recentBills, topMedicines, topDoctors] = await Promise.all([
    revenuePromise,
    lowStockPromise,
    allMedsForExpiryPromise,
    recentBillsPromise,
    topMedicinesPromise,
    topDoctorsPromise
  ]);

  const rev = revenueData[0] || {};
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const trendMap = new Map((rev.dailyTrend || []).map((d) => [d._id, d]));
  const dailySales = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() + IST_OFFSET_MS - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    const label = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const match = trendMap.get(key);
    dailySales.push({
      date: key,
      label,
      total: match ? Number(match.total.toFixed(2)) : 0,
      count: match ? match.count : 0
    });
  }

  const expiredMeds = [];
  const expiringSoonMeds = [];
  for (const m of allMedsForExpiry) {
    const status = getExpiryStatus(m.exp, now);
    if (status === 'expired') expiredMeds.push(m);
    else if (status === 'expiring_soon') expiringSoonMeds.push(m);
  }

  const monthRev = rev.month?.[0]?.total || 0;
  const monthProfit = rev.month?.[0]?.profit || 0;
  const monthMarginPct = monthRev > 0 ? round2((monthProfit / monthRev) * 100) : 0;

  return {
    role: isOwner ? 'owner' : 'staff',
    revenue: {
      today: round2(rev.today?.[0]?.total || 0),
      todayCount: rev.today?.[0]?.count || 0,
      month: round2(monthRev),
      monthCount: rev.month?.[0]?.count || 0,
      allTime: round2(rev.total?.[0]?.total || 0),
      totalBills: rev.total?.[0]?.count || 0,
      pendingDue: round2(rev.pendingCredit?.[0]?.totalDue || 0),
      pendingCount: rev.pendingCredit?.[0]?.count || 0,
      ...(isOwner
        ? {
            todayProfit: round2(rev.today?.[0]?.profit || 0),
            monthProfit: round2(monthProfit),
            monthMarginPct
          }
        : {})
    },
    paymentBreakdown: rev.paymentBreakdown || [],
    dailySales,
    lowStock,
    lowStockThreshold,
    expiredMeds: expiredMeds.slice(0, 10),
    expiringSoonMeds: expiringSoonMeds.slice(0, 10),
    recentBills: recentBills.map((b) => ({
      _id: b._id,
      billNo: b.invoiceNumber,
      patientName: b.patient?.name || b.patientSnapshot?.name || 'Walk-in',
      finalTotal: round2((b.finalTotal || 0) - (b.returnedTotal || 0)),
      paymentMode: b.paymentMode || 'Cash',
      paymentStatus: b.paymentStatus || 'Paid',
      createdAt: b.createdAt
    })),
    topMedicines,
    topDoctors
  };
}

// @desc    Get dashboard analytics (cached 30s + singleflight coalescing; invalidated on mutations)
// @route   GET /api/analytics
// @access  Private
const getAnalytics = async (req, res) => {
  try {
    const role = (getSessionUser(req)?.role || 'owner') === 'owner' ? 'owner' : 'staff';
    const isOwner = role === 'owner';
    const payload = await getCachedAnalytics(role, () => computeAnalytics(isOwner));
    res.setHeader('Cache-Control', 'private, max-age=15');
    res.json(payload);
  } catch (err) {
    console.error('Analytics Error:', err);
    res.status(500).json({ error: 'Failed to fetch analytics' });
  }
};

async function buildZReportData(dateStr, isOwner) {
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const resolvedDate =
    dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : istNow.toISOString().slice(0, 10);

  const start = new Date(`${resolvedDate}T00:00:00.000+05:30`);
  const end = new Date(`${resolvedDate}T23:59:59.999+05:30`);

  const bills = await Bill.find({ createdAt: { $gte: start, $lte: end } }).lean();

  let grossSales = 0;
  let totalDiscount = 0;
  let totalReturned = 0;
  let totalGst = 0;
  let estimatedProfit = 0;
  let cashTotal = 0;
  let digitalTotal = 0;
  let creditTotal = 0;
  const modeMap = new Map();
  const staffMap = new Map();

  for (const b of bills) {
    const netBill = Math.max(0, round2((b.finalTotal || 0) - (b.returnedTotal || 0)));
    grossSales += b.subtotal || b.finalTotal || 0;
    totalDiscount += b.discount || 0;
    totalReturned += b.returnedTotal || 0;
    totalGst += b.tax || 0;
    estimatedProfit += b.estimatedProfit || 0;

    const mode = b.paymentMode || 'Cash';
    const entry = modeMap.get(mode) || { mode, count: 0, total: 0 };
    entry.count += 1;
    entry.total = round2(entry.total + netBill);
    modeMap.set(mode, entry);

    const staffUser = String(b.createdBy || 'Admin').trim() || 'Admin';
    const staffEntry = staffMap.get(staffUser) || {
      user: staffUser,
      billCount: 0,
      totalSales: 0,
      cashTotal: 0,
      digitalTotal: 0,
      creditTotal: 0
    };
    staffEntry.billCount += 1;
    staffEntry.totalSales = round2(staffEntry.totalSales + netBill);

    if (b.paymentStatus === 'Pending') {
      creditTotal = round2(creditTotal + netBill);
      staffEntry.creditTotal = round2(staffEntry.creditTotal + netBill);
    } else if (b.paymentStatus === 'Partial') {
      const paid = Math.min(netBill, b.paidAmount || 0);
      const due = Math.max(0, round2(netBill - paid));
      creditTotal = round2(creditTotal + due);
      staffEntry.creditTotal = round2(staffEntry.creditTotal + due);
      if (mode === 'UPI' || mode === 'Card') {
        digitalTotal = round2(digitalTotal + paid);
        staffEntry.digitalTotal = round2(staffEntry.digitalTotal + paid);
      } else {
        cashTotal = round2(cashTotal + paid);
        staffEntry.cashTotal = round2(staffEntry.cashTotal + paid);
      }
    } else {
      if (mode === 'UPI' || mode === 'Card') {
        digitalTotal = round2(digitalTotal + netBill);
        staffEntry.digitalTotal = round2(staffEntry.digitalTotal + netBill);
      } else if (mode === 'Credit') {
        creditTotal = round2(creditTotal + netBill);
        staffEntry.creditTotal = round2(staffEntry.creditTotal + netBill);
      } else {
        cashTotal = round2(cashTotal + netBill);
        staffEntry.cashTotal = round2(staffEntry.cashTotal + netBill);
      }
    }
    staffMap.set(staffUser, staffEntry);
  }

  const staffBreakdown = Array.from(staffMap.values()).sort((a, b) => b.totalSales - a.totalSales);

  return {
    date: resolvedDate,
    billCount: bills.length,
    grossSales: round2(grossSales),
    totalDiscount: round2(totalDiscount),
    totalReturned: round2(totalReturned),
    netSales: round2(Math.max(0, grossSales - totalDiscount - totalReturned)),
    totalGst: round2(totalGst),
    ...(isOwner ? { estimatedProfit: round2(estimatedProfit), staffBreakdown } : {}),
    cashTotal,
    digitalTotal,
    creditTotal,
    paymentModes: Array.from(modeMap.values())
  };
}

const getZReport = async (req, res) => {
  try {
    const isOwner = (getSessionUser(req)?.role || 'owner') === 'owner';
    const report = await buildZReportData(String(req.query.date || '').trim(), isOwner);
    res.json(report);
  } catch (err) {
    console.error('Z-Report error:', err);
    res.status(500).json({ error: 'Failed to generate Day-End Z-Report' });
  }
};

const downloadZReportPdf = async (req, res) => {
  try {
    const isOwner = (getSessionUser(req)?.role || 'owner') === 'owner';
    const [report, settings] = await Promise.all([
      buildZReportData(String(req.query.date || '').trim(), isOwner),
      getOrCreateSettings().catch(() => ({}))
    ]);
    const pdfBuffer = await generateZReportPdf(report, settings);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=Z-Report-${report.date}.pdf`);
    return res.send(pdfBuffer);
  } catch (err) {
    console.error('Z-Report PDF error:', err);
    res.status(500).json({ error: 'Failed to render Z-Report PDF' });
  }
};

module.exports = {
  getAnalytics,
  getZReport,
  downloadZReportPdf
};
