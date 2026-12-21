const mongoose = require('mongoose');

const purchaseItemSchema = new mongoose.Schema({
  medicineId: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine' },
  name: { type: String, required: true, trim: true },
  batchNo: { type: String, default: 'NA', trim: true },
  packing: { type: String, default: '10 T', trim: true },
  exp: { type: String, default: '12/26', trim: true },
  barcode: { type: String, default: '', trim: true },
  hsn: { type: String, default: '', trim: true },
  gstRate: { type: Number, default: 0 },
  quantity: { type: Number, required: true, min: 1 },
  freeQty: { type: Number, default: 0, min: 0 },
  purchasePrice: { type: Number, required: true, min: 0 },
  mrp: { type: Number, required: true, min: 0 },
  totalCost: { type: Number, required: true, min: 0 }
});

const purchaseSchema = new mongoose.Schema(
  {
    supplierName: { type: String, required: true, trim: true },
    supplierPhone: { type: String, default: '', trim: true },
    supplierInvoiceNo: { type: String, required: true, trim: true },
    purchaseDate: { type: String, default: '' },
    items: [purchaseItemSchema],
    totalAmount: { type: Number, required: true, min: 0 },
    paymentStatus: { type: String, enum: ['Paid', 'Credit'], default: 'Paid' },
    notes: { type: String, default: '' },
    createdBy: { type: String, required: true }
  },
  { timestamps: true }
);

purchaseSchema.index({ createdAt: -1 });
purchaseSchema.index({ supplierName: 1 });

module.exports = mongoose.model('Purchase', purchaseSchema);
