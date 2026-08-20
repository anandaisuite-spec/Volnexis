'use strict';

const mongoose = require('mongoose');

const marketSnapshotSchema = new mongoose.Schema(
  {
    key:        { type: String, default: 'singleton' },
    capturedAt: { type: Date, required: true },
    indices:    { type: mongoose.Schema.Types.Mixed, default: {} },
    sectors:    { type: mongoose.Schema.Types.Mixed, default: {} },
    equities:   { type: mongoose.Schema.Types.Mixed, default: {} },
    fx:         { type: mongoose.Schema.Types.Mixed, default: {} },
    gainers:    { type: Array, default: [] },
    losers:     { type: Array, default: [] },
    isLive:     { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = marketSnapshotSchema;
