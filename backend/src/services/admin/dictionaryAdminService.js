'use strict';

const { Op, ValidationError, ForeignKeyConstraintError } = require('sequelize');
const models = require('../../models');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const { LOCALES } = require('../../utils/constants');
const { getSchema, LOCALIZED_TYPES } = require('./dictionarySchemas');
const { sanitizeDictionaryPayload, issue } = require('./payload');

const { sequelize, Skill } = models;

const MAX_LIMIT = 500;
const DEFAULT_LIMIT = 25;

function requireSchema(key) {
  const schema = getSchema(key);
  if (!schema) throw new AppError(404, 'errors.not_found', { dictionary: key });
  return schema;
}

/** Колонки, за якими дозволено сортування (усе, що показується в таблиці, плюс службові). */
function sortableColumns(schema) {
  const columns = new Set(['id', 'created_at', 'updated_at']);
  for (const field of schema.fields) {
    if (!field.list) continue;
    if (LOCALIZED_TYPES.has(field.type)) LOCALES.forEach((locale) => columns.add(`${field.name}_${locale}`));
    else columns.add(field.name);
  }
  return columns;
}

/** Мови, для яких у записі бракує перекладу хоча б одного текстового поля. */
function missingTranslations(schema, row) {
  const missing = new Set();
  for (const field of schema.fields) {
    if (!LOCALIZED_TYPES.has(field.type)) continue;
    const filled = LOCALES.filter((locale) => String(row[`${field.name}_${locale}`] || '').trim() !== '');
    // Необов'язкове поле (опис) може бути порожнім усіма мовами, але не частково
    if (!field.required && filled.length === 0) continue;
    LOCALES.forEach((locale) => {
      if (!filled.includes(locale)) missing.add(locale);
    });
  }
  return LOCALES.filter((locale) => missing.has(locale));
}

function serialize(schema, instance) {
  const { createdAt, updatedAt, ...row } = instance.get({ plain: true });
  return { ...row, created_at: createdAt, updated_at: updatedAt, missing_translations: missingTranslations(schema, row) };
}

function toValidationError(errors) {
  return new AppError(422, 'errors.validation', errors);
}

/** Перетворює помилку валідації Sequelize на формат адмін-API з ключами i18n. */
function mapModelError(err) {
  if (err instanceof ValidationError && !(err.name === 'SequelizeUniqueConstraintError')) {
    const details = err.errors.map((e) => {
      const field = e.path || 'record';
      if (/age_min must not exceed age_max/.test(e.message)) return issue('age_max', 'admin.validation.age_range');
      return issue(field, 'admin.validation.invalid', { message: e.message });
    });
    return toValidationError(details);
  }
  if (err instanceof ForeignKeyConstraintError) return new AppError(409, 'errors.entry_in_use');
  return err;
}

async function assertSkillCodesExist(values, transaction) {
  if (!Array.isArray(values.required_skills) || values.required_skills.length === 0) return;
  const found = await Skill.findAll({ where: { code: values.required_skills }, attributes: ['code'], transaction });
  const known = new Set(found.map((skill) => skill.code));
  const unknown = values.required_skills.filter((code) => !known.has(code));
  if (unknown.length) throw toValidationError([issue('required_skills', 'admin.validation.unknown_codes', { codes: unknown })]);
}

function assertAgeRange(values, current = {}) {
  const min = values.age_min !== undefined ? values.age_min : current.age_min;
  const max = values.age_max !== undefined ? values.age_max : current.age_max;
  if (min !== undefined && max !== undefined && min > max) {
    throw toValidationError([issue('age_max', 'admin.validation.age_range')]);
  }
}

/**
 * GET /admin/:dictionary — пошук, фільтри, сортування, пагінація.
 * Параметри: search, is_active (true|false), rarity, будь-яке поле з filter: true, page, limit, sort, order.
 */
