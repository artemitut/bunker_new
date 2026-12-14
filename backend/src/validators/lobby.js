'use strict';

const { body, param } = require('express-validator');

const lobbyId = () => param('id').isInt({ min: 1 }).withMessage('validation.lobby_id').toInt();

const nickname = () =>
  body('nickname')
    .optional({ values: 'falsy' })
    .isString()
    .trim()
    .isLength({ min: 1, max: 32 })
    .withMessage('validation.nickname');

const create = [
  body('name').isString().trim().isLength({ min: 1, max: 64 }).withMessage('validation.lobby_name'),
  body('max_players').optional().isInt({ min: 4, max: 16 }).withMessage('validation.max_players').toInt(),
  body('has_host').optional().isBoolean({ strict: true }).withMessage('validation.has_host'),
  nickname(),
];

const byCode = [
  param('code')
    .isString()
    .trim()
    .toUpperCase()
    .matches(/^[A-Z0-9]{6}$/)
    .withMessage('validation.lobby_code'),
];

const byId = [lobbyId()];
const join = [lobbyId(), nickname()];
const ready = [lobbyId(), body('ready').optional().isBoolean({ strict: true }).withMessage('validation.ready')];

module.exports = { create, byCode, byId, join, ready };
