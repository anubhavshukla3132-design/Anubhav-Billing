const mongoose = require('mongoose');

const billItemSchema = new mongoose.Schema({
  medicineId: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine' },
  name: { type: String, required: true },
  packing: { type: String, default: '' },
  batchNo: { type: String, default: '' },
  exp: { type: String, default: '' },
  hsn: { type: String, default: '' },
  scheduleType: { type: String, default: 'OTC' },
  gstRate: { type: Number, default: 0 },
  gstAmount: { type: Number, default: 0 },
  quantity: { type: Number, required: true, min: 1 },
  returnedQty: { type: Number, default: 0, min: 0 },
  mrp: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  price: { type: Number, default: 0 },
  costPrice: { type: Number, default: 0 },
  total: { type: Number, required: true }
});

const returnEntrySchema = new mongoose.Schema({
  returnedAt: { type: Date, default: Date.now },
  processedBy: { type: String, default: 'Admin' },
  reason: { type: String, default: '' },
  refundAmount: { type: Number, default: 0 },
  items: [
    {
      name: String,
      batchNo: String,
      quantity: Number,
      refundAmount: Number
    }
  ]
});

const paymentEntrySchema = new mongoose.Schema({
  amount: { type: Number, required: true, min: 0 },
  mode: { type: String, enum: ['Cash', 'UPI', 'Card', 'Credit'], default: 'Cash' },
  date: { type: Date, default: Date.now },
  note: { type: String, default: '' },
  recordedBy: { type: String, default: 'Admin' }
});

const billSchema = new mongoose.Schema({
  invoiceNumber: { type: String, required: true, unique: true },
  patient: { type: mongoose.Schema.Types.ObjectId, ref: 'Patient', required: false },
  patientSnapshot: {
    name: { type: String, default: 'Walk-in' },
    phone: { type: String, default: '' },
    address: { type: String, default: '' }
  },
  storeSnapshot: {
    storeName: { type: String, default: '' },
    storeTagline: { type: String, default: '' },
    storeAddress: { type: String, default: '' },
    storePhone: { type: String, default: '' },
    storeEmail: { type: String, default: '' },
    gstin: { type: String, default: '' },
    drugLicense1: { type: String, default: '' },
    drugLicense2: { type: String, default: '' },
    signatoryName: { type: String, default: '' },
    jurisdictionCity: { type: String, default: '' },
    termsLine1: { type: String, default: '' },
    termsLine2: { type: String, default: '' },
    invoiceThemeColor: { type: String, default: '#60dde5' }
  },
  billDate: { type: String, default: '' },
  doctorName: { type: String, default: '' },
  prescription: { type: String, default: '' },
  footerNote: { type: String, default: '' },
  items: [billItemSchema],
  subtotal: { type: Number, required: true },
  tax: { type: Number, default: 0 },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  finalTotal: { type: Number, required: true },
  totalCost: { type: Number, default: 0 },
  estimatedProfit: { type: Number, default: 0 },
  returnedTotal: { type: Number, default: 0 },
  returns: [returnEntrySchema],
  paymentMode: { type: String, enum: ['Cash', 'UPI', 'Card', 'Credit'], default: 'Cash' },
  paymentStatus: { type: String, enum: ['Paid', 'Pending', 'Partial'], default: 'Paid' },
  paidAmount: { type: Number, default: 0 },
  paymentHistory: [paymentEntrySchema],
  upiQrCodeUrl: { type: String, default: '' },
  createdBy: { type: String, required: true },
  createdAt: { type: Date, default: Date.now, index: true }
});

billSchema.index({ patient: 1, createdAt: -1 });
billSchema.index({ paymentStatus: 1, createdAt: -1 });
billSchema.index({ doctorName: 1 });

module.exports = mongoose.model('Bill', billSchema);
