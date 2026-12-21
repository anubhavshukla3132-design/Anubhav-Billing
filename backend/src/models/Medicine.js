const mongoose = require('mongoose');

const medicineSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, index: true },
    nameLower: { type: String, trim: true, lowercase: true },
    price: { type: Number, required: true, min: 0 },
    purchasePrice: { type: Number, default: 0, min: 0 },
    description: { type: String, trim: true, default: '' },
    stock: { type: Number, default: 0, min: 0, index: true },
    packing: { type: String, default: '10 T', trim: true },
    batchNo: { type: String, default: 'NA', trim: true },
    batchNoLower: { type: String, trim: true, lowercase: true },
    exp: { type: String, default: '12/26', trim: true },
    barcode: { type: String, default: '', trim: true, index: true },
    hsn: { type: String, default: '', trim: true },
    gstRate: { type: Number, default: 0, min: 0, max: 100 },
    scheduleType: { type: String, enum: ['OTC', 'H', 'H1', 'X'], default: 'OTC', index: true }
  },
  { timestamps: true }
);

medicineSchema.index({ name: 1, batchNo: 1 }, { unique: true });
medicineSchema.index({ nameLower: 1, stock: -1 });
medicineSchema.index({ batchNoLower: 1 });

medicineSchema.pre('save', function syncLowerFields() {
  if (this.name !== undefined) this.nameLower = String(this.name).trim().toLowerCase();
  if (this.batchNo !== undefined) this.batchNoLower = String(this.batchNo).trim().toLowerCase();
});

medicineSchema.pre('findOneAndUpdate', function syncLowerFieldsOnUpdate() {
  const update = this.getUpdate();
  if (!update) return;
  const target = update.$set || update;
  if (target.name !== undefined) target.nameLower = String(target.name).trim().toLowerCase();
  if (target.batchNo !== undefined) target.batchNoLower = String(target.batchNo).trim().toLowerCase();
});

medicineSchema.pre('insertMany', function syncLowerFieldsOnInsertMany(docs) {
  if (!Array.isArray(docs)) return;
  for (const doc of docs) {
    if (doc.name !== undefined) doc.nameLower = String(doc.name).trim().toLowerCase();
    if (doc.batchNo !== undefined) doc.batchNoLower = String(doc.batchNo).trim().toLowerCase();
  }
});

module.exports = mongoose.model('Medicine', medicineSchema);
