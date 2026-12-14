'use strict';

const { Model, DataTypes } = require('sequelize');
const { PLAYER_STATUSES, CHARACTER_ATTRIBUTES } = require('../utils/constants');

module.exports = (sequelize) => {
  class Player extends Model {
    static associate(models) {
      Player.belongsTo(models.Lobby, { foreignKey: 'lobby_id', as: 'lobby' });
      Player.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' });
      Player.hasOne(models.PlayerCharacter, { foreignKey: 'player_id', as: 'character' });
      Player.hasMany(models.PlayerActionCard, { foreignKey: 'player_id', as: 'actionCards' });
      Player.hasMany(models.Vote, { foreignKey: 'voter_id', as: 'votesCast' });
      Player.hasMany(models.Vote, { foreignKey: 'target_id', as: 'votesReceived' });
      Player.hasMany(models.ChatMessage, { foreignKey: 'player_id', as: 'messages' });
    }

    isActive() {
      return this.status === 'active';
    }

    /** Гравець, що вибув, або спостерігач. */
    isSpectating() {
      return this.status === 'eliminated' || this.status === 'spectator';
    }

    hasRevealed(attribute) {
      return Array.isArray(this.revealed_attributes) && this.revealed_attributes.includes(attribute);
    }
  }

  Player.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      lobby_id: { type: DataTypes.INTEGER, allowNull: false },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      nickname: {
        type: DataTypes.STRING(32),
        allowNull: false,
        validate: { len: [1, 32] },
      },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'active',
        validate: { isIn: [PLAYER_STATUSES] },
      },
      is_host: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      is_ready: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      seat_number: { type: DataTypes.INTEGER, allowNull: true, validate: { min: 1, max: 16 } },
      socket_id: { type: DataTypes.STRING(64), allowNull: true },
      disconnected_at: { type: DataTypes.DATE, allowNull: true },
      eliminated_in_round: { type: DataTypes.INTEGER, allowNull: true },
      revealed_attributes: {
        type: DataTypes.ARRAY(DataTypes.STRING(32)),
        allowNull: false,
        defaultValue: [],
        validate: {
          knownAttributes(value) {
            if (!Array.isArray(value) || value.some((attr) => !CHARACTER_ATTRIBUTES.includes(attr))) {
              throw new Error(`revealed_attributes may only contain: ${CHARACTER_ATTRIBUTES.join(', ')}`);
            }
          },
        },
      },
    },
    {
      sequelize,
      modelName: 'Player',
      tableName: 'players',
      indexes: [
        { unique: true, fields: ['lobby_id', 'user_id'] },
        { unique: true, fields: ['lobby_id', 'seat_number'] },
        { fields: ['user_id'] },
      ],
    }
  );

  return Player;
};
