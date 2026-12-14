'use strict';

/**
 * Помилка застосунку з HTTP-статусом і ключем i18n (`code`).
 */
class AppError extends Error {
  constructor(status, code, details) {
    super(code);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

module.exports = AppError;
