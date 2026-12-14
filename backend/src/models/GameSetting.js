'use strict';

const { Model, DataTypes } = require('sequelize');
const { localizedAttributes, pickLocalized } = require('./helpers');
const { SETTING_CATEGORIES, SETTING_VALUE_TYPES, LOCALES } = require('../utils/constants');

module.exports = (sequelize) => {
  class GameSetting extends Model {
    /**
     * Перевіряє значення відповідно до value_type і constraints.
     * Кидає помилку з описом, якщо значення некоректне.
     */
    static validateValue(valueType, constraints, value) {
      const c = constraints || {};
      switch (valueType) {
        case 'integer':
          if (!Number.isInteger(value)) throw new Error('Value must be an integer');
          if (c.min !== undefined && value < c.min) throw new Error(`Value must be >= ${c.min}`);
          if (c.max !== undefined && value > c.max) throw new Error(`Value must be <= ${c.max}`);
          return;
        case 'boolean':
          if (typeof value !== 'boolean') throw new Error('Value must be a boolean');
          return;
        case 'string':
          if (typeof value !== 'string') throw new Error('Value must be a string');
          if (c.maxLength !== undefined && value.length > c.maxLength) {
            throw new Error(`Value must be at most ${c.maxLength} characters`);
          }
          return;
        case 'enum':
          if (!Array.isArray(c.options) || !c.options.includes(value)) {
            throw new Error(`Value must be one of: ${(c.options || []).join(', ')}`);
          }
          return;
        case 'array': {
          if (!Array.isArray(value)) throw new Error('Value must be an array');
          if (Array.isArray(c.items) && value.some((item) => !c.items.includes(item))) {
            throw new Error(`Array items must be from: ${c.items.join(', ')}`);
          }
          if (c.unique && new Set(value).size !== value.length) throw new Error('Array items must be unique');
          if (c.minItems !== undefined && value.length < c.minItems) {
            throw new Error(`Array must contain at least ${c.minItems} items`);
          }
          return;
        }
        default:
          throw new Error(`Unknown value_type "${valueType}"`);
      }
    }

    /** Усі налаштування як простий об'єкт { key: value }. */
    static async getAllAsMap(options = {}) {
      const rows = await GameSetting.findAll({ attributes: ['key', 'value'], ...options });
      return rows.reduce((acc, row) => {
        acc[row.key] = row.value;
        return acc;
      }, {});
    }

    toLocalizedJSON(locale) {
      return {
        key: this.key,
        value: this.value,
        value_type: this.value_type,
        category: this.category,
        constraints: this.constraints,
        is_editable: this.is_editable,
        description: pickLocalized(this, 'description', locale),
      };
    }

    toAdminJSON() {
      const json = {
        id: this.id,
        key: this.key,
        value: this.value,
        value_type: this.value_type,
        category: this.category,
        constraints: this.constraints,
        is_editable: this.is_editable,
      };
      for (const locale of LOCALES) json[`description_${locale}`] = this[`description_${locale}`];
      return json;
    }
  }

  GameSetting.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      key: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
        validate: { is: /^[a-z0-9_]{2,64}$/ },
      },
      value: { type: DataTypes.JSONB, allowNull: false },
      value_type: {
        type: DataTypes.STRING(16),
        allowNull: false,
        validate: { isIn: [SETTING_VALUE_TYPES] },
      },
      constraints: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      category: {
        type: DataTypes.STRING(16),
        allowNull: false,
        validate: { isIn: [SETTING_CATEGORIES] },
      },
      ...localizedAttributes('description', { type: DataTypes.TEXT }),
      is_editable: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      sequelize,
      modelName: 'GameSetting',
      tableName: 'game_settings',
      validate: {
        valueMatchesType() {
          GameSetting.validateValue(this.value_type, this.constraints, this.value);
        },
      },
    }
  );

  return GameSetting;
};
