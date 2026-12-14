'use strict';

const { rateLimit } = require('express-rate-limit');
const config = require('../config');

function handler(req, res, next, options) {
  res.status(options.statusCode).json({
    success: false,
    error: { code: 'errors.rate_limited', message: 'Too many requests, please try again later' },
  });
}

function createLimiter({ windowMs = config.rateLimit.windowMs, limit, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests,
    handler,
  });
}

/** Загальний ліміт для всього /api. */
const apiLimiter = createLimiter({ limit: config.rateLimit.apiMax });

/** Вхід і реєстрація: рахуються лише невдалі спроби (захист від перебору паролів). */
const authLimiter = createLimiter({ limit: config.rateLimit.authMax, skipSuccessfulRequests: true });

/** Створення гостьових акаунтів. */
const guestLimiter = createLimiter({ windowMs: 60 * 60 * 1000, limit: config.rateLimit.guestMax });

/** Створення лобі. */
const lobbyCreateLimiter = createLimiter({ windowMs: 10 * 60 * 1000, limit: 20 });

module.exports = { apiLimiter, authLimiter, guestLimiter, lobbyCreateLimiter, createLimiter };
