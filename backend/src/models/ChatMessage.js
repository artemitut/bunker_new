'use strict';

const { Model, DataTypes } = require('sequelize');
const { CHAT_MESSAGE_TYPES, CHAT_CHANNELS, CHAT_MAX_LENGTH } = require('../utils/constants');

module.exports = (sequelize) => {
  class ChatMessage extends Model {
    static associate(models) {
      ChatMessage.belongsTo(models.Lobby, { foreignKey: 'lobby_id', as: 'lobby' });
      ChatMessage.belongsTo(models.Player, { foreignKey: 'player_id', as: 'player' });
    }
  }

  ChatMessage.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      lobby_id: { type: DataTypes.INTEGER, allowNull: false },
      player_id: { type: DataTypes.INTEGER, allowNull: true },
      type: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'chat',
        validate: { isIn: [CHAT_MESSAGE_TYPES] },
      },
      channel: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'main',
        validate: { isIn: [CHAT_CHANNELS] },
      },
      content: {
        type: DataTypes.TEXT,
        allowNull: false,
        defaultValue: '',
        comment: 'Player text for chat; i18n key for system/event/vote messages',
      },
      metadata: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
        comment: 'i18n params for system messages, e.g. { key, params }',
      },
    },
    {
      sequelize,
      modelName: 'ChatMessage',
      tableName: 'chat_messages',
      indexes: [{ fields: ['lobby_id', 'channel', 'created_at'] }],
      validate: {
        chatLength() {
          if (this.type === 'chat' && (!this.content || this.content.length > CHAT_MAX_LENGTH)) {
            throw new Error(`Chat message must be 1-${CHAT_MAX_LENGTH} characters`);
          }
        },
      },
    }
  );

  return ChatMessage;
};
