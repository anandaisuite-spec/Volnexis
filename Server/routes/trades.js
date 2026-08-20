'use strict';

const express        = require('express');
const router         = express.Router();
const Trade          = require('../src/db/modules/trade.module');
const { Errors }     = require('../utils/errorResponse');

// GET /api/trades/open — all open positions
router.get('/open', async (req, res) => {
  try {
    const trades = await Trade.find({ status: 'OPEN' }).sort({ entryTime: -1 });
    res.json({ success: true, data: trades });
  } catch (err) {
    Errors.serverError(res, 'Failed to fetch open trades', err.message);
  }
});

// GET /api/trades/closed — today's closed trades
router.get('/closed', async (req, res) => {
  try {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const trades = await Trade.find({
      status: 'CLOSED',
      exitTime: { $gte: todayStart },
    }).sort({ exitTime: -1 });
    res.json({ success: true, data: trades });
  } catch (err) {
    Errors.serverError(res, 'Failed to fetch closed trades', err.message);
  }
});

// POST /api/trades — open a new trade
router.post('/', async (req, res) => {
  try {
    const { symbol, tradeType, entryPrice, quantity, stopLoss, target, userId } = req.body;
    if (!symbol || !tradeType || !entryPrice || !quantity) {
      return Errors.badRequest(res, 'symbol, tradeType, entryPrice, quantity are required');
    }
    const trade = await Trade.create({
      symbol:     symbol.toUpperCase(),
      tradeType:  tradeType.toUpperCase(),
      entryPrice: Number(entryPrice),
      quantity:   Number(quantity),
      stopLoss:   stopLoss ? Number(stopLoss) : null,
      target:     target   ? Number(target)   : null,
      status:     'OPEN',
      // Ties the trade to the signed-in user so profile Trading Overview
      // can aggregate per uid (schema default 'default' when absent).
      ...(typeof userId === 'string' && userId ? { userId } : {}),
    });
    res.status(201).json({ success: true, data: trade });
  } catch (err) {
    Errors.serverError(res, 'Failed to create trade', err.message);
  }
});

// PATCH /api/trades/:id/close — close a trade
router.patch('/:id/close', async (req, res) => {
  try {
    const { exitPrice } = req.body;
    if (!exitPrice) return Errors.badRequest(res, 'exitPrice is required');

    const trade = await Trade.findById(req.params.id);
    if (!trade) return Errors.notFound(res, 'Trade not found');

    const pnl = trade.tradeType === 'LONG'
      ? (Number(exitPrice) - trade.entryPrice) * trade.quantity
      : (trade.entryPrice - Number(exitPrice)) * trade.quantity;

    trade.exitPrice = Number(exitPrice);
    trade.exitTime  = new Date();
    trade.pnl       = Math.round(pnl * 100) / 100;
    trade.status    = 'CLOSED';
    await trade.save();

    res.json({ success: true, data: trade });
  } catch (err) {
    Errors.serverError(res, 'Failed to close trade', err.message);
  }
});

module.exports = router;
