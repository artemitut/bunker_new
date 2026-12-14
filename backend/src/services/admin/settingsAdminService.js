'use strict';

const models = require('../../models');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const { LOCALES, SETTING_CATEGORIES } = require('../../utils/constants');
const { invalidateSettingsCache } = require('../settingsService');
const { isPlainObject } = require('./payload');

const { sequelize, GameSetting } = models;

const DESCRIPTION_MAX_LENGTH = 1000;

function categoryOrder(category) {
  const index = SETTING_CATEGORIES.indexOf(category);
  return index === -1 ? SETTING_CATEGORIES.length : index;
}

/** GET /admin/settings — усі ключі з описами трьома мовами, згруповані за порядком категорій. */
async function list() {
  const rows = await GameSetting.findAll({ order: [['id', 'ASC']] });
  const items = rows
    .map((row) => row.toAdminJSON())
    .sort((a, b) => categoryOrder(a.category) - categoryOrder(b.category) || a.id - b.id);
  return { items, categories: [...SETTING_CATEGORIES] };
}

/**
 * Приймає або масив `[{ key, value?, description_uk?, … }]`, або об'єкт `{ key: value }`,
 * або `{ settings: <одне з двох> }`.
 */
function normalizeChanges(body) {
  const source = isPlainObject(body) && body.settings !== undefined ? body.settings : body;
  if (Array.isArray(source)) return source;
  if (isPlainObject(source)) return Object.entries(source).map(([key, value]) => ({ key, value }));
  throw new AppError(422, 'errors.validation', [{ field: 'settings', code: 'admin.validation.invalid', params: { field: { key: 'admin.fields.value' } } }]);
}

/**
 * PUT /admin/settings — атомарно змінює значення та/або описи кількох налаштувань.
 * Значення перевіряється за value_type і constraints; зміни діють у нових іграх
 * (активні ігри мають «заморожені» налаштування у game_state.settings).
 */
async function update(body, admin) {
  const changes = normalizeChanges(body);
  if (changes.length === 0) {
    throw new AppError(422, 'errors.validation', [{ field: 'settings', code: 'admin.validation.nothing_to_update', params: {} }]);
  }
  if (changes.length > 200) throw new AppError(413, 'errors.payload_too_large');

  const changedKeys = [];
  await sequelize.transaction(async (transaction) => {
    const keys = changes.map((change) => (isPlainObject(change) ? change.key : null));
    const rows = await GameSetting.findAll({ where: { key: keys.filter((key) => typeof key === 'string') }, transaction, lock: transaction.LOCK.UPDATE });
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const errors = [];

    for (const change of changes) {
      if (!isPlainObject(change) || typeof change.key !== 'string') {
        errors.push({ field: 'key', code: 'admin.validation.invalid', params: { field: { key: 'admin.fields.key' } } });
        continue;
      }
      const row = byKey.get(change.key);
      if (!row) {
        errors.push({ field: change.key, code: 'admin.validation.unknown_setting', params: { key: change.key } });
        continue;
      }

      let dirty = false;
      if (Object.prototype.hasOwnProperty.call(change, 'value')) {
        const sameValue = JSON.stringify(change.value) === JSON.stringify(row.value);
        if (!sameValue) {
          if (!row.is_editable) {
            errors.push({ field: change.key, code: 'errors.setting_not_editable', params: { key: change.key } });
            continue;
          }
          try {
            GameSetting.validateValue(row.value_type, row.constraints, change.value);
          } catch (err) {
            errors.push({ field: change.key, code: 'errors.setting_invalid_value', params: { key: change.key, message: err.message } });
            continue;
          }
          row.value = change.value;
          dirty = true;
        }
      }

      for (const locale of LOCALES) {
        const name = `description_${locale}`;
        if (!Object.prototype.hasOwnProperty.call(change, name)) continue;
        const text = typeof change[name] === 'string' ? change[name].trim() : '';
        if (text === '') {
          errors.push({
            field: `${change.key}.${name}`,
            code: 'admin.form.field_required_lang',
            params: { field: { key: `admin.settings.${name}` }, language: locale.toUpperCase() },
          });
          continue;
        }
        if (text.length > DESCRIPTION_MAX_LENGTH) {
          errors.push({
            field: `${change.key}.${name}`,
            code: 'admin.validation.max_length',
            params: { field: { key: `admin.settings.${name}` }, max: DESCRIPTION_MAX_LENGTH },
          });
          continue;
        }
        if (text !== row[name]) {
          row[name] = text;
          dirty = true;
        }
      }

      if (dirty) changedKeys.push(row);
    }

    if (errors.length) throw new AppError(422, 'errors.validation', errors);
    for (const row of changedKeys) await row.save({ transaction });
  });

  invalidateSettingsCache();
  if (changedKeys.length) {
    logger.info(`Admin ${admin.username}: updated settings [${changedKeys.map((row) => row.key).join(', ')}]`);
  }
  return { ...(await list()), updated: changedKeys.map((row) => row.key) };
}

module.exports = { list, update };
