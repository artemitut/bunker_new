'use strict';

const { User } = require('../models');
const AppError = require('../utils/AppError');
const { verifyToken, extractBearer } = require('../utils/jwt');

/**
 * Завантажує користувача за токеном і перевіряє, що обліковий запис активний.
 * Роль береться з БД, а не з токена, тож зміна ролі адміном діє одразу.
 */
async function resolveUser(token) {
  const { userId } = verifyToken(token);
  const user = await User.findByPk(userId);
  if (!user) throw new AppError(401, 'errors.unauthorized');
  if (!user.is_active) throw new AppError(403, 'errors.account_disabled');
  return user;
}

/** Обов'язкова автентифікація: Authorization: Bearer <JWT>. */
async function authenticate(req, res, next) {
  try {
    req.user = await resolveUser(extractBearer(req.get('Authorization')));
    next();
  } catch (err) {
    next(err);
  }
}

/** Перевірка ролі (викликати після authenticate). */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new AppError(401, 'errors.unauthorized'));
    if (!roles.includes(req.user.role)) return next(new AppError(403, 'errors.forbidden'));
    return next();
  };
}

const requireAdmin = requireRole('admin');

module.exports = { authenticate, requireRole, requireAdmin, resolveUser };
