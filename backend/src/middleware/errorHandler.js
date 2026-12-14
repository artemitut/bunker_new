'use strict';

const { ValidationError, UniqueConstraintError } = require('sequelize');
const logger = require('../utils/logger');
const config = require('../config');
const AppError = require('../utils/AppError');

/** 404 для невідомих маршрутів API. */
function notFoundHandler(req, res, next) {
  next(new AppError(404, 'errors.not_found', { path: req.originalUrl }));
}

/**
 * Єдиний формат помилок: { success: false, error: { code, message, details } }.
 * `code` — ключ i18n, який клієнт перекладає мовою користувача.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = 500;
  let code = 'errors.internal';
  let details;

  if (err instanceof AppError) {
    status = err.status;
    code = err.code;
    details = err.details;
  } else if (err instanceof UniqueConstraintError) {
    status = 409;
    code = 'errors.conflict';
    details = err.errors.map((e) => ({ field: e.path, message: e.message }));
  } else if (err instanceof ValidationError) {
    status = 422;
    code = 'errors.validation';
    details = err.errors.map((e) => ({ field: e.path, message: e.message }));
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    code = 'errors.bad_json';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    code = 'errors.payload_too_large';
  }

  const log = req.log || logger;
  if (status >= 500) log.error(err.stack || err.message);

  res.status(status).json({
    success: false,
    error: {
      code,
      message: status >= 500 && config.isProduction ? 'Internal server error' : err.message,
      ...(details ? { details } : {}),
    },
  });
}

module.exports = { notFoundHandler, errorHandler };
