'use strict';

const { ValidationError } = require('sequelize');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const config = require('../config');

/** Перетворює помилку на відповідь ack: { success: false, error: { code, message, details } }. */
function errorPayload(err) {
  if (err instanceof AppError) {
    return { success: false, error: { code: err.code, message: err.code, ...(err.details ? { details: err.details } : {}) } };
  }
  if (err instanceof ValidationError) {
    return {
      success: false,
      error: {
        code: 'errors.validation',
        message: err.message,
        details: err.errors.map((e) => ({ field: e.path, message: e.message })),
      },
    };
  }
  logger.error(`Socket handler error: ${err.stack || err.message}`);
  return {
    success: false,
    error: { code: 'errors.internal', message: config.isProduction ? 'Internal server error' : err.message },
  };
}

/**
 * Обгортка обробника події: обмеження частоти, єдиний формат підтвердження (ack)
 * і перехоплення помилок. Payload завжди об'єкт.
 */
function withAck(socket, limiter, handler) {
  return async (...args) => {
    const ack = typeof args[args.length - 1] === 'function' ? args.pop() : null;
    const rawPayload = args[0];
    const payload = rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload) ? rawPayload : {};
    const reply = (response) => {
      if (ack) ack(response);
    };

    if (!limiter.take()) {
      reply({ success: false, error: { code: 'errors.rate_limited', message: 'errors.rate_limited' } });
      return;
    }
    try {
      const data = await handler(payload);
      reply({ success: true, data: data === undefined ? null : data });
    } catch (err) {
      reply(errorPayload(err));
    }
  };
}

module.exports = { withAck, errorPayload };
