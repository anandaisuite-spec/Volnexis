const mongoose = require('mongoose');

const aiSubSchema = new mongoose.Schema(
  {
    subAiId: { type: String, required: true },
    name: { type: String },
    type: { type: String },
    isActive: { type: Boolean, default: true },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    pk: { type: String, required: true },
    sk: { type: String, required: true },
    uid: {
      type: String,
      required: true,
      unique: true,
      default: () => new mongoose.Types.ObjectId().toString(),
    },
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    // Legacy (pre-Firebase custom auth). Auth is Firebase now, so new
    // user docs have no password — kept optional for old documents.
    password: { type: String, required: false },
    role: {
      type: String,
      enum: ['simple', 'professional', 'admin'],
      default: 'simple',
    },
    subscription: {
      type: String,
      enum: ['free', 'basic', 'pro'],
      default: 'free',
    },
    aiIds: {
      type: [aiSubSchema],
      default: [],
    },

    // ── Profile fields (editable via PATCH /api/user/profile) ──────
    avatar:          { type: String, default: '' },   // served path or URL
    phone:           { type: String, default: '', trim: true },
    bio:             { type: String, default: '', trim: true },
    tradingStyle:    { type: String, default: '', trim: true },
    experienceLevel: { type: String, default: '', trim: true },
    notificationPrefs: { type: mongoose.Schema.Types.Mixed, default: {} },
    riskPreferences:   { type: mongoose.Schema.Types.Mixed, default: {} },
    watchlist: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Watchlist' }],
    alerts:    [{ type: mongoose.Schema.Types.ObjectId, ref: 'Alert' }],

    // ── Read-only account state (server-managed, never PATCHable) ──
    lastLoginAt:   { type: Date, default: null },
    accountStatus: { type: String, enum: ['active', 'suspended'], default: 'active' },
  },
  {
    timestamps: true,
    strict: false,
  }
);

module.exports = userSchema;
