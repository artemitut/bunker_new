'use strict';

const { Model, DataTypes } = require('sequelize');
const { CHARACTER_ATTRIBUTES } = require('../utils/constants');
const { localizeJson } = require('./helpers');

/** Відповідність характеристики → колонки зовнішнього ключа. */
const ATTRIBUTE_FOREIGN_KEYS = Object.freeze({
  profession: 'profession_id',
  biology: 'biology_id',
  health: 'health_condition_id',
  hobby: 'hobby_id',
  skill: 'skill_id',
  trait: 'trait_id',
  phobia: 'phobia_id',
  personal_item: 'personal_item_id',
});

module.exports = (sequelize) => {
  class PlayerCharacter extends Model {
    static associate(models) {
      PlayerCharacter.belongsTo(models.Player, { foreignKey: 'player_id', as: 'player' });
      PlayerCharacter.belongsTo(models.Profession, { foreignKey: 'profession_id', as: 'profession' });
      PlayerCharacter.belongsTo(models.Biology, { foreignKey: 'biology_id', as: 'biology' });
      PlayerCharacter.belongsTo(models.HealthCondition, { foreignKey: 'health_condition_id', as: 'health' });
      PlayerCharacter.belongsTo(models.Hobby, { foreignKey: 'hobby_id', as: 'hobby' });
      PlayerCharacter.belongsTo(models.Skill, { foreignKey: 'skill_id', as: 'skill' });
      PlayerCharacter.belongsTo(models.Trait, { foreignKey: 'trait_id', as: 'trait' });
      PlayerCharacter.belongsTo(models.Phobia, { foreignKey: 'phobia_id', as: 'phobia' });
      PlayerCharacter.belongsTo(models.PersonalItem, { foreignKey: 'personal_item_id', as: 'personalItem' });
    }

    /**
     * Повертає характеристики однією мовою.
     * @param {string} locale
     * @param {string[]|null} onlyAttributes якщо задано — лише ці (наприклад, розкриті) характеристики
     */
    toLocalizedJSON(locale, onlyAttributes = null) {
      const allowed = onlyAttributes || CHARACTER_ATTRIBUTES;
      const snapshot = this.snapshot || {};
      const result = {};
      for (const attribute of CHARACTER_ATTRIBUTES) {
        if (allowed.includes(attribute) && snapshot[attribute]) {
          result[attribute] = localizeJson(snapshot[attribute], locale);
        }
      }
      if (result.biology && this.age !== null) result.biology.age = this.age;
      return result;
    }
  }

  const foreignKeyColumns = {};
  for (const column of Object.values(ATTRIBUTE_FOREIGN_KEYS)) {
    foreignKeyColumns[column] = { type: DataTypes.INTEGER, allowNull: true };
  }

  PlayerCharacter.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      player_id: { type: DataTypes.INTEGER, allowNull: false, unique: true },
      ...foreignKeyColumns,
      age: { type: DataTypes.INTEGER, allowNull: true, validate: { min: 14, max: 100 } },
      snapshot: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: 'Copy of every assigned card in all three languages, keyed by attribute name',
      },
    },
    { sequelize, modelName: 'PlayerCharacter', tableName: 'player_characters' }
  );

  PlayerCharacter.ATTRIBUTE_FOREIGN_KEYS = ATTRIBUTE_FOREIGN_KEYS;
  return PlayerCharacter;
};
