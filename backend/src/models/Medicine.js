const mongoose = require('mongoose');

const medicineSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, index: true },
    price: { type: Number, required: true, min: 0 },
    purchasePrice: { type: Number, default: 0, min: 0 },
    description: { type: String, trim: true, default: '' },
    stock: { type: Number, default: 0, min: 0, index: true },
    packing: { type: String, default: '10 T', trim: true },
    batchNo: { type: String, default: 'NA', trim: true },
    exp: { type: String, default: '12/26', trim: true },
    barcode: { type: String, default: '', trim: true, index: true },
    hsn: { type: String, default: '', trim: true },
    gstRate: { type: Number, default: 0, min: 0, max: 100 },
    scheduleType: { type: String, enum: ['OTC', 'H', 'H1', 'X'], default: 'OTC', index: true }
  },
  { timestamps: true }
);

medicineSchema.index({ name: 1, batchNo: 1 }, { unique: true });

module.exports = mongoose.model('Medicine', medicineSchema);
