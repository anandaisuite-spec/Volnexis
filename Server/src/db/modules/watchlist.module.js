const mongoose = require('mongoose');
const watchlistSchema = require('../schema/watchlist.schema');
module.exports = mongoose.model('Watchlist', watchlistSchema);
