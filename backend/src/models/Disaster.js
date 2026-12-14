'use strict';

const { bunkerCapacity } = require('../utils/capacity');

const { Model, DataTypes } = require('sequelize');
const { dictionaryAttributes, applyDictionaryMethods } = require('./helpers');
const { DISASTER_CATEGORIES } = require('../utils/constants');

module.exports = (sequelize) => {
  class Disaster extends Model {
    static associate(models) {
      Disaster.hasMany(models.Lobby, { foreignKey: 'disaster_id', as: 'lobbies' });
    }

    /**
     * Місткість бункера для заданої кількості учасників: max(2, floor(гравці / 2)).
     * Залежить лише від кількості гравців (utils/capacity.js); поле bunker_capacity катастрофи
     * лишається довідковим (сюжетна частка в описі) і на розрахунок не впливає.
     */
    computeCapacity(playerCount) {
      return bunkerCapacity(playerCount);
    }
  }

  Disaster.init(
    {
      ...dictionaryAttributes(),
      category: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'natural',
        validate: { isIn: [DISASTER_CATEGORIES] },
      },
      bunker_capacity: {
        type: DataTypes.DECIMAL(3, 2),
        allowNull: false,
        defaultValue: 0.5,
        validate: { min: 0.1, max: 0.9 },
        comment: 'Narrative share of survivors (0.10-0.90); start capacity is max(2, floor(players / 2))',
        get() {
          const raw = this.getDataValue('bunker_capacity');
          return raw === null || raw === undefined ? raw : Number(raw);
        },
      },
      duration_months: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 12,
        validate: { min: 1, max: 1200 },
        comment: 'How long survivors must stay in the bunker',
      },
      required_skills: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
        validate: {
          isArrayOfCodes(value) {
            if (!Array.isArray(value) || value.some((code) => typeof code !== 'string')) {
              throw new Error('required_skills must be an array of skill codes');
            }
          },
        },
        comment: 'Skill codes that are especially valuable during this disaster',
      },
    },
    { sequelize, modelName: 'Disaster', tableName: 'disasters' }
  );

  applyDictionaryMethods(Disaster, {
    plainFields: ['category', 'bunker_capacity', 'duration_months', 'required_skills'],
  });
  return Disaster;
};
