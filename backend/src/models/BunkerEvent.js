'use strict';

const { Model, DataTypes } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods, jsonObjectValidator } = require('./helpers');
const { BUNKER_EVENT_TRIGGERS, EVENT_EFFECT_TYPES } = require('../utils/constants');

module.exports = (sequelize) => {
  class BunkerEvent extends Model {
    static associate(models) {
      BunkerEvent.hasMany(models.Lobby, { foreignKey: 'bunker_event_id', as: 'lobbies' });
    }
  }

  BunkerEvent.init(
    {
      ...dictionaryAttributes(),
      trigger: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'round_start',
        validate: { isIn: [BUNKER_EVENT_TRIGGERS] },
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
    { sequelize, modelName: 'BunkerEvent', tableName: 'bunker_events' }
  );

  applyDictionaryMethods(BunkerEvent, { plainFields: ['trigger', 'effect_type', 'effect_data'] });
  return BunkerEvent;
};
