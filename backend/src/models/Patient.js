const mongoose = require('mongoose');

const patientSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, index: true },
  phone: { type: String, required: false, trim: true, index: true },
  age: { type: Number, required: false },
  gender: { type: String, enum: ['Male', 'Female', 'Other'], required: false },
  address: { type: String, required: false, trim: true },
  createdAt: { type: Date, default: Date.now, index: true }
});

module.exports = mongoose.model('Patient', patientSchema);
