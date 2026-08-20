const mongoose = require('mongoose');

const watchlistSchema = new mongoose.Schema(
  {
    userId: { type: String, default: 'default' },
    symbols: [{ type: String, uppercase: true, trim: true }],
  },
  { timestamps: true, strict: false }
);

module.exports = watchlistSchema;
