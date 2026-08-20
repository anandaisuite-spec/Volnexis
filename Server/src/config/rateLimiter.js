'use strict';

const rateLimit = require('express-rate-limit');
const logger    = require('./logger');

// ── General API limiter — all /api/* routes ──────────────────────
// NOTE: the dashboard alone legitimately polls /api/trades (every 10s),
// news, sector-breadth, most-active etc. — hundreds of requests per
// 15 min per client. 200 starved chatlog/profile calls with 429s.
const apiLimiter = rateLimit({
  windowMs:         15 * 60 * 1000, // 15 minutes
  max:              2000,
  standardHeaders:  true,
  legacyHeaders:    false,
  message:          { success: false, message: 'Too many requests — please try again in 15 minutes' },
  handler: (req, res, next, options) => {
    logger.warn('Rate limit hit', {
      ip:     req.ip,
      path:   req.path,
      method: req.method,
    });
    res.status(429).json(options.message);
  },
});

// ── Auth limiter — stricter for register/login ───────────────────
const authLimiter = rateLimit({
  windowMs:         15 * 60 * 1000, // 15 minutes
  max:              20,
  standardHeaders:  true,
  legacyHeaders:    false,
  message:          { success: false, message: 'Too many auth attempts — please try again in 15 minutes' },
  handler: (req, res, next, options) => {
    logger.warn('Auth rate limit hit', {
      ip:     req.ip,
      path:   req.path,
      method: req.method,
    });
    res.status(429).json(options.message);
  },
});

// ── AI limiter — prevent AI quota burnout ────────────────────────
const aiLimiter = rateLimit({
  windowMs:         60 * 1000, // 1 minute
  max:              30,
  standardHeaders:  true,
  legacyHeaders:    false,
  message:          { success: false, message: 'Too many AI requests — please wait a moment' },
  handler: (req, res, next, options) => {
    logger.warn('AI rate limit hit', {
      ip:     req.ip,
      path:   req.path,
      method: req.method,
    });
    res.status(429).json(options.message);
  },
});

// ── Market data limiter ───────────────────────────────────────────
const marketLimiter = rateLimit({
  windowMs:         60 * 1000, // 1 minute
  max:              60,
  standardHeaders:  true,
  legacyHeaders:    false,
  message:          { success: false, message: 'Too many market data requests' },
  handler: (req, res, next, options) => {
    logger.warn('Market rate limit hit', {
      ip:     req.ip,
      path:   req.path,
    });
    res.status(429).json(options.message);
  },
});

module.exports = { apiLimiter, authLimiter, aiLimiter, marketLimiter };
