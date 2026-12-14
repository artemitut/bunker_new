'use strict';

const crypto = require('crypto');
const { Model, DataTypes } = require('sequelize');
const { LOBBY_STATUSES, GAME_PHASES } = require('../utils/constants');

/** Без схожих символів (0/O, 1/I/L), щоб код було легко продиктувати. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;

module.exports = (sequelize) => {
  class Lobby extends Model {
    static associate(models) {
      Lobby.belongsTo(models.User, { foreignKey: 'host_id', as: 'host' });
      Lobby.belongsTo(models.Disaster, { foreignKey: 'disaster_id', as: 'disaster' });
      Lobby.belongsTo(models.BunkerEvent, { foreignKey: 'bunker_event_id', as: 'bunkerEvent' });
      Lobby.hasMany(models.Player, { foreignKey: 'lobby_id', as: 'players' });
      Lobby.hasMany(models.Vote, { foreignKey: 'lobby_id', as: 'votes' });
      Lobby.hasMany(models.GameRound, { foreignKey: 'lobby_id', as: 'rounds' });
      Lobby.hasMany(models.ChatMessage, { foreignKey: 'lobby_id', as: 'messages' });
    }

    static generateCode() {
      const bytes = crypto.randomBytes(CODE_LENGTH);
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i += 1) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
      return code;
    }

    /** Генерує код, якого ще немає в таблиці. */
    static async generateUniqueCode({ transaction, maxAttempts = 20 } = {}) {
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const code = Lobby.generateCode();
        const exists = await Lobby.count({ where: { code }, transaction });
        if (!exists) return code;
      }
      throw new Error('Could not generate a unique lobby code');
    }

    isJoinable() {
      return this.status === 'waiting';
    }

    isInProgress() {
      return this.status === 'playing' || this.status === 'voting';
    }
  }

  Lobby.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      code: {
        type: DataTypes.STRING(CODE_LENGTH),
        allowNull: false,
        unique: true,
        validate: { is: /^[A-Z0-9]{6}$/ },
        set(value) {
          this.setDataValue('code', String(value).toUpperCase());
        },
      },
      name: {
        type: DataTypes.STRING(64),
        allowNull: false,
        validate: { len: [1, 64] },
      },
      host_id: { type: DataTypes.INTEGER, allowNull: true },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'waiting',
        validate: { isIn: [LOBBY_STATUSES] },
      },
      phase: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'waiting',
        validate: { isIn: [GAME_PHASES] },
      },
      max_players: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 12,
        validate: { min: 4, max: 16 },
      },
      has_host: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      current_round: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, validate: { min: 0 } },
      total_rounds: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, validate: { min: 0 } },
      disaster_id: { type: DataTypes.INTEGER, allowNull: true },
      bunker_event_id: { type: DataTypes.INTEGER, allowNull: true },
      game_state: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      settings: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: 'Per-lobby overrides of game_settings values',
      },
      timer_ends_at: { type: DataTypes.DATE, allowNull: true },
      started_at: { type: DataTypes.DATE, allowNull: true },
      finished_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      sequelize,
      modelName: 'Lobby',
      tableName: 'lobbies',
      indexes: [{ fields: ['status'] }, { fields: ['timer_ends_at'] }],
    }
  );

  return Lobby;
};
