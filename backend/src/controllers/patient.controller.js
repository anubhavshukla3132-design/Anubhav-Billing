const Patient = require('../models/Patient');
const Bill = require('../models/Bill');
const { escapeRegex, round2 } = require('../utils/billingMath');

// @desc    Autocomplete search patients by name or phone for billing page
// @route   GET /api/patients/search
// @access  Private
const searchPatients = async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json([]);
    const safe = escapeRegex(q);
    const patients = await Patient.find({
      $or: [
        { name: { $regex: safe, $options: 'i' } },
        { phone: { $regex: safe, $options: 'i' } }
      ]
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();
    res.json(patients);
  } catch (err) {
    console.error('Patient search error:', err);
    res.status(500).json({ error: 'Failed to search patients' });
  }
};

// @desc    Get all patients with lightweight bill summary & pagination
// @route   GET /api/patients
// @access  Private
const getPatients = async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));

    const matchQuery = search
      ? {
          $or: [
            { name: { $regex: escapeRegex(search), $options: 'i' } },
            { phone: { $regex: escapeRegex(search), $options: 'i' } }
          ]
        }
      : {};

    const [total, patients] = await Promise.all([
      Patient.countDocuments(matchQuery),
      Patient.aggregate([
        { $match: matchQuery },
        { $sort: { createdAt: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        {
          $lookup: {
            from: 'bills',
            let: { pid: '$_id' },
            pipeline: [
              { $match: { $expr: { $eq: ['$patient', '$$pid'] } } },
              {
                $group: {
                  _id: null,
                  billCount: { $sum: 1 },
                  totalSpent: {
                    $sum: {
                      $max: [
                        0,
                        { $subtract: [{ $ifNull: ['$finalTotal', 0] }, { $ifNull: ['$returnedTotal', 0] }] }
                      ]
                    }
                  }
                }
              }
            ],
            as: 'stats'
          }
        },
        {
          $addFields: {
            billCount: { $ifNull: [{ $arrayElemAt: ['$stats.billCount', 0] }, 0] },
            totalSpent: { $ifNull: [{ $arrayElemAt: ['$stats.totalSpent', 0] }, 0] }
          }
        },
        { $project: { stats: 0 } }
      ])
    ]);

    res.json({
      data: patients,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch patients' });
  }
};

// @desc    Get single patient with billing history
// @route   GET /api/patients/:id/history
// @access  Private
const getPatientHistory = async (req, res) => {
  try {
    const patient = await Patient.findById(req.params.id).lean();
    if (!patient) {
      return res.status(404).json({ error: 'Patient not found' });
    }
    const bills = await Bill.find({ patient: req.params.id }).sort({ createdAt: -1 }).lean();

    const totalSpent = round2(
      bills.reduce((sum, bill) => sum + Math.max(0, (bill.finalTotal || 0) - (bill.returnedTotal || 0)), 0)
    );
    const pendingBalance = round2(
      bills
        .filter((b) => b.paymentStatus === 'Pending' || b.paymentStatus === 'Partial')
        .reduce((sum, b) => {
          const netBill = Math.max(0, (b.finalTotal || 0) - (b.returnedTotal || 0));
          return sum + Math.max(0, netBill - (b.paidAmount || 0));
        }, 0)
    );

    res.json({
      patient,
      totalSpent,
      pendingBalance,
      history: bills
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch patient history' });
  }
};

// @desc    Delete a patient
// @route   DELETE /api/patients/:id
// @access  Private
const deletePatient = async (req, res) => {
  try {
    const patient = await Patient.findByIdAndDelete(req.params.id);
    if (!patient) {
      return res.status(404).json({ error: 'Patient not found' });
    }
    res.json({ message: 'Patient deleted successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete patient' });
  }
};

module.exports = {
  searchPatients,
  getPatients,
  getPatientHistory,
  deletePatient
};
