'use strict';

const mongoose             = require('mongoose');
const marketSnapshotSchema = require('../schema/marketSnapshot.schema');

module.exports = mongoose.model('MarketSnapshot', marketSnapshotSchema);
