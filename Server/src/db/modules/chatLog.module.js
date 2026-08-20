'use strict';

const mongoose      = require('mongoose');
const chatLogSchema = require('../schema/chatLog.schema');

module.exports = mongoose.model('ChatLog', chatLogSchema);
