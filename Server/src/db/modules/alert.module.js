const mongoose = require('mongoose');
const alertSchema = require('../schema/alert.schema');
module.exports = mongoose.model('Alert', alertSchema);
