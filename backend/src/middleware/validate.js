'use strict';

const { validationResult, matchedData } = require('express-validator');
const AppError = require('../utils/AppError');

/**
 * Запускає ланцюжки express-validator і повертає 422 з переліком полів.
 * Перевірені значення кладуться в req.validated (лише ті поля, що описані правилами).
 */
function validate(chains) {
  return async (req, res, next) => {
    try {
      for (const chain of chains) await chain.run(req);
      const result = validationResult(req);
      if (!result.isEmpty()) {
        const details = result.array({ onlyFirstError: true }).map((error) => ({
          field: error.path,
          code: typeof error.msg === 'string' ? error.msg : 'errors.validation',
        }));
        return next(new AppError(422, 'errors.validation', details));
      }
      req.validated = matchedData(req, { includeOptionals: false });
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = validate;
