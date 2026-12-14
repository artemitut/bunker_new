'use strict';

const { body, param, query } = require('express-validator');
const { USER_ROLES, LOBBY_STATUSES, RARITIES } = require('../utils/constants');

const id = () => param('id').isInt({ min: 1 }).withMessage('admin.validation.id').toInt();

const pagination = () => [
  query('page').optional().isInt({ min: 1, max: 100000 }).withMessage('admin.validation.page'),
  query('limit').optional().isInt({ min: 1, max: 500 }).withMessage('admin.validation.limit'),
  query('order').optional().isIn(['asc', 'desc', 'ASC', 'DESC']).withMessage('admin.validation.order'),
  query('search').optional().isString().isLength({ max: 100 }).withMessage('admin.validation.search'),
];

/** Списки довідників: інші фільтри (категорії, типи) перевіряє сервіс за схемою довідника. */
const dictionaryList = [
  ...pagination(),
  query('is_active').optional().isIn(['true', 'false', '']).withMessage('admin.validation.filter'),
  query('rarity')
    .optional()
    .custom((value) => value === '' || String(value).split(',').every((r) => RARITIES.includes(r)))
    .withMessage('admin.validation.filter'),
  query('sort').optional().isString().matches(/^[a-z_]{1,64}$/).withMessage('admin.validation.filter'),
];

const byId = [id()];

const lobbyList = [
  ...pagination(),
  query('status').optional().isIn(['', 'active', 'all', ...LOBBY_STATUSES]).withMessage('admin.validation.filter'),
];

const userList = [
  ...pagination(),
  query('role').optional().isIn(['', ...USER_ROLES]).withMessage('admin.validation.filter'),
  query('status').optional().isIn(['', 'active', 'blocked']).withMessage('admin.validation.filter'),
  query('guests').optional().isIn(['', 'include', 'exclude', 'only']).withMessage('admin.validation.filter'),
  query('sort').optional().isIn(['id', 'username', 'email', 'role', 'is_active', 'last_login', 'created_at']).withMessage('admin.validation.filter'),
];

const userUpdate = [
  id(),
  body('role').optional().isIn(USER_ROLES).withMessage('admin.validation.role'),
  body('is_active').optional().isBoolean({ strict: true }).withMessage('admin.validation.is_active'),
  body().custom((value) => value && (value.role !== undefined || value.is_active !== undefined)).withMessage('admin.validation.nothing_to_update'),
];

module.exports = { dictionaryList, byId, lobbyList, userList, userUpdate };
