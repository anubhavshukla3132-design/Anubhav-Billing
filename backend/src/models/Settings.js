const mongoose = require('mongoose');

const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default', unique: true },
    appBrandName: { type: String, default: 'MedBill Pro' },
    storeName: { type: String, default: 'KRISHNA MEDICAL STORE' },
    storeTagline: { type: String, default: 'Shop No. CP-1, LGF-22, Jeevan Plaza' },
    storeAddress: { type: String, default: 'Vipul Khand-2, Gomti Nagar, Lucknow - 226010' },
    storePhone: { type: String, default: 'Phone: +91 9559953132' },
    storeEmail: { type: String, default: 'Email: krishnamedicalstoregtl@gmail.com' },
    gstin: { type: String, default: '09FICPP4622N1ZR' },
    drugLicense1: { type: String, default: 'UP32200005490' },
    drugLicense2: { type: String, default: 'UP32210005485' },
    upiId: { type: String, default: process.env.UPI_ID || '7398188195@paytm' },
    signatoryName: { type: String, default: 'Anubhav Shukla' },
    invoicePrefix: { type: String, default: 'KMS' },
    lowStockThreshold: { type: Number, default: 20 },
    blockExpiredBilling: { type: Boolean, default: false },
    maxStaffDiscountPct: { type: Number, default: 20 },
    showLogoOnBill: { type: Boolean, default: true },
    showPaidStamp: { type: Boolean, default: true },
    // White-label & Commercial SaaS fields
    storeLogo: { type: String, default: '' },
    jurisdictionCity: { type: String, default: 'Lucknow' },
    termsLine1: { type: String, default: 'Goods once sold will not be taken back.' },
    termsLine2: { type: String, default: 'We believe in quality and best service.' },
    invoiceThemeColor: { type: String, default: '#60dde5' },
    planName: { type: String, default: 'PRO COMMERCIAL' },
    licenseKey: { type: String, default: 'MEDBILL-PRO-2026' }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Settings', settingsSchema);
