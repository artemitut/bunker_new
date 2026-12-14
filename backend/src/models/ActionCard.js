'use strict';

const { Model, DataTypes } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods, jsonObjectValidator } = require('./helpers');
const { ACTION_CARD_EFFECT_TYPES, ACTION_CARD_TIMINGS } = require('../utils/constants');

module.exports = (sequelize) => {
  class ActionCard extends Model {
    static associate(models) {
      ActionCard.hasMany(models.PlayerActionCard, { foreignKey: 'action_card_id', as: 'playerCards' });
    }

    /** Чи можна застосувати картку в зазначеній фазі гри. */
    isUsableInPhase(phase) {
      switch (this.timing) {
        case 'anytime':
          return ['discussion', 'reveal', 'voting', 'result', 'event'].includes(phase);
        case 'before_vote':
          return ['discussion', 'reveal'].includes(phase);
        case 'during_vote':
          return phase === 'voting';
        case 'after_vote':
          return phase === 'result';
        default:
          return false;
      }
    }
  }

  ActionCard.init(
    {
      ...dictionaryAttributes(),
      effect_type: {
        type: DataTypes.STRING(48),
        allowNull: false,
        validate: { isIn: [ACTION_CARD_EFFECT_TYPES] },
      },
      effect_data: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        validate: { isLocalizedObject: jsonObjectValidator('effect_data') },
      },
      timing: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'anytime',
        validate: { isIn: [ACTION_CARD_TIMINGS] },
      },
      icon: { type: DataTypes.STRING(16), allowNull: false, defaultValue: '🃏' },
    },
    { sequelize, modelName: 'ActionCard', tableName: 'action_cards' }
  );

  applyDictionaryMethods(ActionCard, { plainFields: ['effect_type', 'effect_data', 'timing', 'icon'] });
  return ActionCard;
};
