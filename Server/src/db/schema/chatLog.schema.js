'use strict';

const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    role:      { type: String, enum: ['user', 'assistant'], required: true },
    content:   { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false },
);

const chatLogSchema = new mongoose.Schema(
  {
    uid: {
      type:     String,
      required: true,
      index:    true,
    },
    aiid: {
      type:     String,
      required: true,
      index:    true,
    },
    title: {
      type:    String,
      default: 'New Chat',
      trim:    true,
    },
    conversation: {
      type:    [messageSchema],
      default: [],
    },
    access: {
      type:    String,
      enum:    ['beginner', 'advance'],
      default: 'beginner',
    },
    expiresAt: {
      type:    Date,
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  },
  {
    timestamps: true,
    strict:     false,
  },
);

// 30-day auto-delete TTL index
chatLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Compound index for fast user + session lookups
chatLogSchema.index({ uid: 1, aiid: 1 });

module.exports = chatLogSchema;
