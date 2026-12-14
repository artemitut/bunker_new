'use strict';

const crypto = require('crypto');
const logger = require('../utils/logger');

/**
 * Присвоює кожному запиту ідентифікатор, додає `req.log` і логує завершення запиту.
 */
function requestLogger(req, res, next) {
  const requestId = req.get('X-Request-Id') || crypto.randomUUID();
  const started = process.hrtime.bigint();

  req.id = requestId;
  req.log = logger.child({ requestId });
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'http';
    if (req.originalUrl === '/api/health' && res.statusCode < 400) return;
    logger.log(level, `${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs.toFixed(1)}ms`, {
      requestId,
      ip: req.ip,
    });
  });

  next();
}

module.exports = requestLogger;
