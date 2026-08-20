const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    role:      { type: String, enum: ['user', 'assistant'], required: true },
    content:   { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false },
);

const chatSessionSchema = new mongoose.Schema(
  {
    sessionId: { type: String, index: true, sparse: true }, // tab-scoped ID from sessionStorage
    userId:    { type: String, default: 'default', index: true },
    symbol:    { type: String, default: null, uppercase: true, index: true },
    title:     { type: String, default: 'New Chat' },
    messages:  [messageSchema],
    expiresAt: {
      type:    Date,
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true, strict: false },
);

chatSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
chatSessionSchema.index({ symbol: 1, updatedAt: -1 });

module.exports = chatSessionSchema;
