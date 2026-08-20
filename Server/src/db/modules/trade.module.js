const mongoose = require('mongoose');
const tradeSchema = require('../schema/trade.schema');
module.exports = mongoose.model('Trade', tradeSchema);
