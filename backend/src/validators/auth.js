'use strict';

const { body } = require('express-validator');
const { LOCALES } = require('../utils/constants');

const USERNAME = /^[\p{L}\p{N}_.-]{3,32}$/u;
const COLOR = /^#[0-9a-fA-F]{6}$/;

const locale = () => body('locale').optional().isIn(LOCALES).withMessage('validation.locale');
const avatarColor = () => body('avatar_color').optional().matches(COLOR).withMessage('validation.color');

const register = [
  body('username').isString().trim().matches(USERNAME).withMessage('validation.username'),
  body('password').isString().isLength({ min: 6, max: 72 }).withMessage('validation.password'),
  body('email')
    .optional({ values: 'falsy' })
    .isString()
    .trim()
    .isEmail()
    .isLength({ max: 255 })
    .withMessage('validation.email'),
  locale(),
  avatarColor(),
];

const login = [
  body('login').isString().trim().isLength({ min: 3, max: 255 }).withMessage('validation.login'),
  body('password').isString().isLength({ min: 1, max: 72 }).withMessage('validation.password'),
];

const guest = [
  body('nickname')
    .optional({ values: 'falsy' })
    .isString()
    .trim()
    .isLength({ min: 1, max: 24 })
    .withMessage('validation.nickname'),
  locale(),
];

const updateMe = [locale(), avatarColor()];

module.exports = { register, login, guest, updateMe };
