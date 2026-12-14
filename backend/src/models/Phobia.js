'use strict';

const { Model, DataTypes } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods, localizedAttributes } = require('./helpers');
const { PHOBIA_SEVERITIES } = require('../utils/constants');

module.exports = (sequelize) => {
  class Phobia extends Model {
    static associate(models) {
      Phobia.hasMany(models.PlayerCharacter, { foreignKey: 'phobia_id', as: 'characters' });
    }
  }

  Phobia.init(
    {
      ...dictionaryAttributes(),
      ...localizedAttributes('trigger', { type: DataTypes.STRING(255), maxLength: 255 }),
      severity: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'moderate',
        validate: { isIn: [PHOBIA_SEVERITIES] },
      },
    },
    { sequelize, modelName: 'Phobia', tableName: 'phobias' }
  );

  applyDictionaryMethods(Phobia, { localizedBases: ['trigger'], plainFields: ['severity'] });
  return Phobia;
};
