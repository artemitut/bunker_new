'use strict';

const { Model, DataTypes } = require('sequelize');
const { localizeJson } = require('./helpers');

module.exports = (sequelize) => {
  class PlayerActionCard extends Model {
    static associate(models) {
      PlayerActionCard.belongsTo(models.Player, { foreignKey: 'player_id', as: 'player' });
      PlayerActionCard.belongsTo(models.ActionCard, { foreignKey: 'action_card_id', as: 'actionCard' });
    }

    toLocalizedJSON(locale) {
      return {
        id: this.id,
        action_card_id: this.action_card_id,
        card: localizeJson(this.card_snapshot || {}, locale),
        is_used: this.is_used,
        used_in_round: this.used_in_round,
      };
    }
  }

  PlayerActionCard.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      player_id: { type: DataTypes.INTEGER, allowNull: false },
      action_card_id: { type: DataTypes.INTEGER, allowNull: true },
      card_snapshot: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: 'Copy of the action card in all three languages at deal time',
      },
      is_used: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      used_in_round: { type: DataTypes.INTEGER, allowNull: true },
      used_at: { type: DataTypes.DATE, allowNull: true },
      use_result: { type: DataTypes.JSONB, allowNull: true },
    },
    {
      sequelize,
      modelName: 'PlayerActionCard',
      tableName: 'player_action_cards',
      indexes: [{ fields: ['player_id'] }],
    }
  );

  return PlayerActionCard;
};
