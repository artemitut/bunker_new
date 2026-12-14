'use strict';

const { Model, DataTypes } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods, jsonObjectValidator } = require('./helpers');
const { GAME_EVENT_TYPES, EVENT_EFFECT_TYPES } = require('../utils/constants');

module.exports = (sequelize) => {
  class GameEvent extends Model {
    static associate(models) {
      GameEvent.hasMany(models.GameRound, { foreignKey: 'event_id', as: 'rounds' });
    }
  }

  GameEvent.init(
    {
      ...dictionaryAttributes(),
      event_type: {
        type: DataTypes.STRING(24),
        allowNull: false,
        defaultValue: 'between_rounds',
        validate: { isIn: [GAME_EVENT_TYPES] },
      },
      effect_type: {
        type: DataTypes.STRING(48),
        allowNull: false,
        validate: { isIn: [EVENT_EFFECT_TYPES] },
      },
      effect_data: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        validate: { isLocalizedObject: jsonObjectValidator('effect_data') },
      },
    },
    { sequelize, modelName: 'GameEvent', tableName: 'game_events' }
  );

  applyDictionaryMethods(GameEvent, { plainFields: ['event_type', 'effect_type', 'effect_data'] });
  return GameEvent;
};
