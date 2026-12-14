'use strict';

const { Model, DataTypes } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods } = require('./helpers');
const { TRAIT_TYPES } = require('../utils/constants');

module.exports = (sequelize) => {
  class Trait extends Model {
    static associate(models) {
      Trait.hasMany(models.PlayerCharacter, { foreignKey: 'trait_id', as: 'characters' });
    }
  }

  Trait.init(
    {
      ...dictionaryAttributes(),
      trait_type: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'neutral',
        validate: { isIn: [TRAIT_TYPES] },
      },
    },
    { sequelize, modelName: 'Trait', tableName: 'traits' }
  );

  applyDictionaryMethods(Trait, { plainFields: ['trait_type'] });
  return Trait;
};
