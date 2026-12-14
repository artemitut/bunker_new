'use strict';

const { Model, DataTypes } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods } = require('./helpers');
const { HEALTH_SEVERITIES } = require('../utils/constants');

module.exports = (sequelize) => {
  class HealthCondition extends Model {
    static associate(models) {
      HealthCondition.hasMany(models.PlayerCharacter, { foreignKey: 'health_condition_id', as: 'characters' });
    }
  }

  HealthCondition.init(
    {
      ...dictionaryAttributes(),
      severity: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'mild',
        validate: { isIn: [HEALTH_SEVERITIES] },
      },
      is_contagious: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    { sequelize, modelName: 'HealthCondition', tableName: 'health_conditions' }
  );

  applyDictionaryMethods(HealthCondition, { plainFields: ['severity', 'is_contagious'] });
  return HealthCondition;
};
