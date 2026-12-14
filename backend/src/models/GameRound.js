'use strict';

const { Model, DataTypes } = require('sequelize');
const { GAME_PHASES } = require('../utils/constants');

module.exports = (sequelize) => {
  class GameRound extends Model {
    static associate(models) {
      GameRound.belongsTo(models.Lobby, { foreignKey: 'lobby_id', as: 'lobby' });
      GameRound.belongsTo(models.Player, { foreignKey: 'eliminated_player_id', as: 'eliminatedPlayer' });
      GameRound.belongsTo(models.GameEvent, { foreignKey: 'event_id', as: 'event' });
    }
  }

  GameRound.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      lobby_id: { type: DataTypes.INTEGER, allowNull: false },
      round_number: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
      phase: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'discussion',
        validate: { isIn: [GAME_PHASES] },
      },
      eliminated_player_id: { type: DataTypes.INTEGER, allowNull: true },
      event_id: { type: DataTypes.INTEGER, allowNull: true },
      event_snapshot: {
        type: DataTypes.JSONB,
        allowNull: true,
        comment: 'Copy of the triggered event (all languages) for history',
      },
      vote_results: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      started_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      ended_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      sequelize,
      modelName: 'GameRound',
      tableName: 'game_rounds',
      indexes: [{ unique: true, fields: ['lobby_id', 'round_number'] }],
    }
  );

  return GameRound;
};
