'use strict';

const { DataTypes } = require('sequelize');
const { LOCALES, DEFAULT_LOCALE, RARITIES } = require('../utils/constants');

const LOCALIZED_KEY = /^(.+)_(uk|en|de)$/;

/**
 * Створює три колонки `<base>_uk`, `<base>_en`, `<base>_de`.
 */
function localizedAttributes(base, { type = DataTypes.STRING(150), allowNull = false, defaultValue, maxLength } = {}) {
  const attrs = {};
  for (const locale of LOCALES) {
    const attr = { type, allowNull };
    if (defaultValue !== undefined) attr.defaultValue = defaultValue;
    const validate = {};
    if (!allowNull && defaultValue === undefined) validate.notEmpty = true;
    if (maxLength) validate.len = [0, maxLength];
    if (Object.keys(validate).length) attr.validate = validate;
    attrs[`${base}_${locale}`] = attr;
  }
  return attrs;
}

/**
 * Рекурсивно перевіряє, що кожне текстове поле з суфіксом мови (`*_uk|_en|_de`)
 * у JSONB має всі три варіанти і що вони є непорожніми рядками.
 */
function assertLocalizedJson(value, path = '') {
  if (value === null || value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertLocalizedJson(item, `${path}[${index}]`));
    return;
  }
  if (typeof value !== 'object') return;

  const bases = new Set();
  for (const key of Object.keys(value)) {
    const match = LOCALIZED_KEY.exec(key);
    if (match) bases.add(match[1]);
    assertLocalizedJson(value[key], path ? `${path}.${key}` : key);
  }
  for (const base of bases) {
    for (const locale of LOCALES) {
      const key = `${base}_${locale}`;
      const text = value[key];
      if (typeof text !== 'string' || text.trim() === '') {
        throw new Error(`Localized field "${path ? `${path}.` : ''}${key}" must be a non-empty string`);
      }
    }
  }
}

function jsonObjectValidator(fieldName) {
  return function validateJsonObject(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`${fieldName} must be a JSON object`);
    }
    assertLocalizedJson(value, fieldName);
  };
}

/**
 * Спільні поля всіх довідників (розділ 4.2 специфікації).
 */
function dictionaryAttributes() {
  return {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: {
      type: DataTypes.STRING(64),
      allowNull: false,
      unique: true,
      validate: { is: /^[a-z0-9_]{2,64}$/ },
      comment: 'Stable machine key (used by the idempotent seeder and for references)',
    },
    ...localizedAttributes('name', { type: DataTypes.STRING(150), maxLength: 150 }),
    ...localizedAttributes('description', { type: DataTypes.TEXT, defaultValue: '' }),
    rarity: {
      type: DataTypes.STRING(16),
      allowNull: false,
      defaultValue: 'common',
      validate: { isIn: [RARITIES] },
    },
    weight: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 10,
      validate: { min: 0, max: 1000 },
      comment: 'Weight for weighted random selection; 0 = never selected',
    },
    is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    extra_data: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
      validate: { isLocalizedObject: jsonObjectValidator('extra_data') },
    },
  };
}

/**
 * Повертає текст поля потрібною мовою з відкатом на мову за замовчуванням.
 */
function pickLocalized(source, base, locale = DEFAULT_LOCALE) {
  if (!source) return '';
  const lang = LOCALES.includes(locale) ? locale : DEFAULT_LOCALE;
  return source[`${base}_${lang}`] || source[`${base}_${DEFAULT_LOCALE}`] || '';
}

/**
 * Рекурсивно перетворює `{ foo_uk, foo_en, foo_de }` на `{ foo }` обраною мовою.
 */
function localizeJson(value, locale = DEFAULT_LOCALE) {
  if (Array.isArray(value)) return value.map((item) => localizeJson(item, locale));
  if (value === null || typeof value !== 'object') return value;
  const result = {};
  const handled = new Set();
  for (const key of Object.keys(value)) {
    const match = LOCALIZED_KEY.exec(key);
    if (match) {
      const base = match[1];
      if (!handled.has(base)) {
        handled.add(base);
        result[base] = pickLocalized(value, base, locale);
      }
    } else {
      result[key] = localizeJson(value[key], locale);
    }
  }
  return result;
}

/**
 * Додає до моделі-довідника методи локалізації та знімка.
 * @param {typeof import('sequelize').Model} Model
 * @param {string[]} localizedBases локалізовані поля, окрім name/description
 * @param {string[]} plainFields додаткові нелокалізовані поля, що входять у знімок
 */
function applyDictionaryMethods(Model, { localizedBases = [], plainFields = [] } = {}) {
  const bases = ['name', 'description', ...localizedBases];

  Model.LOCALIZED_FIELDS = Object.freeze(bases);
  Model.SNAPSHOT_FIELDS = Object.freeze(plainFields);

  Model.prototype.getLocalized = function getLocalized(base, locale) {
    return pickLocalized(this, base, locale);
  };

  /** Знімок з усіма трьома мовами — зберігається у player_characters / player_action_cards. */
  Model.prototype.toSnapshot = function toSnapshot() {
    const snapshot = { id: this.id, code: this.code, rarity: this.rarity };
    for (const base of bases) {
      for (const locale of LOCALES) snapshot[`${base}_${locale}`] = this[`${base}_${locale}`];
    }
    for (const field of plainFields) snapshot[field] = this[field];
    snapshot.extra_data = this.extra_data || {};
    return snapshot;
  };

  /** Представлення однією мовою для клієнта. */
  Model.prototype.toLocalizedJSON = function toLocalizedJSON(locale) {
    const result = { id: this.id, code: this.code, rarity: this.rarity };
    for (const base of bases) result[base] = pickLocalized(this, base, locale);
    for (const field of plainFields) result[field] = localizeJson(this[field], locale);
    result.extra_data = localizeJson(this.extra_data || {}, locale);
    return result;
  };
}

module.exports = {
  localizedAttributes,
  dictionaryAttributes,
  applyDictionaryMethods,
  assertLocalizedJson,
  jsonObjectValidator,
  pickLocalized,
  localizeJson,
};