async function list(key, query = {}) {
  const schema = requireSchema(key);
  const where = {};
  const and = [];

  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
  if (search) {
    const pattern = `%${search.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    const or = [{ code: { [Op.iLike]: pattern } }];
    for (const locale of LOCALES) {
      or.push({ [`name_${locale}`]: { [Op.iLike]: pattern } });
      or.push({ [`description_${locale}`]: { [Op.iLike]: pattern } });
    }
    if (/^\d+$/.test(search)) or.push({ id: Number(search) });
    and.push({ [Op.or]: or });
  }

  if (query.is_active === 'true' || query.is_active === true) where.is_active = true;
  else if (query.is_active === 'false' || query.is_active === false) where.is_active = false;

  for (const field of schema.fields) {
    if (!field.filter) continue;
    const raw = query[field.name];
    if (raw === undefined || raw === '') continue;
    const requested = String(raw).split(',').filter((value) => field.options.includes(value));
    if (requested.length) where[field.name] = requested;
  }
  if (and.length) where[Op.and] = and;

  const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);
  const sortable = sortableColumns(schema);
  const requestedSort = sortable.has(query.sort) ? query.sort : 'id';
  const sort = { created_at: 'createdAt', updated_at: 'updatedAt' }[requestedSort] || requestedSort;
  const order = String(query.order).toLowerCase() === 'desc' ? 'DESC' : 'ASC';

  const { rows, count } = await schema.model.findAndCountAll({
    where,
    order: [[sort, order], ['id', 'ASC']],
    limit,
    offset: (page - 1) * limit,
  });

  const [activeCount, totalCount] = await Promise.all([
    schema.model.count({ where: { is_active: true } }),
    schema.model.count(),
  ]);

  return {
    items: rows.map((row) => serialize(schema, row)),
    total: count,
    page,
    limit,
    pages: Math.max(1, Math.ceil(count / limit)),
    counts: { all: totalCount, active: activeCount, inactive: totalCount - activeCount },
  };
}

async function findOrFail(schema, id, options = {}) {
  const instance = await schema.model.findByPk(id, options);
  if (!instance) throw new AppError(404, 'errors.not_found');
  return instance;
}

async function get(key, id) {
  const schema = requireSchema(key);
  return serialize(schema, await findOrFail(schema, id));
}

async function create(key, body, admin) {
  const schema = requireSchema(key);
  const { values, errors } = sanitizeDictionaryPayload(schema, body, { partial: false });
  if (errors.length) throw toValidationError(errors);
  assertAgeRange(values);

  try {
    const created = await sequelize.transaction(async (transaction) => {
      await assertSkillCodesExist(values, transaction);
      return schema.model.create(values, { transaction });
    });
    logger.info(`Admin ${admin.username}: created ${key} #${created.id} (${created.code})`);
    return serialize(schema, created);
  } catch (err) {
    throw mapModelError(err);
  }
}

/** PUT (partial = false) — повне редагування з формою; PATCH (partial = true) — окремі поля (вмикання, вага тощо). */
async function update(key, id, body, admin, { partial = false } = {}) {
  const schema = requireSchema(key);
  const { values, errors } = sanitizeDictionaryPayload(schema, body, { partial });
  if (errors.length) throw toValidationError(errors);
  if (Object.keys(values).length === 0) throw toValidationError([issue('record', 'admin.validation.nothing_to_update')]);

  try {
    const updated = await sequelize.transaction(async (transaction) => {
      const instance = await findOrFail(schema, id, { transaction, lock: transaction.LOCK.UPDATE });
      assertAgeRange(values, instance.get({ plain: true }));
      await assertSkillCodesExist(values, transaction);
      instance.set(values);
      await instance.save({ transaction });
      return instance;
    });
    logger.info(`Admin ${admin.username}: updated ${key} #${id} [${Object.keys(values).join(', ')}]`);
    return serialize(schema, updated);
  } catch (err) {
    throw mapModelError(err);
  }
}

/**
 * Видалення запису. Активні ігри не ламаються: персонажі й картки гравців зберігають знімки
 * (player_characters.snapshot, player_action_cards.card_snapshot, lobbies.game_state),
 * а зовнішні ключі мають ON DELETE SET NULL.
 */
async function remove(key, id, admin) {
  const schema = requireSchema(key);
  try {
    const removed = await sequelize.transaction(async (transaction) => {
      const instance = await findOrFail(schema, id, { transaction, lock: transaction.LOCK.UPDATE });
      const snapshot = { id: instance.id, code: instance.code };
      await instance.destroy({ transaction });
      return snapshot;
    });
    logger.info(`Admin ${admin.username}: deleted ${key} #${removed.id} (${removed.code})`);
    return { deleted: true, ...removed };
  } catch (err) {
    throw mapModelError(err);
  }
}

module.exports = { list, get, create, update, remove, missingTranslations };
