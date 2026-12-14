'use strict';

const { Model, DataTypes } = require('sequelize');

module.exports = (sequelize) => {
  class Vote extends Model {
    static associate(models) {
      Vote.belongsTo(models.Lobby, { foreignKey: 'lobby_id', as: 'lobby' });
      Vote.belongsTo(models.Player, { foreignKey: 'voter_id', as: 'voter' });
      Vote.belongsTo(models.Player, { foreignKey: 'target_id', as: 'target' });
    }
  }

  Vote.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      lobby_id: { type: DataTypes.INTEGER, allowNull: false },
      round_number: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
      voter_id: { type: DataTypes.INTEGER, allowNull: false },
      target_id: { type: DataTypes.INTEGER, allowNull: false },
      vote_weight: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
        validate: { min: 0, max: 10 },
        comment: '0 = cancelled, 2 = doubled by an action card',
      },
    },
    {
      sequelize,
      modelName: 'Vote',
      tableName: 'votes',
      indexes: [
        { unique: true, fields: ['lobby_id', 'round_number', 'voter_id'] },
        { fields: ['lobby_id', 'round_number', 'target_id'] },
      ],
    }
  );

  return Vote;
};
