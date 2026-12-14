'use strict';

const jwt = require('jsonwebtoken');
const config = require('../config');
const AppError = require('./AppError');

const ISSUER = 'bunker';

function signToken(user) {
  return jwt.sign({ sub: String(user.id), role: user.role }, config.jwt.secret, {
    expiresIn: config.jwt.expiresIn,
    issuer: ISSUER,
    algorithm: 'HS256',
  });
}

/**
 * Перевіряє JWT і повертає id користувача.
 * Кидає AppError(401) з ключем i18n, якщо токен відсутній, прострочений або підроблений.
 */
function verifyToken(token) {
  if (!token || typeof token !== 'string') throw new AppError(401, 'errors.unauthorized');
  try {
    const payload = jwt.verify(token, config.jwt.secret, { issuer: ISSUER, algorithms: ['HS256'] });
    const userId = Number.parseInt(payload.sub, 10);
    if (!Number.isInteger(userId) || userId <= 0) throw new AppError(401, 'errors.token_invalid');
    return { userId, role: payload.role };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err.name === 'TokenExpiredError') throw new AppError(401, 'errors.token_expired');
    throw new AppError(401, 'errors.token_invalid');
  }
}

function extractBearer(header) {
  if (!header || typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  return scheme && scheme.toLowerCase() === 'bearer' && token ? token.trim() : null;
}

module.exports = { signToken, verifyToken, extractBearer };
