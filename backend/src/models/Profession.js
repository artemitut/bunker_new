'use strict';

const { Model, DataTypes } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods } = require('./helpers');
const { PROFESSION_CATEGORIES } = require('../utils/constants');

module.exports = (sequelize) => {
  class Profession extends Model {
    static associate(models) {
      Profession.hasMany(models.PlayerCharacter, { foreignKey: 'profession_id', as: 'characters' });
    }
  }

  Profession.init(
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
        defaultValue: 'service',
        validate: { isIn: [PROFESSION_CATEGORIES] },
      },
    },
    { sequelize, modelName: 'Profession', tableName: 'professions' }
  );

  applyDictionaryMethods(Profession, { plainFields: ['usefulness_score', 'category'] });
  return Profession;
};
