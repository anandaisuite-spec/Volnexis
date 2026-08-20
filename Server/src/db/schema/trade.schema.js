const mongoose = require('mongoose');

const tradeSchema = new mongoose.Schema(
  {
    symbol: { type: String, required: true, uppercase: true, trim: true },
    tradeType: { type: String, enum: ['LONG', 'SHORT'], required: true },
    entryPrice: { type: Number, required: true },
    exitPrice: { type: Number, default: null },
    quantity: { type: Number, required: true },
    pnl: { type: Number, default: 0 },
    status: { type: String, enum: ['OPEN', 'CLOSED'], default: 'OPEN' },
    userId: { type: String, default: 'default' },
    entryTime: { type: Date, default: Date.now },
    exitTime: { type: Date, default: null },
  },
  { timestamps: true, strict: false }
);

module.exports = tradeSchema;
