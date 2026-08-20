const mongoose = require('mongoose');
const chatSessionSchema = require('../schema/chatSession.schema');
module.exports = mongoose.model('ChatSession', chatSessionSchema);
