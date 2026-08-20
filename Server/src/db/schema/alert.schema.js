const mongoose = require('mongoose');

const alertSchema = new mongoose.Schema(
  {
    userId: { type: String, default: 'default' },
    symbol: { type: String, required: true, uppercase: true },
    condition: { type: String, enum: ['ABOVE', 'BELOW'], required: true },
    price: { type: Number, required: true },
    triggered: { type: Boolean, default: false },
    triggeredAt: { type: Date, default: null },
  },
  { timestamps: true, strict: false }
);

module.exports = alertSchema;
