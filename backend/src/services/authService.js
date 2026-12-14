'use strict';

const crypto = require('crypto');
const { Op } = require('sequelize');
const { User, sequelize } = require('../models');
const AppError = require('../utils/AppError');
const { signToken } = require('../utils/jwt');
const config = require('../config');

const AVATAR_COLORS = ['#4f8cff', '#3fb68b', '#f0a63a', '#e5484d', '#a46ef5', '#2fb7c9', '#e86bb0', '#8fbf3a'];

function randomAvatarColor() {
  return AVATAR_COLORS[crypto.randomInt(0, AVATAR_COLORS.length)];
}

function usernameTakenWhere(username) {
  return sequelize.where(sequelize.fn('LOWER', sequelize.col('username')), username.toLowerCase());
}

function authResponse(user) {
  return { token: signToken(user), user: user.toPublicJSON() };
}

async function register({ username, password, email, locale, avatar_color: avatarColor }) {
  const exists = await User.count({ where: usernameTakenWhere(username) });
  if (exists) throw new AppError(409, 'errors.username_taken', [{ field: 'username', code: 'errors.username_taken' }]);

  if (email) {
    const emailTaken = await User.count({ where: { email: email.toLowerCase() } });
    if (emailTaken) throw new AppError(409, 'errors.email_taken', [{ field: 'email', code: 'errors.email_taken' }]);
  }

  const user = await User.create({
    username,
    email: email || null,
    password_hash: await User.hashPassword(password),
    role: 'player',
    is_guest: false,
    locale: locale || config.defaultLocale,
    avatar_color: avatarColor || randomAvatarColor(),
    last_login: new Date(),
  });
  return authResponse(user);
}

/**
 * Вхід за username або email. Повідомлення про помилку однакове для обох випадків,
 * щоб не розкривати, чи існує обліковий запис.
 */
async function login({ login: identifier, password }) {
  const value = identifier.trim();
  const user = await User.scope('withPassword').findOne({
    where: value.includes('@')
      ? { email: value.toLowerCase() }
      : { [Op.and]: [usernameTakenWhere(value)] },
  });
  const valid = user && !user.is_guest ? await user.checkPassword(password) : false;
  if (!valid) throw new AppError(401, 'errors.invalid_credentials');
  if (!user.is_active) throw new AppError(403, 'errors.account_disabled');

  user.last_login = new Date();
  await user.save({ fields: ['last_login'] });
  return authResponse(user);
}

/** Гостьовий вхід: створює тимчасовий обліковий запис без пароля. */
async function guest({ nickname, locale }) {
  const base = (nickname || 'Guest').replace(/[^\p{L}\p{N}_.-]/gu, '').slice(0, 24) || 'Guest';
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = crypto.randomInt(1000, 10000);
    const username = attempt === 0 && nickname && base.length >= 3 ? base : `${base}_${suffix}`;
    const taken = await User.count({ where: usernameTakenWhere(username) });
    if (taken) continue;
    const user = await User.create({
      username,
      is_guest: true,
      role: 'player',
      locale: locale || config.defaultLocale,
      avatar_color: randomAvatarColor(),
      last_login: new Date(),
    });
    return authResponse(user);
  }
  throw new AppError(409, 'errors.username_taken');
}

/** Оновлення профілю: мова (uk/en/de) та колір аватара. */
async function updateProfile(user, { locale, avatar_color: avatarColor }) {
  if (locale !== undefined) user.locale = locale;
  if (avatarColor !== undefined) user.avatar_color = avatarColor;
  await user.save({ fields: ['locale', 'avatar_color'] });
  return user.toPublicJSON();
}

module.exports = { register, login, guest, updateProfile, randomAvatarColor };
