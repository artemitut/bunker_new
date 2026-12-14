'use strict';

const { Model, DataTypes } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods } = require('./helpers');
const { SKILL_CATEGORIES } = require('../utils/constants');

module.exports = (sequelize) => {
  class Skill extends Model {
    static associate(models) {
      Skill.hasMany(models.PlayerCharacter, { foreignKey: 'skill_id', as: 'characters' });
    }
  }

  Skill.init(
    {
      ...dictionaryAttributes(),
      usefulness_score: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 5,
        validate: { min: 0, max: 10 },
      },
      category: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'survival',
        validate: { isIn: [SKILL_CATEGORIES] },
      },
    },
    { sequelize, modelName: 'Skill', tableName: 'skills' }
  );

  applyDictionaryMethods(Skill, { plainFields: ['usefulness_score', 'category'] });
  return Skill;
};
